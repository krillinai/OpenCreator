package subtitlecore

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"krillin-ai/internal/jsonvalue"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/clipperhouse/uax29/v2/graphemes"
)

//go:embed paired_translation_length_repair.txt
var pairedTranslationLengthRepairPrompt string

func longestPairedSegment(sentence PairedSentence) int {
	longest := 0
	for _, side := range [][]string{sentence.Source, sentence.Target} {
		for _, text := range side {
			longest = max(longest, SubtitleTargetLength(text))
		}
	}
	return longest
}

// MechanicallySplitPairedText is the last layout fallback after the complete
// translation has been frozen. It keeps both authoritative strings intact and
// cuts only at grapheme boundaries; natural phrase boundaries are deliberately
// not part of this fallback's contract.
func MechanicallySplitPairedText(source, target string, limit int) ([]PairedTranslationSegment, bool) {
	return mechanicallySplitPair(source, target, limit, limit)
}
func mechanicallySplitPair(source, target string, sourceLimit, targetLimit int) ([]PairedTranslationSegment, bool) {
	if sourceLimit < 1 || targetLimit < 1 || !HasSubtitleContent(source) || !HasSubtitleContent(target) {
		return nil, false
	}
	parts := max(2, max((SubtitleTargetLength(source)+sourceLimit-1)/sourceLimit, (SubtitleTargetLength(target)+targetLimit-1)/targetLimit))
	sources, ok := MechanicallySplitText(source, parts, sourceLimit)
	if !ok {
		return nil, false
	}
	targets, ok := MechanicallySplitText(target, parts, targetLimit)
	if !ok {
		return nil, false
	}
	result := make([]PairedTranslationSegment, parts)
	for i := range result {
		result[i] = PairedTranslationSegment{Source: sources[i], Target: targets[i]}
	}
	return result, true
}

func isMechanicalWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r) || r == '\'' || r == '’'
}

func mechanicalBoundaryTier(text string, pos int) int {
	prevRune, _ := utf8.DecodeLastRuneInString(text[:pos])
	nextRune, _ := utf8.DecodeRuneInString(text[pos:])
	if unicode.IsSpace(prevRune) && !unicode.IsSpace(nextRune) {
		return 0
	}
	if unicode.IsSpace(nextRune) || (strings.ContainsRune(",.;:!?，。；：！？、—–-)]}》」』】", prevRune) && !isMechanicalWordRune(nextRune)) {
		return 1
	}
	if !(isMechanicalWordRune(prevRune) && isMechanicalWordRune(nextRune)) {
		return 2
	}
	return 3
}

func MechanicallySplitText(text string, parts, limit int) ([]string, bool) {
	if parts < 2 {
		return nil, false
	}
	boundaries := []int{0}
	iter := graphemes.FromString(text)
	for iter.Next() {
		boundaries = append(boundaries, iter.End())
	}
	total := len(boundaries) - 1
	if total < parts || total > parts*limit {
		return nil, false
	}
	cuts := make([]int, parts+1)
	cuts[0], cuts[parts] = 0, total
	previous := 0
	for part := 1; part < parts; part++ {
		minimum := previous + 1
		maximum := total - (parts - part)
		desired := total * part / parts
		best := -1
		bestTier := 4
		bestDistance := total + 1
		for candidate := minimum; candidate <= maximum; candidate++ {
			if candidate-previous > limit || total-candidate > (parts-part)*limit ||
				!HasSubtitleContent(text[boundaries[previous]:boundaries[candidate]]) ||
				!HasSubtitleContent(text[boundaries[candidate]:]) {
				continue
			}
			tier := mechanicalBoundaryTier(text, boundaries[candidate])
			distance := candidate - desired
			if distance < 0 {
				distance = -distance
			}
			if tier < bestTier || (tier == bestTier && distance < bestDistance) {
				best, bestTier, bestDistance = candidate, tier, distance
			}
		}
		if best < 0 {
			return nil, false
		}
		cuts[part], previous = best, best
	}
	result := make([]string, parts)
	for i := range result {
		result[i] = text[boundaries[cuts[i]]:boundaries[cuts[i+1]]]
		if !HasSubtitleContent(result[i]) || SubtitleTargetLength(result[i]) > limit {
			return nil, false
		}
	}
	return result, true
}

// 修复只插入切口；不审核或重新生成已冻结的译文。
func ValidatePairedLengthRepair(item PairedTranslationOutputSentence, source PairedTranslationSource) (PairedSentence, error) {
	result := PairedSentence{ID: item.ID, FullSource: source.Text, FullTarget: source.TargetText}
	for _, segment := range item.Segments {
		result.Source = append(result.Source, segment.Source)
		result.Target = append(result.Target, segment.Target)
	}
	if item.ID != source.ID || len(item.Segments) < 2 {
		return result, fmt.Errorf("%s: return at least two segments under the supplied sentence_id", source.ID)
	}
	if item.FullTarget != "" && sourceTranslationChanged(source, item.FullTarget) || !PairedSentenceSegmentsValid(result, source.Text) {
		return result, fmt.Errorf("%s: preserve BOTH text and target_text completely, in order, with meaningful nonempty single-line pairs and intact graphemes", source.ID)
	}
	if longestPairedSegment(result) >= max(SubtitleTargetLength(source.Text), SubtitleTargetLength(source.TargetText)) {
		return result, fmt.Errorf("%s: split into shorter pairs; do not return the original overlong segment", source.ID)
	}
	return result, nil
}

type lengthCandidate struct {
	source   PairedTranslationSource
	sentence PairedSentence
}

func (t *Translator) RepairPairedLengths(ctx context.Context, input PairedTranslationInput, source PairedTranslationSource, sentence PairedSentence, requests map[string]int, attempts int, save func(PairedSentence, bool) error) (PairedSentence, error) {
	items := []lengthCandidate{{source, sentence}}
	err := t.repairLengths(ctx, input, items, requests, attempts, save)
	return items[0].sentence, err
}

// Only submit pairs that still exceed their limits. A parent consumes one
// request per attempt, even when several of its segments need new boundaries.
func (t *Translator) repairLengths(ctx context.Context, input PairedTranslationInput, candidates []lengthCandidate, requests map[string]int, attempts int, save func(PairedSentence, bool) error) error {
	acceptedLimit := t.targetLimit(input.MaxTargetChars)
	base := pairedTranslationLengthRepairPrompt
	if t.BatchLengthRepair {
		limits := fmt.Sprintf("Aim for these Unicode grapheme counts per segment, source: %d (hard ceiling %d), target: %d (hard ceiling %d)",
			input.MaxSourceChars, t.sourceLimit(input.MaxSourceChars), input.MaxTargetChars, acceptedLimit)
		base = strings.Replace(base, "Aim for at most {{TARGET_CHARS}} Unicode grapheme clusters per source or target segment. The acceptance ceiling is {{ACCEPTED_CHARS}}", limits, 1)
	} else {
		base = strings.NewReplacer("{{TARGET_CHARS}}", strconv.Itoa(input.MaxTargetChars), "{{ACCEPTED_CHARS}}", strconv.Itoa(acceptedLimit)).Replace(base)
	}
	feedback := ""
	outputFloor := 2048
	for attempt := 0; attempt < attempts; attempt++ {
		local := input
		local.Sentences = nil
		var parents []PairedTranslationSource
		maxTokens := 1024
	batch:
		for _, candidate := range candidates {
			source, sentence := candidate.source, candidate.sentence
			if requests[source.ID] >= TranslationSentenceRequestLimit {
				continue
			}
			start := len(local.Sentences)
			for i, text := range sentence.Source {
				if t.fitsPair(text, sentence.Target[i], input.MaxTargetChars) {
					continue
				}
				pair := PairedTranslationSource{ID: source.ID + "." + strconv.Itoa(i+1), Text: text, TargetText: sentence.Target[i]}
				if i > 0 {
					pair.Before = []string{sentence.Source[i-1]}
				} else {
					pair.Before = source.Before
				}
				if i+1 < len(sentence.Source) {
					pair.After = []string{sentence.Source[i+1]}
				} else {
					pair.After = source.After
				}
				local.Sentences = append(local.Sentences, pair)
				estimate := PairedTranslationResponseBudget(text, input.MaxTargetChars) + len(pair.TargetText)
				payload, _ := json.Marshal(local)
				if len(payload)+len(pairedTranslationLengthRepairPrompt)+2000 > firstPositive(t.RequestBytes, TranslationRequestBytes) || maxTokens+estimate > t.tokens(8192) {
					local.Sentences = local.Sentences[:len(local.Sentences)-1]
					if t.BatchLengthRepair && len(local.Sentences) == 0 {
						// An oversized pair must not prevent later pairs from being repaired.
						continue
					}
					break batch
				}
				if len(local.Sentences) == start+1 {
					parents = append(parents, source)
				}
				maxTokens += estimate
			}
		}
		if len(local.Sentences) == 0 {
			break
		}
		payload, _ := json.Marshal(local)
		prompt := base + "\nInput JSON:\n" + string(payload) + feedback
		response, err := t.requestTranslation(ctx, prompt, max(outputFloor, maxTokens), parents, requests)
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if t.fatal(err) {
				return err
			}
			if t.translationOutputError(err) {
				outputFloor = min(8192, max(outputFloor, maxTokens)*2)
				feedback = "\nPrevious response was truncated or empty. Return only the complete requested JSON."
				continue
			}
			break
		}
		var output PairedTranslationOutput
		if err := json.Unmarshal([]byte(jsonvalue.ExtractJSONObject(response, "sentences")), &output); err != nil {
			feedback = "\nPrevious response was invalid JSON. Return the complete requested JSON."
			continue
		}
		items := make(map[string]PairedTranslationOutputSentence)
		duplicates := make(map[string]bool)
		for _, item := range output.Sentences {
			if _, exists := items[item.ID]; exists {
				duplicates[item.ID] = true
			}
			items[item.ID] = item
		}
		replacements := make(map[string]PairedSentence)
		var issues []string
		for _, pair := range local.Sentences {
			item, exists := items[pair.ID]
			if !exists || duplicates[pair.ID] {
				issues = append(issues, pair.ID+": missing or duplicate sentence_id")
				continue
			}
			repaired, err := ValidatePairedLengthRepair(item, pair)
			if err != nil {
				issues = append(issues, err.Error())
				continue
			}
			replacements[pair.ID] = repaired
		}
		for k, candidate := range candidates {
			sentence := candidate.sentence
			changed := false
			next := sentence
			next.Source, next.Target = nil, nil
			for i := range sentence.Source {
				if repaired, ok := replacements[candidate.source.ID+"."+strconv.Itoa(i+1)]; ok {
					changed = true
					next.Source = append(next.Source, repaired.Source...)
					next.Target = append(next.Target, repaired.Target...)
				} else {
					next.Source = append(next.Source, sentence.Source[i])
					next.Target = append(next.Target, sentence.Target[i])
				}
			}
			if !changed {
				continue
			}
			next.LayoutFallback = !t.withinLimit(next, input.MaxTargetChars)
			if err := save(next, false); err != nil {
				return err
			}
			candidates[k].sentence = next
		}
		feedback = ""
		if len(issues) > 0 {
			t.TranslationNotice(fmt.Sprintf("第%s句局部拆分校验失败：%s", parents[0].ID, SubtitleTextPreview(strings.Join(issues, "\n"), 1500)))
			feedback = "\nPrevious local validation issues:\n" + SubtitleTextPreview(strings.Join(issues, "\n"), 1500)
		}
	}
	for i, item := range candidates {
		repaired, err := t.finishLengthRepair(input, item.source, item.sentence, save)
		if err != nil {
			return err
		}
		candidates[i].sentence = repaired
	}
	return nil
}

func (t *Translator) finishLengthRepair(input PairedTranslationInput, source PairedTranslationSource, sentence PairedSentence, save func(PairedSentence, bool) error) (PairedSentence, error) {
	if !t.withinLimit(sentence, input.MaxTargetChars) {
		mechanical := sentence
		mechanical.Source, mechanical.Target = nil, nil
		mechanicalApplied := false
		for i := range sentence.Source {
			if t.fitsPair(sentence.Source[i], sentence.Target[i], input.MaxTargetChars) {
				mechanical.Source = append(mechanical.Source, sentence.Source[i])
				mechanical.Target = append(mechanical.Target, sentence.Target[i])
				continue
			}
			parts, ok := mechanicallySplitPair(sentence.Source[i], sentence.Target[i], t.sourceLimit(input.MaxTargetChars), t.targetLimit(input.MaxTargetChars))
			if !ok {
				mechanical.Source = append(mechanical.Source, sentence.Source[i])
				mechanical.Target = append(mechanical.Target, sentence.Target[i])
				continue
			}
			mechanicalApplied = true
			for _, part := range parts {
				mechanical.Source = append(mechanical.Source, part.Source)
				mechanical.Target = append(mechanical.Target, part.Target)
			}
		}
		if mechanicalApplied {
			mechanical.LayoutFallback = true
			if err := save(mechanical, false); err != nil {
				return sentence, err
			}
			sentence = mechanical
			t.TranslationNotice(fmt.Sprintf("第%s句模型拆分未通过硬校验，已按字素边界机械拆分；完整译文保留，语义质量降级", source.ID))
		}
	}
	if !t.withinLimit(sentence, input.MaxTargetChars) {
		t.TranslationNotice(fmt.Sprintf("第%s句局部拆分仍无法全部满足长度上限；已保留完整译文并按单行交付", source.ID))
	}
	return sentence, nil
}
