package dubbingcore

import (
	"krillin-ai/internal/types"
	"math"
	"sort"
	"strings"
)

const timelineComparisonEpsilon = 1e-6

type MergeCandidate struct {
	Left, Right int
	predicted   float64
}

func MergeCandidates(plan []PlanItem, i int, cfg Config, mergeLang types.StandardLanguageCode) ([]MergeCandidate, float64) {
	maxRatio := 1 + NormalizeTimingConfig(cfg).MaxTimingOverrunRatio
	maxChars := cfg.MaxSubtitleChars
	if maxChars <= 0 {
		maxChars = DefaultMaxSubtitleChars
	}
	mergeMaxChars := maxChars
	if mergeLang != "" && types.LanguageUsesWordSpaces(mergeLang) {
		mergeMaxChars = maxChars * 2
	}
	sourceHasPunct := false
	for _, item := range plan {
		if hasSentenceEnd(item.SourceText) {
			sourceHasPunct = true
			break
		}
	}
	gapTolerance := cfg.GapTolerance
	if gapTolerance < 0 {
		gapTolerance = DefaultConfig().GapTolerance
	}
	_, hardMaxSpeed := NormalizeHardSpeedBounds(cfg)
	if maxRatio > hardMaxSpeed {
		maxRatio = hardMaxSpeed
	}

	if plan[i].ActualDuration/PlanSlot(plan[i]) <= maxRatio+timelineComparisonEpsilon {
		return nil, maxRatio
	}
	candidates := make([]MergeCandidate, 0, 2)
	for _, neighbor := range []int{i - 1, i + 1} {
		if neighbor < 0 || neighbor >= len(plan) {
			continue
		}
		Left, Right := i, neighbor
		if Left > Right {
			Left, Right = Right, Left
		}
		a, b := plan[Left], plan[Right]
		shortContinuation := Right == i && PlanSlot(plan[i]) <= 1.0
		if len(a.CueIndexes) != 1 || len(b.CueIndexes) != 1 ||
			a.ProtectedAfter || b.ProtectedBefore ||
			b.OriginalEnd-a.OriginalStart > 10.0 ||
			b.OriginalStart-a.OriginalEnd > gapTolerance ||
			((hasSentenceEnd(a.SpokenText) || hasSentenceEnd(a.SourceText)) && !shortContinuation) ||
			SubtitleLength(joinSpoken(a.SpokenText, b.SpokenText)) > mergeMaxChars {
			continue
		}
		// A two-cue merge cannot preserve a source sentence that continues
		// outside the pair; its missing clause would be lost to the model.
		if sourceHasPunct {
			if (Left > 0 && !hasSentenceEnd(plan[Left-1].SourceText) && !hasSentenceEnd(a.SourceText)) ||
				(Right+1 < len(plan) && !hasSentenceEnd(b.SourceText)) {
				continue
			}
		} else {
			if (Left > 0 && !hasSentenceEnd(boundaryText(plan[Left-1])) && !(shortContinuation && hasSentenceEnd(boundaryText(a)))) ||
				(Right+1 < len(plan) && !hasClauseOrSentenceEnd(boundaryText(b))) {
				continue
			}
		}
		predicted := (a.ActualDuration + b.ActualDuration) / (b.OriginalEnd - a.OriginalStart)
		candidates = append(candidates, MergeCandidate{Left, Right, predicted})
	}
	sort.Slice(candidates, func(a, b int) bool { return candidates[a].predicted < candidates[b].predicted })

	return candidates, maxRatio
}
func Combine(Left, Right PlanItem) PlanItem {
	combined := Left
	combined.CueIndexes = append(append([]int(nil), Left.CueIndexes...), Right.CueIndexes...)
	combined.OriginalEnd = Right.OriginalEnd
	combined.OriginalText = joinSpoken(Left.OriginalText, Right.OriginalText)
	combined.SourceText = joinSpoken(Left.SourceText, Right.SourceText)
	combined.CleanText = joinSpoken(Left.CleanText, Right.CleanText)
	combined.SpokenText = joinSpoken(Left.SpokenText, Right.SpokenText)
	combined.RewriteAttempts += Right.RewriteAttempts
	return combined
}
func PlanSlot(item PlanItem) float64 {
	return math.Max(item.OriginalEnd-item.OriginalStart, timelineComparisonEpsilon)
}

func joinSpoken(Left, Right string) string {
	return strings.TrimSpace(strings.TrimSpace(Left) + " " + strings.TrimSpace(Right))
}

func hasSentenceEnd(text string) bool {
	text = strings.TrimRight(strings.TrimSpace(text), " \t\n\r\"'”’）)]}")
	return strings.HasSuffix(text, ".") || strings.HasSuffix(text, "!") || strings.HasSuffix(text, "?") ||
		strings.HasSuffix(text, "。") || strings.HasSuffix(text, "！") || strings.HasSuffix(text, "？")
}

func boundaryText(item PlanItem) string {
	if trimmed := strings.TrimSpace(item.OriginalText); trimmed != "" {
		return trimmed
	}
	return item.SpokenText
}

func hasClauseOrSentenceEnd(text string) bool {
	if hasSentenceEnd(text) {
		return true
	}
	text = strings.TrimRight(strings.TrimSpace(text), " \t\n\r\"'”’）)]}")
	return strings.HasSuffix(text, ",") || strings.HasSuffix(text, "，") ||
		strings.HasSuffix(text, ";") || strings.HasSuffix(text, "；") ||
		strings.HasSuffix(text, ":") || strings.HasSuffix(text, "：")
}
