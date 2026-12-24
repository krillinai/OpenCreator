package dubbing

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestRunResumesDubbingSegmentsAfterFailure(t *testing.T) {
	for _, scenario := range []struct {
		name, firstText, voice string
		corrupt                bool
		want                   []string
	}{
		{name: "unchanged", firstText: "First", voice: "voice", want: []string{"Second", "Third"}},
		{name: "edited", firstText: "Edited", voice: "voice", want: []string{"Edited", "Second", "Third"}},
		{name: "different voice", firstText: "First", voice: "other", want: []string{"First", "Second", "Third"}},
		{name: "corrupt", firstText: "First", voice: "voice", corrupt: true, want: []string{"First", "Second", "Third"}},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			cache := filepath.Join(t.TempDir(), "checkpoints")
			t.Setenv("OPENCREATOR_KRILLIN_DUBBING_CACHE", cache)
			run := func(tts *fakeTTS, firstText, voice string) (Result, [][2]int, error) {
				dir := t.TempDir()
				input := filepath.Join(dir, "input.srt")
				text := "1\n00:00:00,000 --> 00:00:01,000\n" + firstText + "\n\n2\n00:00:01,000 --> 00:00:02,000\nSecond\n\n3\n00:00:02,000 --> 00:00:03,000\nThird\n\n"
				if err := os.WriteFile(input, []byte(text), 0600); err != nil {
					t.Fatal(err)
				}
				var progress [][2]int
				result, err := NewRunner(Dependencies{
					TTS: tts, Language: "en", Voice: voice, Workdir: dir, InputSRT: input, AudioOnly: true,
					FFmpeg: fakeRunnerWritingOutputs(dir), Duration: func(string) (float64, error) { return 0.8, nil },
					ReportProgress: func(completed, total int) { progress = append(progress, [2]int{completed, total}) },
				}).Run(context.Background())
				return result, progress, err
			}
			first := &fakeTTS{writeOnReturn: true, failText: "Second"}
			result, _, err := run(first, "First", "voice")
			if err == nil || !strings.Contains(err.Error(), "tts segment 2 failed") || result.Audio != "" ||
				!slices.Equal(first.texts, []string{"First", "Second", "Second", "Second"}) {
				t.Fatalf("first result = %+v, TTS = %v, error = %v", result, first.texts, err)
			}
			if scenario.corrupt {
				files, err := os.ReadDir(cache)
				if err != nil || len(files) != 1 {
					t.Fatalf("checkpoints = %v, error = %v, want one completed segment", files, err)
				}
				path := filepath.Join(cache, files[0].Name())
				data, err := os.ReadFile(path)
				if err != nil || len(data) == 0 {
					t.Fatalf("read checkpoint: %v", err)
				}
				data[len(data)-1] ^= 1
				if err := os.WriteFile(path, data, 0600); err != nil {
					t.Fatal(err)
				}
			}
			retry := &fakeTTS{writeOnReturn: true}
			result, progress, err := run(retry, scenario.firstText, scenario.voice)
			if err != nil || result.Audio == "" || len(result.Plan) != 3 || !slices.Equal(retry.texts, scenario.want) {
				t.Fatalf("retry plan length = %d, audio = %q, TTS = %v, want %v, error = %v", len(result.Plan), result.Audio, retry.texts, scenario.want, err)
			}
			if !slices.Equal(progress, [][2]int{{0, 3}, {1, 3}, {2, 3}, {3, 3}}) {
				t.Fatalf("retry progress = %v", progress)
			}
		})
	}
}

func fakeRunnerWritingOutputs(dir string) CommandRunner {
	return func(args []string) error {
		out := args[len(args)-1]
		if strings.HasSuffix(out, ".wav") || strings.HasSuffix(out, ".mp4") {
			return os.WriteFile(out, []byte("media"), 0644)
		}
		return nil
	}
}

func fakeRunnerWritingOutputsWithoutMkdir() CommandRunner {
	return func(args []string) error {
		out := args[len(args)-1]
		if strings.HasSuffix(out, ".wav") || strings.HasSuffix(out, ".mp4") {
			return os.WriteFile(out, []byte("media"), 0644)
		}
		return nil
	}
}

func TestAudioOnlyRunnerDoesNotRequireOrMuxVideo(t *testing.T) {
	root := t.TempDir()
	input := filepath.Join(root, "input.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n你好\n\n"), 0600); err != nil {
		t.Fatal(err)
	}
	result, err := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Language: "zh_cn", Voice: "voice", Workdir: root, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(root, "output.wav"), Config: DefaultConfig(),
		FFmpeg: func(args []string) error {
			if strings.HasSuffix(args[len(args)-1], ".mp4") {
				t.Fatal("audio-only runner attempted video muxing")
			}
			return fakeRunnerWritingOutputs(root)(args)
		},
		Duration: func(string) (float64, error) { return 0.8, nil },
	}).Run(context.Background())
	if err != nil || result.Audio == "" || result.Video != "" {
		t.Fatalf("result = %+v, error = %v", result, err)
	}
}

func TestRunWritesDubbingArtifactsWithFakeTTS(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	video := filepath.Join(dir, "origin.mp4")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n你好\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(video, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	var phases []string
	deps := Dependencies{
		ReportPhase: func(phase string) { phases = append(phases, phase) },
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		InputVideo:  video,
		OutputAudio: filepath.Join(dir, "tts_final_audio.wav"),
		OutputVideo: filepath.Join(dir, "video_with_tts.mp4"),
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}
	result, err := NewRunner(deps).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if strings.Join(phases, ",") != "planning_voice,generating_voice,repairing_voice,fitting_voice,assembling_voice,muxing_voice" {
		t.Fatalf("missing dubbing phase details: %v", phases)
	}
	for _, path := range []string{
		filepath.Join(dir, DubbingDirName, DubbingInputFileName),
		filepath.Join(dir, DubbingDirName, DubbingPlanFileName),
		filepath.Join(dir, DubbingDirName, DubbingReportName),
		filepath.Join(dir, DubbingDirName, DubSubtitleFileName),
		result.Audio,
		result.Video,
	} {
		if info, err := os.Stat(path); err != nil || info.Size() == 0 {
			t.Fatalf("missing output %s: info=%v err=%v", path, info, err)
		}
	}
}

func TestRunWritesCleanedDubbingInput(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	video := filepath.Join(dir, "origin.mp4")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n(music) 你好 ™\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(video, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	deps := Dependencies{
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		InputVideo:  video,
		OutputAudio: filepath.Join(dir, "tts_final_audio.wav"),
		OutputVideo: filepath.Join(dir, "video_with_tts.mp4"),
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}
	if _, err := NewRunner(deps).Run(context.Background()); err != nil {
		t.Fatalf("Run() error = %v", err)
	}

	data, err := os.ReadFile(filepath.Join(dir, DubbingDirName, DubbingInputFileName))
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	if strings.Contains(text, "music") || strings.Contains(text, "™") {
		t.Fatalf("dubbing input contains unclean text: %q", text)
	}
	if !strings.Contains(text, "你好") {
		t.Fatalf("dubbing input missing speech text: %q", text)
	}
}

func TestRunRejectsEmptySRTBeforeWritingArtifacts(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	video := filepath.Join(dir, "origin.mp4")
	if err := os.WriteFile(input, []byte(""), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(video, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	deps := Dependencies{
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		InputVideo:  video,
		OutputAudio: filepath.Join(dir, "tts_final_audio.wav"),
		OutputVideo: filepath.Join(dir, "video_with_tts.mp4"),
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}

	_, err := NewRunner(deps).Run(context.Background())
	if err == nil || !strings.Contains(err.Error(), "input srt has no cues") {
		t.Fatalf("Run() error = %v, want no cues error", err)
	}
	if _, statErr := os.Stat(filepath.Join(dir, DubbingDirName, DubbingInputFileName)); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("dubbing input stat error = %v, want not exist", statErr)
	}
}

func TestRunCreatesCustomOutputParentDirs(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	video := filepath.Join(dir, "origin.mp4")
	outputAudio := filepath.Join(dir, "nested", "audio", "tts_final_audio.wav")
	outputVideo := filepath.Join(dir, "nested", "video", "video_with_tts.mp4")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n你好\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(video, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	deps := Dependencies{
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		InputVideo:  video,
		OutputAudio: outputAudio,
		OutputVideo: outputVideo,
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputsWithoutMkdir(),
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}

	result, err := NewRunner(deps).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	for _, path := range []string{result.Audio, result.Video} {
		if info, err := os.Stat(path); err != nil || info.Size() == 0 {
			t.Fatalf("missing output %s: info=%v err=%v", path, info, err)
		}
	}
}

func TestRunFailsWhenMuxDoesNotCreateOutput(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	video := filepath.Join(dir, "origin.mp4")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n你好\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(video, []byte("video"), 0644); err != nil {
		t.Fatal(err)
	}
	deps := Dependencies{
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		InputVideo:  video,
		OutputAudio: filepath.Join(dir, "tts_final_audio.wav"),
		OutputVideo: filepath.Join(dir, "video_with_tts.mp4"),
		Config:      DefaultConfig(),
		FFmpeg: func(args []string) error {
			out := args[len(args)-1]
			if strings.HasSuffix(out, ".wav") {
				return os.WriteFile(out, []byte("media"), 0644)
			}
			return nil
		},
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}
	_, err := NewRunner(deps).Run(context.Background())
	if err == nil {
		t.Fatalf("Run() error = nil, want missing mux output error")
	}
}

func TestRunnerRequiresInputVideoForMux(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "input.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n你好\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	deps := Dependencies{
		TTS:         &fakeTTS{writeOnReturn: true},
		Language:    "zh_cn",
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    input,
		OutputAudio: filepath.Join(dir, "tts_final_audio.wav"),
		OutputVideo: filepath.Join(dir, "video_with_tts.mp4"),
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			return 0.8, nil
		},
	}
	_, err := NewRunner(deps).Run(context.Background())
	if err == nil {
		t.Fatalf("Run() error = nil, want missing input video error")
	}
}

func TestRunnerRewritesOnlyMeasuredOverflowAndKeepsSubtitleWindow(t *testing.T) {
	t.Setenv("OPENCREATOR_DUBBING_FIRST_PASS", "1")
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n一\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: `{"items":[{"unit_id":"C1_0","target_text":"二"}]}`}
	measurements := 0
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				measurements++
				if measurements == 1 {
					return 1.8, nil
				}
			}
			return 0.95, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(tts.texts) != 2 || tts.texts[0] != "一" || tts.texts[1] != "二" {
		t.Fatalf("TTS texts = %+v, want one retry with rewritten text", tts.texts)
	}
	if len(result.Plan) != 1 || result.Plan[0].RewriteAttempts != 1 || result.Plan[0].SpeedFactor != 1 {
		t.Fatalf("plan = %+v, want one rewrite and natural speed", result.Plan)
	}
	firstPass := filepath.Join(dir, DubbingDirName, "first_pass")
	snapshot, err := os.ReadFile(filepath.Join(firstPass, "plan.json"))
	if err != nil {
		t.Fatal(err)
	}
	var initial []PlanItem
	if err := json.Unmarshal(snapshot, &initial); err != nil {
		t.Fatal(err)
	}
	if len(initial) != 1 || initial[0].SpokenText != "一" || initial[0].ActualDuration != 1.8 {
		t.Fatalf("first-pass plan = %+v, want the measured original before rewrite", initial)
	}
	if info, err := os.Stat(filepath.Join(firstPass, "1.wav")); err != nil || info.Size() == 0 {
		t.Fatalf("first-pass audio is missing or empty: %v", err)
	}
	data, err := os.ReadFile(input)
	if err != nil {
		t.Fatal(err)
	}
	content := string(data)
	if !strings.Contains(content, "二") || strings.Contains(content, "一") {
		t.Fatalf("final target SRT = %q, want rewritten text", content)
	}
}

func TestRunnerDoesNotRewriteEstimatedOverflowBeforeInitialTTS(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n这是一条明显超过一秒口播时长的字幕。\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: "短句。"}
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 0.95, nil },
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if !slices.Equal(tts.texts, []string{"这是一条明显超过一秒口播时长的字幕。"}) {
		t.Fatalf("TTS texts = %v, want the original text before measured TTS", tts.texts)
	}
	if chat.calls != 0 || result.Plan[0].RewriteAttempts != 0 || result.Plan[0].SpokenText != "这是一条明显超过一秒口播时长的字幕。" {
		t.Fatalf("chat calls = %d, plan = %+v, want no estimate-driven rewrite", chat.calls, result.Plan)
	}
}

func TestRunnerSynthesizesAllAt1xFirstThenBatchAdaptsOutOfBand(t *testing.T) {
	for _, variant := range []struct {
		name, response, failText string
		wantText                 string
		wantErr                  bool
	}{
		{"valid batch", `{"items":[{"unit_id":"C2_0","target_text":"请稍候"},{"unit_id":"C5_0","target_text":"请坐下"}]}`, "", "请稍候", false},
		{"invalid candidate", `{"items":[{"unit_id":"C2_0","target_text":"请 请"},{"unit_id":"C5_0","target_text":"请坐下"}]}`, "", "请在这里稍微等一下吧", true},
		{"candidate synthesis fails", `{"items":[{"unit_id":"C2_0","target_text":"请稍候"},{"unit_id":"C5_0","target_text":"请坐下"}]}`, "请稍候", "请在这里稍微等一下吧", true},
	} {
		t.Run(variant.name, func(t *testing.T) {
			t.Setenv("OPENCREATOR_DUBBING_FIRST_PASS", "1")
			dir := t.TempDir()
			input, source := filepath.Join(dir, "target.srt"), filepath.Join(dir, "source.srt")
			texts := []string{"早安", "请在这里稍微等一下吧", "这是给你的书", "这就是我们昨天讨论的问题", "请到这边来坐一会儿吧", "下次我们有机会的话可以到那边转一转"}
			sources := []string{"Good morning", "Please wait here a moment", "This book is for you", "This is the issue we discussed yesterday", "Come and have a seat", "We can go there whenever we get another chance"}
			var cues, sourceCues []Cue
			for index, text := range texts {
				start, slot := float64(index*10), 2.5
				if index == 1 || index == 4 {
					slot = 1
				} else if index == 0 {
					slot = 1.0
				}
				cues = append(cues, Cue{Index: index + 1, Start: start, End: start + slot, Text: text})
				sourceCues = append(sourceCues, Cue{Index: index + 1, Start: start, End: start + slot, Text: sources[index]})
			}
			if err := WriteSRTFile(input, cues); err != nil {
				t.Fatal(err)
			}
			if err := WriteSRTFile(source, sourceCues); err != nil {
				t.Fatal(err)
			}
			tts := &fakeTTS{writeOnReturn: true, failText: variant.failText}
			chat := &fakeChat{response: variant.response}
			var progress [][2]int
			result, err := NewRunner(Dependencies{
				TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, SourceSRT: source, AudioOnly: true,
				FFmpeg: fakeRunnerWritingOutputs(dir), Config: DefaultConfig(),
				Duration: func(path string) (float64, error) {
					base := filepath.Base(path)
					switch base {
					case "1.wav":
						return 0.95, nil
					case "2.wav":
						if strings.Contains(variant.response, "请稍候") && variant.failText == "" && chat.calls > 0 {
							return 0.95, nil
						}
						return 4.5, nil
					case "5.wav":
						if chat.calls > 0 {
							return 0.95, nil
						}
						return 4.5, nil
					default:
						return 2.4, nil
					}
				},
				ReportProgress: func(completed, total int) { progress = append(progress, [2]int{completed, total}) },
			}).Run(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(chat.query, sources[1]) {
				t.Fatalf("expected source-aware batch prompt containing %q", sources[1])
			}
			if result.Plan[1].SpokenText != variant.wantText || result.Plan[4].SpokenText != "请坐下" {
				t.Fatalf("first and second candidates = %q, %q", result.Plan[1].SpokenText, result.Plan[4].SpokenText)
			}
			if variant.wantErr && result.Report.OverrunCount == 0 {
				t.Fatalf("expected blocked overrun when candidate failed, got report = %+v", result.Report)
			}
			if !variant.wantErr && result.Report.OverrunCount != 0 {
				t.Fatalf("unexpected overrun report = %+v", result.Report)
			}
			if len(progress) == 0 || progress[len(progress)-1] != [2]int{6, 6} {
				t.Fatalf("synthesis progress = %v, want final [6 6]", progress)
			}
		})
	}
}

type concurrentFakeChat struct {
	mu     sync.Mutex
	active int
	max    int
	calls  int
}

func (f *concurrentFakeChat) ChatCompletion(query string) (string, error) {
	return f.ChatCompletionContext(context.Background(), query)
}

func (f *concurrentFakeChat) ChatCompletionContext(ctx context.Context, _ string) (string, error) {
	f.mu.Lock()
	f.active++
	if f.active > f.max {
		f.max = f.active
	}
	f.calls++
	f.mu.Unlock()
	defer func() {
		f.mu.Lock()
		f.active--
		f.mu.Unlock()
	}()
	select {
	case <-time.After(20 * time.Millisecond):
		return `{"target_text":"短句。"}`, nil
	case <-ctx.Done():
		return "", ctx.Err()
	}
}

func TestRunnerMeasuredRewriteUsesBoundedConcurrentLLMRequests(t *testing.T) {
	chat := &concurrentFakeChat{}
	dir := t.TempDir()
	runner := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Chat: chat, Language: "zh_cn", Voice: "voice",
		Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 0.8, nil },
	})
	plan := make([]PlanItem, 6)
	for index := range plan {
		plan[index] = PlanItem{
			Index:          index + 1,
			OriginalStart:  float64(index),
			OriginalEnd:    float64(index + 1),
			OriginalText:   "原始目标字幕",
			SpokenText:     "这是一条明显超过时间槽的目标字幕。",
			ActualDuration: 2,
		}
	}
	got, err := runner.rewriteOverlongSegments(context.Background(), plan, NewStatisticalEstimator(), NewLLMOptimizer(chat, "zh_cn"), dir)
	if err != nil {
		t.Fatalf("rewriteOverlongSegments() error = %v", err)
	}
	if chat.calls != len(plan) || chat.max < 2 || chat.max > defaultRewriteConcurrency {
		t.Fatalf("chat calls = %d, max concurrency = %d, want %d calls and 2..%d concurrent requests", chat.calls, chat.max, len(plan), defaultRewriteConcurrency)
	}
	for index, item := range got {
		if item.SpokenText != "短句。" || item.RewriteAttempts != 1 || item.ActualDuration != 0.8 {
			t.Fatalf("plan[%d] = %+v, want one measured rewrite and regenerated TTS", index, item)
		}
	}
}

func TestRunnerReportsRepairingVoicePhaseAfterInitialTTS(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n一\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	phases := make([]string, 0, 4)
	repairProgress := make([][2]int, 0, 2)
	measurements := 0
	_, err := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Chat: &fakeChat{response: `{"items":[{"unit_id":"C1_0","target_text":"二"}]}`}, Language: "zh_cn", Voice: "voice",
		Workdir: dir, InputSRT: input, AudioOnly: true, OutputAudio: filepath.Join(dir, "output.wav"),
		Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		ReportPhase: func(phase string) { phases = append(phases, phase) },
		ReportRepairProgress: func(completed, total int) {
			repairProgress = append(repairProgress, [2]int{completed, total})
		},
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				measurements++
				if measurements == 1 {
					return 1.8, nil
				}
			}
			return 0.95, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if !slices.Contains(phases, "repairing_voice") {
		t.Fatalf("phases = %v, want repairing_voice after initial TTS", phases)
	}
	if !slices.Equal(repairProgress, [][2]int{{0, 1}, {1, 1}}) {
		t.Fatalf("repair progress = %v, want [[0 1] [1 1]]", repairProgress)
	}
}

func TestRunnerReportsRepairProgressOnlyAfterMeasuredAcceptance(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := WriteSRTFile(input, []Cue{
		{Index: 1, Start: 0, End: 1, Text: "可轻微提速。"},
		{Index: 24, Start: 3, End: 4, Text: "原始字幕。"},
		{Index: 25, Start: 6, End: 7, Text: "另一条字幕。"},
	}); err != nil {
		t.Fatal(err)
	}
	chat := &fakeChat{responses: []string{
		`{"items":[{"unit_id":"C24_0","target_text":"较短候选"},{"unit_id":"C25_0","target_text":"另一句"}]}`,
		`{"items":[{"unit_id":"C24_0","target_text":"更短候选"}]}`,
	}}
	var progress [][3]int
	var measured []string
	result, err := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Chat: chat, Language: "zh_cn", Voice: "voice",
		Workdir: dir, InputSRT: input, AudioOnly: true, FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			measured = append(measured, filepath.Base(path))
			durations := []float64{1.05, 1.65, 1.55, 1.45, 0.95, 1.05}
			if len(measured) > len(durations) {
				return 0, errors.New("unexpected extra measurement")
			}
			return durations[len(measured)-1], nil
		},
		ReportRepairProgress: func(completed, total int) {
			progress = append(progress, [3]int{completed, total, len(measured)})
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(measured, []string{"1.wav", "24.wav", "25.wav", "24.wav", "25.wav", "24.wav"}) || chat.calls != 2 ||
		result.Plan[1].RewriteAttempts != 2 || result.Plan[2].RewriteAttempts != 1 {
		t.Fatalf("measurements = %v, chat calls = %d, plan = %+v; want two rounds for cue 24 and one for cue 25", measured, chat.calls, result.Plan)
	}
	if want := [][3]int{{0, 2, 3}, {1, 2, 6}, {2, 2, 6}}; !slices.Equal(progress, want) {
		t.Fatalf("repair progress (completed, total, measurements) = %v, want %v", progress, want)
	}
}

func TestRunnerReportsRemainingFallbacksOnlyWhenRepairEnds(t *testing.T) {
	t.Setenv("OPENCREATOR_DUBBING_FIRST_PASS", "1")
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := WriteSRTFile(input, []Cue{
		{Index: 24, Start: 0, End: 1, Text: "独立字幕。"},
		{Index: 25, Start: 3, End: 4, Text: "另一条独立字幕。"},
	}); err != nil {
		t.Fatal(err)
	}
	chat := &fakeChat{err: errors.New("rewrite unavailable")}
	var progress [][3]int
	result, err := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Chat: chat, Language: "zh_cn", Voice: "voice",
		Workdir: dir, InputSRT: input, AudioOnly: true, FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 1.5, nil },
		ReportRepairProgress: func(completed, total int) {
			progress = append(progress, [3]int{completed, total, chat.calls})
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Plan) != 2 || result.Plan[0].SpeedFactor != 1.0 || result.Plan[1].SpeedFactor != 1.0 ||
		result.Plan[0].IssueState != IssueStateOverrun || result.Plan[1].IssueState != IssueStateOverrun || result.Report.OverrunCount != 2 {
		t.Fatalf("plan = %+v report = %+v, want two blocked overruns at 1.0x without silent speedup", result.Plan, result.Report)
	}
	if len(progress) != 2 || progress[0][0] != 0 || progress[1][0] != 2 || progress[1][1] != 2 || progress[1][2] == 0 {
		t.Fatalf("repair progress = %v, want repair completion callback after retries", progress)
	}
}

func TestRunnerRewritesMeasuredOverflowUsingSourceContextKeepsSourceOriginal(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "target.srt")
	source := filepath.Join(dir, "source.srt")
	if err := os.WriteFile(target, []byte("1\n00:00:00,000 --> 00:00:01,000\n目标原文\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("1\n00:00:00,000 --> 00:00:01,000\nsource original\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: `{"items":[{"unit_id":"C1_0","target_text":"压缩"}]}`}
	measurements := 0
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", SourceSRT: source, Voice: "voice", Workdir: dir,
		InputSRT: target, AudioOnly: true, OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(),
		FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				measurements++
				if measurements == 1 {
					return 1.8, nil
				}
			}
			return 0.95, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(tts.texts) != 2 || tts.texts[0] != "目标原文" || tts.texts[1] != "压缩" {
		t.Fatalf("TTS texts = %+v, want paired rewrite retry", tts.texts)
	}
	if len(result.Plan) != 1 || result.Plan[0].SourceText != "source original" || result.Plan[0].SpokenText != "压缩" {
		t.Fatalf("plan = %+v, want original source and rewritten target", result.Plan)
	}
	data, err := os.ReadFile(source)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "1\n00:00:00,000 --> 00:00:01,000\nsource original\n\n" {
		t.Fatalf("source SRT was modified: %q", data)
	}
	if !strings.Contains(chat.query, "source original") || !strings.Contains(chat.query, "目标原文") || !strings.Contains(chat.query, "zh_cn") {
		t.Fatalf("source-aware prompt omitted source, target, or target language: %q", chat.query)
	}
}

func TestRunnerKeepsOriginalTranslationAndNeighborsAcrossRewriteAttempts(t *testing.T) {
	chat := &fakeChat{responses: []string{`{"target_text":"较短候选"}`, `{"target_text":"短候选"}`}}
	runner := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Language: "zh_cn", Voice: "voice", Config: DefaultConfig(),
		Duration: func(string) (float64, error) {
			if chat.calls == 1 {
				return 1.4, nil
			}
			return 0.8, nil
		},
	})
	plan := []PlanItem{
		{Index: 1, OriginalStart: 0, OriginalEnd: 1, OriginalText: "前一条原译文", SourceText: "previous source", SpokenText: "前一条原译文", ActualDuration: 0.8},
		{Index: 2, OriginalStart: 1, OriginalEnd: 2, OriginalText: "最初目标语言文案", SourceText: "current source", SpokenText: "最初目标语言文案", ActualDuration: 1.8},
		{Index: 3, OriginalStart: 2, OriginalEnd: 3, OriginalText: "后一条原译文", SourceText: "next source", SpokenText: "后一条原译文", ActualDuration: 0.8},
	}
	got, err := runner.rewriteOverlongSegments(context.Background(), plan, nil, NewLLMOptimizer(chat, "zh_cn"), t.TempDir())
	if err != nil || chat.calls != 2 || got[1].SpokenText != "短候选" || got[1].RewriteAttempts != 2 {
		t.Fatalf("rewrite result = %+v, calls = %d, error = %v", got, chat.calls, err)
	}
	for _, text := range []string{"最初目标语言文案", "previous source", "前一条原译文", "next source", "后一条原译文"} {
		if !strings.Contains(chat.query, text) {
			t.Fatalf("second rewrite lost %q: %s", text, chat.query)
		}
	}
}

func TestRunnerKeepsAlreadyFittingCompleteSentencesSeparate(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "target.srt")
	source := filepath.Join(dir, "source.srt")
	if err := os.WriteFile(target, []byte("23\n00:00:49,928 --> 00:00:51,654\n这叫帕金森定律。\n\n24\n00:00:51,654 --> 00:00:54,130\n工作会把你给它的时间填满。\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("23\n00:00:49,928 --> 00:00:51,654\nThis is called Parkinson's Law.\n\n24\n00:00:51,654 --> 00:00:54,130\nWork expands to fill the time you give it.\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	chat := &fakeChat{response: `{"merge":true}`}
	result, err := NewRunner(Dependencies{
		TTS: &fakeTTS{writeOnReturn: true}, Chat: chat, Language: "zh_cn", SourceSRT: source,
		Voice: "voice", Workdir: dir, InputSRT: target, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"23.wav") {
				return 1.62, nil
			}
			return 2.30, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(result.Plan) != 2 || result.Report.SemanticMergeCount != 0 || chat.calls != 0 {
		t.Fatalf("plan = %+v, report = %+v, chat calls = %d; want separate fitted sentences", result.Plan, result.Report, chat.calls)
	}
	if result.Plan[0].DurationRatio >= 1 || result.Plan[1].DurationRatio >= 1 {
		t.Fatalf("ratios = %.3f, %.3f, want both to fit", result.Plan[0].DurationRatio, result.Plan[1].DurationRatio)
	}
}

func TestRunnerMergesOnlyMeasuredStubbornContinuation(t *testing.T) {
	dir := t.TempDir()
	target := filepath.Join(dir, "target.srt")
	source := filepath.Join(dir, "source.srt")
	if err := os.WriteFile(target, []byte("1\n00:00:00,000 --> 00:00:01,000\n因为我们已经准备好了\n\n2\n00:00:01,000 --> 00:00:02,000\n所以现在可以开始。\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("1\n00:00:00,000 --> 00:00:01,000\nBecause we are ready\n\n2\n00:00:01,000 --> 00:00:02,000\nwe can begin.\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	chat := &fakeChat{responses: []string{
		`{"items":[{"unit_id":"C1_0","target_text":"因为已准备好"},{"unit_id":"C2_0","target_text":"所以现在开始。"}]}`,
		"invalid",
		"invalid",
		`{"merge":true}`,
	}}
	tts := &fakeTTS{writeOnReturn: true}
	oneCalls := 0
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", SourceSRT: source,
		Voice: "voice", Workdir: dir, InputSRT: target, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.Contains(path, string(filepath.Separator)+"merge_candidates"+string(filepath.Separator)) {
				return 1.85, nil
			}
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				oneCalls++
				if oneCalls == 1 {
					return 1.40, nil
				}
				return 1.38, nil
			}
			return 0.92, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(result.Plan) != 1 || result.Report.SemanticMergeCount != 1 {
		t.Fatalf("plan = %+v, report = %+v; want late merge", result.Plan, result.Report)
	}
	item := result.Plan[0]
	if item.SpokenText != "因为已准备好 所以现在可以开始。" || item.SourceText != "Because we are ready we can begin." ||
		item.DurationRatio > 1 || len(item.CueIndexes) != 2 {
		t.Fatalf("merged item = %+v", item)
	}
	data, err := os.ReadFile(source)
	if err != nil || !strings.Contains(string(data), "Because we are ready\n") {
		t.Fatalf("source SRT changed: %q, %v", data, err)
	}
}

func TestRunnerKeepsSourceMeaningWhenSourceAwareRewriteFails(t *testing.T) {
	t.Setenv("OPENCREATOR_DUBBING_FIRST_PASS", "1")
	dir := t.TempDir()
	target := filepath.Join(dir, "target.srt")
	source := filepath.Join(dir, "source.srt")
	if err := os.WriteFile(target, []byte("1\n00:00:00,000 --> 00:00:01,000\n只重读的学生记住40%。\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(source, []byte("1\n00:00:00,000 --> 00:00:01,000\nStudents who just reread it, 40%.\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{responses: []string{"invalid JSON", `{"items":[{"unit_id":"C1_0","target_text":"只重读的学生。"}]}`, "invalid JSON"}}
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", SourceSRT: source, Voice: "voice", Workdir: dir,
		InputSRT: target, AudioOnly: true, OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(),
		FFmpeg:   fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 1.8, nil },
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(tts.texts) != 1 || tts.texts[0] != "只重读的学生记住40%。" || result.Plan[0].SpokenText != tts.texts[0] {
		t.Fatalf("TTS texts = %q, plan = %+v; guardrail failure must keep original target text", tts.texts, result.Plan[0])
	}
	if result.Plan[0].IssueState != IssueStateOverrun || result.Plan[0].SpeedFactor != 1.0 || result.Report.OverrunCount != 1 {
		t.Fatalf("plan = %+v, report = %+v; want blocked overrun at 1.0x", result.Plan[0], result.Report)
	}
}

func TestRunnerFitsMeasuredOverflowWithinTenPercentWithoutLLM(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	// 50ms gap after cue 1 (< 120ms min safe gap) prevents silence borrowing, so 1.05s requires 1.05x speed.
	if err := WriteSRTFile(input, []Cue{
		{Index: 1, Start: 0, End: 1.00, Text: "一"},
		{Index: 2, Start: 1.05, End: 2.05, Text: "二"},
	}); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: "不应被调用"}
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				return 1.05, nil
			}
			return 0.95, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if chat.calls != 0 || len(result.Plan) != 2 || result.Plan[0].RewriteAttempts != 0 {
		t.Fatalf("chat calls = %d, plan = %+v, want no rewrite", chat.calls, result.Plan)
	}
	if result.Plan[0].SpeedFactor <= 1 || result.Plan[0].SpeedFactor > 1.10 {
		t.Fatalf("speed = %.4f, want accepted speed within [1.0, 1.10]", result.Plan[0].SpeedFactor)
	}
}

func TestRunnerDoesNotRewriteSmallMeasuredOverrun(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n一\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: "不应被调用"}
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 1.05, nil },
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if chat.calls != 0 || !slices.Equal(tts.texts, []string{"一"}) {
		t.Fatalf("chat calls = %d, TTS texts = %v; want no rewrite when safe borrow absorbs 50ms", chat.calls, tts.texts)
	}
	if result.Plan[0].RewriteAttempts != 0 || result.Plan[0].SpeedFactor != 1.0 || result.Plan[0].NewEnd != 1.05 {
		t.Fatalf("plan = %+v; want 1.0x playback using safe 50ms borrow", result.Plan[0])
	}
}

func TestRunnerAllowsTwoRoundsAndBlocksIrreducibleOverrunDirectMode(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n一\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: `{"items":[{"unit_id":"C1_0","target_text":"二"}]}`}
	measurements := 0
	_, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				measurements++
				if measurements == 1 {
					return 1.50, nil
				}
			}
			return 1.45, nil
		},
	}).Run(context.Background())
	if err == nil || !strings.Contains(err.Error(), "dubbing blocked") {
		t.Fatalf("Run() error = %v, want direct overrun blocking above 1.10x", err)
	}
}

func TestRunnerRetriesMeasuredRewriteUntilWithinTenPercent(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n原始字幕\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{responses: []string{
		`{"items":[{"unit_id":"C1_0","target_text":"较短候选"}]}`,
		`{"items":[{"unit_id":"C1_0","target_text":"更短候选"}]}`,
	}}
	measurements := 0
	result, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(path string) (float64, error) {
			if strings.HasSuffix(path, string(filepath.Separator)+"1.wav") {
				measurements++
				switch measurements {
				case 1:
					return 1.60, nil
				case 2:
					return 1.40, nil
				default:
					return 1.05, nil
				}
			}
			return 0.95, nil
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if chat.calls != 2 || !slices.Equal(tts.texts, []string{"原始字幕", "较短候选", "更短候选"}) {
		t.Fatalf("chat calls = %d, TTS texts = %v; want two measured rewrites", chat.calls, tts.texts)
	}
	if result.Plan[0].RewriteAttempts != 2 || result.Plan[0].SpeedFactor > 1.10 || result.Plan[0].SpokenText != "更短候选" {
		t.Fatalf("plan = %+v; want final measured ratio <= 1.10 after two rewrites", result.Plan[0])
	}
}

func TestRunnerBlocksIrreducibleOverrunInDirectModeWithoutTruncation(t *testing.T) {
	dir := t.TempDir()
	input := filepath.Join(dir, "target.srt")
	if err := os.WriteFile(input, []byte("1\n00:00:00,000 --> 00:00:01,000\n一\n\n"), 0644); err != nil {
		t.Fatal(err)
	}
	tts := &fakeTTS{writeOnReturn: true}
	chat := &fakeChat{response: `{"items":[{"unit_id":"C1_0","target_text":"二"}]}`}
	_, err := NewRunner(Dependencies{
		TTS: tts, Chat: chat, Language: "zh_cn", Voice: "voice", Workdir: dir, InputSRT: input, AudioOnly: true,
		OutputAudio: filepath.Join(dir, "output.wav"), Config: DefaultConfig(), FFmpeg: fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) { return 1.8, nil },
	}).Run(context.Background())
	if err == nil || !strings.Contains(err.Error(), "dubbing blocked") {
		t.Fatalf("Run() error = %v, want overrun blocking error", err)
	}
	if _, statErr := os.Stat(filepath.Join(dir, "output.wav")); statErr == nil {
		t.Fatalf("output.wav should not be assembled when overrun blocks release")
	}
}
