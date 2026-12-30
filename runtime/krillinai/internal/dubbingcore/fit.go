package dubbingcore

import (
	"fmt"
	"math"
	"strings"
)

const (
	HardSpeedMinDefault           = 0.90
	HardSpeedMaxDefault           = 1.10
	naturalBreathTailSec          = 0.225
	softAdjJumpTarget             = 0.08
	maxAcceptableUnderrunSlackSec = 0.500
	minAcceptableFittedFillRatio  = 0.85
)

func IsPostFitUnderrun(slot, fittedDur float64) bool {
	if slot <= 0 || fittedDur <= 0 {
		return false
	}
	return (slot-fittedDur) > maxAcceptableUnderrunSlackSec+timelineComparisonEpsilon &&
		(fittedDur/slot) < minAcceptableFittedFillRatio-timelineComparisonEpsilon
}

func NormalizeHardSpeedBounds(cfg Config) (float64, float64) {
	sMin := cfg.SpeedMin
	sMax := cfg.SpeedMax
	if sMin < HardSpeedMinDefault || sMin >= 1.0 {
		sMin = HardSpeedMinDefault
	}
	if sMax <= 1.0 || sMax > HardSpeedMaxDefault {
		sMax = HardSpeedMaxDefault
	}
	if sMin > sMax {
		return HardSpeedMinDefault, HardSpeedMaxDefault
	}
	return sMin, sMax
}

// FitSegments validates measured audio using the default [0.90, 1.10] bounded timing contract.
func FitSegments(plan []PlanItem) ([]PlanItem, Report, error) {
	return FitSegmentsWithConfig(plan, DefaultConfig())
}

// FitSegmentsWithConfig computes strictly bounded timing placements inside [0.90, 1.10].
// Segments exceeding 1.10x even after safe silence borrowing are marked IssueStateOverrun
// and NEVER sped up past SpeedMax or truncated.
func FitSegmentsWithConfig(plan []PlanItem, cfg Config) ([]PlanItem, Report, error) {
	cfg = NormalizeTimingConfig(cfg)
	speedMin, speedMax := NormalizeHardSpeedBounds(cfg)
	fitted := append([]PlanItem(nil), plan...)
	report := Report{MaxSpeedFactor: 1}
	if len(fitted) == 0 {
		return fitted, report, nil
	}

	// Pass 1: provisional speed targets per item so neighbors can smooth underruns gently
	provisionalSpeed := make([]float64, len(fitted))
	for i := range fitted {
		item := &fitted[i]
		slot := item.OriginalEnd - item.OriginalStart
		if slot <= 0 {
			return nil, report, fmt.Errorf("subtitle %d has non-positive duration: %.3f", item.Index, slot)
		}
		if item.ActualDuration <= 0 {
			return nil, report, fmt.Errorf("subtitle %d has non-positive measured duration: %.3f", item.Index, item.ActualDuration)
		}
		item.SourceSpeechDuration = slot
		item.TargetSpeechDuration = item.ActualDuration
		item.DurationRatio = item.ActualDuration / slot
		borrWin := BorrowedWindowDuration(*item)
		borrRatio := item.ActualDuration / borrWin

		switch {
		case borrRatio > speedMax+timelineComparisonEpsilon:
			provisionalSpeed[i] = 1.0
		case item.ActualDuration > slot+timelineComparisonEpsilon && item.ActualDuration <= borrWin+timelineComparisonEpsilon:
			provisionalSpeed[i] = 1.0
		case item.ActualDuration > borrWin+timelineComparisonEpsilon:
			req := math.Min(speedMax, math.Max(1.001, item.ActualDuration/math.Max(0.001, borrWin-0.005)))
			provisionalSpeed[i] = RoundSpeed4(req)
		case item.DurationRatio >= speedMin-timelineComparisonEpsilon:
			targetDur := math.Max(item.ActualDuration, slot-naturalBreathTailSec)
			desired := math.Max(speedMin, math.Min(1.0, item.ActualDuration/targetDur))
			if desired >= 0.985 || (slot-item.ActualDuration) <= naturalBreathTailSec {
				provisionalSpeed[i] = 1.0
			} else {
				provisionalSpeed[i] = RoundSpeed4(desired)
			}
		default:
			provisionalSpeed[i] = 0.908
		}
	}

	// Pass 2: finalize SpeedFactor, neighbor-smoothed underruns, IssueState, and non-overlapping NewStart/NewEnd
	lastEnd := 0.0
	for i := range fitted {
		item := &fitted[i]
		slot := item.OriginalEnd - item.OriginalStart
		elStart := item.OriginalStart - item.LeadBorrow
		elEnd := item.OriginalEnd + item.TrailBorrow
		if elStart < item.OriginalStart && item.LeadBorrow == 0 {
			elStart = item.OriginalStart
		}
		if elEnd < item.OriginalEnd {
			elEnd = item.OriginalEnd
		}
		borrWin := math.Max(slot, elEnd-elStart)
		borrRatio := item.ActualDuration / borrWin

		switch {
		case borrRatio > speedMax+timelineComparisonEpsilon:
			item.IssueState = IssueStateOverrun
			item.SpeedFactor = 1.0
			item.EffectiveSpeed = 1.0
			item.FittedDuration = item.ActualDuration
			reason := "target_tts_exceeds_hard_speed_max"
			if len(item.CueIndexes) > 1 {
				reason = "semantic_group_tts_exceeds_hard_speed_max"
			}
			warning := fmt.Sprintf("subtitle %d blocked overrun: target %.3fs / borrowed %.3fs (ratio %.2f > %.2f), reason=%s",
				item.Index, item.ActualDuration, borrWin, borrRatio, speedMax, reason)
			report.Warnings = append(report.Warnings, warning)
			report.FailedIndexes = append(report.FailedIndexes, item.Index)
			report.OverrunCount++
			item.Warning = warning
			placedStart := math.Max(lastEnd, elStart)
			item.NewStart = RoundMillis(placedStart)
			item.NewEnd = RoundMillis(math.Max(placedStart+0.050, elEnd))

		case item.ActualDuration > slot+timelineComparisonEpsilon && item.ActualDuration <= borrWin+timelineComparisonEpsilon:
			item.IssueState = IssueStateOK
			item.SpeedFactor = 1.0
			item.EffectiveSpeed = 1.0
			item.FittedDuration = item.ActualDuration
			placedStart := math.Max(lastEnd, item.OriginalStart)
			if placedStart+item.FittedDuration > elEnd+timelineComparisonEpsilon {
				placedStart = math.Max(lastEnd, elEnd-item.FittedDuration)
			}
			item.NewStart = RoundMillis(placedStart)
			item.NewEnd = RoundMillis(placedStart + item.FittedDuration)

		case item.ActualDuration > borrWin+timelineComparisonEpsilon:
			item.IssueState = IssueStateOK
			req := provisionalSpeed[i]
			item.SpeedFactor = req
			item.EffectiveSpeed = req
			item.FittedDuration = RoundMillis(item.ActualDuration / req)
			placedStart := math.Max(lastEnd, item.OriginalStart)
			if placedStart+item.FittedDuration > elEnd+timelineComparisonEpsilon {
				placedStart = math.Max(lastEnd, elEnd-item.FittedDuration)
			}
			item.NewStart = RoundMillis(placedStart)
			item.NewEnd = RoundMillis(math.Min(elEnd, placedStart+item.FittedDuration))
			if item.NewEnd <= item.NewStart {
				item.NewEnd = RoundMillis(item.NewStart + item.FittedDuration)
			}

		case item.DurationRatio >= speedMin-timelineComparisonEpsilon:
			item.IssueState = IssueStateOK
			req := provisionalSpeed[i]
			item.SpeedFactor = req
			item.EffectiveSpeed = req
			item.FittedDuration = RoundMillis(item.ActualDuration / req)
			slack := math.Max(0, slot-item.FittedDuration)
			onsetOffset := math.Min(0.080, slack*0.25)
			placedStart := math.Max(lastEnd, item.OriginalStart+onsetOffset)
			if placedStart+item.FittedDuration > item.OriginalEnd+timelineComparisonEpsilon {
				placedStart = math.Max(lastEnd, item.OriginalEnd-item.FittedDuration)
			}
			item.NewStart = RoundMillis(placedStart)
			item.NewEnd = RoundMillis(placedStart + item.FittedDuration)

		default:
			req := 0.908
			neighborMax := 1.0
			if i > 0 && provisionalSpeed[i-1] > neighborMax {
				neighborMax = provisionalSpeed[i-1]
			}
			if i+1 < len(fitted) && provisionalSpeed[i+1] > neighborMax {
				neighborMax = provisionalSpeed[i+1]
			}
			if neighborMax > 1.03 {
				lifted := math.Min(0.96, math.Max(0.908, neighborMax-softAdjJumpTarget))
				req = RoundSpeed4(math.Max(speedMin, lifted))
			}
			item.SpeedFactor = req
			item.EffectiveSpeed = req
			item.FittedDuration = RoundMillis(item.ActualDuration / req)
			if IsPostFitUnderrun(slot, item.FittedDuration) {
				item.IssueState = IssueStateUnderrun
				report.UnderrunCount++
			} else {
				item.IssueState = IssueStateOK
			}
			slack := math.Max(0, slot-item.FittedDuration)
			onsetOffset := math.Min(0.080, slack*0.25)
			placedStart := math.Max(lastEnd, item.OriginalStart+onsetOffset)
			if placedStart+item.FittedDuration > item.OriginalEnd+timelineComparisonEpsilon {
				placedStart = math.Max(lastEnd, item.OriginalEnd-item.FittedDuration)
			}
			item.NewStart = RoundMillis(placedStart)
			item.NewEnd = RoundMillis(placedStart + item.FittedDuration)
		}

		if item.NewStart+timelineComparisonEpsilon < lastEnd {
			return nil, report, fmt.Errorf("subtitle %d audio overlaps previous segment: start %.3f previous end %.3f", item.Index, item.NewStart, lastEnd)
		}
		lastEnd = item.NewEnd
		if item.SpeedFactor > report.MaxSpeedFactor {
			report.MaxSpeedFactor = item.SpeedFactor
		}
		report.RewriteCount += item.RewriteAttempts
		if len(item.CueIndexes) > 1 {
			report.SemanticMergeCount++
		}
	}
	return fitted, report, nil
}

func RoundSpeed4(v float64) float64 {
	return math.Round(v*10000.0) / 10000.0
}

func NormalizeTimingConfig(cfg Config) Config {
	defaults := DefaultConfig()
	if cfg.MaxTimingOverrunRatio <= 0 {
		cfg.MaxTimingOverrunRatio = defaults.MaxTimingOverrunRatio
	}
	return cfg
}

func FitTimeline(plan []PlanItem, chunks []Chunk, cfg Config) ([]PlanItem, []Chunk, Report, error) {
	cfg = normalizeSpeedConfig(cfg)
	if !(cfg.SpeedMin > 0 && cfg.SpeedMin <= cfg.SpeedAccept && cfg.SpeedAccept <= cfg.SpeedMax) {
		return nil, nil, Report{}, fmt.Errorf("invalid speed config: min %.2f accept %.2f max %.2f", cfg.SpeedMin, cfg.SpeedAccept, cfg.SpeedMax)
	}

	fitted := append([]PlanItem(nil), plan...)
	fittedChunks := append([]Chunk(nil), chunks...)
	report := Report{}

	for chunkIndex, chunk := range fittedChunks {
		available := chunk.End - chunk.Start
		if available <= 0 {
			return nil, nil, report, fmt.Errorf("chunk %d has non-positive duration: %.3f", chunk.ID, available)
		}

		actual, err := chunkActualDuration(fitted, chunk)
		if err != nil {
			return nil, nil, report, err
		}

		speed := 1.0
		if actual > available {
			speed = actual / available
		}
		if speed > report.MaxSpeedFactor {
			report.MaxSpeedFactor = speed
		}
		if speed > cfg.SpeedAccept {
			report.Warnings = append(report.Warnings, fmt.Sprintf("chunk %d speed %.2f exceeds acceptable %.2f", chunk.ID, speed, cfg.SpeedAccept))
		}
		if speed > cfg.SpeedMax {
			report.Warnings = append(report.Warnings, fmt.Sprintf("chunk %d speed %.2f exceeds max %.2f", chunk.ID, speed, cfg.SpeedMax))
		}
		appliedSpeed := speed
		if appliedSpeed < cfg.SpeedMin {
			appliedSpeed = cfg.SpeedMin
		}
		fittedChunks[chunkIndex].SpeedFactor = appliedSpeed

		durations := allocateChunkDurations(fitted, chunk, actual, appliedSpeed)
		cursor := chunk.Start
		for i, idx := range chunk.Items {
			duration := durations[i]
			fitted[idx].NewStart = cursor
			fitted[idx].NewEnd = cursor + duration
			fitted[idx].SpeedFactor = appliedSpeed
			cursor = fitted[idx].NewEnd
		}

		if cursor > chunk.End+0.6 {
			report.Warnings = append(report.Warnings, fmt.Sprintf("chunk %d overflows by %.2fs", chunk.ID, cursor-chunk.End))
		}
	}

	return fitted, fittedChunks, report, nil
}

func chunkActualDuration(plan []PlanItem, chunk Chunk) (float64, error) {
	if chunk.ActualDuration > 0 {
		for itemIndex, idx := range chunk.Items {
			if idx < 0 || idx >= len(plan) {
				return 0, fmt.Errorf("chunk %d references plan item %d out of range", chunk.ID, itemIndex)
			}
		}
		return chunk.ActualDuration, nil
	}

	actual := 0.0
	for itemIndex, idx := range chunk.Items {
		if idx < 0 || idx >= len(plan) {
			return 0, fmt.Errorf("chunk %d references plan item %d out of range", chunk.ID, itemIndex)
		}
		if plan[idx].ActualDuration <= 0 {
			return 0, fmt.Errorf("chunk %d item %d references plan index %d with non-positive actual duration: %.3f", chunk.ID, itemIndex, idx, plan[idx].ActualDuration)
		}
		actual += plan[idx].ActualDuration
	}
	return actual, nil
}

func allocateChunkDurations(plan []PlanItem, chunk Chunk, actual, speed float64) []float64 {
	durations := make([]float64, len(chunk.Items))
	if len(chunk.Items) == 0 {
		return durations
	}
	if speed <= 0 {
		speed = 1
	}

	total := actual / speed
	weights := make([]float64, len(chunk.Items))
	weightSum := 0.0
	useItemActual := chunk.ActualDuration <= 0
	for i, idx := range chunk.Items {
		weight := 0.0
		if useItemActual {
			weight = plan[idx].ActualDuration
		}
		if weight <= 0 {
			weight = plan[idx].EstimatedDuration
		}
		if weight <= 0 {
			weight = float64(len([]rune(strings.TrimSpace(plan[idx].SpokenText))))
		}
		if weight <= 0 {
			weight = 1
		}
		weights[i] = weight
		weightSum += weight
	}
	if weightSum <= 0 {
		even := total / float64(len(durations))
		for i := range durations {
			durations[i] = even
		}
		return durations
	}
	for i, weight := range weights {
		durations[i] = total * weight / weightSum
	}
	return durations
}

func normalizeSpeedConfig(cfg Config) Config {
	defaults := DefaultConfig()
	if cfg.SpeedMin <= 0 {
		cfg.SpeedMin = defaults.SpeedMin
	}
	if cfg.SpeedAccept <= 0 {
		cfg.SpeedAccept = defaults.SpeedAccept
	}
	if cfg.SpeedMax <= 0 {
		cfg.SpeedMax = defaults.SpeedMax
	}
	return cfg
}
