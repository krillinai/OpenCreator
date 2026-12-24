package service

import (
	"context"
	"errors"
	"fmt"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"

	"github.com/BurntSushi/toml"
	"go.uber.org/zap"
)

func TestThaiUsesNonSpaceTextSplitting(t *testing.T) {
	if !IsSplitUseSpace(types.LanguageNameThai) {
		t.Fatal("Thai must use the non-space text splitting path")
	}
}

func TestGenerateSrtWithTimestampsWritesThaiShortSubtitle(t *testing.T) {
	dir := t.TempDir()
	blocks := []*util.SrtBlock{
		{
			Index:                  1,
			OriginLanguageSentence: "สวัสดี",
			TargetLanguageSentence: "你好",
		},
	}
	words := []types.Word{
		{Num: 0, Text: "สวัสดี", Start: 0, End: 0.447},
	}
	stepParam := &types.SubtitleTaskStepParam{
		TaskBasePath:       dir,
		OriginLanguage:     types.LanguageNameThai,
		MaxWordOneLine:     10,
		SubtitleResultType: types.SubtitleResultTypeBilingualTranslationOnTop,
	}

	if err := generateSrtWithTimestamps(blocks, 0, words, 0, stepParam); err != nil {
		t.Fatal(err)
	}

	shortPath := filepath.Join(dir, fmt.Sprintf(types.SubtitleTaskSplitShortOriginSrtFileNamePattern, 0))
	if err := NormalizeSRTFile(shortPath, false); err != nil {
		t.Fatalf("generated Thai short subtitle is invalid: %v", err)
	}
	content, err := os.ReadFile(shortPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(content), "สวัสดี") {
		t.Fatalf("Thai short subtitle does not contain source text: %q", string(content))
	}
}

func Test_isValidSplitContent(t *testing.T) {
	dir := t.TempDir()
	splitContentFile := filepath.Join(dir, "srt_no_ts_1.srt")
	originalTextFile := filepath.Join(dir, "origin_1.txt")
	splitContentFixture := "1\n[学习速记是一项技能]\n[learning shorthand is a skill]\n\n2\n[它能够改变你的人生]\n[that could change your life]\n"
	originalTextFixture := "learning shorthand is a skillthat could change your life"

	if err := os.WriteFile(splitContentFile, []byte(splitContentFixture), 0o600); err != nil {
		t.Fatalf("写入分割内容测试文件失败: %v", err)
	}
	if err := os.WriteFile(originalTextFile, []byte(originalTextFixture), 0o600); err != nil {
		t.Fatalf("写入原始文本测试文件失败: %v", err)
	}

	// 读取分割内容文件
	splitContent, err := os.ReadFile(splitContentFile)
	if err != nil {
		t.Fatalf("读取分割内容文件失败: %v", err)
	}

	// 读取原始文本文件
	originalText, err := os.ReadFile(originalTextFile)
	if err != nil {
		t.Fatalf("读取原始文本文件失败: %v", err)
	}

	// 执行测试
	if _, err := parseAndCheckContent(string(splitContent), string(originalText)); err != nil {
		t.Errorf("parseAndCheckContent() error = %v, want nil", err)
	}
}

func loadTestConfig() bool {
	var err error
	configPath := "../../config/config.toml"
	if _, err = os.Stat(configPath); os.IsNotExist(err) {
		log.GetLogger().Info("未找到配置文件")
		return false
	} else {
		log.GetLogger().Info("已找到配置文件，从配置文件中加载配置")
		if _, err = toml.DecodeFile(configPath, &config.Conf); err != nil {
			log.GetLogger().Error("加载配置文件失败", zap.Error(err))
			return false
		}
		return true
	}
}

func initService() *Service {
	log.InitLogger()
	loadTestConfig()
	return NewService()
}

type fixedSplitCompleter struct{}

func (fixedSplitCompleter) ChatCompletion(string) (string, error) {
	return `{"short_sentences":[{"text":"then one more thing is search for file count"},{"text":"file explorer note count is the name of the plug in"}]}`, nil
}

func Test_splitOriginLongSentence(t *testing.T) {
	// 固定的测试文件路径
	testText := "then one more thing is search for file count file explorer note count is the name of the plug in install it and once enabled you can see that now I can see how many files are in each are inside each individual folder even the nested folders are showing properly now how many files are in them"
	s := &Service{ChatCompleter: fixedSplitCompleter{}}
	// 执行测试
	splitTextSentences, err := s.splitOriginLongSentence(testText)
	if err != nil {
		t.Errorf("splitOriginLongSentence() error = %v, want nil", err)
	}

	fmt.Println("testText:", testText)
	for i, sentence := range splitTextSentences {
		fmt.Printf("Sentence %d: %s\n", i+1, sentence)
	}
}

type progressTranscriber struct {
	progress []int
}

func (t progressTranscriber) Transcription(audioFile, language, workDir string) (*types.TranscriptionData, error) {
	return t.TranscriptionWithProgress(audioFile, language, workDir, nil)
}

func (t progressTranscriber) TranscriptionWithProgress(
	_, _, _ string,
	reportProgress func(percent int),
) (*types.TranscriptionData, error) {
	for _, percent := range t.progress {
		if reportProgress != nil {
			reportProgress(percent)
		}
	}
	return &types.TranscriptionData{Text: "transcribed"}, nil
}

func TestTranscribeAudioForwardsProviderProgress(t *testing.T) {
	service := Service{Transcriber: progressTranscriber{progress: []int{0, 33, 66, 100}}}
	var reported []int

	result, err := service.transcribeAudio(
		0,
		"sample.mp3",
		"zh_cn",
		t.TempDir(),
		func(percent int) {
			reported = append(reported, percent)
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	if result.Text != "transcribed" {
		t.Fatalf("transcription text = %q", result.Text)
	}
	if got := fmt.Sprint(reported); got != "[0 33 66 100]" {
		t.Fatalf("reported progress = %s", got)
	}
}

func TestAudioProcessPercentUsesDetailedTranscriptionAndTranslationProgress(t *testing.T) {
	const (
		splitWeight      = 0.1
		transcribeWeight = 0.4
		translateWeight  = 0.5
	)
	tests := []struct {
		name          string
		split         int
		transcription float64
		translation   float64
		want          uint8
	}{
		{name: "audio split", split: 1, want: 22},
		{name: "transcription one third", split: 1, transcription: 0.33, want: 32},
		{name: "transcription two thirds", split: 1, transcription: 0.66, want: 42},
		{name: "transcription complete", split: 1, transcription: 1, want: 52},
		{name: "primary translation complete", split: 1, transcription: 1, translation: 0.35, want: 65},
		{name: "long sentence halfway", split: 1, transcription: 1, translation: 0.675, want: 77},
		{name: "subtitle processing complete", split: 1, transcription: 1, translation: 1, want: 90},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			transcription := map[int]float64{}
			if test.transcription > 0 {
				transcription[0] = test.transcription
			}
			translation := map[int]float64{}
			if test.translation > 0 {
				translation[0] = test.translation
			}
			got := audioProcessPercent(
				1,
				test.split,
				transcription,
				translation,
				splitWeight,
				transcribeWeight,
				translateWeight,
			)
			if got != test.want {
				t.Fatalf("audioProcessPercent() = %d, want %d", got, test.want)
			}
		})
	}
}

func TestOriginCuesFromTranscriptionUseWordTimingsWithoutTranslation(t *testing.T) {
	transcription := &types.TranscriptionData{
		Text: "one two three four",
		Words: []types.Word{
			{Text: "one", Start: 0.1, End: 0.4},
			{Text: "two", Start: 0.5, End: 0.9},
			{Text: "three", Start: 1.0, End: 1.4},
			{Text: "four", Start: 1.5, End: 2.0},
		},
	}
	cues := originCuesFromTranscription(transcription, 10, 13, 2, types.LanguageNameEnglish)
	if len(cues) != 2 {
		t.Fatalf("cue count = %d, want 2", len(cues))
	}
	if cues[0].Text != "one two" || cues[0].Start != 10.1 || cues[0].End != 10.9 {
		t.Fatalf("first cue = %+v", cues[0])
	}
	if cues[1].Text != "three four" || cues[1].Start != 11 || cues[1].End != 12 {
		t.Fatalf("second cue = %+v", cues[1])
	}

	path := filepath.Join(t.TempDir(), types.SubtitleTaskOriginLanguageSrtFileName)
	if err := writeOriginSubtitleFile(path, cues); err != nil {
		t.Fatal(err)
	}
	if err := NormalizeSRTFile(path, false); err != nil {
		t.Fatalf("generated source subtitle is invalid: %v", err)
	}
}

func TestOriginCuesFromTranscriptionAlignsSubwordTokensWithTranscript(t *testing.T) {
	transcription := &types.TranscriptionData{
		Text: `"Saying no" isn't social conformity in the 1950s.`,
		Words: []types.Word{
			{Text: "S", Start: 0.1, End: 0.2},
			{Text: "aying", Start: 0.2, End: 0.6},
			{Text: "no", Start: 0.7, End: 0.9},
			{Text: "isn", Start: 1.0, End: 1.2},
			{Text: "t", Start: 1.2, End: 1.3},
			{Text: "social", Start: 1.4, End: 1.8},
			{Text: "conform", Start: 1.9, End: 2.4},
			{Text: "ity", Start: 2.4, End: 2.6},
			{Text: "in", Start: 2.7, End: 2.8},
			{Text: "the", Start: 2.9, End: 3.0},
			{Text: "1950", Start: 3.1, End: 3.5},
			{Text: "s", Start: 3.5, End: 3.6},
		},
	}

	cues := originCuesFromTranscription(transcription, 10, 14, 4, types.LanguageNameEnglish)
	if len(cues) != 2 {
		t.Fatalf("cue count = %d, want 2", len(cues))
	}
	if cues[0].Text != `"Saying no" isn't social` || cues[0].Start != 10.1 || cues[0].End != 11.8 {
		t.Fatalf("first cue = %+v", cues[0])
	}
	if cues[1].Text != "conformity in the 1950s." || cues[1].Start != 11.9 || cues[1].End != 13.6 {
		t.Fatalf("second cue = %+v", cues[1])
	}
}

func TestOriginCuesFromTranscriptionFallBackToTranscriptText(t *testing.T) {
	cues := originCuesFromTranscription(
		&types.TranscriptionData{Text: "fallback transcript"},
		20,
		24,
		12,
		types.LanguageNameEnglish,
	)
	if len(cues) != 1 || cues[0].Text != "fallback transcript" || cues[0].Start != 20 || cues[0].End != 24 {
		t.Fatalf("cues = %+v", cues)
	}
}

type echoBatchCompleter struct {
	mu         sync.Mutex
	batchSizes []int
}

func (c *echoBatchCompleter) ChatCompletion(prompt string) (string, error) {
	input, err := decodePairedTestInput(prompt)
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	c.batchSizes = append(c.batchSizes, len(input.Sentences))
	c.mu.Unlock()
	return echoPairedTestResponse(input)
}

func TestSplitTextAndTranslateUsesBatchesAndReportsProgress(t *testing.T) {
	previousParallel := config.Conf.App.TranslateParallelNum
	config.Conf.App.TranslateParallelNum = 1
	t.Cleanup(func() { config.Conf.App.TranslateParallelNum = previousParallel })
	previousMaxSentenceLength := config.Conf.App.MaxSentenceLength
	config.Conf.App.MaxSentenceLength = 100
	t.Cleanup(func() { config.Conf.App.MaxSentenceLength = previousMaxSentenceLength })

	parts := make([]string, 13)
	for index := range parts {
		parts[index] = fmt.Sprintf("Sentence number %d is here.", index+1)
	}
	completer := &echoBatchCompleter{}
	service := Service{ChatCompleter: completer}
	var progress []int
	results, err := service.splitTextAndTranslateV2(
		context.Background(),
		t.TempDir(),
		strings.Join(parts, " "),
		types.StandardLanguageCode("en"),
		types.StandardLanguageCode("zh_cn"),
		false,
		0,
		func(completed, total int) error {
			if total != 13 {
				t.Fatalf("progress total = %d, want 13", total)
			}
			progress = append(progress, completed)
			return nil
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	sort.Ints(completer.batchSizes)
	if fmt.Sprint(completer.batchSizes) != "[1 12]" {
		t.Fatalf("batch sizes = %v, want [1 12]", completer.batchSizes)
	}
	if len(progress) != 2 || progress[0] <= 0 || progress[0] >= 13 || progress[1] != 13 {
		t.Fatalf("progress = %v, want [12 13]", progress)
	}
	if len(results) != 13 || results[12].TranslatedText == results[12].OriginText {
		t.Fatalf("unexpected results: %+v", results)
	}
}

type scriptedCompleter struct {
	responses []string
	calls     int
}

func (c *scriptedCompleter) ChatCompletion(string) (string, error) {
	if c.calls >= len(c.responses) {
		return "", errors.New("unexpected call")
	}
	response := c.responses[c.calls]
	c.calls++
	return response, nil
}

func TestTranslateSentenceRangeSplitsFailedBatch(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		`not-json`,
		`{"translations":[{"index":1,"text":"A"},{"index":2,"text":"B"}]}`,
		`{"translations":[{"index":1,"text":"C"},{"index":2,"text":"D"}]}`,
	}}
	service := Service{ChatCompleter: completer}
	sentences := []string{"a", "b", "c", "d"}
	results := make([]*TranslatedItem, len(sentences))
	var completed []int
	err := service.translateSentenceRange(
		context.Background(),
		sentences,
		0,
		len(sentences),
		types.StandardLanguageCode("zh_cn"),
		false,
		func(start int, items []*TranslatedItem) error {
			copy(results[start:], items)
			completed = append(completed, len(items))
			return nil
		},
	)
	if err != nil {
		t.Fatal(err)
	}
	if completer.calls != 3 || fmt.Sprint(completed) != "[2 2]" {
		t.Fatalf("calls = %d, completed = %v", completer.calls, completed)
	}
	if got := []string{results[0].TranslatedText, results[1].TranslatedText, results[2].TranslatedText, results[3].TranslatedText}; fmt.Sprint(got) != "[A B C D]" {
		t.Fatalf("translations = %v", got)
	}
}

func TestParseTranslationBatchRejectsMissingItems(t *testing.T) {
	_, err := parseTranslationBatch(`{"translations":[{"index":1,"text":"A"}]}`, 2)
	if err == nil {
		t.Fatal("parseTranslationBatch() error = nil, want count error")
	}
}

func TestParseTranslationBatchAcceptsFencedJSON(t *testing.T) {
	translations, err := parseTranslationBatch("```JSON\n{\"translations\":[{\"index\":1,\"text\":\"A\"}]}\n```", 1)
	if err != nil {
		t.Fatal(err)
	}
	if len(translations) != 1 || translations[0] != "A" {
		t.Fatalf("translations = %v", translations)
	}
}

func TestSplitTranslateItemReportsLongSentenceProgress(t *testing.T) {
	previousMaxSentenceLength := config.Conf.App.MaxSentenceLength
	config.Conf.App.MaxSentenceLength = 10
	t.Cleanup(func() { config.Conf.App.MaxSentenceLength = previousMaxSentenceLength })

	completer := &scriptedCompleter{responses: []string{
		`{"align":[{"origin_part":"first origin part","translated_part":"first translated part"}]}`,
		`{"align":[{"origin_part":"second origin part","translated_part":"second translated part"}]}`,
	}}
	service := Service{ChatCompleter: completer}
	items := []*TranslatedItem{
		{OriginText: "short", TranslatedText: "short"},
		{
			OriginText:     strings.Repeat("first origin ", 8),
			TranslatedText: strings.Repeat("first translated ", 8),
		},
		{
			OriginText:     strings.Repeat("second origin ", 8),
			TranslatedText: strings.Repeat("second translated ", 8),
		},
	}
	var progress []string

	_, err := service.splitTranslateItem(items, func(completed, total int) {
		progress = append(progress, fmt.Sprintf("%d/%d", completed, total))
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := fmt.Sprint(progress); got != "[0/2 1/2 2/2]" {
		t.Fatalf("progress = %s", got)
	}
}

func TestSplitOriginLongSentenceToleratesLLMNoise(t *testing.T) {
	log.InitLogger()
	tests := []struct {
		name     string
		response string
	}{
		{
			name:     "尾随逗号",
			response: "{\n\"short_sentences\":[{\n\"text\": \"And the reason why they chose the owl is because\",\n},\n{\n\"text\": \"the owl is a symbol used in Europe\",\n}] \n}",
		},
		{
			name:     "中文对话式前缀",
			response: "以下是分割后的结果：\n\n\n{\n  \"short_sentences\": [\n    { \"text\": \"And the reason why they chose the owl is because\" },\n    { \"text\": \"the owl is a symbol used in Europe\" }\n  ]\n}\n",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			completer := &scriptedCompleter{responses: []string{tt.response}}
			service := Service{ChatCompleter: completer}

			sentences, err := service.splitOriginLongSentence("And the reason why they chose the owl is because the owl is a symbol used in Europe")
			if err != nil {
				t.Fatalf("splitOriginLongSentence() error = %v, want nil", err)
			}
			if completer.calls != 1 {
				t.Fatalf("ChatCompletion 调用次数 = %d, want 1（无需重试）", completer.calls)
			}
			want := []string{
				"And the reason why they chose the owl is because",
				"the owl is a symbol used in Europe",
			}
			if fmt.Sprint(sentences) != fmt.Sprint(want) {
				t.Fatalf("sentences = %v, want %v", sentences, want)
			}
		})
	}
}

func TestSplitLongSentenceToleratesConversationalPrefix(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		"以下是分割后的结果：\n\n{\n  \"align\": [\n    { \"origin_part\": \"I want to show you\", \"translated_part\": \"Ich möchte es Ihnen zeigen\" },\n    { \"origin_part\": \"how it works\", \"translated_part\": \"wie es funktioniert\" }\n  ]\n}",
	}}
	service := Service{ChatCompleter: completer}

	items, err := service.splitLongSentence(&TranslatedItem{
		OriginText:     "I want to show you how it works",
		TranslatedText: "Ich möchte es Ihnen zeigen wie es funktioniert",
	})
	if err != nil {
		t.Fatalf("splitLongSentence() error = %v, want nil", err)
	}
	if len(items) != 2 {
		t.Fatalf("items = %+v, want 2 items", items)
	}
	if items[0].OriginText != "I want to show you" || items[1].TranslatedText != "wie es funktioniert" {
		t.Fatalf("unexpected items: %+v, %+v", items[0], items[1])
	}
}

func TestSplitLongSentenceRejectsDecoyObject(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		"格式示例：{}\n{\n  \"align\": [\n    { \"origin_part\": \"I want to show you\", \"translated_part\": \"Ich möchte es Ihnen zeigen\" },\n    { \"origin_part\": \"how it works\", \"translated_part\": \"wie es funktioniert\" }\n  ]\n}",
	}}
	service := Service{ChatCompleter: completer}

	items, err := service.splitLongSentence(&TranslatedItem{
		OriginText:     "I want to show you how it works",
		TranslatedText: "Ich möchte es Ihnen zeigen wie es funktioniert",
	})
	if err != nil {
		t.Fatalf("splitLongSentence() error = %v, want nil", err)
	}
	if len(items) != 2 {
		t.Fatalf("items = %+v, want 2 items（示例对象不应被当作回答）", items)
	}
	if items[0].OriginText != "I want to show you" || items[1].TranslatedText != "wie es funktioniert" {
		t.Fatalf("unexpected items: %+v, %+v", items[0], items[1])
	}
}

func TestSplitOriginLongSentenceRejectsDecoyObject(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		"请按如下格式输出：{\"example\": true}\n{\n  \"short_sentences\": [\n    { \"text\": \"And the reason why they chose the owl is because\" },\n    { \"text\": \"the owl is a symbol used in Europe\" }\n  ]\n}",
	}}
	service := Service{ChatCompleter: completer}

	sentences, err := service.splitOriginLongSentence("And the reason why they chose the owl is because the owl is a symbol used in Europe")
	if err != nil {
		t.Fatalf("splitOriginLongSentence() error = %v, want nil", err)
	}
	if completer.calls != 1 {
		t.Fatalf("ChatCompletion 调用次数 = %d, want 1（无需重试）", completer.calls)
	}
	want := []string{
		"And the reason why they chose the owl is because",
		"the owl is a symbol used in Europe",
	}
	if fmt.Sprint(sentences) != fmt.Sprint(want) {
		t.Fatalf("sentences = %v, want %v", sentences, want)
	}
}

func TestSplitLongSentenceStillFailsOnGarbage(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{"抱歉，我无法完成这个请求"}}
	service := Service{ChatCompleter: completer}

	if _, err := service.splitLongSentence(&TranslatedItem{
		OriginText:     "I want to show you how it works",
		TranslatedText: "Ich möchte es Ihnen zeigen wie es funktioniert",
	}); err == nil {
		t.Fatal("splitLongSentence() error = nil, want parse error")
	}
}

func TestSplitLongSentenceSelectsAnswerAfterEmptyExample(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		"示例格式：{\"align\":[]}\n实际结果：{\"align\":[{\"origin_part\":\"hello\",\"translated_part\":\"你好\"}]}",
	}}
	service := Service{ChatCompleter: completer}
	items, err := service.splitLongSentence(&TranslatedItem{OriginText: "hello", TranslatedText: "你好"})
	if err != nil || len(items) != 1 || items[0].TranslatedText != "你好" {
		t.Fatalf("split result = %+v, error = %v; want the actual translation", items, err)
	}
}

func TestSplitLongSentenceRejectsEmptyAnswer(t *testing.T) {
	log.InitLogger()
	service := Service{ChatCompleter: &scriptedCompleter{responses: []string{`{"align":[]}`}}}
	if items, err := service.splitLongSentence(&TranslatedItem{OriginText: "hello", TranslatedText: "你好"}); err == nil {
		t.Fatalf("empty split silently succeeded: %+v", items)
	}
}

func TestSplitOriginLongSentenceRetriesEmptyAnswer(t *testing.T) {
	log.InitLogger()
	completer := &scriptedCompleter{responses: []string{
		`{"short_sentences":null}`,
		`{"short_sentences":[{"text":"hello"}]}`,
	}}
	service := Service{ChatCompleter: completer}
	sentences, err := service.splitOriginLongSentence("hello world")
	if err != nil || len(sentences) != 1 || sentences[0] != "hello" || completer.calls != 2 {
		t.Fatalf("split = %v, calls = %d, error = %v", sentences, completer.calls, err)
	}
}

func TestSplitLongSentenceRejectsAmbiguousAnswers(t *testing.T) {
	log.InitLogger()
	service := Service{ChatCompleter: &scriptedCompleter{responses: []string{
		`{"align":[{"origin_part":"hello","translated_part":"你好"}]} {"align":[{"origin_part":"other","translated_part":"别的"}]}`,
	}}}
	if items, err := service.splitLongSentence(&TranslatedItem{OriginText: "hello", TranslatedText: "你好"}); err == nil {
		t.Fatalf("ambiguous split silently succeeded: %+v", items)
	}
}

func TestOriginCuesFromTranscriptionSplitsFineGrainedCJKByPauseAndPunctuation(t *testing.T) {
	text := "哈喽大家好，今天给大家带来北立严选之热释电四通道探测器"
	chars := []rune(text)
	words := make([]types.Word, 0, len(chars))
	cur := 0.1
	for i, r := range chars {
		ch := string(r)
		if ch == "，" {
			cur += 0.35
			continue
		}
		words = append(words, types.Word{Num: len(words), Text: ch, Start: cur, End: cur + 0.14})
		if i == 11 {
			cur += 0.35
		} else {
			cur += 0.16
		}
	}
	cues := originCuesFromTranscription(&types.TranscriptionData{Text: text, Words: words}, 0, cur+0.5, 12, types.LanguageNameSimplifiedChinese)
	if len(cues) != 2 {
		t.Fatalf("expected 2 natural cues split at punctuation/pause, got %d: %+v", len(cues), cues)
	}
	if cues[0].Text != "哈喽大家好，" || cues[1].Text != "今天给大家带来北立严选之热释电四通道探测器" {
		t.Fatalf("unexpected natural cues: %+v", cues)
	}
}

func TestShouldRetainSourceTranscriptEnablesOpenAIWordTimings(t *testing.T) {
	if !shouldRetainSourceTranscript("openai", types.LanguageNameSimplifiedChinese, types.LanguageNameEnglish) {
		t.Fatal("expected openai provider to retain source transcript for zh_cn -> en")
	}
	if !shouldRetainSourceTranscript("openai", types.LanguageNameEnglish, types.LanguageNameSimplifiedChinese) {
		t.Fatal("expected retention for en -> zh_cn")
	}
	if !shouldRetainSourceTranscript("openai", types.LanguageNameJapanese, types.LanguageNameEnglish) {
		t.Fatal("expected retention for ja -> en")
	}
	if shouldRetainSourceTranscript("aliyun", types.LanguageNameSimplifiedChinese, types.LanguageNameEnglish) {
		t.Fatal("unexpected retention for non-word-timed provider")
	}
}

func TestSplitTranscriptionAndTranslatePassesTimedSpeechDurations(t *testing.T) {
	previousParallel := config.Conf.App.TranslateParallelNum
	config.Conf.App.TranslateParallelNum = 1
	t.Cleanup(func() { config.Conf.App.TranslateParallelNum = previousParallel })

	text := "哈喽大家好 今天带来热释电探测器。"
	var words []types.Word
	tPos := 0.2
	for _, r := range text {
		ch := string(r)
		if ch == " " || ch == "。" {
			tPos += 0.2
			continue
		}
		words = append(words, types.Word{Num: len(words), Text: ch, Start: tPos, End: tPos + 0.15})
		tPos += 0.18
	}
	transcription := &types.TranscriptionData{Text: text, Words: words}

	var sawTimedDuration bool
	completer := &scriptedCompleter{}
	var prompts []string
	wrapper := timedInspectCompleter{onCall: func(prompt string) (string, error) {
		prompts = append(prompts, prompt)
		if strings.HasPrefix(prompt, sourceSentencePrompt) {
			return `{"boundaries":[]}`, nil
		}
		if strings.HasPrefix(prompt, translationTerminologyPrompt) {
			return `{"terms":[]}`, nil
		}
		if strings.HasPrefix(prompt, translationSemanticReviewPrompt) {
			return `{"corrections":[]}`, nil
		}
		if strings.Contains(prompt, `"source_speech_duration_ms"`) {
			sawTimedDuration = true
		}
		input, err := decodePairedTestInput(prompt)
		if err != nil {
			return "", err
		}
		return echoPairedTestResponse(input)
	}}
	_ = completer

	service := Service{ChatCompleter: wrapper}
	items, err := service.splitTranscriptionAndTranslateRecoverable(
		context.Background(),
		t.TempDir(),
		transcription,
		0,
		10,
		types.LanguageNameSimplifiedChinese,
		types.LanguageNameEnglish,
		false,
		0,
		nil,
		nil,
	)
	if err != nil {
		t.Fatalf("splitTranscriptionAndTranslateRecoverable failed: %v (prompts=%d)", err, len(prompts))
	}
	if !sawTimedDuration || len(items) == 0 {
		t.Fatalf("expected source_speech_duration_ms in translation prompt, sawTimedDuration=%v items=%+v", sawTimedDuration, items)
	}
}

type timedInspectCompleter struct {
	onCall func(string) (string, error)
}

func (t timedInspectCompleter) ChatCompletion(prompt string) (string, error) {
	return t.onCall(prompt)
}

func TestPairedAudioTimingAlignsWhisperWordsWithDroppedCharacters(t *testing.T) {
	blocks := []*util.SrtBlock{
		{Index: 1, OriginLanguageSentence: "大家可以看到我们的四通道探测器结构之后", TargetLanguageSentence: "As you can see, our four-channel detector has"},
		{Index: 2, OriginLanguageSentence: "有很复杂的内部结构", TargetLanguageSentence: "a very complex internal structure."},
		{Index: 3, OriginLanguageSentence: "像我们的二氧化碳是4.3", TargetLanguageSentence: "For CO2 it's 4.3,"},
	}
	words := []types.Word{
		{Num: 0, Text: "大家", Start: 8.06, End: 8.50},
		{Num: 1, Text: "可以", Start: 8.50, End: 8.80},
		{Num: 2, Text: "看到", Start: 8.80, End: 9.32},
		{Num: 3, Text: "我们", Start: 9.32, End: 9.84},
		{Num: 4, Text: "的", Start: 9.84, End: 10.24},
		{Num: 5, Text: "四", Start: 10.24, End: 10.46},
		{Num: 6, Text: "道", Start: 10.62, End: 10.84},
		{Num: 7, Text: "探", Start: 10.84, End: 11.18},
		{Num: 8, Text: "器", Start: 11.18, End: 11.42},
		{Num: 9, Text: "结构", Start: 11.42, End: 11.74},
		{Num: 10, Text: "之后", Start: 11.74, End: 12.12},
		{Num: 11, Text: "有很", Start: 12.12, End: 12.66},
		{Num: 12, Text: "复杂", Start: 12.66, End: 12.76},
		{Num: 13, Text: "的", Start: 12.76, End: 12.94},
		{Num: 14, Text: "内部", Start: 12.94, End: 13.22},
		{Num: 15, Text: "结构", Start: 13.22, End: 13.56},
		{Num: 16, Text: "像", Start: 31.90, End: 32.10},
		{Num: 17, Text: "我们", Start: 32.10, End: 32.40},
		{Num: 18, Text: "的", Start: 32.40, End: 32.55},
		{Num: 19, Text: "二", Start: 32.55, End: 32.75},
		{Num: 20, Text: "氧化", Start: 32.75, End: 33.15},
		{Num: 21, Text: "碳", Start: 33.15, End: 33.40},
		{Num: 22, Text: "是", Start: 33.40, End: 33.75},
		{Num: 23, Text: "4", Start: 33.75, End: 34.10},
		{Num: 24, Text: "3", Start: 34.10, End: 34.46},
	}

	timed, spans, err := pairedAudioTiming(blocks, words, types.LanguageNameSimplifiedChinese, 0)
	if err != nil || len(timed) != 3 || len(spans) == 0 {
		t.Fatalf("pairedAudioTiming failed: timed=%+v spans=%d err=%v", timed, len(spans), err)
	}
	wantRanges := [][2]int64{{8000, 12200}, {12050, 13650}, {31850, 34550}}
	wantMinDur := []int64{3500, 1200, 2000}
	for i, blk := range timed {
		s, e, parseErr := parseSRTTimeline(blk.Timestamp)
		if parseErr != nil {
			t.Fatalf("block %d invalid timestamp %q: %v", i, blk.Timestamp, parseErr)
		}
		if s < wantRanges[i][0] || e > wantRanges[i][1] || e-s < wantMinDur[i] {
			t.Fatalf("block %d bad timing %q (%dms..%dms), want within %v with minDur=%dms", i, blk.Timestamp, s, e, wantRanges[i], wantMinDur[i])
		}
	}
}

func TestAlignedVttWordsFallsBackToRuneLCSOnSubstitutedWord(t *testing.T) {
	text := "这是我们的探测器"
	words := []types.Word{
		{Num: 0, Text: "这", Start: 1.0, End: 1.2},
		{Num: 1, Text: "是", Start: 1.2, End: 1.4},
		{Num: 2, Text: "我们", Start: 1.4, End: 1.8},
		{Num: 3, Text: "得", Start: 1.8, End: 2.0},
		{Num: 4, Text: "探", Start: 2.0, End: 2.2},
		{Num: 5, Text: "器", Start: 2.4, End: 2.6},
	}
	vttWords := alignedVttWordsFromTranscription(&types.TranscriptionData{Text: text, Words: words}, 0, 10)
	spans, err := whisperSentenceTimingSpans(vttWords, text)
	if err != nil || len(spans) == 0 {
		t.Fatalf("expected LCS alignment to produce valid timing spans, vttWords=%+v err=%v", vttWords, err)
	}
	if spans[0].start < 950 || spans[0].start > 1050 || spans[len(spans)-1].end < 2550 || spans[len(spans)-1].end > 2650 {
		t.Fatalf("unexpected outer bounds: start=%d end=%d", spans[0].start, spans[len(spans)-1].end)
	}
}
