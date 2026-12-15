package dubbing

import (
	"context"
	"encoding/json"
	"fmt"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"unicode"
)

const (
	mvpBatchSize               = 6
	maxLLMRounds               = 2
	wsolaCompressHeadroom      = 0.015
	expandPostSlowSlackMinSec  = 0.250
)

func compressTriggerCeiling(speedMax float64) float64 {
	return math.Max(1.001, speedMax-wsolaCompressHeadroom)
}

func needsExpandAdaptation(origWin, actualDur, speedMin float64) bool {
	if origWin <= 0 || actualDur <= 0 || speedMin <= 0 {
		return false
	}
	return (actualDur/origWin) < speedMin-timelineComparisonEpsilon &&
		(origWin-actualDur/speedMin) > expandPostSlowSlackMinSec+timelineComparisonEpsilon
}

var (
	digitNumberPattern  = regexp.MustCompile(`\d+(?:\.\d+)?%?`)
	alphaWordPattern    = regexp.MustCompile(`[A-Za-z]+`)
	acronymTokenPattern = regexp.MustCompile(`\b[A-Z][A-Z0-9&/-]{1,}\b`)
	enNegationPattern   = regexp.MustCompile(`(?i)\b(?:not|no|never|without|cannot|can't|don't|doesn't|didn't|won't|wouldn't|shouldn't|isn't|aren't|wasn't|weren't)\b`)
	zhNegationPattern   = regexp.MustCompile(`不|没|别|无|非|未|无需|不必|难以`)
	hollowFillerPattern = regexp.MustCompile(`(?i)\b(?:well,?\s+you know|actually|basically|let me tell you|so yeah|needless to say|as a matter of fact)\b`)
	zhOrdinalPattern    = regexp.MustCompile(`第([一二三四五六七八九十]+)`)
	zhCountUnitPattern  = regexp.MustCompile(`([一二两三四五六七八九十]+)(年|个|次|天|倍|通道|小时|分钟|秒|点|成)`)
	htmlTagPattern      = regexp.MustCompile(`<[^>]+>`)
)

var enNumberWords = map[string]string{
	"zero": "0", "one": "1", "two": "2", "three": "3", "four": "4",
	"five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9",
	"ten": "10", "eleven": "11", "twelve": "12", "thirteen": "13",
	"fourteen": "14", "fifteen": "15", "sixteen": "16", "seventeen": "17",
	"eighteen": "18", "nineteen": "19", "twenty": "20", "thirty": "30",
	"forty": "40", "fifty": "50", "sixty": "60", "seventy": "70",
	"eighty": "80", "ninety": "90", "hundred": "100",
}

var zhNumeralDigits = map[string]string{
	"一": "1", "二": "2", "三": "3", "四": "4", "五": "5",
	"六": "6", "七": "7", "八": "8", "九": "9", "十": "10",
}

var allowedAcronymVariants = map[string][]string{
	"R&D": {"r&d", "r and d", "research and development"},
}

func isCJKLanguage(lang types.StandardLanguageCode) bool {
	if lang == types.LanguageNameSimplifiedChinese || lang == types.LanguageNameTraditionalChinese ||
		lang == types.LanguageNameJapanese || lang == types.LanguageNameKorean || lang == types.LanguageNameThai {
		return true
	}
	return false
}

func ExtractNormalizedNumbers(text string, lang types.StandardLanguageCode) []string {
	var tokens []string
	tokens = append(tokens, digitNumberPattern.FindAllString(text, -1)...)
	if !isCJKLanguage(lang) {
		for _, w := range alphaWordPattern.FindAllString(strings.ToLower(text), -1) {
			if norm, ok := enNumberWords[w]; ok {
				tokens = append(tokens, norm)
			}
		}
	} else {
		for _, m := range zhOrdinalPattern.FindAllStringSubmatch(text, -1) {
			if d, ok := zhNumeralDigits[m[1]]; ok {
				tokens = append(tokens, d)
			} else {
				tokens = append(tokens, m[0])
			}
		}
		for _, m := range zhCountUnitPattern.FindAllStringSubmatch(text, -1) {
			raw := strings.ReplaceAll(m[1], "两", "二")
			if d, ok := zhNumeralDigits[raw]; ok {
				tokens = append(tokens, d)
			} else {
				tokens = append(tokens, raw)
			}
		}
	}
	sort.Strings(tokens)
	return tokens
}

func extractTechnicalAcronyms(text string) []string {
	seen := map[string]struct{}{}
	for _, tok := range acronymTokenPattern.FindAllString(text, -1) {
		if tok == "I'M" || tok == "OK" {
			continue
		}
		cnt := 0
		for _, r := range tok {
			if unicode.IsUpper(r) || unicode.IsDigit(r) {
				cnt++
			}
		}
		if cnt >= 2 {
			seen[tok] = struct{}{}
		}
	}
	out := make([]string, 0, len(seen))
	for k := range seen {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func hasCJKRunes(text string) bool {
	for _, r := range text {
		if unicode.Is(unicode.Han, r) || unicode.Is(unicode.Hiragana, r) || unicode.Is(unicode.Katakana, r) || unicode.Is(unicode.Hangul, r) {
			return true
		}
	}
	return false
}

func hasRepeatedCJKNgram(text string) bool {
	hanRunes := make([]rune, 0, len(text))
	for _, r := range text {
		if unicode.Is(unicode.Han, r) {
			hanRunes = append(hanRunes, r)
		} else {
			if sliceHasAdjacentRepeat(hanRunes) {
				return true
			}
			hanRunes = hanRunes[:0]
		}
	}
	return sliceHasAdjacentRepeat(hanRunes)
}

func sliceHasAdjacentRepeat(runes []rune) bool {
	for n := 2; n <= 4; n++ {
		if len(runes) < n*2 {
			continue
		}
		for i := 0; i <= len(runes)-n*2; i++ {
			if slices.Equal(runes[i:i+n], runes[i+n:i+n*2]) {
				return true
			}
		}
	}
	return false
}

// ValidateRewriteCandidate enforces script consistency, fact/number/acronym preservation,
// negation polarity parity, and anti-repetition / anti-filler guardrails.
func ValidateRewriteCandidate(sourceText, origTargetText, candidate string, lang types.StandardLanguageCode) error {
	cand := normalizeOptimizerText(candidate)
	if cand == "" || strings.ContainsAny(cand, "\r\n") {
		return fmt.Errorf("empty_or_multiline")
	}
	if htmlTagPattern.MatchString(cand) {
		return fmt.Errorf("ssml_or_html_tag")
	}

	if isCJKLanguage(lang) {
		countCJK := func(s string) int {
			n := 0
			for _, r := range s {
				if unicode.Is(unicode.Han, r) || unicode.Is(unicode.Hiragana, r) || unicode.Is(unicode.Katakana, r) || unicode.Is(unicode.Hangul, r) {
					n++
				}
			}
			return n
		}
		origHan := countCJK(origTargetText)
		minHan := 2
		if origHan == 1 {
			minHan = 1
		}
		if origHan > 0 && countCJK(cand) < minHan {
			return fmt.Errorf("missing_cjk_script")
		}
	} else if !hasCJKRunes(origTargetText) && hasCJKRunes(cand) {
		return fmt.Errorf("unexpected_cjk_in_latin_target")
	}

	origNums := ExtractNormalizedNumbers(origTargetText, lang)
	if len(origNums) > 0 {
		candNums := ExtractNormalizedNumbers(cand, lang)
		used := make([]bool, len(candNums))
		for _, need := range origNums {
			found := false
			for j, have := range candNums {
				if !used[j] && have == need {
					used[j] = true
					found = true
					break
				}
			}
			if !found {
				return fmt.Errorf("number_mismatch:%v!=%v", origNums, candNums)
			}
		}
	}

	candLower := strings.ToLower(cand)
	for _, acr := range extractTechnicalAcronyms(origTargetText) {
		variants, ok := allowedAcronymVariants[acr]
		if !ok {
			variants = []string{strings.ToLower(acr)}
		}
		matched := false
		for _, v := range variants {
			if strings.Contains(candLower, v) {
				matched = true
				break
			}
		}
		if !matched {
			return fmt.Errorf("missing_acronym:%s", acr)
		}
	}

	if !isCJKLanguage(lang) {
		origNeg := enNegationPattern.MatchString(origTargetText)
		candNeg := enNegationPattern.MatchString(cand)
		srcNeg := zhNegationPattern.MatchString(sourceText)
		if origNeg != candNeg && !(candNeg && !origNeg && srcNeg) {
			return fmt.Errorf("negation_polarity_changed")
		}
		if hollowFillerPattern.MatchString(cand) && !hollowFillerPattern.MatchString(origTargetText) {
			return fmt.Errorf("hollow_filler_added")
		}
		words := regexp.MustCompile(`[a-z0-9']+`).FindAllString(candLower, -1)
		for i := 0; i+1 < len(words); i++ {
			a, b := words[i], words[i+1]
			if a == b && len(a) >= 2 {
				return fmt.Errorf("consecutive_duplicate_word:%s", a)
			}
			ra, rb := []rune(a), []rune(b)
			if len(ra) >= 5 && len(rb) >= 5 {
				common := 0
				for common < len(ra) && common < len(rb) && ra[common] == rb[common] {
					common++
				}
				if common >= 5 {
					return fmt.Errorf("consecutive_root_repetition:%s_%s", a, b)
				}
			}
		}
	} else {
		origNeg := zhNegationPattern.MatchString(origTargetText)
		candNeg := zhNegationPattern.MatchString(cand)
		srcNeg := enNegationPattern.MatchString(sourceText)
		if origNeg != candNeg && !(candNeg && !origNeg && srcNeg) {
			return fmt.Errorf("negation_polarity_changed")
		}
		if hasRepeatedCJKNgram(cand) {
			return fmt.Errorf("consecutive_cjk_repetition")
		}
	}
	return nil
}

type batchAdaptFeedback struct {
	PreviousCandidate string `json:"previous_candidate,omitempty"`
	MeasuredMS        int64  `json:"measured_1x_ms,omitempty"`
	Outcome           string `json:"outcome"`
}

type batchAdaptItemInput struct {
	UnitID         string              `json:"unit_id"`
	Mode           string              `json:"mode"`
	SourceText     string              `json:"source_text,omitempty"`
	OrigTargetText string              `json:"orig_target_text"`
	CurrentText    string              `json:"current_text"`
	PreviousText   string              `json:"previous_text,omitempty"`
	NextText       string              `json:"next_text,omitempty"`
	TargetWindowMS int64               `json:"target_window_ms"`
	MeasuredMS     int64               `json:"measured_1x_ms"`
	MaxAllowed1xMS int64               `json:"max_allowed_1x_ms,omitempty"`
	MinTarget1xMS  int64               `json:"min_target_1x_ms,omitempty"`
	CurrentUnits   int                 `json:"current_spoken_units"`
	MinTargetUnits int                 `json:"min_target_spoken_units"`
	MaxTargetUnits int                 `json:"max_target_spoken_units"`
	RoundFeedback  *batchAdaptFeedback `json:"round1_feedback,omitempty"`
}

type batchAdaptResponse struct {
	Items []struct {
		UnitID     string `json:"unit_id"`
		TargetText string `json:"target_text"`
	} `json:"items"`
}

func computeTargetUnitsRange(origWindow, borrowedWindow, measured1x float64, mode, text string, lang types.StandardLanguageCode, round int) (int, int, int) {
	curUnits := estimateSpokenUnits(text, lang)
	if measured1x <= 0 {
		measured1x = 0.001
	}
	if mode == "compress" {
		tgtWin := math.Max(0.05, borrowedWindow)
		lowRatio, highRatio := 0.86, 0.98
		if round >= 2 {
			lowRatio, highRatio = 0.80, 0.93
		}
		minU := maxInt(1, int(math.Floor(float64(curUnits)*(tgtWin*lowRatio)/measured1x)))
		maxU := maxInt(minU, min(curUnits-1, int(math.Floor(float64(curUnits)*(tgtWin*highRatio)/measured1x))))
		if round >= 2 && curUnits >= 5 && measured1x > tgtWin*1.12 {
			maxU = maxInt(minU, min(maxU, curUnits-2))
		}
		return curUnits, minU, maxU
	}
	tgtWin := math.Max(0.05, origWindow)
	needRatio := (tgtWin * 0.95) / measured1x
	minU := maxInt(curUnits+1, int(math.Ceil(float64(curUnits)*math.Min(1.30, (tgtWin*0.91)/measured1x))))
	maxU := maxInt(minU+1, int(math.Ceil(float64(curUnits)*math.Min(1.42, needRatio*1.05))))
	return curUnits, minU, maxU
}

// AdaptOutOfBandBatched performs measured-driven batched contextual bidirectional adaptation
// for segments falling outside [speedMin, speedMax], retaining best valid candidates across up to 2 rounds.
func (r *Runner) AdaptOutOfBandBatched(
	ctx context.Context,
	plan []PlanItem,
	optimizer *LLMOptimizer,
	segmentsDir string,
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

	type adaptTask struct {
		index       int
		mode        string
		priorityKey int
		gapMS       int64
	}
	var initialTasks []adaptTask
	for i, item := range plan {
		origWin := math.Max(0.05, item.OriginalEnd-item.OriginalStart)
		borrWin := borrowedWindowDuration(item)
		if item.ActualDuration <= 0 {
			continue
		}
		borrRatio := item.ActualDuration / borrWin
		if borrRatio > compressMax+timelineComparisonEpsilon {
			initialTasks = append(initialTasks, adaptTask{
				index:       i,
				mode:        "compress",
				priorityKey: 0,
				gapMS:       int64(math.Round((item.ActualDuration - borrWin) * 1000)),
			})
		} else if needsExpandAdaptation(origWin, item.ActualDuration, speedMin) {
			gapMS := int64(math.Round((origWin - item.ActualDuration) * 1000))
			prio := 2
			if gapMS >= 500 {
				prio = 1
			}
			initialTasks = append(initialTasks, adaptTask{
				index:       i,
				mode:        "expand",
				priorityKey: prio,
				gapMS:       gapMS,
			})
		}
	}
	if len(initialTasks) == 0 {
		return plan, nil
	}

	sort.SliceStable(initialTasks, func(i, j int) bool {
		if initialTasks[i].priorityKey != initialTasks[j].priorityKey {
			return initialTasks[i].priorityKey < initialTasks[j].priorityKey
		}
		return initialTasks[i].gapMS > initialTasks[j].gapMS
	})

	modeByIdx := make(map[int]string, len(initialTasks))
	activeIndices := make([]int, 0, len(initialTasks))
	for _, t := range initialTasks {
		modeByIdx[t.index] = t.mode
		activeIndices = append(activeIndices, t.index)
	}

	out := append([]PlanItem(nil), plan...)
	feedbackByIdx := make(map[int]*batchAdaptFeedback)
	candidateDir := filepath.Join(segmentsDir, "rewrite_candidates")

	for round := 1; round <= maxRounds && len(activeIndices) > 0; round++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		payloadByIdx := make(map[int]batchAdaptItemInput, len(activeIndices))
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
			curU, minU, maxU := computeTargetUnitsRange(item.OriginalEnd-item.OriginalStart, borrowedWindowDuration(item), refMS, mode, refText, r.deps.Language, round)
			prevT, nextT := "", ""
			if idx > 0 {
				prevT = out[idx-1].SpokenText
			}
			if idx+1 < len(out) {
				nextT = out[idx+1].SpokenText
			}
			origWin := math.Max(0.05, item.OriginalEnd-item.OriginalStart)
			borrWin := borrowedWindowDuration(item)
			tgtWin := borrWin
			var maxAllowed1xMS, minTarget1xMS int64
			if mode == "compress" {
				maxAllowed1xMS = int64(math.Round(borrWin * compressMax * 1000))
			} else {
				tgtWin = origWin
				minTarget1xMS = int64(math.Round(origWin * speedMin * 1000))
			}
			uid := item.UnitID
			if uid == "" {
				uid = fmt.Sprintf("I%d", item.Index)
			}
			payloadByIdx[idx] = batchAdaptItemInput{
				UnitID:         uid,
				Mode:           mode,
				SourceText:     item.SourceText,
				OrigTargetText: item.OriginalText,
				CurrentText:    item.SpokenText,
				PreviousText:   prevT,
				NextText:       nextT,
				TargetWindowMS: int64(math.Round(tgtWin * 1000)),
				MeasuredMS:     int64(math.Round(item.ActualDuration * 1000)),
				MaxAllowed1xMS: maxAllowed1xMS,
				MinTarget1xMS:  minTarget1xMS,
				CurrentUnits:   curU,
				MinTargetUnits: minU,
				MaxTargetUnits: maxU,
				RoundFeedback:  fb,
			}
		}

		proposedByIdx := make(map[int]string, len(activeIndices))
		for start := 0; start < len(activeIndices); start += mvpBatchSize {
			end := min(start+mvpBatchSize, len(activeIndices))
			chunkIdxs := activeIndices[start:end]
			chunkInputs := make([]batchAdaptItemInput, len(chunkIdxs))
			for k, idx := range chunkIdxs {
				chunkInputs[k] = payloadByIdx[idx]
			}
			mapped, callErr := callLLMBatchAdapt(ctx, optimizer, chunkInputs, r.deps.Language, round)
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
				if retryMapped, retryErr := callLLMBatchAdapt(ctx, optimizer, retryInputs, r.deps.Language, round); retryErr == nil {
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
				if modeByIdx[idx] == "expand" {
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
			origWin := math.Max(0.05, out[idx].OriginalEnd-out[idx].OriginalStart)
			borrWin := borrowedWindowDuration(out[idx])

			adopted := false
			stillOut := false
			outcome := ""
			if mode == "compress" {
				adopted = cand.ActualDuration < out[idx].ActualDuration-timelineComparisonEpsilon
				outcome = "improved"
				if !adopted {
					outcome = fmt.Sprintf("no_duration_reduction:%.3fs>=%.3fs", cand.ActualDuration, out[idx].ActualDuration)
				}
				stillOut = (cand.ActualDuration / borrWin) > compressMax+timelineComparisonEpsilon
			} else {
				maxCap := math.Max(origWin, borrWin) * speedMax
				adopted = cand.ActualDuration > out[idx].ActualDuration+timelineComparisonEpsilon && cand.ActualDuration <= maxCap+timelineComparisonEpsilon
				if cand.ActualDuration > maxCap+timelineComparisonEpsilon {
					outcome = fmt.Sprintf("overshoot_1_10:%.3fs>%.3fs", cand.ActualDuration, maxCap)
				} else if cand.ActualDuration <= out[idx].ActualDuration+timelineComparisonEpsilon {
					outcome = fmt.Sprintf("no_duration_gain:%.3fs<=%.3fs", cand.ActualDuration, out[idx].ActualDuration)
				} else {
					outcome = "improved"
				}
				stillOut = needsExpandAdaptation(origWin, cand.ActualDuration, speedMin) || cand.ActualDuration > maxCap+timelineComparisonEpsilon
			}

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
					(mode == "expand" && needsExpandAdaptation(origWin, out[idx].ActualDuration, speedMin))
				if stillOut {
					measuredMS := int64(math.Round(out[idx].ActualDuration * 1000))
					if mode == "compress" {
						maxAllowedMS := int64(math.Round(borrWin * compressMax * 1000))
						needCutPct := maxInt(1, int(math.Ceil((out[idx].ActualDuration-borrWin*compressMax)/math.Max(0.001, out[idx].ActualDuration)*100)))
						outcome = fmt.Sprintf("still_too_long: measured %dms still exceeds max_allowed_1x_ms %dms (must cut ~%d%% more)", measuredMS, maxAllowedMS, needCutPct)
					} else {
						minTargetMS := int64(math.Round(origWin * speedMin * 1000))
						needAddPct := maxInt(1, int(math.Ceil((origWin*speedMin-out[idx].ActualDuration)/math.Max(0.001, out[idx].ActualDuration)*100)))
						outcome = fmt.Sprintf("still_too_short: measured %dms still below min_target_1x_ms %dms (need ~%d%% fuller phrasing)", measuredMS, minTargetMS, needAddPct)
					}
				}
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
	langName := types.GetStandardLanguageName(lang)
	if langName == "" {
		langName = string(lang)
	}
	roundNote := ""
	if round >= 2 {
		roundNote = "In Round 2: for compress items marked still_too_long or unchanged_or_missing, aggressively cut redundant modifiers (like possessive 'our', redundant 'scenarios/scenes', verbose noun phrases) so 1x duration fits <= max_allowed_1x_ms and spoken length <= max_target_spoken_units, while keeping EVERY number, decimal, unit, acronym, negation, and core noun. NEVER repeat current_text verbatim. For expand items marked still_too_short or unchanged_or_missing, use noticeably fuller natural spoken phrasing faithful to source_text inside [min_target_spoken_units, max_target_spoken_units]; if marked overshoot_1_10, dial back closer to min_target_spoken_units."
	}
	header := fmt.Sprintf(`Task: Isochronous spoken-dubbing text adaptation in %s (%s), Round %d.
Strict rules for EVERY item:
1. Keep factual faithfulness to source_text and orig_target_text: NEVER drop numbers, decimals, units, technical acronyms (CO2, R&D), negations, or modifiers like key color terms (e.g. "green filter"). Do NOT literally translate spoken ASR filler slips (like dangling "之后") when orig_target_text already reads cleanly.
2. mode=="compress": tighten wording concisely so spoken length drops into [min_target_spoken_units, max_target_spoken_units] naturally while keeping grammatical flow.
3. mode=="expand": expand smoothly using natural spoken phrasing or explicit wording implied by source_text into [min_target_spoken_units, max_target_spoken_units]. NEVER add hollow filler ("well you know", "actually", "basically") and NEVER repeat consecutive stems (e.g. "model modeling").
4. previous_text and next_text are read-only context.
%s
Output ONLY valid JSON on one line with array "items": {"items":[{"unit_id":"...","target_text":"..."}]}`, langName, lang, round, roundNote)

	body, err := json.Marshal(struct {
		Round          int                   `json:"round"`
		TargetLanguage string                `json:"target_language"`
		Items          []batchAdaptItemInput `json:"items"`
	}{
		Round:          round,
		TargetLanguage: string(lang),
		Items:          items,
	})
	if err != nil {
		return nil, err
	}
	resp, err := optimizer.complete(ctx, header+"\nInput JSON:\n"+string(body))
	if err != nil {
		return nil, err
	}
	var parsed batchAdaptResponse
	if err := json.Unmarshal([]byte(util.ExtractJSONObject(resp, "items")), &parsed); err != nil {
		return nil, err
	}
	mapped := make(map[string]string, len(parsed.Items))
	for _, entry := range parsed.Items {
		uid := strings.TrimSpace(entry.UnitID)
		txt := normalizeOptimizerText(entry.TargetText)
		if uid != "" && txt != "" {
			mapped[uid] = txt
		}
	}
	return mapped, nil
}
