package dubbing

import (
	core "krillin-ai/internal/dubbingcore"

	"context"

	"slices"

	"time"

	openaitts "krillin-ai/pkg/openai"

	"golang.org/x/sync/errgroup"
)

func (r *Runner) synthesizeInitialPlan(ctx context.Context, plan []PlanItem, estimator DurationEstimator, optimizer *LLMOptimizer, dir string) (DurationEstimator, *PreflightReport, error) {
	var samples []int
	threshold := 1 + normalizeTimingConfig(r.deps.Config).MaxTimingOverrunRatio
	if r.deps.Config.EnableTextRewrite && optimizer.chat != nil && r.deps.SourceSRT != "" {
		samples = calibrationSamples(plan, threshold)
	}
	if len(samples) == 0 {
		_, err := generateRawSegmentsWithProgress(ctx, r.deps.TTS, plan, r.deps.Voice, dir, r.deps.FFmpeg, r.deps.Duration, r.deps.ReportProgress, r.cache)
		return estimator, nil, err
	}
	completed := 0
	reportProgress := func() {
		if r.deps.ReportProgress != nil {
			r.deps.ReportProgress(completed, len(plan))
		}
	}
	reportProgress()
	onCompleted := func(int) {
		completed++
		reportProgress()
	}
	if err := generateRawSegmentIndexes(ctx, r.deps.TTS, plan, samples, r.deps.Voice, dir, r.deps.FFmpeg, r.deps.Duration, r.cache, onCompleted); err != nil {
		return estimator, nil, err
	}
	estimator, report, requests := core.CalibratePlan(plan, samples, estimator, threshold)
	var candidates map[int]string
	if report != nil {
		candidates, report.BatchCalls = optimizer.rewriteEstimatedBatches(ctx, requests)
	}
	if err := ctx.Err(); err != nil {
		return estimator, report, err
	}
	remaining := make([]int, 0, len(plan)-len(samples))
	for index := range plan {
		if !slices.Contains(samples, index) {
			remaining = append(remaining, index)
		}
	}
	synthesize := func(jobCtx context.Context, item *PlanItem) error {
		return generateRawSegment(jobCtx, r.deps.TTS, item, r.deps.Voice, dir, r.deps.FFmpeg, r.deps.Duration, r.cache)
	}
	err := runSegmentJobs(ctx, r.deps.TTS, len(plan), remaining, func(jobCtx context.Context, index int) error {
		item := &plan[index]
		if text, ok := candidates[item.Index]; ok {
			estimate, confidence, estimateErr := estimator.Estimate(text, r.deps.Language)
			if estimateErr == nil && estimate < item.EstimatedDuration {
				candidate := *item
				candidate.SpokenText, candidate.EstimatedDuration, candidate.EstimateConfidence = text, estimate, confidence
				candErr := synthesize(jobCtx, &candidate)
				if candErr == nil {
					candidate.PreflightRewritten = true
					*item = candidate
					return nil
				}
				if openaitts.IsFatalBillingError(candErr) || jobCtx.Err() != nil {
					return candErr
				}
			}
		}
		return synthesize(jobCtx, item)
	}, onCompleted)
	if report != nil {
		for _, item := range plan {
			if item.PreflightRewritten {
				report.Rewritten++
			}
		}
	}
	return estimator, report, err
}

func (o *LLMOptimizer) rewriteEstimatedBatches(ctx context.Context, items []estimatedRewriteItem) (map[int]string, int) {
	batchCount := (len(items) + preflightBatchSize - 1) / preflightBatchSize
	results := make([]map[int]string, batchCount)
	var group errgroup.Group
	workers := 1
	if o.SupportsConcurrentRequests() {
		workers = defaultRewriteConcurrency
	}
	group.SetLimit(workers)
	for batch := range batchCount {
		group.Go(func() error {
			if ctx.Err() == nil {
				batchCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
				defer cancel()
				start := batch * preflightBatchSize
				results[batch] = o.rewriteEstimatedBatch(batchCtx, items[start:min(start+preflightBatchSize, len(items))])
			}
			return nil
		})
	}
	_ = group.Wait()
	candidates := make(map[int]string)
	for _, result := range results {
		for id, text := range result {
			candidates[id] = text
		}
	}
	return candidates, batchCount
}

func (o *LLMOptimizer) rewriteEstimatedBatch(ctx context.Context, items []estimatedRewriteItem) map[int]string {

	prompt := core.EstimatedPrompt(items, o.targetLanguage)
	if prompt == "" {
		return nil
	}
	response, err := o.complete(ctx, prompt)
	if err != nil {
		return nil
	}
	return core.ParseEstimated(response, items, o.subtitleLimit(), o.targetLanguage)
}
