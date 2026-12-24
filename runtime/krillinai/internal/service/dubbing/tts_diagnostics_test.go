package dubbing

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"krillin-ai/internal/types"
	openaitts "krillin-ai/pkg/openai"
)

type scriptedConcurrentTTS struct {
	calls atomic.Int32
	fn    func(ctx context.Context, text, output string, call int32) error
}

func (s *scriptedConcurrentTTS) SupportsConcurrentRequests() bool { return true }

func (s *scriptedConcurrentTTS) Text2Speech(text, _, output string) error {
	return s.Synthesize(context.Background(), types.TTSSpeechOptions{Text: text, OutputFile: output})
}

func (s *scriptedConcurrentTTS) Synthesize(ctx context.Context, options types.TTSSpeechOptions) error {
	call := s.calls.Add(1)
	return s.fn(ctx, options.Text, options.OutputFile, call)
}

func TestGenerateRawSegmentsShortCircuitsOn402(t *testing.T) {
	dir := t.TempDir()
	plan := make([]PlanItem, 15)
	for i := range plan {
		plan[i] = PlanItem{
			Index:         i + 1,
			CueIndexes:    []int{i + 1},
			OriginalStart: float64(i),
			OriginalEnd:   float64(i + 1),
			SpokenText:    "hello world",
		}
	}
	wantErr := &openaitts.SpeechHTTPError{
		StatusCode:   402,
		UpstreamCode: "credits_insufficient",
		Message:      "HTTP 402 credits_insufficient",
	}
	tts := &scriptedConcurrentTTS{
		fn: func(ctx context.Context, _, _ string, call int32) error {
			if call == 1 {
				return wantErr
			}
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(10 * time.Millisecond):
				return wantErr
			}
		},
	}

	_, err := GenerateRawSegments(context.Background(), tts, plan, "marin", dir, nil, func(string) (float64, error) { return 0.5, nil })
	if !errors.Is(err, wantErr) {
		t.Fatalf("err = %v, want HTTP 402 error (not context.Canceled)", err)
	}
	if calls := tts.calls.Load(); calls > 3 {
		t.Fatalf("expected <= 3 TTS calls on 402 short-circuit, got %d", calls)
	}
}

func TestRetryTTSDoesNotRetryNonRetryableSpeechError(t *testing.T) {
	var calls atomic.Int32
	fatal := &types.SpeechError{
		Provider:     "aliyun",
		HTTPStatus:   401,
		UpstreamCode: "aliyun_tts_http_401",
		Message:      "unauthorized",
		Retryable:    false,
	}
	tts := &scriptedConcurrentTTS{
		fn: func(context.Context, string, string, int32) error {
			calls.Add(1)
			return fatal
		},
	}
	err := retryTTS(context.Background(), tts, "hi", "Cherry", filepath.Join(t.TempDir(), "seg.wav"), 3)
	if !errors.Is(err, fatal) {
		t.Fatalf("err = %v, want fatal error", err)
	}
	if calls.Load() != 1 {
		t.Fatalf("calls = %d, want 1", calls.Load())
	}
}

type billing402Chat struct {
	calls atomic.Int32
}

func (c *billing402Chat) ChatCompletion(string) (string, error) {
	c.calls.Add(1)
	return "", &openaitts.ChatCompletionError{
		Code:         "credits_insufficient",
		HTTPStatus:   402,
		UpstreamCode: "credits_insufficient",
		Message:      "Insufficient credits",
	}
}

func TestAdaptationAndRewriteShortCircuitOn402(t *testing.T) {
	dir := t.TempDir()
	chat := &billing402Chat{}
	optimizer := NewLLMOptimizer(chat, "zh_cn", 40)
	runner := NewRunner(Dependencies{
		TTS: &scriptedConcurrentTTS{fn: func(_ context.Context, _, output string, _ int32) error {
			return os.WriteFile(output, []byte("wav"), 0644)
		}},
		Chat:     chat,
		Language: "zh_cn",
		Voice:    "marin",
		Workdir:  dir,
		Config:   DefaultConfig(),
		Duration: func(string) (float64, error) { return 2.5, nil },
		FFmpeg:   func([]string) error { return nil },
	})
	plan := []PlanItem{
		{Index: 1, UnitID: "C1_0", CueIndexes: []int{1}, OriginalStart: 0, OriginalEnd: 1.0, SourceText: "Hello there.", OriginalText: "你好啊。", SpokenText: "你好啊。", ActualDuration: 2.5},
	}
	if _, err := runner.AdaptOutOfBandBatched(context.Background(), plan, optimizer, dir); !openaitts.IsFatalBillingError(err) {
		t.Fatalf("AdaptOutOfBandBatched err = %v, want fatal 402", err)
	}
	if chat.calls.Load() != 1 {
		t.Fatalf("AdaptOutOfBandBatched made %d calls, want 1", chat.calls.Load())
	}

	chat.calls.Store(0)
	if _, err := runner.rewriteOverlongSegments(context.Background(), plan, nil, optimizer, dir); !openaitts.IsFatalBillingError(err) {
		t.Fatalf("rewriteOverlongSegments err = %v, want fatal 402", err)
	}
	if chat.calls.Load() != 1 {
		t.Fatalf("rewriteOverlongSegments made %d calls, want 1", chat.calls.Load())
	}
}

func TestBlockedOverrunErrorDiagnostics(t *testing.T) {
	err := &BlockedOverrunError{
		OverrunCount:  2,
		HardSpeedMax:  1.10,
		FailedIndexes: []int{3, 7},
		Message:       "dubbing blocked due to 2 segment(s) exceeding 1.10x hard speed ceiling: cue 3",
	}
	var diag types.TTSDiagnosticError
	if !errors.As(err, &diag) {
		t.Fatal("BlockedOverrunError does not implement TTSDiagnosticError")
	}
	if diag.TTSProvider() != "dubbing" || diag.TTSUpstreamCode() != "tts_timing_overrun" || diag.TTSRetryable() {
		t.Fatalf("unexpected diagnostics: provider=%q upstream=%q retryable=%v",
			diag.TTSProvider(), diag.TTSUpstreamCode(), diag.TTSRetryable())
	}
	if !strings.Contains(err.Error(), "dubbing blocked") {
		t.Fatalf("error message = %q, want substring 'dubbing blocked'", err.Error())
	}
}
