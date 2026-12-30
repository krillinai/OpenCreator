package dubbing

import (
	core "krillin-ai/internal/dubbingcore"

	"context"
	"fmt"

	openaitts "krillin-ai/pkg/openai"

	"os"
	"path/filepath"
)

// Only a measured failure that survived the rewrite pass can spend a
// neighboring subtitle's time. A very short continuation may follow a period.
func (r *Runner) mergeStubbornSegments(ctx context.Context, plan []PlanItem, estimator DurationEstimator, optimizer *LLMOptimizer, segmentsDir string, progress ...func(int)) ([]PlanItem, error) {
	var reportProgress func(int)
	if len(progress) > 0 {
		reportProgress = progress[0]
	}
	markProgress := func(cueID int) {
		if reportProgress != nil {
			reportProgress(cueID)
		}
	}
	if optimizer == nil || optimizer.chat == nil || len(plan) < 2 || r.deps.Config.MaxChunkSize == 1 {
		return plan, nil
	}
	mergeLang := r.deps.Language
	if mergeLang == "" && optimizer != nil {
		mergeLang = optimizer.targetLanguage
	}

	for i := 0; i < len(plan); i++ {
		candidates, maxRatio := core.MergeCandidates(plan, i, r.deps.Config, mergeLang)
		for _, choice := range candidates {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			left, right := plan[choice.Left], plan[choice.Right]
			merge, err := optimizer.ShouldMergeForTiming(ctx, left, right)
			if err != nil || !merge {
				if err != nil && openaitts.IsFatalBillingError(err) {
					return nil, err
				}
				if ctxErr := ctx.Err(); ctxErr != nil {
					return nil, ctxErr
				}
				continue
			}
			combined := core.Combine(left, right)
			if estimator != nil {
				combined.EstimatedDuration, combined.EstimateConfidence, err = estimator.Estimate(combined.SpokenText, r.deps.Language)
				if err != nil {
					return nil, err
				}
			}
			candidateDir := filepath.Join(segmentsDir, "merge_candidates")
			candidatePath := filepath.Join(candidateDir, "raw", fmt.Sprintf("%d.wav", combined.Index))
			if err := generateRawSegment(ctx, r.deps.TTS, &combined, r.deps.Voice, candidateDir, r.deps.FFmpeg, r.deps.Duration, r.cache); err != nil {
				_ = os.Remove(candidatePath)
				if openaitts.IsFatalBillingError(err) {
					return nil, err
				}
				if ctxErr := ctx.Err(); ctxErr != nil {
					return nil, ctxErr
				}
				continue
			}
			if combined.ActualDuration/planSlot(combined) > maxRatio+timelineComparisonEpsilon {
				_ = os.Remove(candidatePath)
				continue
			}
			if err := os.Rename(candidatePath, filepath.Join(segmentsDir, "raw", fmt.Sprintf("%d.wav", left.Index))); err != nil {
				return nil, err
			}
			plan[choice.Left] = combined
			plan = append(plan[:choice.Right], plan[choice.Right+1:]...)
			markProgress(left.Index)
			markProgress(right.Index)
			i = choice.Left
			break
		}
	}
	return plan, nil
}
