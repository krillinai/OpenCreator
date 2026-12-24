package service

import (
	"context"
	"encoding/json"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"math"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/clipperhouse/uax29/v2/graphemes"
	"github.com/clipperhouse/uax29/v2/words"
	"go.uber.org/zap"
)

type sentenceSplitBudget struct {
	targetRunes  int
	minRunes     int
	hardMaxRunes int
	hardMaxBytes int
	outputLimit  int
}

const sentenceBoundarySplitPrompt = `Task split_long_sentence: find ONE natural sentence boundary inside searchable_text near its middle so an overlong unpunctuated transcript can be split cleanly before translation.

Input fields:
- language: source transcript language
- context_before: preceding text for meaning only (do NOT cut here)
- searchable_text: allowed region containing the cut point (do NOT rewrite or alter any text)
- context_after: following text for meaning only (do NOT cut here)

Rules:
- Choose a true complete sentence or independent thought boundary inside searchable_text. Never cut inside a word, number, decimal (such as 4.3), abbreviation, proper name, modifier-noun phrase, or subject-verb pair.
- Return exact adjacent snippets copied verbatim from around that single cut point: before is the 8-24 characters immediately BEFORE the cut (inside searchable_text), and after is the 8-24 characters immediately AFTER the cut.
- Do not output explanations or rewrite text. Return ONLY JSON: {"before":"exact text before cut","after":"exact text after cut"}.`

func budgetForSentenceSplit(originLang types.StandardLanguageCode, subtitleLimit int) sentenceSplitBudget {
	if subtitleLimit <= 0 {
		subtitleLimit = subtitleTargetLimit()
	}
	if !types.LanguageUsesWordSpaces(originLang) {
		return sentenceSplitBudget{
			targetRunes:  400,
			minRunes:     180,
			hardMaxRunes: 530,
			hardMaxBytes: translationSentenceBytes,
			outputLimit:  subtitleLimit,
		}
	}
	return sentenceSplitBudget{
		targetRunes:  800,
		minRunes:     400,
		hardMaxRunes: 1100,
		hardMaxBytes: translationSentenceBytes,
		outputLimit:  subtitleLimit,
	}
}

func fitsSentenceSplitBudget(text string, budget sentenceSplitBudget) bool {
	if text == "" {
		return true
	}
	return len(text) <= budget.hardMaxBytes &&
		utf8.RuneCountInString(text) <= budget.hardMaxRunes &&
		pairedTranslationResponseBudget(text, budget.outputLimit) <= translationOutputBudget
}

func (t *Translator) canUseContextBoundarySplit() bool {
	if t == nil || t.chatCompleter == nil {
		return false
	}
	if _, ok := t.chatCompleter.(budgetedChatCompleter); ok {
		return true
	}
	_, ok := t.chatCompleter.(contextChatCompleter)
	return ok
}

func (t *Translator) requestSentenceBoundarySplit(ctx context.Context, prompt string) (string, error) {
	if client, ok := t.chatCompleter.(budgetedChatCompleter); ok {
		return client.ChatCompletionContextWithMaxTokens(ctx, prompt, 256)
	}
	return chatCompletionWithContext(ctx, t.chatCompleter, prompt)
}

func (t *Translator) splitLongSentenceForBudget(ctx context.Context, text string, originLang types.StandardLanguageCode, limit int) ([]string, error) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return nil, nil
	}
	budget := budgetForSentenceSplit(originLang, limit)
	if fitsSentenceSplitBudget(trimmed, budget) {
		return []string{trimmed}, nil
	}
	if !t.canUseContextBoundarySplit() || ctx.Err() != nil {
		return splitTranslationSentenceForBudget(trimmed, budget.hardMaxBytes, limit)
	}

	remaining := trimmed
	var parts []string
	llmDisabled := false
	for !fitsSentenceSplitBudget(remaining, budget) {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if llmDisabled {
			tailParts, err := splitTranslationSentenceForBudget(remaining, budget.hardMaxBytes, limit)
			if err != nil {
				return nil, err
			}
			parts = append(parts, tailParts...)
			remaining = ""
			break
		}

		ends := graphemeEndOffsets(remaining)
		maxFitIdx := 0
		for j := 1; j < len(ends); j++ {
			candidate := strings.TrimSpace(remaining[:ends[j]])
			if candidate != "" && !fitsSentenceSplitBudget(candidate, budget) {
				break
			}
			maxFitIdx = j
		}
		if maxFitIdx == 0 {
			return splitTranslationSentenceForBudget(trimmed, budget.hardMaxBytes, limit)
		}

		effectiveMinRunes := min(budget.minRunes, max(1, maxFitIdx/2))
		targetIdx := min(budget.targetRunes, max(effectiveMinRunes, (maxFitIdx*3)/4))
		if targetIdx > maxFitIdx {
			targetIdx = maxFitIdx
		}
		searchRadius := 180
		if budget.targetRunes > 500 {
			searchRadius = 320
		}
		searchStartIdx := max(effectiveMinRunes, targetIdx-searchRadius)
		ctxBeforeIdx := max(0, searchStartIdx-120)
		ctxAfterIdx := min(len(ends)-1, maxFitIdx+120)

		minByte := ends[effectiveMinRunes]
		maxFitByte := ends[maxFitIdx]
		targetByte := ends[targetIdx]

		payload, _ := json.Marshal(struct {
			Language       string `json:"language"`
			ContextBefore  string `json:"context_before,omitempty"`
			SearchableText string `json:"searchable_text"`
			ContextAfter   string `json:"context_after,omitempty"`
		}{
			Language:       types.GetStandardLanguageName(originLang),
			ContextBefore:  strings.TrimSpace(remaining[ends[ctxBeforeIdx]:ends[searchStartIdx]]),
			SearchableText: remaining[ends[searchStartIdx]:maxFitByte],
			ContextAfter:   strings.TrimSpace(remaining[maxFitByte:ends[ctxAfterIdx]]),
		})

		reqCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		response, err := t.requestSentenceBoundarySplit(reqCtx, sentenceBoundarySplitPrompt+"\nInput JSON:\n"+string(payload))
		cancel()
		if err != nil {
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			if isFatalTranslationError(err) {
				return nil, err
			}
			log.GetLogger().Warn("LLM boundary split request failed; falling back to rule split", zap.Error(err))
			llmDisabled = true
			continue
		}

		var anchor struct {
			Before string `json:"before"`
			After  string `json:"after"`
		}
		if jsonErr := json.Unmarshal([]byte(util.ExtractJSONObject(response, "before")), &anchor); jsonErr != nil {
			anchor.Before, anchor.After = "", ""
		}

		wordEnds := wordEndOffsets(remaining)
		initialisms := subtitleInitialismPattern.FindAllStringIndex(remaining, -1)
		cut, ok := resolveLLMSplitAnchor(remaining, anchor.Before, anchor.After, minByte, maxFitByte, targetByte, ends, wordEnds, initialisms, originLang, budget)
		if !ok {
			log.GetLogger().Warn("LLM boundary anchor rejected or not found; falling back cleanly for chunk",
				zap.String("before", anchor.Before), zap.String("after", anchor.After))
			fallbackParts, fbErr := splitTranslationSentenceForBudget(remaining, budget.hardMaxBytes, limit)
			if fbErr != nil || len(fallbackParts) == 0 {
				return splitTranslationSentenceForBudget(trimmed, budget.hardMaxBytes, limit)
			}
			firstChunk := strings.TrimSpace(fallbackParts[0])
			parts = append(parts, firstChunk)
			rest, matched := strings.CutPrefix(strings.TrimSpace(remaining), firstChunk)
			if !matched {
				return splitTranslationSentenceForBudget(trimmed, budget.hardMaxBytes, limit)
			}
			remaining = strings.TrimSpace(rest)
			continue
		}

		left := strings.TrimSpace(remaining[:cut])
		right := strings.TrimSpace(remaining[cut:])
		log.GetLogger().Info("LLM semantic boundary split selected",
			zap.Int("leftRunes", utf8.RuneCountInString(left)),
			zap.Int("leftBytes", len(left)),
			zap.String("beforeTail", subtitleTextPreview(left[max(0, len(left)-24):], 48)),
			zap.String("afterHead", subtitleTextPreview(right, 48)))
		parts = append(parts, left)
		remaining = right
	}

	if remaining != "" {
		parts = append(parts, remaining)
	}
	if !subtitleSegmentsPreserveText(trimmed, parts) {
		return splitTranslationSentenceForBudget(trimmed, budget.hardMaxBytes, limit)
	}
	return parts, nil
}

func graphemeEndOffsets(text string) []int {
	ends := []int{0}
	iter := graphemes.FromString(text)
	for iter.Next() {
		ends = append(ends, iter.End())
	}
	return ends
}

func wordEndOffsets(text string) map[int]bool {
	offsets := make(map[int]bool)
	iter := words.FromString(text)
	for iter.Next() {
		offsets[iter.End()] = true
	}
	return offsets
}

func resolveLLMSplitAnchor(
	remaining, before, after string,
	minByte, maxFitByte, targetByte int,
	graphemeEnds []int,
	wordEnds map[int]bool,
	initialisms [][]int,
	originLang types.StandardLanguageCode,
	budget sentenceSplitBudget,
) (int, bool) {
	beforeCore := strings.TrimRightFunc(before, unicode.IsSpace)
	afterCore := strings.TrimLeftFunc(after, unicode.IsSpace)
	minAnchorRunes := 4
	if types.LanguageUsesWordSpaces(originLang) {
		minAnchorRunes = 6
	}
	if utf8.RuneCountInString(strings.TrimSpace(beforeCore)) < minAnchorRunes ||
		utf8.RuneCountInString(strings.TrimSpace(afterCore)) < minAnchorRunes {
		return 0, false
	}

	graphemeSet := graphemeEndSet(remaining)

	bestCut := 0
	bestDistance := math.MaxInt
	for searchFrom := 0; searchFrom < len(remaining); {
		idx := strings.Index(remaining[searchFrom:], beforeCore)
		if idx < 0 {
			break
		}
		matchStart := searchFrom + idx
		leftEnd := matchStart + len(beforeCore)
		wsEnd := leftEnd
		for wsEnd < len(remaining) {
			r, size := utf8.DecodeRuneInString(remaining[wsEnd:])
			if !unicode.IsSpace(r) {
				break
			}
			wsEnd += size
		}
		if strings.HasPrefix(remaining[wsEnd:], afterCore) {
			cut := leftEnd
			if cut >= minByte && cut <= maxFitByte &&
				isSafeSentenceSplitOffset(remaining, cut, wsEnd, graphemeSet, wordEnds, initialisms, originLang, budget) {
				dist := targetByte - cut
				if dist < 0 {
					dist = -dist
				}
				if dist < bestDistance {
					bestDistance = dist
					bestCut = cut
				}
			}
		}
		searchFrom = matchStart + 1
		_, step := utf8.DecodeRuneInString(remaining[matchStart:])
		if step > 1 {
			searchFrom = matchStart + step
		}
	}
	return bestCut, bestCut > 0
}

func graphemeEndSet(text string) map[int]bool {
	set := make(map[int]bool)
	iter := graphemes.FromString(text)
	for iter.Next() {
		set[iter.End()] = true
	}
	return set
}

func isLexicallySafeSplitOffset(
	text string,
	cut, nextNonSpace int,
	graphemeSet, wordEnds map[int]bool,
	initialisms [][]int,
	originLang types.StandardLanguageCode,
) bool {
	if cut <= 0 || cut >= len(text) || !graphemeSet[cut] {
		return false
	}
	left := strings.TrimSpace(text[:cut])
	right := strings.TrimSpace(text[cut:])
	if !hasSubtitleContent(left) || !hasSubtitleContent(right) {
		return false
	}
	if nextNonSpace == cut {
		if types.LanguageUsesWordSpaces(originLang) && !wordEnds[cut] {
			return false
		}
		lastLeft, _ := utf8.DecodeLastRuneInString(left)
		firstRight, _ := utf8.DecodeRuneInString(right)
		if strings.ContainsRune(",，、。.!！?？;；:：)）】》」』”’%％…", firstRight) {
			return false
		}
		if !unicode.IsPunct(lastLeft) && (firstRight == 'の' || firstRight == 'を' || (firstRight == '的' && !strings.HasPrefix(right, "的确"))) {
			return false
		}
		isASCIIAlpha := func(r rune) bool { return r < utf8.RuneSelf && unicode.IsLetter(r) }
		if isASCIIAlpha(lastLeft) && isASCIIAlpha(firstRight) {
			return false
		}
		if unicode.IsDigit(lastLeft) && (unicode.IsDigit(firstRight) || strings.ContainsRune("%％.,", firstRight)) {
			return false
		}
		if unicode.IsDigit(firstRight) && (lastLeft == '.' || lastLeft == ',') {
			prefixBeforeSep := left[:len(left)-1]
			beforeSep, _ := utf8.DecodeLastRuneInString(prefixBeforeSep)
			if unicode.IsDigit(beforeSep) {
				return false
			}
		}
	}
	index := sort.Search(len(initialisms), func(i int) bool { return initialisms[i][1] >= cut })
	if index < len(initialisms) && cut > initialisms[index][0] && cut < initialisms[index][1] {
		return false
	}
	if subtitleBoundaryContinuesAbbreviation(text, 0, cut, initialisms) {
		return false
	}
	return true
}

func isSafeSentenceSplitOffset(
	text string,
	cut, nextNonSpace int,
	graphemeSet, wordEnds map[int]bool,
	initialisms [][]int,
	originLang types.StandardLanguageCode,
	budget sentenceSplitBudget,
) bool {
	if !isLexicallySafeSplitOffset(text, cut, nextNonSpace, graphemeSet, wordEnds, initialisms, originLang) {
		return false
	}
	return fitsSentenceSplitBudget(strings.TrimSpace(text[:cut]), budget)
}
