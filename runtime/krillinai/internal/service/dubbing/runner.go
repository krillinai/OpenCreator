package dubbing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"krillin-ai/internal/types"
	openaitts "krillin-ai/pkg/openai"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
)

// BlockedOverrunError reports segments that still exceed the hard speed ceiling after adaptation.
type BlockedOverrunError struct {
	OverrunCount  int
	HardSpeedMax  float64
	FailedIndexes []int
	Message       string
}

func (e *BlockedOverrunError) Error() string {
	if e == nil {
		return ""
	}
	return e.Message
}

func (e *BlockedOverrunError) TTSProvider() string     { return "dubbing" }
func (e *BlockedOverrunError) TTSHTTPStatus() int      { return 0 }
func (e *BlockedOverrunError) TTSUpstreamCode() string { return "tts_timing_overrun" }
func (e *BlockedOverrunError) TTSRequestID() string    { return "" }
func (e *BlockedOverrunError) TTSRetryable() bool      { return false }

type Result struct {
	Plan   []PlanItem
	Chunks []Chunk
	Report Report
	DubSRT string
	Audio  string
	Video  string
}

type Runner struct {
	deps      Dependencies
	cache     segmentCache
	workbench *WorkbenchOptions
}

const defaultRewriteConcurrency = 3

type repairProgressTracker struct {
	total   int
	pending map[int]struct{}
	report  func(completed, total int)
}

func newRepairProgressTracker(plan []PlanItem, report func(completed, total int)) *repairProgressTracker {
	pending := make(map[int]struct{}, len(plan))
	for _, item := range plan {
		pending[item.Index] = struct{}{}
	}
	tracker := &repairProgressTracker{total: len(pending), pending: pending, report: report}
	if report != nil {
		report(0, tracker.total)
	}
	return tracker
}

func (t *repairProgressTracker) mark(cueID int) {
	if t == nil || t.report == nil {
		return
	}
	if _, ok := t.pending[cueID]; !ok {
		return
	}
	delete(t.pending, cueID)
	t.report(t.total-len(t.pending), t.total)
}

func (t *repairProgressTracker) finishWithFallback() {
	if t == nil || t.report == nil || len(t.pending) == 0 {
		return
	}
	clear(t.pending)
	t.report(t.total, t.total)
}

func NewRunner(deps Dependencies) *Runner {
	if deps.Config == (Config{}) {
		deps.Config = DefaultConfig()
	} else {
		defaults := DefaultConfig()
		if deps.Config.RewriteMaxAttempts <= 0 {
			deps.Config.RewriteMaxAttempts = defaults.RewriteMaxAttempts
		}
		if deps.Config.Estimator == "" {
			deps.Config.Estimator = defaults.Estimator
		}
		if deps.Config.MaxTimingOverrunRatio <= 0 {
			deps.Config.MaxTimingOverrunRatio = defaults.MaxTimingOverrunRatio
		}
		if deps.Config.MaxSubtitleChars <= 0 {
			deps.Config.MaxSubtitleChars = defaults.MaxSubtitleChars
		}
	}
	if deps.FFmpeg == nil {
		deps.FFmpeg = defaultFFmpegRunner
	}
	if deps.Duration == nil {
		deps.Duration = util.GetSpeechDuration
		if deps.SpeechBounds == nil {
			deps.SpeechBounds = util.GetSpeechBounds
		}
	}
	if deps.OutputAudio == "" && deps.Workdir != "" {
		deps.OutputAudio = filepath.Join(deps.Workdir, types.TtsResultAudioFileName)
	}
	if deps.OutputVideo == "" && deps.Workdir != "" {
		deps.OutputVideo = filepath.Join(deps.Workdir, types.SubtitleTaskVideoWithTtsFileName)
	}
	return &Runner{deps: deps, cache: segmentCache(os.Getenv("OPENCREATOR_KRILLIN_DUBBING_CACHE"))}
}

func (r *Runner) Run(ctx context.Context) (Result, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := r.validate(); err != nil {
		return Result{}, err
	}

	cues, err := ParseSRTFile(r.deps.InputSRT)
	if err != nil {
		return Result{}, err
	}
	if len(cues) == 0 {
		return Result{}, errors.New("input srt has no cues")
	}
	r.workbench, err = ReadWorkbenchOptions(r.deps.Workdir)
	if err != nil {
		return Result{}, err
	}
	if r.workbench != nil {
		if err := setWorkbenchWindows(cues, r.workbench.Duration); err != nil {
			return Result{}, err
		}
		r.deps.Config.MaxTimingOverrunRatio = math.Min(0.10, math.Max(0, r.workbench.SpeedLimit-1))
	}

	dubbingDir := filepath.Join(r.deps.Workdir, DubbingDirName)
	segmentsDir := filepath.Join(dubbingDir, "segments")
	if err := os.MkdirAll(segmentsDir, 0755); err != nil {
		return Result{}, err
	}

	cleanedCues := cleanCuesForSpeech(cues)
	if err := WriteSRTFile(filepath.Join(dubbingDir, DubbingInputFileName), cleanedCues); err != nil {
		return Result{}, err
	}

	r.reportPhase("planning_voice")
	optimizer := NewLLMOptimizer(r.deps.Chat, r.deps.Language, r.deps.Config.MaxSubtitleChars)
	planner := NewPlanner(r.deps.Config, NewStatisticalEstimator())
	alignmentPath := filepath.Join(filepath.Dir(r.deps.InputSRT), DubbingAlignmentFile)
	if _, statErr := os.Stat(alignmentPath); statErr != nil && r.deps.Workdir != "" {
		altAlignment := filepath.Join(r.deps.Workdir, DubbingAlignmentFile)
		if _, altErr := os.Stat(altAlignment); altErr == nil {
			alignmentPath = altAlignment
		}
	}
	plan, err := planner.PlanWithAlignment(ctx, cues, alignmentPath, r.deps.InputSRT, r.deps.Language)
	if err != nil {
		return Result{}, err
	}
	if r.deps.SourceSRT != "" {
		if err := attachSourceTexts(plan, r.deps.SourceSRT); err != nil {
			return Result{}, err
		}
	}
	r.reportPhase("generating_voice")
	plan, err = generateRawSegmentsWithProgress(ctx, r.deps.TTS, plan, r.deps.Voice, segmentsDir, r.deps.FFmpeg, r.deps.Duration, r.deps.ReportProgress, r.cache)
	if err != nil {
		return Result{}, err
	}
	if r.workbench != nil || os.Getenv("OPENCREATOR_DUBBING_FIRST_PASS") == "1" {
		if err := preserveFirstPass(dubbingDir, segmentsDir, plan); err != nil {
			return Result{}, err
		}
	}

	tailLimit := cues[len(cues)-1].End + 1.0
	if r.workbench != nil && r.workbench.Duration > tailLimit {
		tailLimit = r.workbench.Duration
	}
	plan = AllocateSafeBorrowing(plan, tailLimit)

	speedMin, speedMax := normalizeHardSpeedBounds(r.deps.Config)
	compressMax := compressTriggerCeiling(speedMax)
	repairPlan := make([]PlanItem, 0)
	for _, item := range plan {
		origWin := math.Max(0.05, item.OriginalEnd-item.OriginalStart)
		borrWin := borrowedWindowDuration(item)
		if item.ActualDuration > 0 && ((item.ActualDuration/borrWin) > compressMax+timelineComparisonEpsilon || needsExpandAdaptation(origWin, item.ActualDuration, speedMin)) {
			repairPlan = append(repairPlan, item)
		}
	}
	r.reportPhase("repairing_voice")
	repairProgress := newRepairProgressTracker(repairPlan, r.deps.ReportRepairProgress)
	plan, err = r.AdaptOutOfBandBatched(ctx, plan, optimizer, segmentsDir)
	if err != nil {
		return Result{}, err
	}
	plan = AllocateSafeBorrowing(plan, tailLimit)
	plan, err = r.AdaptCompressOnly(ctx, plan, optimizer, segmentsDir, false)
	if err != nil {
		return Result{}, err
	}
	plan = AllocateSafeBorrowing(plan, tailLimit)
	for _, item := range plan {
		origWin := math.Max(0.05, item.OriginalEnd-item.OriginalStart)
		borrWin := borrowedWindowDuration(item)
		if (item.ActualDuration/borrWin) <= compressMax+timelineComparisonEpsilon && !needsExpandAdaptation(origWin, item.ActualDuration, speedMin) {
			repairProgress.mark(item.Index)
		}
	}
	plan, err = r.mergeStubbornSegments(ctx, plan, nil, optimizer, segmentsDir, repairProgress.mark)
	if err != nil {
		return Result{}, err
	}
	plan = AllocateSafeBorrowing(plan, tailLimit)
	plan, err = r.AdaptCompressOnly(ctx, plan, optimizer, segmentsDir, true)
	if err != nil {
		return Result{}, err
	}
	plan = AllocateSafeBorrowing(plan, tailLimit)
	repairProgress.finishWithFallback()

	r.reportPhase("fitting_voice")
	fitted, report, err := FitAndRenderSegmentsBounded(plan, r.deps.Config, segmentsDir, r.deps.FFmpeg, r.deps.SpeechBounds, r.deps.Duration)
	if err != nil {
		return Result{}, err
	}

	origCuesByIndex := make(map[int]Cue, len(cues))
	for _, cue := range cues {
		origCuesByIndex[cue.Index] = cue
	}
	var sourceByCue map[int]string
	if r.deps.SourceSRT != "" {
		if srcCues, srcErr := ParseSRTFile(r.deps.SourceSRT); srcErr == nil {
			sourceByCue = make(map[int]string, len(srcCues))
			for _, sc := range srcCues {
				sourceByCue[sc.Index] = strings.TrimSpace(sc.Text)
			}
		}
	}
	for i := range fitted {
		shortCues, scErr := BuildItemShortCues(fitted[i], r.deps.Language, origCuesByIndex, sourceByCue)
		if scErr != nil {
			return Result{}, fmt.Errorf("build short cues for segment %d: %w", fitted[i].Index, scErr)
		}
		fitted[i].ShortCues = shortCues
	}

	dubSRT := filepath.Join(dubbingDir, DubSubtitleFileName)
	finalCues := BuildDubCues(fitted)
	if err := WriteSRTFile(r.deps.InputSRT, finalCues); err != nil {
		return Result{}, fmt.Errorf("write final target subtitles: %w", err)
	}
	if err := WriteSRTFile(dubSRT, finalCues); err != nil {
		return Result{}, err
	}
	if err := writeJSON(filepath.Join(dubbingDir, DubbingPlanFileName), fitted); err != nil {
		return Result{}, err
	}
	if err := writeJSON(filepath.Join(dubbingDir, DubbingReportName), report); err != nil {
		return Result{}, err
	}

	if err := ensureParentDir(r.deps.OutputAudio); err != nil {
		return Result{}, err
	}
	if report.OverrunCount > 0 {
		if os.Getenv("OPENCREATOR_DUBBING_FIRST_PASS") == "1" && r.workbench == nil {
			if err := WriteTinySilence(r.deps.OutputAudio, r.deps.FFmpeg); err != nil {
				return Result{}, err
			}
			r.deps.OutputVideo = ""
			return Result{
				Plan:   fitted,
				Chunks: nil,
				Report: report,
				DubSRT: dubSRT,
				Audio:  r.deps.OutputAudio,
				Video:  "",
			}, nil
		}
		return Result{}, &BlockedOverrunError{
			OverrunCount:  report.OverrunCount,
			HardSpeedMax:  hardSpeedMaxDefault,
			FailedIndexes: append([]int(nil), report.FailedIndexes...),
			Message: fmt.Sprintf("dubbing blocked due to %d segment(s) exceeding %.2fx hard speed ceiling: %s",
				report.OverrunCount, hardSpeedMaxDefault, strings.Join(report.Warnings, "; ")),
		}
	}

	r.reportPhase("assembling_voice")
	if r.workbench != nil {
		err = r.assembleWorkbench(fitted, segmentsDir, *r.workbench)
	} else {
		err = concatRenderedSegments(fitted, segmentsDir, r.deps.OutputAudio, r.deps.FFmpeg)
	}
	if err != nil {
		return Result{}, err
	}
	if err := ensureNonEmptyFile(r.deps.OutputAudio, "output audio"); err != nil {
		return Result{}, err
	}

	if !r.deps.AudioOnly {
		if err := ensureParentDir(r.deps.OutputVideo); err != nil {
			return Result{}, err
		}
		r.reportPhase("muxing_voice")
		if err := r.deps.FFmpeg(buildMuxArgs(r.deps.InputVideo, r.deps.OutputAudio, r.deps.OutputVideo)); err != nil {
			return Result{}, err
		}
		if err := ensureNonEmptyFile(r.deps.OutputVideo, "output video"); err != nil {
			return Result{}, err
		}
	} else {
		r.deps.OutputVideo = ""
	}

	return Result{
		Plan:   fitted,
		Chunks: nil,
		Report: report,
		DubSRT: dubSRT,
		Audio:  r.deps.OutputAudio,
		Video:  r.deps.OutputVideo,
	}, nil
}

func preserveFirstPass(dubbingDir, segmentsDir string, plan []PlanItem) error {
	directory := filepath.Join(dubbingDir, "first_pass")
	if err := os.MkdirAll(directory, 0755); err != nil {
		return err
	}
	for _, item := range plan {
		name := fmt.Sprintf("%d.wav", item.Index)
		if err := util.CopyFile(filepath.Join(segmentsDir, "raw", name), filepath.Join(directory, name)); err != nil {
			return fmt.Errorf("keep first-pass audio %d: %w", item.Index, err)
		}
	}
	return writeJSON(filepath.Join(directory, "plan.json"), plan)
}

func (r *Runner) rewriteOverlongSegments(ctx context.Context, plan []PlanItem, estimator DurationEstimator, optimizer TextOptimizer, segmentsDir string, progress ...func(int)) ([]PlanItem, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var reportProgress func(int)
	if len(progress) > 0 {
		reportProgress = progress[0]
	}
	markProgress := func(cueID int) {
		if reportProgress != nil {
			reportProgress(cueID)
		}
	}
	maxAttempts := r.deps.Config.RewriteMaxAttempts
	if maxAttempts <= 0 {
		maxAttempts = DefaultConfig().RewriteMaxAttempts
	}
	maxAcceptedRatio := 1 + normalizeTimingConfig(r.deps.Config).MaxTimingOverrunRatio
	withinTolerance := func(item PlanItem) bool {
		slot := item.OriginalEnd - item.OriginalStart
		return slot > 0 && item.ActualDuration/slot <= maxAcceptedRatio+timelineComparisonEpsilon
	}
	for _, index := range overlongPlanIndexes(plan) {
		item := plan[index]
		if withinTolerance(item) {
			markProgress(item.Index)
		}
	}
	for {
		overlong := overlongPlanIndexes(plan)
		pending := make([]int, 0, len(overlong))
		for _, index := range overlong {
			item := plan[index]
			slot := item.OriginalEnd - item.OriginalStart
			if slot <= 0 || item.RewriteAttempts >= maxAttempts {
				continue
			}
			// Small measured overruns are fitted directly. The estimator must not
			// turn an uncertain prediction into an unnecessary LLM request.
			if withinTolerance(item) {
				continue
			}
			pending = append(pending, index)
		}
		if len(pending) == 0 || !r.deps.Config.EnableTextRewrite || optimizer == nil {
			return plan, nil
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		type rewriteResult struct {
			index     int
			rewritten string
			err       error
		}
		workers := 1
		if concurrent, ok := optimizer.(interface{ SupportsConcurrentRequests() bool }); ok && concurrent.SupportsConcurrentRequests() {
			workers = defaultRewriteConcurrency
		}
		if workers > len(pending) {
			workers = len(pending)
		}
		results := make(chan rewriteResult, len(pending))
		jobs := make(chan int)
		var wait sync.WaitGroup
		wait.Add(workers)
		for worker := 0; worker < workers; worker++ {
			go func() {
				defer wait.Done()
				for index := range jobs {
					item := plan[index]
					slot := item.OriginalEnd - item.OriginalStart
					attempt := item.RewriteAttempts + 1
					reason := fmt.Sprintf("measured_too_long: actual_duration=%.3f, slot_duration=%.3f, quality_target_ratio=%.2f, rewrite_attempt=%d/%d", item.ActualDuration, slot, measuredRewriteQualityTargetRatio, attempt, maxAttempts)
					rewritten, err := r.rewriteSegmentCandidate(ctx, plan, index, optimizer, slot, item.ActualDuration, reason, true)
					select {
					case results <- rewriteResult{index: index, rewritten: rewritten, err: err}:
					case <-ctx.Done():
						return
					}
				}
			}()
		}
		go func() {
			defer close(results)
			defer wait.Wait()
			defer close(jobs)
			for _, index := range pending {
				select {
				case jobs <- index:
				case <-ctx.Done():
					return
				}
			}
		}()
		collected := make(map[int]rewriteResult, len(pending))
		for result := range results {
			collected[result.index] = result
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}

		changed := make([]int, 0, len(pending))
		candidates := plan
		candidateDir := segmentsDir
		if r.workbench != nil {
			candidates = slices.Clone(plan)
			candidateDir = filepath.Join(segmentsDir, "rewrite_candidates")
		}
		for _, index := range pending {
			plan[index].RewriteAttempts++
			item := &candidates[index]
			item.RewriteAttempts = plan[index].RewriteAttempts
			result := collected[index]
			if result.err != nil {
				if openaitts.IsFatalBillingError(result.err) {
					return nil, result.err
				}
				continue
			}
			rewritten := strings.TrimSpace(result.rewritten)
			if rewritten == "" || rewritten == item.SpokenText {
				continue
			}
			item.SpokenText = rewritten
			if estimator != nil {
				estimate, confidence, estimateErr := estimator.Estimate(item.SpokenText, r.deps.Language)
				if estimateErr != nil {
					return nil, fmt.Errorf("estimate rewritten subtitle %d: %w", item.Index, estimateErr)
				}
				item.EstimatedDuration = estimate
				item.EstimateConfidence = confidence
			}
			changed = append(changed, index)
		}
		if len(changed) == 0 {
			continue
		}
		if err := generateRawSegmentIndexes(ctx, r.deps.TTS, candidates, changed, r.deps.Voice, candidateDir, r.deps.FFmpeg, r.deps.Duration, r.cache, nil); err != nil {
			return nil, err
		}
		for _, index := range changed {
			if r.workbench != nil {
				candidate := candidates[index]
				if candidate.ActualDuration >= plan[index].ActualDuration {
					continue
				}
				name := fmt.Sprintf("%d.wav", candidate.Index)
				if err := os.Rename(filepath.Join(candidateDir, "raw", name), filepath.Join(segmentsDir, "raw", name)); err != nil {
					return nil, err
				}
				plan[index] = candidate
			}
			if withinTolerance(plan[index]) {
				markProgress(plan[index].Index)
			}
		}
	}
}

func (r *Runner) rewriteSegmentCandidate(ctx context.Context, plan []PlanItem, index int, optimizer TextOptimizer, availableSeconds, actualSeconds float64, reason string, measured bool) (string, error) {
	item := plan[index]
	if strings.TrimSpace(item.SourceText) == "" {
		return optimizer.Optimize(ctx, item.SpokenText, availableSeconds, reason)
	}

	if measured {
		if contextualOptimizer, ok := optimizer.(ContextualMeasuredTextOptimizer); ok {
			return contextualOptimizer.OptimizeWithSourceMeasuredContext(ctx, item.SourceText, item.SpokenText, availableSeconds, actualSeconds, reason, rewriteContextFor(plan, index))
		}
		if measuredOptimizer, ok := optimizer.(MeasuredSourceAwareTextOptimizer); ok {
			return measuredOptimizer.OptimizeWithSourceMeasured(ctx, item.SourceText, item.SpokenText, availableSeconds, actualSeconds, reason)
		}
	}
	if sourceOptimizer, ok := optimizer.(SourceAwareTextOptimizer); ok {
		return sourceOptimizer.OptimizeWithSource(ctx, item.SourceText, item.SpokenText, availableSeconds, reason)
	}
	return "", fmt.Errorf("source-aware optimizer is unavailable")
}

func rewriteContextFor(plan []PlanItem, index int) RewriteContext {
	surrounding := RewriteContext{OriginalTarget: plan[index].OriginalText}
	if index > 0 {
		surrounding.PreviousSource = plan[index-1].SourceText
		surrounding.PreviousTarget = plan[index-1].OriginalText
	}
	if index+1 < len(plan) {
		surrounding.NextSource = plan[index+1].SourceText
		surrounding.NextTarget = plan[index+1].OriginalText
	}
	return surrounding
}

func attachSourceTexts(plan []PlanItem, sourcePath string) error {
	cues, err := ParseSRTFile(sourcePath)
	if err != nil {
		return fmt.Errorf("parse source subtitles for dubbing: %w", err)
	}
	byIndex := make(map[int]Cue, len(cues))
	for _, cue := range cues {
		byIndex[cue.Index] = cue
	}
	for i := range plan {
		if strings.TrimSpace(plan[i].SourceText) != "" {
			continue
		}
		indexes := plan[i].CueIndexes
		if len(indexes) == 0 {
			indexes = []int{plan[i].Index}
		}
		parts := make([]string, 0, len(indexes))
		for _, index := range indexes {
			cue, ok := byIndex[index]
			if !ok {
				return fmt.Errorf("source subtitle cue %d missing for target cue %d", index, plan[i].Index)
			}
			text := strings.TrimSpace(cue.Text)
			if text != "" {
				parts = append(parts, text)
			}
		}
		plan[i].SourceText = strings.Join(parts, " ")
	}
	return nil
}

func overlongPlanIndexes(plan []PlanItem) []int {
	overlong := make([]int, 0)
	for i, item := range plan {
		slot := item.OriginalEnd - item.OriginalStart
		if slot > 0 && item.ActualDuration > slot+timelineComparisonEpsilon {
			overlong = append(overlong, i)
		}
	}
	return overlong
}

func (r *Runner) validate() error {
	if r.deps.Workdir == "" {
		return errors.New("workdir is required")
	}
	if r.deps.InputSRT == "" {
		return errors.New("input srt is required")
	}
	if r.deps.TTS == nil {
		return errors.New("tts is required")
	}
	if r.deps.AudioOnly {
		return nil
	}
	if r.deps.InputVideo == "" {
		return errors.New("input video is required")
	}
	if err := ensureNonEmptyFile(r.deps.InputVideo, "input video"); err != nil {
		return err
	}
	return nil
}

func cleanCuesForSpeech(cues []Cue) []Cue {
	cleaned := make([]Cue, len(cues))
	copy(cleaned, cues)
	for i := range cleaned {
		cleaned[i].Text = CleanTextForSpeech(cleaned[i].Text)
	}
	return cleaned
}

func ensureParentDir(path string) error {
	dir := filepath.Dir(path)
	if dir == "" || dir == "." {
		return nil
	}
	return os.MkdirAll(dir, 0755)
}

func ensureNonEmptyFile(path, label string) error {
	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("%s %s: %w", label, path, err)
	}
	if info.IsDir() {
		return fmt.Errorf("%s %s is a directory", label, path)
	}
	if info.Size() == 0 {
		return fmt.Errorf("%s %s is empty", label, path)
	}
	return nil
}

func writeJSON(path string, value any) error {
	data, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return os.WriteFile(path, data, 0644)
}

func (r *Runner) reportPhase(phase string) {
	if r.deps.ReportPhase != nil {
		r.deps.ReportPhase(phase)
	}
}
