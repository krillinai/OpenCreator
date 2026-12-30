package dubbing

import (
	"context"
	"errors"
	"fmt"
	"krillin-ai/internal/types"
	openaitts "krillin-ai/pkg/openai"
	"math"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const defaultTTSConcurrency = 3

var (
	ttsRetryBackoff = defaultTTSRetryBackoff
	ttsRetrySleep   = sleepWithContext
)

func defaultTTSRetryBackoff(retryIndex int) time.Duration {
	base := 400 * time.Millisecond
	for i := 0; i < retryIndex; i++ {
		base *= 3
	}
	// Apply ±20% random jitter (multiplier in [0.8, 1.2]).
	jitter := 0.8 + rand.Float64()*0.4
	return time.Duration(math.Round(float64(base) * jitter))
}

func sleepWithContext(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}

type concurrentTTS interface {
	SupportsConcurrentRequests() bool
}

type contextSynthesizer interface {
	Synthesize(context.Context, types.TTSSpeechOptions) error
}

func isRetryableTTSError(err error) bool {
	if err == nil ||
		errors.Is(err, context.Canceled) ||
		errors.Is(err, context.DeadlineExceeded) ||
		openaitts.IsFatalBillingError(err) {
		return false
	}
	var diag types.TTSDiagnosticError
	if errors.As(err, &diag) {
		return diag.TTSRetryable()
	}
	return true
}

func preferredJobError(current, incoming error) error {
	if incoming == nil {
		return current
	}
	if current == nil {
		return incoming
	}
	if openaitts.IsFatalBillingError(incoming) && !openaitts.IsFatalBillingError(current) {
		return incoming
	}
	if errors.Is(current, context.Canceled) && !errors.Is(incoming, context.Canceled) {
		return incoming
	}
	return current
}

func GenerateRawSegments(ctx context.Context, tts types.Ttser, plan []PlanItem, voice, dir string, run CommandRunner, duration DurationProbe) ([]PlanItem, error) {
	return GenerateRawSegmentsWithProgress(ctx, tts, plan, voice, dir, run, duration, nil)
}

// GenerateRawSegmentsWithProgress creates one natural-speed audio file per cue
// and measures each waveform immediately after synthesis.
func GenerateRawSegmentsWithProgress(ctx context.Context, tts types.Ttser, plan []PlanItem, voice, dir string, run CommandRunner, duration DurationProbe, reportProgress func(completed, total int)) ([]PlanItem, error) {
	return generateRawSegmentsWithProgress(ctx, tts, plan, voice, dir, run, duration, reportProgress, "")
}

func generateRawSegmentsWithProgress(ctx context.Context, tts types.Ttser, plan []PlanItem, voice, dir string, run CommandRunner, duration DurationProbe, reportProgress func(completed, total int), cache segmentCache) ([]PlanItem, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if run == nil {
		run = defaultFFmpegRunner
	}
	if duration == nil {
		return nil, errors.New("duration probe is required")
	}

	rawDir := filepath.Join(dir, "raw")
	if err := os.MkdirAll(rawDir, 0755); err != nil {
		return nil, err
	}
	if reportProgress != nil {
		reportProgress(0, len(plan))
	}
	completed := 0
	if err := generateRawSegmentIndexes(ctx, tts, plan, allPlanIndexes(len(plan)), voice, dir, run, duration, cache, func(int) {
		completed++
		if reportProgress != nil {
			reportProgress(completed, len(plan))
		}
	}); err != nil {
		return nil, err
	}
	return plan, nil
}

func generateRawSegmentIndexes(ctx context.Context, tts types.Ttser, plan []PlanItem, indexes []int, voice, dir string, run CommandRunner, duration DurationProbe, cache segmentCache, onCompleted func(int)) error {
	return runSegmentJobs(ctx, tts, len(plan), indexes, func(jobCtx context.Context, index int) error {
		return generateRawSegment(jobCtx, tts, &plan[index], voice, dir, run, duration, cache)
	}, onCompleted)
}

func runSegmentJobs(ctx context.Context, tts types.Ttser, planSize int, indexes []int, generate func(context.Context, int) error, onCompleted func(int)) error {
	if len(indexes) == 0 {
		return nil
	}
	workers := 1
	if capable, ok := tts.(concurrentTTS); ok && capable.SupportsConcurrentRequests() {
		workers = defaultTTSConcurrency
	}
	if workers > len(indexes) {
		workers = len(indexes)
	}
	if workers <= 1 {
		for _, index := range indexes {
			if err := ctx.Err(); err != nil {
				return err
			}
			if index < 0 || index >= planSize {
				return fmt.Errorf("segment index %d out of range", index)
			}
			if err := generate(ctx, index); err != nil {
				return err
			}
			if onCompleted != nil {
				onCompleted(index)
			}
		}
		return nil
	}

	type jobResult struct {
		index int
		err   error
	}
	jobCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	jobs := make(chan int)
	results := make(chan jobResult, len(indexes))
	var wait sync.WaitGroup
	wait.Add(workers)
	for worker := 0; worker < workers; worker++ {
		go func() {
			defer wait.Done()
			for index := range jobs {
				if jobCtx.Err() != nil {
					return
				}
				if index < 0 || index >= planSize {
					err := fmt.Errorf("segment index %d out of range", index)
					cancel()
					results <- jobResult{index: index, err: err}
					return
				}
				err := generate(jobCtx, index)
				if err != nil {
					cancel()
				}
				results <- jobResult{index: index, err: err}
			}
		}()
	}
	go func() {
		defer close(results)
		defer wait.Wait()
		defer close(jobs)
		for _, index := range indexes {
			select {
			case jobs <- index:
			case <-jobCtx.Done():
				return
			}
		}
	}()

	var firstErr error
	for result := range results {
		if result.err != nil {
			firstErr = preferredJobError(firstErr, result.err)
			continue
		}
		if onCompleted != nil {
			onCompleted(result.index)
		}
	}
	if firstErr != nil {
		return firstErr
	}
	return ctx.Err()
}

func allPlanIndexes(length int) []int {
	indexes := make([]int, length)
	for index := range indexes {
		indexes[index] = index
	}
	return indexes
}

func generateRawSegment(ctx context.Context, tts types.Ttser, item *PlanItem, voice, dir string, run CommandRunner, duration DurationProbe, cache segmentCache) error {
	if item == nil {
		return errors.New("plan item is required")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if run == nil {
		run = defaultFFmpegRunner
	}
	if duration == nil {
		return errors.New("duration probe is required")
	}

	rawDir := filepath.Join(dir, "raw")
	if err := os.MkdirAll(rawDir, 0755); err != nil {
		return err
	}
	output := filepath.Join(rawDir, fmt.Sprintf("%d.wav", item.Index))
	var checkpoint string
	if IsSilenceOnlyText(item.SpokenText) {
		if err := WriteTinySilence(output, run); err != nil {
			return fmt.Errorf("write silence segment %d failed: %w", item.Index, err)
		}
	} else {
		checkpoint = cache.path(item, voice)
		if restoreSegment(checkpoint, output) {
			if measured, err := duration(output); err == nil && measured > 0 && !math.IsInf(measured, 0) {
				item.ActualDuration = measured
				return nil
			}
		}
		if tts == nil {
			return errors.New("tts is required for non-silence text")
		}
		if err := retryTTS(ctx, tts, item.SpokenText, voice, output, 3); err != nil {
			return fmt.Errorf("tts segment %d failed: %w", item.Index, err)
		}
	}

	dur, err := duration(output)
	if err != nil {
		return fmt.Errorf("measure segment %d duration failed for %s: %w", item.Index, output, err)
	}
	item.ActualDuration = dur
	if dur > 0 && !math.IsInf(dur, 0) {
		saveSegment(checkpoint, output)
	}
	return nil
}

func GenerateRawChunkSegments(
	ctx context.Context,
	tts types.Ttser,
	plan []PlanItem,
	chunks []Chunk,
	voice,
	dir string,
	run CommandRunner,
	duration DurationProbe,
	reportProgress func(completed, total int),
) ([]PlanItem, []Chunk, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if run == nil {
		run = defaultFFmpegRunner
	}
	if duration == nil {
		return nil, nil, errors.New("duration probe is required")
	}

	rawDir := filepath.Join(dir, "raw")
	if err := os.MkdirAll(rawDir, 0755); err != nil {
		return nil, nil, err
	}

	outPlan := append([]PlanItem(nil), plan...)
	outChunks := append([]Chunk(nil), chunks...)
	if reportProgress != nil {
		reportProgress(0, len(outChunks))
	}
	for i := range outChunks {
		if err := ctx.Err(); err != nil {
			return nil, nil, err
		}
		text, err := chunkSpeechText(outPlan, outChunks[i])
		if err != nil {
			return nil, nil, err
		}

		output := filepath.Join(rawDir, fmt.Sprintf("chunk_%d.wav", outChunks[i].ID))
		if IsSilenceOnlyText(text) {
			if err := WriteTinySilence(output, run); err != nil {
				return nil, nil, err
			}
		} else {
			if tts == nil {
				return nil, nil, errors.New("tts is required for non-silence text")
			}
			if err := retryTTS(ctx, tts, text, voice, output, 3); err != nil {
				return nil, nil, fmt.Errorf("tts chunk %d failed: %w", outChunks[i].ID, err)
			}
		}

		dur, err := duration(output)
		if err != nil {
			return nil, nil, fmt.Errorf("measure chunk %d duration failed for %s: %w", outChunks[i].ID, output, err)
		}
		outChunks[i].ActualDuration = dur
		if reportProgress != nil {
			reportProgress(i+1, len(outChunks))
		}
	}

	return outPlan, outChunks, nil
}

func chunkSpeechText(plan []PlanItem, chunk Chunk) (string, error) {
	parts := make([]string, 0, len(chunk.Items))
	for itemIndex, idx := range chunk.Items {
		if idx < 0 || idx >= len(plan) {
			return "", fmt.Errorf("chunk %d references plan item %d out of range", chunk.ID, itemIndex)
		}
		text := strings.Join(strings.Fields(plan[idx].SpokenText), " ")
		if text != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " "), nil
}

func retryTTS(ctx context.Context, tts types.Ttser, text, voice, output string, attempts int) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if attempts <= 0 {
		return fmt.Errorf("attempts must be > 0: %d", attempts)
	}

	var last error
	for i := 0; i < attempts; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		if err := os.Remove(output); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("remove stale output %s: %w", output, err)
		}
		if synth, ok := tts.(contextSynthesizer); ok {
			last = synth.Synthesize(ctx, types.TTSSpeechOptions{
				Text:       text,
				Voice:      voice,
				OutputFile: output,
			})
		} else {
			last = tts.Text2Speech(text, voice, output)
		}
		if last == nil {
			info, err := os.Stat(output)
			if err == nil && info.Size() > 0 {
				return nil
			}
			if err == nil {
				last = &types.SpeechError{
					Provider:     "dubbing",
					UpstreamCode: "tts_empty_audio",
					Message:      fmt.Sprintf("output audio file is empty: %s", output),
					Retryable:    true,
				}
			} else {
				last = fmt.Errorf("output file missing: %s", output)
			}
		}
		if ctx.Err() != nil || !isRetryableTTSError(last) {
			return last
		}
		if i < attempts-1 {
			if err := ttsRetrySleep(ctx, ttsRetryBackoff(i)); err != nil {
				return err
			}
		}
	}
	return last
}
