package service

import (
	"context"
	"encoding/json"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/clipperhouse/uax29/v2/graphemes"
)

const sourceTranscriptFile = "source-transcript.json"
const sourceSentenceComparisonFile = "source-sentences.json"

type sourceTranscript struct {
	Text  string    `json:"text"`
	Words []VttWord `json:"words"`
}

func readSourceTranscript(step *types.SubtitleTaskStepParam) *sourceTranscript {
	if step.TaskBasePath == "" || !usesChineseSentenceGrouping(step.OriginLanguage, step.TargetLanguage) {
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

func usesChineseSentenceGrouping(origin, target types.StandardLanguageCode) bool {
	return origin == types.LanguageNameSimplifiedChinese && target == types.LanguageNameEnglish
}

func (transcript *sourceTranscript) append(transcription *types.TranscriptionData, start, end float64) {
	transcript.Text += transcription.Text
	for _, word := range transcription.Words {
		wordStart := math.Min(end, start+math.Max(0, word.Start))
		wordEnd := math.Min(end, start+math.Max(0, word.End))
		transcript.Words = append(transcript.Words, VttWord{
			Text: word.Text, Start: formatSourceTokenTime(wordStart), End: formatSourceTokenTime(wordEnd),
		})
	}
}

func formatSourceTokenTime(seconds float64) string {
	timestamp, _, _ := strings.Cut(formatSRTTimeline(int64(math.Round(seconds*1000)), 0), " --> ")
	return timestamp
}

func whisperSentenceTimingSpans(words []VttWord, text string) ([]subtitleTimingSpan, error) {
	timedWords := append([]VttWord(nil), words...)
	for i := len(timedWords) - 2; i >= 0; i-- {
		word, next := &timedWords[i], timedWords[i+1]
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

type chineseSentenceBoundary struct {
	After       string `json:"after"`
	Punctuation string `json:"punctuation"`
}

type sourceSentence struct {
	Text        string `json:"text"`
	Punctuation string `json:"punctuation,omitempty"`
	StartMS     int64  `json:"startMs"`
	EndMS       int64  `json:"endMs"`
}

type sourceSentenceComparison struct {
	TimingEstimated bool             `json:"timingEstimated"`
	Before          []sourceSentence `json:"before"`
	After           []sourceSentence `json:"after"`
}

const chineseSentencePrompt = `任务 chinese_sentence_boundaries：给口播转录找中文完整语义句的边界。
text 是原始数据。结合语义、上下文、现有标点和 pauses 中的停顿判断。短停顿也可换句，长停顿也可能是句中换气。
完整的人物介绍、事件叙述，以及后面开启的新主题分别成句。人物介绍中的姓名、年龄代际和身份可以是同一句。时间短语开头的新叙述要和前一个完整陈述分开。短语、数字与单位、百分比、姓名、关联分句或句内并列项不要拆开。
只返回真正的句界。after 必须逐字复制 text 中截止切点的 4 到 28 个字符，包含切点之前已有的标点，能在 text 中唯一找到。按原文顺序列出，不返回文本末尾。punctuation 只能是 。！？。没有句界返回空数组。
只输出 JSON，例如 {"boundaries":[{"after":"一位工程师,","punctuation":"。"}]}。`

func (t *Translator) groupChineseSentences(ctx context.Context, text string, spans []subtitleTimingSpan, timingEstimated bool) sourceSentenceComparison {
	comparison := sourceSentenceComparison{TimingEstimated: timingEstimated}
	position := 0
	for _, sentence := range splitTranslationSentences(text) {
		length := utf8.RuneCountInString(compactSubtitleText(sentence))
		if length == 0 {
			continue
		}
		start := subtitlePositionTime(spans, position, false)
		end := subtitlePositionTime(spans, position+length, true)
		original := sourceSentence{Text: sentence, StartMS: start, EndMS: end}
		comparison.Before = append(comparison.Before, original)
		grouped := t.resolveChineseSentenceBoundaries(ctx, sentence, spans, position)
		if len(grouped) == 0 {
			grouped = []sourceSentence{original}
		}
		comparison.After = append(comparison.After, grouped...)
		position += length
	}
	return comparison
}

func (t *Translator) resolveChineseSentenceBoundaries(ctx context.Context, text string, spans []subtitleTimingSpan, from int) []sourceSentence {
	if t.chatCompleter == nil || len(spans) == 0 || ctx.Err() != nil || utf8.RuneCountInString(text) < 22 {
		return nil
	}
	if len(text) > translationSentenceBytes {
		parts, err := splitTranslationSentenceForBudget(text, translationSentenceBytes, subtitleTargetLimit())
		if err != nil || len(parts) < 2 {
			return nil
		}
		var sentences []sourceSentence
		for _, part := range parts {
			next := from + utf8.RuneCountInString(compactSubtitleText(part))
			resolved := t.resolveChineseSentenceBoundaries(ctx, part, spans, from)
			if len(resolved) == 0 {
				resolved = []sourceSentence{{Text: part, StartMS: subtitlePositionTime(spans, from, false), EndMS: subtitlePositionTime(spans, next, true)}}
			}
			sentences = append(sentences, resolved...)
			from = next
		}
		return sentences
	}

	type pause struct {
		After string `json:"after"`
		MS    int64  `json:"ms"`
	}
	var pauses []pause
	compact := []rune(compactSubtitleText(text))
	first := sort.Search(len(spans), func(i int) bool { return spans[i].to > from })
	for i := first; i+1 < len(spans); i++ {
		span := spans[i]
		if span.to >= from+len(compact) {
			break
		}
		gap := spans[i+1].start - span.end
		if gap >= 90 {
			offset := span.to - from
			pauses = append(pauses, pause{After: string(compact[max(0, offset-10):offset]), MS: gap})
		}
	}
	payload, _ := json.Marshal(struct {
		Text   string  `json:"text"`
		Pauses []pause `json:"pauses,omitempty"`
	}{Text: text, Pauses: pauses})
	requestCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	prompt := chineseSentencePrompt + "\n" + string(payload)
	var response string
	var err error
	if completer, ok := t.chatCompleter.(contextChatCompleter); ok {
		response, err = completer.ChatCompletionContext(requestCtx, prompt)
	} else {
		response, err = t.chatCompleter.ChatCompletion(prompt)
	}
	if err != nil {
		return nil
	}
	var result struct {
		Boundaries []chineseSentenceBoundary `json:"boundaries"`
	}
	if err := json.Unmarshal([]byte(util.ExtractJSONObject(response, "boundaries")), &result); err != nil {
		return nil
	}
	return applyChineseSentenceBoundaries(text, spans, from, result.Boundaries)
}

func applyChineseSentenceBoundaries(text string, spans []subtitleTimingSpan, from int, boundaries []chineseSentenceBoundary) []sourceSentence {
	allowed := make(map[int]bool)
	iter := graphemes.FromString(text)
	for iter.Next() {
		allowed[iter.End()] = true
	}
	var sentences []sourceSentence
	previous := 0
	appendSentence := func(end int, punctuation string) bool {
		part := strings.TrimSpace(text[previous:end])
		if !hasSubtitleContent(part) {
			return false
		}
		next := from + utf8.RuneCountInString(compactSubtitleText(part))
		startMs := subtitlePositionTime(spans, from, false)
		endMs := subtitlePositionTime(spans, next, true)
		if endMs <= startMs || (len(sentences) > 0 && startMs < sentences[len(sentences)-1].EndMS) {
			return false
		}
		sentences = append(sentences, sourceSentence{Text: part, Punctuation: punctuation, StartMS: startMs, EndMS: endMs})
		previous, from = end, next
		return true
	}
	for _, boundary := range boundaries {
		anchor := strings.TrimSpace(boundary.After)
		index := strings.Index(text, anchor)
		end := index + len(anchor)
		if utf8.RuneCountInString(anchor) < 4 || index < 0 || strings.LastIndex(text, anchor) != index ||
			end <= previous || end >= len(text) || !allowed[end] ||
			(boundary.Punctuation != "。" && boundary.Punctuation != "！" && boundary.Punctuation != "？") {
			return nil
		}
		left, _ := utf8.DecodeLastRuneInString(text[:end])
		right, _ := utf8.DecodeRuneInString(text[end:])
		if (unicode.IsDigit(left) && (unicode.IsDigit(right) || strings.ContainsRune("%％", right))) ||
			(left < utf8.RuneSelf && unicode.IsLetter(left) && right < utf8.RuneSelf && unicode.IsLetter(right)) {
			return nil
		}
		if !appendSentence(end, boundary.Punctuation) {
			return nil
		}
	}
	if !appendSentence(len(text), "") {
		return nil
	}
	return sentences
}

func writeSourceSentenceComparison(dir string, comparison sourceSentenceComparison) error {
	data, err := json.MarshalIndent(comparison, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, sourceSentenceComparisonFile), data, 0600)
}
