package dubbing

import (
	core "krillin-ai/internal/dubbingcore"

	"context"

	"fmt"
	"krillin-ai/internal/types"
	openaitts "krillin-ai/pkg/openai"

	"math"
	"os"
	"path/filepath"

	"slices"
)

func (r *Runner) AdaptOutOfBandBatched(
	ctx context.Context,
	plan []PlanItem,
	optimizer *LLMOptimizer,
	segmentsDir string,
) ([]PlanItem, error) {
	return r.runAdaptLoop(ctx, plan, optimizer, segmentsDir, adaptPassBidirectional)
}

// AdaptCompressOnly re-evaluates segments whose borrowed window shrank after neighbor adaptation
// or performs a final idiomatic hard-overrun rescue pass for irreducible >1.10x export blockers.
func (r *Runner) AdaptCompressOnly(
	ctx context.Context,
	plan []PlanItem,
	optimizer *LLMOptimizer,
	segmentsDir string,
	hardRescueOnly bool,
) ([]PlanItem, error) {
	mode := adaptPassPostReborrowCompress
	if hardRescueOnly {
		mode = adaptPassHardOverrunRescue
	}
	return r.runAdaptLoop(ctx, plan, optimizer, segmentsDir, mode)
}

func (r *Runner) runAdaptLoop(
	ctx context.Context,
	plan []PlanItem,
	optimizer *LLMOptimizer,
	segmentsDir string,
	passMode adaptPassMode,
) ([]PlanItem, error) {
	if len(plan) == 0 || !r.deps.Config.EnableTextRewrite || optimizer == nil || optimizer.chat == nil {
		return plan, nil
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}

	speedMin, speedMax := normalizeHardSpeedBounds(r.deps.Config)
	compressMax := compressTriggerCeiling(speedMax)
	maxRounds := r.deps.Config.RewriteMaxAttempts
	if maxRounds <= 0 || maxRounds > maxLLMRounds {
		maxRounds = maxLLMRounds
	}

	activeIndices, modeByIdx, feedbackByIdx := core.AdaptTargets(plan, passMode, speedMin, speedMax, compressMax, maxRounds)
	if len(activeIndices) == 0 {
		return plan, nil
	}
	out := append([]PlanItem(nil), plan...)
	candidateDir := filepath.Join(segmentsDir, "rewrite_candidates")
	totalPasses := maxRounds
	if passMode == adaptPassHardOverrunRescue {
		totalPasses = maxLLMRounds
	}

	for pass := 1; pass <= totalPasses && len(activeIndices) > 0; pass++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if passMode == adaptPassPostReborrowCompress {
			filtered := activeIndices[:0]
			for _, idx := range activeIndices {
				if out[idx].RewriteAttempts < maxRounds {
					filtered = append(filtered, idx)
				}
			}
			activeIndices = filtered
			if len(activeIndices) == 0 {
				break
			}
		}

		payloadByIdx := make(map[int]batchAdaptItemInput, len(activeIndices))
		itemRoundByIdx := make(map[int]int, len(activeIndices))
		for _, idx := range activeIndices {
			item := out[idx]
			mode := modeByIdx[idx]
			refText := item.SpokenText
			refMS := item.ActualDuration
			fb := feedbackByIdx[idx]
			if fb != nil && fb.MeasuredMS > 0 && fb.PreviousCandidate != "" {
				refText = fb.PreviousCandidate
				refMS = float64(fb.MeasuredMS) / 1000.0
			}
			unitRound := pass
			if passMode == adaptPassPostReborrowCompress && out[idx].RewriteAttempts > 0 && unitRound < 2 {
				unitRound = 2
			} else if passMode == adaptPassHardOverrunRescue {
				unitRound = maxLLMRounds + pass
			}
			itemRoundByIdx[idx] = unitRound

			payloadByIdx[idx] = core.AdaptInput(out, idx, mode, refText, refMS, unitRound, r.deps.Language, compressMax, speedMin, fb)
		}

		proposedByIdx := make(map[int]string, len(activeIndices))
		for start := 0; start < len(activeIndices); start += mvpBatchSize {
			end := min(start+mvpBatchSize, len(activeIndices))
			chunkIdxs := activeIndices[start:end]
			chunkInputs := make([]batchAdaptItemInput, len(chunkIdxs))
			chunkRound := pass
			for k, idx := range chunkIdxs {
				chunkInputs[k] = payloadByIdx[idx]
				if itemRoundByIdx[idx] > chunkRound {
					chunkRound = itemRoundByIdx[idx]
				}
			}
			mapped, callErr := callLLMBatchAdapt(ctx, optimizer, chunkInputs, r.deps.Language, chunkRound)
			if callErr != nil && openaitts.IsFatalBillingError(callErr) {
				return nil, callErr
			}
			var missingIdxs []int
			for _, idx := range chunkIdxs {
				uid := payloadByIdx[idx].UnitID
				if callErr == nil && mapped[uid] != "" {
					proposedByIdx[idx] = mapped[uid]
				} else {
					missingIdxs = append(missingIdxs, idx)
				}
			}
			if len(missingIdxs) > 0 && ctx.Err() == nil {
				retryInputs := make([]batchAdaptItemInput, len(missingIdxs))
				for k, idx := range missingIdxs {
					retryInputs[k] = payloadByIdx[idx]
				}
				retryMapped, retryErr := callLLMBatchAdapt(ctx, optimizer, retryInputs, r.deps.Language, chunkRound)
				if retryErr != nil && openaitts.IsFatalBillingError(retryErr) {
					return nil, retryErr
				}
				if retryErr == nil {
					for _, idx := range missingIdxs {
						uid := payloadByIdx[idx].UnitID
						if retryMapped[uid] != "" {
							proposedByIdx[idx] = retryMapped[uid]
						}
					}
				}
			}
		}

		// Filter guardrails & build concurrent 1x TTS candidate plan
		candPlan := slices.Clone(out)
		ttsIdxs := make([]int, 0, len(activeIndices))
		nextFeedback := make(map[int]*batchAdaptFeedback)
		for _, idx := range activeIndices {
			out[idx].RewriteAttempts++
			candPlan[idx].RewriteAttempts = out[idx].RewriteAttempts
			cand := normalizeOptimizerText(proposedByIdx[idx])
			if cand == "" || cand == out[idx].SpokenText {
				msg := "unchanged_or_missing: must produce a noticeably shorter natural spoken alternative"
				if passMode == adaptPassHardOverrunRescue {
					msg = "hard_overrun_blocker: unchanged_or_missing — NEVER repeat current_text; write a shorter, punchier idiomatic equivalent in target_language"
				} else if modeByIdx[idx] == "expand" {
					msg = "unchanged_or_missing: must produce a noticeably fuller, natural spoken phrasing faithful to source_text"
				}
				nextFeedback[idx] = &batchAdaptFeedback{
					PreviousCandidate: cand,
					Outcome:           msg,
				}
				continue
			}
			if vErr := ValidateRewriteCandidate(out[idx].SourceText, out[idx].OriginalText, cand, r.deps.Language); vErr != nil {
				nextFeedback[idx] = &batchAdaptFeedback{
					PreviousCandidate: cand,
					Outcome:           "guardrail:" + vErr.Error(),
				}
				continue
			}
			candPlan[idx].SpokenText = cand
			candPlan[idx].ActualDuration = 0
			ttsIdxs = append(ttsIdxs, idx)
		}

		if len(ttsIdxs) > 0 {
			if err := generateRawSegmentIndexes(ctx, r.deps.TTS, candPlan, ttsIdxs, r.deps.Voice, candidateDir, r.deps.FFmpeg, r.deps.Duration, r.cache, nil); err != nil {
				if openaitts.IsFatalBillingError(err) {
					return nil, err
				}
				if ctxErr := ctx.Err(); ctxErr != nil {
					return nil, ctxErr
				}
				succeededIdxs := make([]int, 0, len(ttsIdxs))
				for _, idx := range ttsIdxs {
					if candPlan[idx].ActualDuration > 0 {
						succeededIdxs = append(succeededIdxs, idx)
						continue
					}
					if singleErr := generateRawSegment(ctx, r.deps.TTS, &candPlan[idx], r.deps.Voice, candidateDir, r.deps.FFmpeg, r.deps.Duration, r.cache); singleErr == nil && candPlan[idx].ActualDuration > 0 {
						succeededIdxs = append(succeededIdxs, idx)
					} else {
						if openaitts.IsFatalBillingError(singleErr) {
							return nil, singleErr
						}
						if ctxErr := ctx.Err(); ctxErr != nil {
							return nil, ctxErr
						}
						nextFeedback[idx] = &batchAdaptFeedback{
							PreviousCandidate: candPlan[idx].SpokenText,
							Outcome:           "candidate_tts_failed",
						}
					}
				}
				ttsIdxs = succeededIdxs
			}
		}

		nextRound := make([]int, 0, len(activeIndices))
		for _, idx := range activeIndices {
			if !slices.Contains(ttsIdxs, idx) {
				feedbackByIdx[idx] = nextFeedback[idx]
				nextRound = append(nextRound, idx)
				continue
			}
			cand := candPlan[idx]
			mode := modeByIdx[idx]
			expandWin := effectiveExpandWindow(out, idx, compressMax)
			borrWin := borrowedWindowDuration(out[idx])

			adopted, stillOut, outcome := core.AssessCandidate(out, idx, cand, mode, expandWin, borrWin, compressMax, speedMin)

			if adopted {
				rawName := fmt.Sprintf("%d.wav", cand.Index)
				candRaw := filepath.Join(candidateDir, "raw", rawName)
				dstRaw := filepath.Join(segmentsDir, "raw", rawName)
				if info, statErr := os.Stat(candRaw); statErr == nil && info.Size() > 0 {
					if mkErr := os.MkdirAll(filepath.Dir(dstRaw), 0755); mkErr != nil {
						return nil, mkErr
					}
					if renameErr := os.Rename(candRaw, dstRaw); renameErr != nil {
						return nil, renameErr
					}
				}
				cand.UnitID = out[idx].UnitID
				cand.SentenceID = out[idx].SentenceID
				cand.SubSegmentIndex = out[idx].SubSegmentIndex
				cand.CueIndexes = out[idx].CueIndexes
				out[idx] = cand
				stillOut = (mode == "compress" && (out[idx].ActualDuration/borrWin) > compressMax+timelineComparisonEpsilon) ||
					(mode == "expand" && needsExpandAdaptation(expandWin, out[idx].ActualDuration, speedMin))
				if stillOut {
					measuredMS := int64(math.Round(out[idx].ActualDuration * 1000))
					if mode == "compress" {
						maxAllowedMS := int64(math.Round(borrWin * compressMax * 1000))
						needCutPct := maxInt(1, int(math.Ceil((out[idx].ActualDuration-borrWin*compressMax)/math.Max(0.001, out[idx].ActualDuration)*100)))
						if passMode == adaptPassHardOverrunRescue && (out[idx].ActualDuration/borrWin) > speedMax+timelineComparisonEpsilon {
							hardMaxMS := int64(math.Round(borrWin * speedMax * 1000))
							outcome = fmt.Sprintf("hard_overrun_blocker: measured %dms exceeds hard limit %dms (must cut ~%d%% with a shorter, punchier idiomatic equivalent; NEVER repeat current_text)", measuredMS, hardMaxMS, needCutPct)
						} else {
							outcome = fmt.Sprintf("still_too_long: measured %dms still exceeds max_allowed_1x_ms %dms (must cut ~%d%% more)", measuredMS, maxAllowedMS, needCutPct)
						}
					} else {
						minTargetMS := int64(math.Round(expandWin * speedMin * 1000))
						needAddPct := maxInt(1, int(math.Ceil((expandWin*speedMin-out[idx].ActualDuration)/math.Max(0.001, out[idx].ActualDuration)*100)))
						outcome = fmt.Sprintf("still_too_short: measured %dms still below min_target_1x_ms %dms (need ~%d%% fuller phrasing)", measuredMS, minTargetMS, needAddPct)
					}
				}
			} else if passMode == adaptPassHardOverrunRescue && (out[idx].ActualDuration/borrWin) > speedMax+timelineComparisonEpsilon {
				measuredMS := int64(math.Round(out[idx].ActualDuration * 1000))
				hardMaxMS := int64(math.Round(borrWin * speedMax * 1000))
				needCutPct := maxInt(1, int(math.Ceil((out[idx].ActualDuration-borrWin*compressMax)/math.Max(0.001, out[idx].ActualDuration)*100)))
				outcome = fmt.Sprintf("hard_overrun_blocker: previous candidate %q stayed too long (%dms vs hard limit %dms); use a shorter, punchier idiomatic equivalent (~%d%% cut)", cand.SpokenText, measuredMS, hardMaxMS, needCutPct)
			}

			if stillOut {
				feedbackByIdx[idx] = &batchAdaptFeedback{
					PreviousCandidate: cand.SpokenText,
					MeasuredMS:        int64(math.Round(cand.ActualDuration * 1000)),
					Outcome:           outcome,
				}
				nextRound = append(nextRound, idx)
			}
		}
		activeIndices = nextRound
	}

	return out, nil
}

func callLLMBatchAdapt(ctx context.Context, optimizer *LLMOptimizer, items []batchAdaptItemInput, lang types.StandardLanguageCode, round int) (map[string]string, error) {

	prompt, err := core.BatchPrompt(items, lang, round)
	if err != nil {
		return nil, err
	}
	resp, err := optimizer.complete(ctx, prompt)
	if err != nil {
		return nil, err
	}
	return core.ParseBatch(resp)
}
