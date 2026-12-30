package service

import (
	"context"
	"encoding/json"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"go.uber.org/zap"
)

const (
	sourceTranscriptFile         = "source-transcript.json"
	sourceSentenceComparisonFile = "source-sentences.json"
	minReliableSourcePauseMS     = 250
)

type sourceTranscript struct {
	Text  string    `json:"text"`
	Words []VttWord `json:"words"`
}

func readSourceTranscript(step *types.SubtitleTaskStepParam) *sourceTranscript {
	if step == nil || step.TaskBasePath == "" {
		return nil
	}
	data, err := os.ReadFile(filepath.Join(step.TaskBasePath, sourceTranscriptFile))
	if err != nil {
		return nil
	}
	var transcript sourceTranscript
	if json.Unmarshal(data, &transcript) != nil || !hasSubtitleContent(transcript.Text) {
		return nil
	}
	return &transcript
}

func (transcript *sourceTranscript) append(transcription *types.TranscriptionData, start, end float64) {
	if transcription == nil {
		return
	}
	transcript.Text += transcription.Text
	transcript.Words = append(transcript.Words, alignedVttWordsFromTranscription(transcription, start, end)...)
}

func formatSourceTokenTime(seconds float64) string {
	timestamp, _, _ := strings.Cut(formatSRTTimeline(int64(math.Round(seconds*1000)), 0), " --> ")
	return timestamp
}

func whisperSentenceTimingSpans(words []VttWord, text string) ([]subtitleTimingSpan, error) {
	timedWords := append([]VttWord(nil), words...)
	for i := len(timedWords) - 2; i >= 0; i-- {
		word, next := &timedWords[i], &timedWords[i+1]
		if compactSubtitleText(word.Text) == "" || compactSubtitleText(next.Text) == "" {
			continue
		}
		start, end, err := parseSRTTimeline(strings.ReplaceAll(word.Start+" --> "+word.End, ".", ","))
		if err != nil || start != end {
			continue
		}
		_, nextStart, err := parseSRTTimeline(strings.ReplaceAll(word.Start+" --> "+next.Start, ".", ","))
		if err == nil && nextStart > start {
			// Keep the recognition timestamp, using at most 160 ms of the gap for a missing end.
			end := nextStart
			if end-start > 160 {
				end = start + 160
			}
			word.End, _, _ = strings.Cut(formatSRTTimeline(end, 0), " --> ")
		}
	}
	return subtitleWordTimingSpans(timedWords, text)
}

type sourceSentenceBoundary struct {
	End  string `json:"end"`
	Next string `json:"next,omitempty"`
}

type sourcePauseHint struct {
	Before string `json:"before"`
	After  string `json:"after"`
	MS     int64  `json:"ms"`
}

type sourceSentence struct {
	Text    string `json:"text"`
	StartMS int64  `json:"startMs"`
	EndMS   int64  `json:"endMs"`
}

type sourceSentenceComparison struct {
	OriginLanguage  string           `json:"originLanguage,omitempty"`
	TimingEstimated bool             `json:"timingEstimated"`
	SkippedReason   string           `json:"skippedReason,omitempty"`
	Before          []sourceSentence `json:"before"`
	After           []sourceSentence `json:"after"`
	fatalErr        error
}

const sourceSentencePrompt = `Task source_sentence_boundaries: mark ONLY the end of each complete semantic sentence in a speech transcript before sentence-level translation.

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
		return utf8.RuneCountInString(compactSubtitleText(sentence)) >= 28
	}
	trimmed := strings.TrimSpace(sentence)
	return utf8.RuneCountInString(trimmed) >= 160 && len(strings.Fields(trimmed)) >= 6
}

func sourceSentenceTexts(sentences []sourceSentence) []string {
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

// unreliableTranscriptionPauseOffsets records compact-text end offsets where word alignment
// absorbed missing punctuation/characters (for example, "." in "3.3" after word "3")
// so intra-token pauses caused by ASR omissions are suppressed.
func unreliableTranscriptionPauseOffsets(transcription *types.TranscriptionData) map[int]bool {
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
	positions := validTranscriptionWordPositions(transcription.Text, words)
	if positions == nil {
		if aligned, ok := alignTranscriptionWords(transcription.Text, words); ok {
			words = aligned
			positions = validTranscriptionWordPositions(transcription.Text, words)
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
		compactLen := utf8.RuneCountInString(compactSubtitleText(spanText))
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

func extractReliableSourcePauses(
	text string,
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) []sourcePauseHint {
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

	var pauses []sourcePauseHint
	first := sort.Search(len(spans), func(i int) bool { return spans[i].to > from })
	for i := first; i+1 < len(spans); i++ {
		span := spans[i]
		if span.to >= from+len(starts) {
			break
		}
		gap := spans[i+1].start - span.end
		if gap < minReliableSourcePauseMS {
			continue
		}
		if spanLen := span.to - span.from; spanLen <= 0 || spanLen > maxTokenCompactRunes {
			continue
		}
		if unreliablePauseAfter != nil && unreliablePauseAfter[span.to] {
			continue
		}
		offset := span.to - from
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
		pauses = append(pauses, sourcePauseHint{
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

func (t *Translator) groupSourceSentences(
	ctx context.Context,
	text string,
	spans []subtitleTimingSpan,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) sourceSentenceComparison {
	comparison := sourceSentenceComparison{
		OriginLanguage:  string(originLang),
		TimingEstimated: timingEstimated,
	}
	position := 0
	anyNeedsGrouping := false
	hasLLM := t != nil && t.chatCompleter != nil

	for _, sentence := range splitTranslationSentences(text) {
		length := utf8.RuneCountInString(compactSubtitleText(sentence))
		if length == 0 {
			continue
		}
		start, end := timedSpanBounds(spans, position, position+length)
		original := sourceSentence{Text: sentence, StartMS: start, EndMS: end}
		comparison.Before = append(comparison.Before, original)

		needs := needsSourceSentenceGrouping(sentence, originLang)
		if needs {
			anyNeedsGrouping = true
		}
		var grouped []sourceSentence
		if needs && hasLLM && ctx.Err() == nil {
			var fatalErr error
			grouped, fatalErr = t.resolveSourceSentenceBoundariesErr(ctx, sentence, spans, position, timingEstimated, originLang, unreliablePauseAfter)
			if fatalErr != nil {
				comparison.fatalErr = fatalErr
				return comparison
			}
		}
		if len(grouped) == 0 {
			grouped = []sourceSentence{original}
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

func timedSpanBounds(spans []subtitleTimingSpan, from, to int) (int64, int64) {
	if len(spans) == 0 {
		return 0, 0
	}
	return subtitlePositionTime(spans, from, false), subtitlePositionTime(spans, to, true)
}

func (t *Translator) resolveSourceSentenceBoundaries(
	ctx context.Context,
	sentence string,
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) []sourceSentence {
	resolved, _ := t.resolveSourceSentenceBoundariesErr(ctx, sentence, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	return resolved
}

func (t *Translator) resolveSourceSentenceBoundariesErr(
	ctx context.Context,
	sentence string,
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]sourceSentence, error) {
	if t == nil || t.chatCompleter == nil || ctx.Err() != nil || !needsSourceSentenceGrouping(sentence, originLang) {
		return nil, nil
	}
	budget := budgetForSentenceSplit(originLang, subtitleTargetLimit())
	if fitsSentenceSplitBudget(sentence, budget) {
		resolved, _, err := t.resolveSingleSourceChunkErr(ctx, sentence, spans, from, timingEstimated, originLang, unreliablePauseAfter)
		if err != nil {
			return nil, err
		}
		return resolved, nil
	}

	parts, err := t.splitLongSentenceForBudget(ctx, sentence, originLang, subtitleTargetLimit())
	if err != nil {
		if isFatalTranslationError(err) {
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

	var result []sourceSentence
	type sentEntry struct {
		sentence  sourceSentence
		startByte int
		endByte   int
		fromRune  int
	}

	mapResolvedEntries := func(winText string, winStartByte, winFromRune int, resolved []sourceSentence) []sentEntry {
		if len(resolved) == 0 {
			endRune := winFromRune + utf8.RuneCountInString(compactSubtitleText(winText))
			s, e := timedSpanBounds(spans, winFromRune, endRune)
			resolved = []sourceSentence{{Text: winText, StartMS: s, EndMS: e}}
		}
		subRanges := locateSequentialPartByteRanges(winText, sourceSentenceTexts(resolved), winFromRune)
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
					endRune := pendingSeam.fromRune + utf8.RuneCountInString(compactSubtitleText(seamText))
					s, e := timedSpanBounds(spans, pendingSeam.fromRune, endRune)
					result = append(result, sourceSentence{Text: seamText, StartMS: s, EndMS: e})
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

	if !subtitleSegmentsPreserveText(sentence, sourceSentenceTexts(result)) {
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
		curRune += utf8.RuneCountInString(compactSubtitleText(trimmed))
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
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]sourceSentence, bool) {
	resolved, ok, _ := t.resolveSingleSourceChunkErr(ctx, text, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	return resolved, ok
}

func (t *Translator) resolveSingleSourceChunkErr(
	ctx context.Context,
	text string,
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) ([]sourceSentence, bool, error) {
	pauses := extractReliableSourcePauses(text, spans, from, timingEstimated, originLang, unreliablePauseAfter)
	payload, _ := json.Marshal(struct {
		Text   string            `json:"text"`
		Pauses []sourcePauseHint `json:"pauses,omitempty"`
	}{Text: text, Pauses: pauses})

	requestCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	prompt := sourceSentencePrompt + "\n" + string(payload)
	var response string
	var err error
	if client, ok := t.chatCompleter.(budgetedChatCompleter); ok {
		response, err = client.ChatCompletionContextWithMaxTokens(requestCtx, prompt, 2048)
	} else {
		response, err = chatCompletionWithContext(requestCtx, t.chatCompleter, prompt)
	}
	if err != nil {
		if isFatalTranslationError(err) {
			return nil, false, err
		}
		return nil, false, nil
	}
	var result struct {
		Boundaries []sourceSentenceBoundary `json:"boundaries"`
	}
	if err := json.Unmarshal([]byte(util.ExtractJSONObject(response, "boundaries")), &result); err != nil {
		return nil, false, nil
	}
	return applySourceSentenceBoundaries(text, spans, from, originLang, result.Boundaries), true, nil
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

func applySourceSentenceBoundaries(
	text string,
	spans []subtitleTimingSpan,
	from int,
	originLang types.StandardLanguageCode,
	boundaries []sourceSentenceBoundary,
) []sourceSentence {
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
			log.GetLogger().Warn("Skipping source sentence boundary: end anchor too short",
				zap.Int("index", idx), zap.String("end", boundary.End), zap.String("next", boundary.Next))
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
			log.GetLogger().Warn("Skipping source sentence boundary: boundary anchor not unique",
				zap.Int("index", idx), zap.Int("matches", len(matches)),
				zap.String("end", boundary.End), zap.String("next", boundary.Next))
			continue
		}
		m := matches[0]
		if m.nextNonSpace >= len(text) {
			// Models sometimes include the very end of the transcript as a closing sentence; ignore silently.
			continue
		}
		if !(endRunes >= 4 || (m.start == 0 && endRunes >= 2)) {
			log.GetLogger().Warn("Skipping source sentence boundary: end anchor too short for interior position",
				zap.Int("index", idx), zap.String("end", boundary.End), zap.String("next", boundary.Next))
			continue
		}
		if !isLexicallySafeSplitOffset(text, m.cut, m.nextNonSpace, graphemeSet, wordEnds, initialisms, originLang) {
			log.GetLogger().Warn("Skipping source sentence boundary: unsafe lexical offset",
				zap.Int("index", idx), zap.String("end", boundary.End), zap.String("next", boundary.Next))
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
		if len(cuts) > 0 && compactSubtitleText(text[cuts[len(cuts)-1]:c]) == "" {
			continue
		}
		if !hasSubtitleContent(text[:c]) || !hasSubtitleContent(text[c:]) {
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
			if !subtitleSegmentsPreserveText(text, sourceSentenceTexts(sentences)) {
				return nil
			}
			return sentences
		}
		log.GetLogger().Warn("Dropping source sentence boundary due to non-monotonic timing", zap.Int("cutOffset", cuts[badCutIdx]))
		cuts = append(cuts[:badCutIdx], cuts[badCutIdx+1:]...)
	}
	return nil
}

func buildSentencesFromCuts(text string, spans []subtitleTimingSpan, from int, cuts []int) ([]sourceSentence, int) {
	pts := make([]int, 0, len(cuts)+2)
	pts = append(pts, 0)
	pts = append(pts, cuts...)
	pts = append(pts, len(text))

	sentences := make([]sourceSentence, 0, len(pts)-1)
	curRune := from
	for i := 0; i < len(pts)-1; i++ {
		part := strings.TrimSpace(text[pts[i]:pts[i+1]])
		if !hasSubtitleContent(part) {
			return nil, min(i, len(cuts)-1)
		}
		nextRune := curRune + utf8.RuneCountInString(compactSubtitleText(part))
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
		sentences = append(sentences, sourceSentence{
			Text:    part,
			StartMS: startMS,
			EndMS:   endMS,
		})
		curRune = nextRune
	}
	return sentences, -1
}

func writeSourceSentenceComparison(dir string, comparison sourceSentenceComparison) error {
	if dir == "" {
		return nil
	}
	data, err := json.MarshalIndent(comparison, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, sourceSentenceComparisonFile), data, 0600)
}
