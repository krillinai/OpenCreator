package subtitlecore

import (
	"context"
	"encoding/json"
	"krillin-ai/internal/jsonvalue"
	"krillin-ai/internal/types"
	"math"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

func formatSourceTokenTime(seconds float64) string {
	timestamp, _, _ := strings.Cut(FormatSRTTimeline(int64(math.Round(seconds*1000)), 0), " --> ")
	return timestamp
}

func WhisperSentenceTimingSpans(words []VttWord, text string) ([]SubtitleTimingSpan, error) {
	timedWords := append([]VttWord(nil), words...)
	for i := len(timedWords) - 2; i >= 0; i-- {
		word, next := &timedWords[i], &timedWords[i+1]
		if CompactSubtitleText(word.Text) == "" || CompactSubtitleText(next.Text) == "" {
			continue
		}
		start, end, err := ParseSRTTimeline(strings.ReplaceAll(word.Start+" --> "+word.End, ".", ","))
		if err != nil || start != end {
			continue
		}
		_, nextStart, err := ParseSRTTimeline(strings.ReplaceAll(word.Start+" --> "+next.Start, ".", ","))
		if err == nil && nextStart > start {
			// Keep the recognition timestamp, using at most 160 ms of the gap for a missing end.
			end := nextStart
			if end-start > 160 {
				end = start + 160
			}
			word.End, _, _ = strings.Cut(FormatSRTTimeline(end, 0), " --> ")
		}
	}
	return SubtitleWordTimingSpans(timedWords, text)
}

type SourceSentenceBoundary struct {
	End  string `json:"end"`
	Next string `json:"next,omitempty"`
}

type SourcePauseHint struct {
	Before string `json:"before"`
	After  string `json:"after"`
	MS     int64  `json:"ms"`
}

type SourceSentence struct {
	Text    string `json:"text"`
	StartMS int64  `json:"startMs"`
	EndMS   int64  `json:"endMs"`
}

type SourceSentenceComparison struct {
	OriginLanguage  string           `json:"originLanguage,omitempty"`
	TimingEstimated bool             `json:"timingEstimated"`
	SkippedReason   string           `json:"skippedReason,omitempty"`
	Before          []SourceSentence `json:"before"`
	After           []SourceSentence `json:"after"`
	FatalErr        error            `json:"-"`
}

const SourceSentencePrompt = `Task source_sentence_boundaries: mark ONLY the end of each complete semantic sentence in a speech transcript before sentence-level translation.

Important division of labor:
- Downstream translation translates each complete sentence as a whole and automatically splits long sentences into short subtitle cues (<= 60 chars). NEVER chop clauses into fragments just to make short subtitle lines.
- Spaces and short pauses in ASR transcripts frequently occur mid-clause due to breathing or acoustic chunking and are NOT sentence boundaries.
- pauses (optional, >= 250ms reliable pauses only) are clues, NOT mandatory split points: ignore pauses inside an unfinished sentence (subject waiting for predicate, verb waiting for object, conditional/temporal clause waiting for main clause, tightly chained pipeline steps), and still mark true sentence ends even when pauses omits them.

NEVER mark the end of a sentence:
- between a subject / topic introducer and its predicate (e.g., "这台机器的功能 | 是...");
- between a verb and its object / complement (e.g., "在底端可以看到 | 电路板");
- between a modifier/possessor and its noun or particle phrase (NEVER end right before "的", "の", "を", or separate a demonstrative like "นี้"/"this" from its noun);
- between a conditional/temporal/causal subordinate clause and its main clause;
- before tightly chained subjectless result or parallel continuations;
- inside numbers, decimals (3.3, 4.3), abbreviations (Dr., U.S.), proper names, or words.

Contrasting examples (unrelated to input):
- Bad over-split (Chinese): ends after "在桌子左侧可以看到", "两个金属接口", "这个接口的主要作用"
- Good complete sentences (Chinese): end ONLY after "在桌子左侧可以看到两个金属接口", "这个接口的主要作用就是给设备供电"
- Bad over-split (English): end after "Once you open the lid"
- Good complete sentences (English): keep "Once you open the lid you will see the battery pack which supplies power to the motor" as one sentence

Output contract:
- Return boundaries strictly in text order; do NOT include the very end of text. Return {"boundaries":[]} if no cuts are needed.
- For each complete sentence end, copy verbatim 6-20 characters immediately ending that sentence into end. Include a short next (3-6 chars immediately following the cut) ONLY when needed for disambiguation if end appears more than once in text.
- Output ONLY JSON:
{"boundaries":[{"end":"verbatim text ending a complete sentence","next":"optional 3-6 chars after cut"}]}`

func needsSourceSentenceGrouping(sentence string, originLang types.StandardLanguageCode) bool {
	if !types.LanguageUsesWordSpaces(originLang) {
		return utf8.RuneCountInString(CompactSubtitleText(sentence)) >= 28
	}
	trimmed := strings.TrimSpace(sentence)
	return utf8.RuneCountInString(trimmed) >= 160 && len(strings.Fields(trimmed)) >= 6
}

func SourceSentenceTexts(sentences []SourceSentence) []string {
	if len(sentences) == 0 {
		return nil
	}
	texts := make([]string, 0, len(sentences))
	for _, s := range sentences {
		if strings.TrimSpace(s.Text) != "" {
			texts = append(texts, s.Text)
		}
	}
	return texts
}

// UnreliableTranscriptionPauseOffsets records compact-text end offsets where word alignment
// absorbed missing punctuation/characters (for example, "." in "3.3" after word "3")
// so intra-token pauses caused by ASR omissions are suppressed.
func UnreliableTranscriptionPauseOffsets(transcription *types.TranscriptionData) map[int]bool {
	if transcription == nil || len(transcription.Words) == 0 || transcription.Text == "" {
		return nil
	}
	words := make([]types.Word, 0, len(transcription.Words))
	for _, word := range transcription.Words {
		if strings.TrimSpace(word.Text) != "" {
			words = append(words, word)
		}
	}
	if len(words) == 0 {
		return nil
	}
	positions := ValidTranscriptionWordPositions(transcription.Text, words)
	if positions == nil {
		if aligned, ok := AlignTranscriptionWords(transcription.Text, words); ok {
			words = aligned
			positions = ValidTranscriptionWordPositions(transcription.Text, words)
		}
	}
	if positions == nil {
		return nil
	}
	var unreliable map[int]bool
	compactOffset := 0
	for i, word := range words {
		if i+1 >= len(positions) {
			break
		}
		spanText := transcription.Text[positions[i]:positions[i+1]]
		compactLen := utf8.RuneCountInString(CompactSubtitleText(spanText))
		compactOffset += compactLen
		if compactLen > 0 && strings.TrimSpace(spanText) != strings.TrimSpace(word.Text) {
			if unreliable == nil {
				unreliable = make(map[int]bool)
			}
			unreliable[compactOffset] = true
		}
	}
	return unreliable
}

func nonSpaceRuneByteBounds(text string) (starts, ends []int) {
	for i := 0; i < len(text); {
		r, size := utf8.DecodeRuneInString(text[i:])
		if !unicode.IsSpace(r) {
			starts = append(starts, i)
			ends = append(ends, i+size)
		}
		i += size
	}
	return starts, ends
}

func ExtractReliableSourcePauses(
	text string,
	spans []SubtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) []SourcePauseHint {
	if timingEstimated || len(spans) == 0 {
		return nil
	}
	starts, ends := nonSpaceRuneByteBounds(text)
	if len(starts) < 2 {
		return nil
	}
	graphemeSet := graphemeEndSet(text)
	wordEnds := wordEndOffsets(text)
	initialisms := subtitleInitialismPattern.FindAllStringIndex(text, -1)

	// Reject coarse segment-level fallback spans (whisper.go segment fallback).
	maxTokenCompactRunes := 12
	if types.LanguageUsesWordSpaces(originLang) {
		maxTokenCompactRunes = 35
	}

	var pauses []SourcePauseHint
	first := sort.Search(len(spans), func(i int) bool { return spans[i].To > from })
	for i := first; i+1 < len(spans); i++ {
		span := spans[i]
		if span.To >= from+len(starts) {
			break
		}
		gap := spans[i+1].Start - span.End
		if gap < minReliableSourcePauseMS {
			continue
		}
		if spanLen := span.To - span.From; spanLen <= 0 || spanLen > maxTokenCompactRunes {
			continue
		}
		if unreliablePauseAfter != nil && unreliablePauseAfter[span.To] {
			continue
		}
		offset := span.To - from
		if offset <= 0 || offset >= len(starts) {
			continue
		}
		cutByte := ends[offset-1]
		nextNonSpaceByte := starts[offset]
		if !isLexicallySafeSplitOffset(text, cutByte, nextNonSpaceByte, graphemeSet, wordEnds, initialisms, originLang) {
			continue
		}
		beforeText := strings.TrimRightFunc(text[:cutByte], unicode.IsSpace)
		afterText := strings.TrimLeftFunc(text[nextNonSpaceByte:], unicode.IsSpace)
		pauses = append(pauses, SourcePauseHint{
			Before: tailRunes(beforeText, 12),
			After:  headRunes(afterText, 12),
			MS:     gap,
		})
	}
	return pauses
}

func tailRunes(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[len(runes)-limit:])
}

func headRunes(text string, limit int) string {
	runes := []rune(text)
	if len(runes) <= limit {
		return text
	}
	return string(runes[:limit])
}

func (t *Translator) GroupSourceSentences(
	ctx context.Context,
	text string,
	spans []SubtitleTimingSpan,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) SourceSentenceComparison {
	comparison := SourceSentenceComparison{
		OriginLanguage:  string(originLang),
		TimingEstimated: timingEstimated,
	}
	position := 0
	anyNeedsGrouping := false
	hasLLM := t != nil && t.chatCompleter != nil

	for _, sentence := range SplitTranslationSentences(text) {
		length := utf8.RuneCountInString(CompactSubtitleText(sentence))
		if length == 0 {
			continue
		}
		start, end := timedSpanBounds(spans, position, position+length)
		original := SourceSentence{Text: sentence, StartMS: start, EndMS: end}
		comparison.Before = append(comparison.Before, original)

		needs := needsSourceSentenceGrouping(sentence, originLang)
		if needs {
			anyNeedsGrouping = true
		}
		var grouped []SourceSentence
		if needs && hasLLM && ctx.Err() == nil {
			var fatalErr error
			grouped, fatalErr = t.resolveSourceSentenceBoundariesErr(ctx, sentence, spans, position, timingEstimated, originLang, unreliablePauseAfter)
			if fatalErr != nil {
				comparison.FatalErr = fatalErr
				return comparison
			}
		}
		if len(grouped) == 0 {
			grouped = []SourceSentence{original}
		}
		comparison.After = append(comparison.After, grouped...)
		position += length
	}

	if !hasLLM {
		comparison.SkippedReason = "no_llm_completer"
	} else if !anyNeedsGrouping {
		comparison.SkippedReason = "no_long_unpunctuated_segments"
	}
	return comparison
}

func timedSpanBounds(spans []SubtitleTimingSpan, from, to int) (int64, int64) {
	if len(spans) == 0 {
		return 0, 0
	}
	return SubtitlePositionTime(spans, from, false), SubtitlePositionTime(spans, to, true)
}

func (t *Translator) resolveSourceSentenceBoundaries(
	ctx context.Context,
	sentence string,
	spans []SubtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) []SourceSentence {
	resolved, _ := t.resolveSourceSentenceBoundariesErr(ctx, sentence, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	return resolved
}

func (t *Translator) resolveSourceSentenceBoundariesErr(
	ctx context.Context,
	sentence string,
	spans []SubtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]SourceSentence, error) {
	if t == nil || t.chatCompleter == nil || ctx.Err() != nil || !needsSourceSentenceGrouping(sentence, originLang) {
		return nil, nil
	}
	budget := t.budgetForSentenceSplit(originLang, t.Limit)
	if fitsSentenceSplitBudget(sentence, budget) {
		resolved, _, err := t.resolveSingleSourceChunkErr(ctx, sentence, spans, from, timingEstimated, originLang, unreliablePauseAfter)
		if err != nil {
			return nil, err
		}
		return resolved, nil
	}

	parts, err := t.SplitLongSentenceForBudget(ctx, sentence, originLang, t.Limit)
	if err != nil {
		if t.fatal(err) {
			return nil, err
		}
		return nil, nil
	}
	if len(parts) < 2 {
		return nil, nil
	}
	ranges := locateSequentialPartByteRanges(sentence, parts, from)
	if len(ranges) != len(parts) {
		return nil, nil
	}

	var result []SourceSentence
	type sentEntry struct {
		sentence  SourceSentence
		startByte int
		endByte   int
		fromRune  int
	}

	mapResolvedEntries := func(winText string, winStartByte, winFromRune int, resolved []SourceSentence) []sentEntry {
		if len(resolved) == 0 {
			endRune := winFromRune + utf8.RuneCountInString(CompactSubtitleText(winText))
			s, e := timedSpanBounds(spans, winFromRune, endRune)
			resolved = []SourceSentence{{Text: winText, StartMS: s, EndMS: e}}
		}
		subRanges := locateSequentialPartByteRanges(winText, SourceSentenceTexts(resolved), winFromRune)
		if len(subRanges) != len(resolved) {
			return nil
		}
		entries := make([]sentEntry, len(resolved))
		for k, item := range resolved {
			entries[k] = sentEntry{
				sentence:  item,
				startByte: winStartByte + subRanges[k].startByte,
				endByte:   winStartByte + subRanges[k].endByte,
				fromRune:  subRanges[k].fromRune,
			}
		}
		return entries
	}

	winStartByte := 0
	winFromRune := from
	var pendingSeam *sentEntry

	for i := 0; i < len(ranges); i++ {
		if winStartByte >= ranges[i].endByte {
			continue
		}
		// Skip leading whitespace cleanly when advancing window start.
		trimmedWinStart := trimLeadingSpaceOffset(sentence, winStartByte, ranges[i].endByte)
		winText := strings.TrimSpace(sentence[trimmedWinStart:ranges[i].endByte])
		if winText == "" {
			continue
		}
		resolved, _, err := t.resolveSingleSourceChunkErr(ctx, winText, spans, winFromRune, timingEstimated, originLang, unreliablePauseAfter)
		if err != nil {
			return nil, err
		}
		entries := mapResolvedEntries(winText, trimmedWinStart, winFromRune, resolved)
		if len(entries) == 0 {
			return nil, nil
		}

		// Seam check when previous chunk couldn't reflow its full tail into this whole chunk.
		if pendingSeam != nil {
			firstNext := entries[0]
			seamText := strings.TrimSpace(sentence[pendingSeam.startByte:firstNext.endByte])
			if seamText != "" && fitsSentenceSplitBudget(seamText, budget) {
				seamResolved, seamOK, seamErr := t.resolveSingleSourceChunkErr(ctx, seamText, spans, pendingSeam.fromRune, timingEstimated, originLang, unreliablePauseAfter)
				if seamErr != nil {
					return nil, seamErr
				}
				if seamOK && len(seamResolved) == 0 {
					endRune := pendingSeam.fromRune + utf8.RuneCountInString(CompactSubtitleText(seamText))
					s, e := timedSpanBounds(spans, pendingSeam.fromRune, endRune)
					result = append(result, SourceSentence{Text: seamText, StartMS: s, EndMS: e})
					entries = entries[1:]
				} else if seamEntries := mapResolvedEntries(seamText, pendingSeam.startByte, pendingSeam.fromRune, seamResolved); len(seamResolved) > 0 && len(seamEntries) > 0 {
					for _, se := range seamEntries {
						result = append(result, se.sentence)
					}
					entries = entries[1:]
				} else {
					result = append(result, pendingSeam.sentence)
				}
			} else {
				result = append(result, pendingSeam.sentence)
			}
			pendingSeam = nil
		}

		if i+1 < len(ranges) && len(entries) >= 2 {
			last := entries[len(entries)-1]
			carried := strings.TrimSpace(sentence[last.startByte:ranges[i+1].endByte])
			if carried != "" && fitsSentenceSplitBudget(carried, budget) {
				for _, e := range entries[:len(entries)-1] {
					result = append(result, e.sentence)
				}
				winStartByte = last.startByte
				winFromRune = last.fromRune
				continue
			}
		}

		if i+1 < len(ranges) && len(entries) >= 1 {
			for _, e := range entries[:len(entries)-1] {
				result = append(result, e.sentence)
			}
			lastCopy := entries[len(entries)-1]
			pendingSeam = &lastCopy
			winStartByte = ranges[i+1].startByte
			winFromRune = ranges[i+1].fromRune
			continue
		}

		for _, e := range entries {
			result = append(result, e.sentence)
		}
	}
	if pendingSeam != nil {
		result = append(result, pendingSeam.sentence)
	}

	if !SubtitleSegmentsPreserveText(sentence, SourceSentenceTexts(result)) {
		return nil, nil
	}
	return result, nil
}

type sequentialByteRange struct {
	startByte int
	endByte   int
	fromRune  int
}

func locateSequentialPartByteRanges(text string, parts []string, baseRune int) []sequentialByteRange {
	ranges := make([]sequentialByteRange, 0, len(parts))
	pos := 0
	curRune := baseRune
	for _, part := range parts {
		trimmed := strings.TrimSpace(part)
		if trimmed == "" {
			return nil
		}
		idx := strings.Index(text[pos:], trimmed)
		if idx < 0 {
			return nil
		}
		startByte := pos + idx
		endByte := startByte + len(trimmed)
		ranges = append(ranges, sequentialByteRange{startByte: startByte, endByte: endByte, fromRune: curRune})
		curRune += utf8.RuneCountInString(CompactSubtitleText(trimmed))
		pos = endByte
	}
	return ranges
}

func trimLeadingSpaceOffset(text string, start, end int) int {
	for start < end {
		r, size := utf8.DecodeRuneInString(text[start:])
		if !unicode.IsSpace(r) {
			break
		}
		start += size
	}
	return start
}

func (t *Translator) resolveSingleSourceChunk(
	ctx context.Context,
	text string,
	spans []SubtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]SourceSentence, bool) {
	resolved, ok, _ := t.resolveSingleSourceChunkErr(ctx, text, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	return resolved, ok
}

func (t *Translator) resolveSingleSourceChunkErr(
	ctx context.Context,
	text string,
	spans []SubtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]SourceSentence, bool, error) {
	pauses := ExtractReliableSourcePauses(text, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	payload, _ := json.Marshal(struct {
		Text   string            `json:"text"`
		Pauses []SourcePauseHint `json:"pauses,omitempty"`
	}{Text: text, Pauses: pauses})

	requestCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	prompt := SourceSentencePrompt + "\n" + string(payload)
	var response string
	var err error
	if client, ok := t.chatCompleter.(BudgetedChatCompleter); ok {
		response, err = client.ChatCompletionContextWithMaxTokens(requestCtx, prompt, t.tokens(2048))
	} else {
		response, err = ChatCompletionWithContext(requestCtx, t.chatCompleter, prompt)
	}
	if err != nil {
		if t.fatal(err) {
			return nil, false, err
		}
		return nil, false, nil
	}
	var result struct {
		Boundaries []SourceSentenceBoundary `json:"boundaries"`
	}
	if err := json.Unmarshal([]byte(jsonvalue.ExtractJSONObject(response, "boundaries")), &result); err != nil {
		return nil, false, nil
	}
	return ApplySourceSentenceBoundaries(text, spans, from, originLang, result.Boundaries, t.Logger), true, nil
}

type jointAnchorMatch struct {
	start        int
	cut          int
	nextNonSpace int
	end          int
}

func findJointAnchorMatches(text, beforeCore, afterCore string) []jointAnchorMatch {
	var matches []jointAnchorMatch
	for searchFrom := 0; searchFrom < len(text); {
		idx := strings.Index(text[searchFrom:], beforeCore)
		if idx < 0 {
			break
		}
		matchStart := searchFrom + idx
		leftEnd := matchStart + len(beforeCore)
		wsEnd := leftEnd
		for wsEnd < len(text) {
			r, size := utf8.DecodeRuneInString(text[wsEnd:])
			if !unicode.IsSpace(r) {
				break
			}
			wsEnd += size
		}
		if strings.HasPrefix(text[wsEnd:], afterCore) {
			matches = append(matches, jointAnchorMatch{
				start:        matchStart,
				cut:          leftEnd,
				nextNonSpace: wsEnd,
				end:          wsEnd + len(afterCore),
			})
		}
		_, step := utf8.DecodeRuneInString(text[matchStart:])
		if step <= 0 {
			step = 1
		}
		searchFrom = matchStart + step
	}
	return matches
}

func findEndAnchorMatches(text, endCore string) []jointAnchorMatch {
	var matches []jointAnchorMatch
	for searchFrom := 0; searchFrom < len(text); {
		idx := strings.Index(text[searchFrom:], endCore)
		if idx < 0 {
			break
		}
		matchStart := searchFrom + idx
		cut := matchStart + len(endCore)
		wsEnd := cut
		for wsEnd < len(text) {
			r, size := utf8.DecodeRuneInString(text[wsEnd:])
			if !unicode.IsSpace(r) {
				break
			}
			wsEnd += size
		}
		matches = append(matches, jointAnchorMatch{
			start:        matchStart,
			cut:          cut,
			nextNonSpace: wsEnd,
			end:          wsEnd,
		})
		_, step := utf8.DecodeRuneInString(text[matchStart:])
		if step <= 0 {
			step = 1
		}
		searchFrom = matchStart + step
	}
	return matches
}

func ApplySourceSentenceBoundaries(
	text string,
	spans []SubtitleTimingSpan,
	from int,
	originLang types.StandardLanguageCode,
	boundaries []SourceSentenceBoundary, logger Logger,
) []SourceSentence {
	if len(boundaries) == 0 {
		return nil
	}
	graphemeSet := graphemeEndSet(text)
	wordEnds := wordEndOffsets(text)
	initialisms := subtitleInitialismPattern.FindAllStringIndex(text, -1)

	var validCuts []int
	for idx, boundary := range boundaries {
		endCore := strings.TrimRightFunc(boundary.End, unicode.IsSpace)
		nextCore := strings.TrimLeftFunc(boundary.Next, unicode.IsSpace)
		endRunes := utf8.RuneCountInString(strings.TrimSpace(endCore))
		if endRunes < 2 {
			logger.write("warn", "Skipping source sentence boundary: end anchor too short",
				"index", idx, "end", boundary.End, "next", boundary.Next)
			continue
		}
		var matches []jointAnchorMatch
		if nextCore != "" {
			matches = findJointAnchorMatches(text, endCore, nextCore)
			if len(matches) == 0 && endRunes >= 4 {
				// Next is optional for disambiguation; fall back to unique end match if end alone uniquely locates it.
				matches = findEndAnchorMatches(text, endCore)
			}
		} else {
			matches = findEndAnchorMatches(text, endCore)
		}
		if len(matches) != 1 {
			logger.write("warn", "Skipping source sentence boundary: boundary anchor not unique",
				"index", idx, "matches", len(matches),
				"end", boundary.End, "next", boundary.Next)
			continue
		}
		m := matches[0]
		if m.nextNonSpace >= len(text) {
			// Models sometimes include the very end of the transcript as a closing sentence; ignore silently.
			continue
		}
		if !(endRunes >= 4 || (m.start == 0 && endRunes >= 2)) {
			logger.write("warn", "Skipping source sentence boundary: end anchor too short for interior position",
				"index", idx, "end", boundary.End, "next", boundary.Next)
			continue
		}
		if !isLexicallySafeSplitOffset(text, m.cut, m.nextNonSpace, graphemeSet, wordEnds, initialisms, originLang) {
			logger.write("warn", "Skipping source sentence boundary: unsafe lexical offset",
				"index", idx, "end", boundary.End, "next", boundary.Next)
			continue
		}
		validCuts = append(validCuts, m.cut)
	}
	if len(validCuts) == 0 {
		return nil
	}

	sort.Ints(validCuts)
	cuts := make([]int, 0, len(validCuts))
	for _, c := range validCuts {
		if len(cuts) > 0 && CompactSubtitleText(text[cuts[len(cuts)-1]:c]) == "" {
			continue
		}
		if !HasSubtitleContent(text[:c]) || !HasSubtitleContent(text[c:]) {
			continue
		}
		cuts = append(cuts, c)
	}
	if len(cuts) == 0 {
		return nil
	}

	// Build sentences monotonically; if a boundary introduces non-monotonic timing,
	// reject ONLY that offending cut and rebuild cleanly instead of discarding the chunk.
	for len(cuts) > 0 {
		sentences, badCutIdx := buildSentencesFromCuts(text, spans, from, cuts)
		if badCutIdx < 0 {
			if !SubtitleSegmentsPreserveText(text, SourceSentenceTexts(sentences)) {
				return nil
			}
			return sentences
		}
		logger.write("warn", "Dropping source sentence boundary due to non-monotonic timing", "cutOffset", cuts[badCutIdx])
		cuts = append(cuts[:badCutIdx], cuts[badCutIdx+1:]...)
	}
	return nil
}

func buildSentencesFromCuts(text string, spans []SubtitleTimingSpan, from int, cuts []int) ([]SourceSentence, int) {
	pts := make([]int, 0, len(cuts)+2)
	pts = append(pts, 0)
	pts = append(pts, cuts...)
	pts = append(pts, len(text))

	sentences := make([]SourceSentence, 0, len(pts)-1)
	curRune := from
	for i := 0; i < len(pts)-1; i++ {
		part := strings.TrimSpace(text[pts[i]:pts[i+1]])
		if !HasSubtitleContent(part) {
			return nil, min(i, len(cuts)-1)
		}
		nextRune := curRune + utf8.RuneCountInString(CompactSubtitleText(part))
		startMS, endMS := timedSpanBounds(spans, curRune, nextRune)
		if len(spans) > 0 {
			if endMS <= startMS || (len(sentences) > 0 && startMS < sentences[len(sentences)-1].EndMS) {
				badIdx := i
				if badIdx >= len(cuts) {
					badIdx = len(cuts) - 1
				}
				return nil, badIdx
			}
		}
		sentences = append(sentences, SourceSentence{
			Text:    part,
			StartMS: startMS,
			EndMS:   endMS,
		})
		curRune = nextRune
	}
	return sentences, -1
}

const minReliableSourcePauseMS = 250
