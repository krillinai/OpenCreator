package dubbing

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type fakeTTS struct {
	failures      int
	failText      string
	calls         int
	texts         []string
	writeOnReturn bool
}

func (f *fakeTTS) Text2Speech(text, voice, outputFile string) error {
	f.calls++
	f.texts = append(f.texts, text)
	if f.calls <= f.failures || (f.failText != "" && text == f.failText) {
		return errors.New("tts failed")
	}
	if !f.writeOnReturn {
		return nil
	}
	return os.WriteFile(outputFile, []byte("wav"), 0644)
}

func TestGenerateRawSegmentsRetriesAndWritesFiles(t *testing.T) {
	dir := t.TempDir()
	tts := &fakeTTS{failures: 1, writeOnReturn: true}
	plan := []PlanItem{{Index: 1, SpokenText: "你好"}}
	got, err := GenerateRawSegments(context.Background(), tts, plan, "voice", dir, nil, func(string) (float64, error) {
		return 1.2, nil
	})
	if err != nil {
		t.Fatalf("GenerateRawSegments() error = %v", err)
	}
	if tts.calls != 2 {
		t.Fatalf("calls = %d, want 2", tts.calls)
	}
	if got[0].ActualDuration != 1.2 {
		t.Fatalf("ActualDuration = %v", got[0].ActualDuration)
	}
	if _, err := os.Stat(filepath.Join(dir, "raw", "1.wav")); err != nil {
		t.Fatalf("raw file missing: %v", err)
	}
}

func TestRetryTTSRejectsNonPositiveAttempts(t *testing.T) {
	err := retryTTS(context.Background(), &fakeTTS{}, "hello", "voice", filepath.Join(t.TempDir(), "out.wav"), 0)
	if err == nil || !strings.Contains(err.Error(), "attempts must be > 0") {
		t.Fatalf("retryTTS() error = %v, want attempts validation", err)
	}
}

func TestRetryTTSDoesNotTreatStaleOutputAsSuccess(t *testing.T) {
	output := filepath.Join(t.TempDir(), "out.wav")
	if err := os.WriteFile(output, []byte("stale"), 0644); err != nil {
		t.Fatalf("write stale output: %v", err)
	}

	tts := &fakeTTS{writeOnReturn: false}
	err := retryTTS(context.Background(), tts, "hello", "voice", output, 1)
	if err == nil {
		t.Fatal("retryTTS() error = nil, want missing output error")
	}
	if _, statErr := os.Stat(output); !errors.Is(statErr, os.ErrNotExist) {
		t.Fatalf("stale output stat error = %v, want removed output", statErr)
	}
}

func TestGenerateRawSegmentsWrapsDurationProbeError(t *testing.T) {
	dir := t.TempDir()
	tts := &fakeTTS{writeOnReturn: true}
	plan := []PlanItem{{Index: 1, SpokenText: "你好"}}

	_, err := GenerateRawSegments(context.Background(), tts, plan, "voice", dir, nil, func(string) (float64, error) {
		return 0, errors.New("probe failed")
	})
	if err == nil {
		t.Fatal("GenerateRawSegments() error = nil, want duration error")
	}
	output := filepath.Join(dir, "raw", "1.wav")
	if !strings.Contains(err.Error(), "measure segment 1 duration failed") || !strings.Contains(err.Error(), output) {
		t.Fatalf("GenerateRawSegments() error = %q, want segment index and output path", err)
	}
}

func TestGenerateRawChunkSegmentsCallsTTSOncePerChunk(t *testing.T) {
	dir := t.TempDir()
	tts := &fakeTTS{writeOnReturn: true}
	plan := []PlanItem{
		{Index: 1, SpokenText: "我认为学习速记是一项技能"},
		{Index: 2, SpokenText: "它能够改变你的人生。"},
		{Index: 3, SpokenText: "学习是免费的。"},
	}
	chunks := []Chunk{
		{ID: 1, Items: []int{0, 1}, Start: 0, End: 5},
		{ID: 2, Items: []int{2}, Start: 6, End: 8},
	}

	var progress [][2]int
	gotPlan, gotChunks, err := GenerateRawChunkSegments(
		context.Background(),
		tts,
		plan,
		chunks,
		"voice",
		dir,
		nil,
		func(path string) (float64, error) {
			if strings.Contains(path, "chunk_1.wav") {
				return 3.2, nil
			}
			return 1.1, nil
		},
		func(completed, total int) {
			progress = append(progress, [2]int{completed, total})
		},
	)
	if err != nil {
		t.Fatalf("GenerateRawChunkSegments() error = %v", err)
	}
	if tts.calls != 2 {
		t.Fatalf("TTS calls = %d, want one call per chunk", tts.calls)
	}
	if got := tts.texts[0]; got != "我认为学习速记是一项技能 它能够改变你的人生。" {
		t.Fatalf("first TTS text = %q", got)
	}
	if gotChunks[0].ActualDuration != 3.2 || gotChunks[1].ActualDuration != 1.1 {
		t.Fatalf("chunk durations = %+v", gotChunks)
	}
	if gotPlan[0].ActualDuration != 0 || gotPlan[1].ActualDuration != 0 {
		t.Fatalf("item actual durations should remain chunk-derived later: %+v", gotPlan)
	}
	if len(progress) != 3 || progress[0] != [2]int{0, 2} || progress[1] != [2]int{1, 2} || progress[2] != [2]int{2, 2} {
		t.Fatalf("progress = %+v, want [[0 2] [1 2] [2 2]]", progress)
	}
	if _, err := os.Stat(filepath.Join(dir, "raw", "chunk_1.wav")); err != nil {
		t.Fatalf("chunk raw file missing: %v", err)
	}
}

func TestRetryTTSBackoffJitterBoundsAndSchedule(t *testing.T) {
	// Verify jitter bounds over many samples:
	// retry 1 (index 0): 400ms ±20% -> [320ms, 480ms]
	// retry 2 (index 1): 1200ms ±20% -> [960ms, 1440ms]
	checkBounds := func(retryIndex int, minWant, maxWant time.Duration) {
		t.Helper()
		var minSeen, maxSeen time.Duration
		for i := 0; i < 200; i++ {
			d := defaultTTSRetryBackoff(retryIndex)
			if d < minWant || d > maxWant {
				t.Fatalf("defaultTTSRetryBackoff(%d) = %v, want within [%v, %v]", retryIndex, d, minWant, maxWant)
			}
			if i == 0 || d < minSeen {
				minSeen = d
			}
			if i == 0 || d > maxSeen {
				maxSeen = d
			}
		}
		if minSeen == maxSeen {
			t.Fatalf("defaultTTSRetryBackoff(%d) returned constant %v across 200 samples; expected random jitter", retryIndex, minSeen)
		}
	}
	checkBounds(0, 320*time.Millisecond, 480*time.Millisecond)
	checkBounds(1, 960*time.Millisecond, 1440*time.Millisecond)

	// Verify retryTTS invokes backoff/sleep only between retryable attempts (fast & deterministic).
	prevSleep := ttsRetrySleep
	t.Cleanup(func() { ttsRetrySleep = prevSleep })
	var recorded []time.Duration
	ttsRetrySleep = func(_ context.Context, d time.Duration) error {
		recorded = append(recorded, d)
		return nil
	}

	output := filepath.Join(t.TempDir(), "retry.wav")
	tts := &fakeTTS{failures: 3, writeOnReturn: true}
	err := retryTTS(context.Background(), tts, "hello", "voice", output, 3)
	if err == nil {
		t.Fatal("retryTTS() error = nil, want error after 3 failed attempts")
	}
	if tts.calls != 3 {
		t.Fatalf("calls = %d, want 3", tts.calls)
	}
	if len(recorded) != 2 {
		t.Fatalf("sleep count = %d (%v), want 2 (no sleep after final attempt)", len(recorded), recorded)
	}
	if recorded[0] < 320*time.Millisecond || recorded[0] > 480*time.Millisecond {
		t.Fatalf("retry 1 sleep = %v, want within [320ms, 480ms]", recorded[0])
	}
	if recorded[1] < 960*time.Millisecond || recorded[1] > 1440*time.Millisecond {
		t.Fatalf("retry 2 sleep = %v, want within [960ms, 1440ms]", recorded[1])
	}
}

func TestRetryTTSReturnsImmediatelyOnContextCancelDuringBackoff(t *testing.T) {
	prevBackoff := ttsRetryBackoff
	prevSleep := ttsRetrySleep
	t.Cleanup(func() {
		ttsRetryBackoff = prevBackoff
		ttsRetrySleep = prevSleep
	})
	ttsRetryBackoff = func(int) time.Duration { return 5 * time.Second }
	ttsRetrySleep = sleepWithContext

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		time.Sleep(15 * time.Millisecond)
		cancel()
	}()

	output := filepath.Join(t.TempDir(), "cancel.wav")
	tts := &fakeTTS{failures: 3, writeOnReturn: true}
	start := time.Now()
	err := retryTTS(ctx, tts, "hello", "voice", output, 3)
	elapsed := time.Since(start)

	if !errors.Is(err, context.Canceled) {
		t.Fatalf("retryTTS() error = %v, want context.Canceled", err)
	}
	if tts.calls != 1 {
		t.Fatalf("calls = %d, want 1 (should abort during first backoff)", tts.calls)
	}
	if elapsed >= 500*time.Millisecond {
		t.Fatalf("retryTTS() took %v to cancel during 5s backoff, want immediate return", elapsed)
	}
}
