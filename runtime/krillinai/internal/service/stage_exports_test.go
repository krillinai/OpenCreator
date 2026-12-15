package service

import (
	"context"
	"errors"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type stageExporter interface {
	PrepareMedia(context.Context, *types.SubtitleTaskStepParam) error
	GenerateSubtitlesFromAudio(context.Context, *types.SubtitleTaskStepParam) error
	GenerateSpeechFromSRT(context.Context, *types.SubtitleTaskStepParam) error
	FinalizeSubtitleResults(context.Context, *types.SubtitleTaskStepParam) error
	DownloadYouTubeSubtitle(context.Context, *YoutubeSubtitleReq) (string, error)
	ProcessYouTubeSubtitle(context.Context, *YoutubeSubtitleReq) (string, error)
}

var _ stageExporter = Service{}

func TestImportedSubtitleTranslationDoesNotFallBackToOriginalText(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{"not-json", "not-json", "not-json"}}
	svc := Service{YouTubeSubtitleSrv: &YouTubeSubtitleService{translator: &Translator{chatCompleter: completer}}}
	blocks := []*util.SrtBlock{{Index: 1, Timestamp: "00:00:00,000 --> 00:00:01,000", OriginLanguageSentence: "source"}}
	translated, err := svc.TranslateSubtitleBlocks(context.Background(), blocks, &types.SubtitleTaskStepParam{OriginLanguage: "en", TargetLanguage: "zh_cn"})
	if err != nil || blocks[0].TargetLanguageSentence != "" || len(translated) != 1 || translated[0].TargetLanguageSentence != "[待翻译] source" {
		t.Fatalf("failed translation did not keep explicit untranslated marker: err=%v, input=%+v, translated=%+v", err, blocks[0], translated)
	}
}

func TestImportedChineseTranscriptReachesTranslationAsTimedSentences(t *testing.T) {
	dir := t.TempDir()
	data := []byte(`{"text":"他叫陈孝汉,是一位85后创业者,10年前,他闯入了一个全新的行业。","words":[{"Text":"他叫陈孝汉,是一位85后创业者,","Start":"00:00:00.240","End":"00:00:02.869"},{"Text":"10","Start":"00:00:02.990","End":"00:00:02.990"},{"Text":"年前,他闯入了一个全新的行业。","Start":"00:00:03.120","End":"00:00:05.500"}]}`)
	if err := os.WriteFile(filepath.Join(dir, "source-transcript.json"), data, 0600); err != nil {
		t.Fatal(err)
	}
	grouped := false
	var observed []pairedTranslationSource
	completer := translationCompleterFunc(func(prompt string) (string, error) {
		if strings.Contains(prompt, "source_sentence_boundaries") {
			grouped = true
			return `{"boundaries":[{"end":"85后创业者,","next":"10年前"}]}`, nil
		}
		input, err := decodePairedTestInput(prompt)
		if err != nil {
			return "", err
		}
		observed = input.Sentences
		translated := make([]pairedSentence, 0, len(observed))
		for i, source := range observed {
			target := []string{"His name is Chen Xiaohan, a post-1985 entrepreneur.", "Ten years ago, he entered a new industry."}[i]
			translated = append(translated, pairedSentence{ID: source.ID, FullTarget: target, Source: []string{source.Text}, Target: []string{target}})
		}
		data, err := encodePairedTestResponse(translated)
		return string(data), err
	})
	svc := Service{YouTubeSubtitleSrv: &YouTubeSubtitleService{translator: &Translator{chatCompleter: completer}}}
	blocks := []*util.SrtBlock{
		{Index: 1, Timestamp: "00:00:00,000 --> 00:00:03,000", OriginLanguageSentence: "他叫陈孝汉,是一位85后创业者,"},
		{Index: 2, Timestamp: "00:00:03,000 --> 00:00:06,000", OriginLanguageSentence: "10年前,他闯入了一个全新的行业。"},
	}
	out, err := svc.TranslateSubtitleBlocks(context.Background(), blocks, &types.SubtitleTaskStepParam{
		TaskBasePath: dir, OriginLanguage: "zh_cn", TargetLanguage: "en",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !grouped || len(observed) != 2 || len(out) != 2 {
		t.Fatalf("want two meaning-based source sentences, got %v", observed)
	}
	if observed[0].SourceSpeechTimingEstimated || observed[1].SourceSpeechTimingEstimated ||
		out[0].Timestamp != "00:00:00,240 --> 00:00:02,869" || out[1].Timestamp != "00:00:02,990 --> 00:00:05,500" {
		t.Fatalf("transcript timing was not carried through: %+v / %s, %s", observed, out[0].Timestamp, out[1].Timestamp)
	}
}

func TestStageExportMethodsExist(t *testing.T) {
	var _ stageExporter = Service{}
}

func TestGenerateSubtitlesFromAudioValidatesTranscriptionWhenUsed(t *testing.T) {
	previous := config.Conf
	t.Cleanup(func() { config.Conf = previous })
	config.Conf.Transcribe.Provider = "openai"
	config.Conf.Transcribe.Openai.ApiKey = ""

	err := (Service{}).GenerateSubtitlesFromAudio(context.Background(), &types.SubtitleTaskStepParam{})
	if err == nil {
		t.Fatal("GenerateSubtitlesFromAudio() error = nil, want missing transcription configuration")
	}
}

func TestYouTubeStageExportsReturnErrorWhenServiceMissing(t *testing.T) {
	var svc Service

	if _, err := svc.DownloadYouTubeSubtitle(context.Background(), &YoutubeSubtitleReq{}); !errors.Is(err, ErrYouTubeSubtitleServiceNotInitialized) {
		t.Fatalf("DownloadYouTubeSubtitle error = %v, want %v", err, ErrYouTubeSubtitleServiceNotInitialized)
	}

	if _, err := svc.ProcessYouTubeSubtitle(context.Background(), &YoutubeSubtitleReq{}); !errors.Is(err, ErrYouTubeSubtitleServiceNotInitialized) {
		t.Fatalf("ProcessYouTubeSubtitle error = %v, want %v", err, ErrYouTubeSubtitleServiceNotInitialized)
	}
}
