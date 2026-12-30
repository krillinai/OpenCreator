package service

import (
	"context"
	subtitlestyle "krillin-ai/internal/subtitle_style"
	"krillin-ai/internal/subtitlecore"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
)

type subtitleTimingSpan struct {
	from, to   int
	start, end int64
}

func coreSpans(spans []subtitleTimingSpan) []subtitlecore.SubtitleTimingSpan {
	if spans == nil {
		return nil
	}
	out := make([]subtitlecore.SubtitleTimingSpan, len(spans))
	for i, p := range spans {
		out[i] = subtitlecore.SubtitleTimingSpan{From: p.from, To: p.to, Start: p.start, End: p.end}
	}
	return out
}
func serviceSpans(spans []subtitlecore.SubtitleTimingSpan) []subtitleTimingSpan {
	if spans == nil {
		return nil
	}
	out := make([]subtitleTimingSpan, len(spans))
	for i, p := range spans {
		out[i] = subtitleTimingSpan{p.From, p.To, p.Start, p.End}
	}
	return out
}

var subtitleAbbreviations = subtitlecore.SubtitleAbbreviations

func subtitleTargetLength(text string) int  { return subtitlecore.SubtitleTargetLength(text) }
func hasSubtitleLineBreak(text string) bool { return subtitlecore.HasSubtitleLineBreak(text) }
func subtitleSegmentsPreserveText(text string, segments []string) bool {
	return subtitlecore.SubtitleSegmentsPreserveText(text, segments)
}
func splitSubtitleText(text string, fits func(string) bool) ([]string, error) {
	return subtitlecore.SplitSubtitleText(text, fits)
}
func subtitleBoundarySplitsSubject(left, right string, limit int) bool {
	return subtitlecore.SubtitleBoundarySplitsSubject(left, right, limit)
}
func subtitleTextPreview(text string, maxBytes int) string {
	return subtitlecore.SubtitleTextPreview(text, maxBytes)
}
func subtitleSegmentsHaveSafeBoundaries(segments []string) bool {
	return subtitlecore.SubtitleSegmentsHaveSafeBoundaries(segments)
}
func subtitleSegmentsHaveSafeBoundariesInText(text string, segments []string) bool {
	return subtitlecore.SubtitleSegmentsHaveSafeBoundariesInText(text, segments)
}
func splitTranslationSentenceForBudget(text string, maxBytes, limit int) ([]string, error) {
	return subtitlecore.SplitTranslationSentenceForBudget(text, maxBytes, limit)
}
func splitTranslationSentences(text string) []string {
	return subtitlecore.SplitTranslationSentences(text)
}

type assDialogueWriter = subtitlecore.AssDialogueWriter

func writeStyledSubtitleDialogue(writer assDialogueWriter, start, end, text string, screen subtitlestyle.ScreenStyle) {
	subtitlecore.WriteStyledSubtitleDialogue(writer, start, end, text, screen)
}
func pairedAudioTiming(blocks []*util.SrtBlock, words []types.Word, language types.StandardLanguageCode, offset float64) ([]*util.SrtBlock, []subtitleTimingSpan, error) {
	a, b, c := subtitlecore.PairedAudioTiming(blocks, words, language, offset, fallbackTiming)
	return a, serviceSpans(b), c
}
func subtitleBlockTimingSpans(blocks []*util.SrtBlock) ([]subtitleTimingSpan, string, error) {
	a, b, c := subtitlecore.SubtitleBlockTimingSpans(blocks)
	return serviceSpans(a), b, c
}
func splitShortSubtitleBlocks(blocks []*util.SrtBlock, spans []subtitleTimingSpan, maxChars, maxWords int) (map[int][]util.SrtBlock, error) {
	return subtitlecore.SplitShortSubtitleBlocks(blocks, coreSpans(spans), maxChars, maxWords, subtitleTargetLimit())
}
func mechanicallySplitPairedText(source, target string, limit int) ([]pairedTranslationSegment, bool) {
	return subtitlecore.MechanicallySplitPairedText(source, target, limit)
}
func mechanicallySplitText(text string, parts, limit int) ([]string, bool) {
	return subtitlecore.MechanicallySplitText(text, parts, limit)
}
func validatePairedLengthRepair(item pairedTranslationOutputSentence, source pairedTranslationSource) (pairedSentence, error) {
	return subtitlecore.ValidatePairedLengthRepair(item, source)
}
func (t *Translator) repairPairedLengths(ctx context.Context, input pairedTranslationInput, source pairedTranslationSource, sentence pairedSentence, requests map[string]int, attempts int, save func(pairedSentence, bool) error) (pairedSentence, error) {
	return t.subtitleCore().RepairPairedLengths(ctx, input, source, sentence, requests, attempts, save)
}

const sentenceBoundarySplitPrompt = subtitlecore.SentenceBoundarySplitPrompt

func (t *Translator) splitLongSentenceForBudget(ctx context.Context, text string, originLang types.StandardLanguageCode, limit int) ([]string, error) {
	return t.subtitleCore().SplitLongSentenceForBudget(ctx, text, originLang, limit)
}

type TranslatedItem = subtitlecore.TranslatedItem
type contextChatCompleter = subtitlecore.ContextChatCompleter
type VttWord = subtitlecore.VttWord

func alignedVttWordsFromTranscription(transcription *types.TranscriptionData, start, end float64) []VttWord {
	return subtitlecore.AlignedVttWordsFromTranscription(transcription, start, end)
}
func validTranscriptionWordPositions(text string, words []types.Word) []int {
	return subtitlecore.ValidTranscriptionWordPositions(text, words)
}
func alignTranscriptionWords(text string, words []types.Word) ([]types.Word, bool) {
	return subtitlecore.AlignTranscriptionWords(text, words)
}
func chatCompletionWithContext(ctx context.Context, completer types.ChatCompleter, prompt string) (string, error) {
	return subtitlecore.ChatCompletionWithContext(ctx, completer, prompt)
}

var srtTimelinePattern = subtitlecore.SrtTimelinePattern

func parseSRTTimeline(value string) (int64, int64, error) {
	return subtitlecore.ParseSRTTimeline(value)
}
func formatSRTTimeline(start, end int64) string { return subtitlecore.FormatSRTTimeline(start, end) }
func (t *Translator) isTranslationValid(originText, translatedText string, originLang, targetLang types.StandardLanguageCode) bool {
	return t.subtitleCore().IsTranslationValid(originText, translatedText, originLang, targetLang)
}
func isValidSameScriptCognate(text string, originLang, targetLang types.StandardLanguageCode) bool {
	return subtitlecore.IsValidSameScriptCognate(text, originLang, targetLang)
}
func (t *Translator) isSpecialContent(text string) bool {
	return t.subtitleCore().IsSpecialContent(text)
}
func containsSimplifiedChineseOnlyRune(text string) bool {
	return subtitlecore.ContainsSimplifiedChineseOnlyRune(text)
}

type translationTerm = subtitlecore.TranslationTerm
type translationGuide = subtitlecore.TranslationGuide
type translationBrief = subtitlecore.TranslationBrief

func translationTermOccurs(text, source string) bool {
	return subtitlecore.TranslationTermOccurs(text, source)
}
func relevantTranslationTerms(terms []translationTerm, sourceTexts []string) []translationTerm {
	return subtitlecore.RelevantTranslationTerms(terms, sourceTexts)
}

type sourceSentenceBoundary = subtitlecore.SourceSentenceBoundary
type sourcePauseHint = subtitlecore.SourcePauseHint
type sourceSentence = subtitlecore.SourceSentence
type sourceSentenceComparison = subtitlecore.SourceSentenceComparison

const sourceSentencePrompt = subtitlecore.SourceSentencePrompt

func whisperSentenceTimingSpans(words []VttWord, text string) ([]subtitleTimingSpan, error) {
	a, b := subtitlecore.WhisperSentenceTimingSpans(words, text)
	return serviceSpans(a), b
}
func sourceSentenceTexts(sentences []sourceSentence) []string {
	return subtitlecore.SourceSentenceTexts(sentences)
}
func unreliableTranscriptionPauseOffsets(transcription *types.TranscriptionData) map[int]bool {
	return subtitlecore.UnreliableTranscriptionPauseOffsets(transcription)
}
func extractReliableSourcePauses(
	text string,
	spans []subtitleTimingSpan,
	from int,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) []sourcePauseHint {
	return subtitlecore.ExtractReliableSourcePauses(text, coreSpans(spans), from, timingEstimated, originLang, unreliablePauseAfter)
}
func (t *Translator) groupSourceSentences(
	ctx context.Context,
	text string,
	spans []subtitleTimingSpan,
	timingEstimated bool,
	originLang types.StandardLanguageCode,
	unreliablePauseAfter map[int]bool,
) sourceSentenceComparison {
	return t.subtitleCore().GroupSourceSentences(ctx, text, coreSpans(spans), timingEstimated, originLang, unreliablePauseAfter)
}
func applySourceSentenceBoundaries(
	text string,
	spans []subtitleTimingSpan,
	from int,
	originLang types.StandardLanguageCode,
	boundaries []sourceSentenceBoundary,
) []sourceSentence {
	return subtitlecore.ApplySourceSentenceBoundaries(text, coreSpans(spans), from, originLang, boundaries, coreLogger)
}

var pairedTranslationPrompt = subtitlecore.PairedTranslationPrompt
var pairedTranslationRetry = subtitlecore.PairedTranslationRetry

type pairedSentence = subtitlecore.PairedSentence
type pairedTranslationOutput = subtitlecore.PairedTranslationOutput
type pairedTranslationOutputSentence = subtitlecore.PairedTranslationOutputSentence
type pairedTranslationSegment = subtitlecore.PairedTranslationSegment
type pairedTranslationInput = subtitlecore.PairedTranslationInput
type pairedTranslationSource = subtitlecore.PairedTranslationSource
type sourceSpeechTiming = subtitlecore.SourceSpeechTiming
type budgetedChatCompleter = subtitlecore.BudgetedChatCompleter

func flattenPairedSentences(sentences []pairedSentence) []*TranslatedItem {
	return subtitlecore.FlattenPairedSentences(sentences)
}
func pairedTranslationResponseBudget(text string, limit int) int {
	return subtitlecore.PairedTranslationResponseBudget(text, limit)
}
func buildPairedTranslationBatchesWithTimings(texts []string, timings []sourceSpeechTiming, originLang, targetLang types.StandardLanguageCode, limit, batchSize int, terms ...translationTerm) ([]pairedTranslationInput, error) {
	return subtitlecore.BuildPairedTranslationBatchesWithTimings(texts, timings, originLang, targetLang, limit, batchSize, terms...)
}
func buildPairedTranslationBatches(texts []string, originLang, targetLang types.StandardLanguageCode, limit, batchSize int, terms ...translationTerm) ([]pairedTranslationInput, error) {
	return subtitlecore.BuildPairedTranslationBatches(texts, originLang, targetLang, limit, batchSize, terms...)
}
func subtitleAcceptedLimit(limit int) int    { return subtitlecore.SubtitleAcceptedLimit(limit) }
func compactSubtitleText(text string) string { return subtitlecore.CompactSubtitleText(text) }
func hasSubtitleContent(text string) bool    { return subtitlecore.HasSubtitleContent(text) }
func (t *Translator) translatePairedSentences(ctx context.Context, texts []string, originLang, targetLang types.StandardLanguageCode, limit, batchSize int, onBatch func([]pairedSentence, int, int) error, onProgress ...func(completed, total int)) ([]pairedSentence, error) {
	return t.subtitleCore().TranslatePairedSentences(ctx, texts, originLang, targetLang, limit, batchSize, onBatch, onProgress...)
}
func (t *Translator) translatePairedSentencesWithTimings(ctx context.Context, texts []string, timingSpans []subtitleTimingSpan, timingEstimated bool, originLang, targetLang types.StandardLanguageCode, limit, batchSize int, onBatch func([]pairedSentence, int, int) error, onProgress ...func(completed, total int)) ([]pairedSentence, error) {
	return t.subtitleCore().TranslatePairedSentencesWithTimings(ctx, texts, coreSpans(timingSpans), timingEstimated, originLang, targetLang, limit, batchSize, onBatch, onProgress...)
}
func (t *Translator) parsePairedTranslation(response string, input pairedTranslationInput, originLang, targetLang types.StandardLanguageCode) ([]pairedSentence, error) {
	return t.subtitleCore().ParsePairedTranslation(response, input, originLang, targetLang)
}
func subtitleWordTimingSpans(words []VttWord, expected string) ([]subtitleTimingSpan, error) {
	a, b := subtitlecore.SubtitleWordTimingSpans(words, expected)
	return serviceSpans(a), b
}
func subtitlePositionTime(spans []subtitleTimingSpan, position int, ending bool) int64 {
	return subtitlecore.SubtitlePositionTime(coreSpans(spans), position, ending)
}

const translationSentenceRequestLimit = subtitlecore.TranslationSentenceRequestLimit
const plainTranslationPrompt = subtitlecore.PlainTranslationPrompt

func repairPairedTargetCommas(item pairedTranslationOutputSentence, limit int) pairedTranslationOutputSentence {
	return subtitlecore.RepairPairedTargetCommas(item, limit)
}
func repairPairedBoundaries(item pairedTranslationOutputSentence, sourceText string, limit int) (pairedTranslationOutputSentence, bool) {
	return subtitlecore.RepairPairedBoundaries(item, sourceText, limit)
}
func pairedSentenceSegmentsValid(sentence pairedSentence, sourceText string) bool {
	return subtitlecore.PairedSentenceSegmentsValid(sentence, sourceText)
}
func (t *Translator) recoverPairedSentence(sentence pairedSentence, source pairedTranslationSource, originLang, targetLang types.StandardLanguageCode) (pairedSentence, bool) {
	return t.subtitleCore().RecoverPairedSentence(sentence, source, originLang, targetLang)
}
func (t *Translator) untranslatedPairedSentence(source pairedTranslationSource, targetLang types.StandardLanguageCode) pairedSentence {
	return t.subtitleCore().UntranslatedPairedSentence(source, targetLang)
}
func (t *Translator) translationNotice(message string) { t.subtitleCore().TranslationNotice(message) }
func pairedSentenceWithinLimit(sentence pairedSentence, limit int) bool {
	return subtitlecore.PairedSentenceWithinLimit(sentence, limit)
}
func promptLanguageLabel(code types.StandardLanguageCode) string {
	return subtitlecore.PromptLanguageLabel(code)
}
func pairedPromptTargetLabel(targetLanguage string) string {
	return subtitlecore.PairedPromptTargetLabel(targetLanguage)
}
func (t *Translator) pairedPrompt(input pairedTranslationInput) string {
	return t.subtitleCore().PairedPrompt(input)
}
func (t *Translator) translatePairedBatch(ctx context.Context, input pairedTranslationInput, originLang, targetLang types.StandardLanguageCode, save func(pairedSentence, bool) error) (pairedTranslationInput, error) {
	return t.subtitleCore().TranslatePairedBatch(ctx, input, originLang, targetLang, save)
}

const translationSentenceBytes = subtitlecore.TranslationSentenceBytes
const translationRequestBytes = subtitlecore.TranslationRequestBytes
const translationOutputBudget = subtitlecore.TranslationOutputBudget
