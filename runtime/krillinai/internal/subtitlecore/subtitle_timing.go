package subtitlecore

import (
	"fmt"
	"krillin-ai/internal/subtitledata"
	"krillin-ai/internal/types"
	"strings"
	"unicode/utf8"
)

func PairedAudioTiming(blocks []*subtitledata.SrtBlock, words []types.Word, language types.StandardLanguageCode, offset float64, fallback TimingFallback) ([]*subtitledata.SrtBlock, []SubtitleTimingSpan, error) {
	var expected strings.Builder
	for _, block := range blocks {
		expected.WriteString(block.OriginLanguageSentence)
	}
	expectedText := expected.String()
	vttWords := AlignedVttWordsFromTranscription(&types.TranscriptionData{Text: expectedText, Words: words}, offset, 0)
	var spans []SubtitleTimingSpan
	var err error
	if len(vttWords) > 0 {
		spans, err = WhisperSentenceTimingSpans(vttWords, expectedText)
	} else {
		err = fmt.Errorf("missing aligned word timestamps")
	}
	if err != nil {
		// 部分转录器的全文与词列表无法对齐，沿用既有匹配器生成 cue 时间。
		if fallback == nil {
			return nil, nil, err
		}
		generated, err := fallback(blocks, words, language, offset)
		if err != nil {
			return nil, nil, err
		}
		for i := range generated {
			generated[i].TimingEstimated = true
			if i < len(blocks) && generated[i].SentenceKey == "" {
				generated[i].SentenceKey = blocks[i].SentenceKey
			}
		}
		spans, _, err = SubtitleBlockTimingSpans(generated)
		return generated, spans, err
	}
	position := 0
	generated := make([]*subtitledata.SrtBlock, 0, len(blocks))
	for _, block := range blocks {
		copy := *block
		start := SubtitlePositionTime(spans, position, false)
		position += utf8.RuneCountInString(CompactSubtitleText(block.OriginLanguageSentence))
		end := SubtitlePositionTime(spans, position, true)
		if end <= start {
			return nil, nil, fmt.Errorf("字幕%d分段后时间不足", block.Index)
		}
		copy.Timestamp = FormatSRTTimeline(start, end)
		copy.TimingEstimated = false
		generated = append(generated, &copy)
	}
	return generated, spans, nil
}

func SubtitleBlockTimingSpans(blocks []*subtitledata.SrtBlock) ([]SubtitleTimingSpan, string, error) {
	var spans []SubtitleTimingSpan
	var texts []string
	position := 0
	for _, block := range blocks {
		start, end, err := ParseSRTTimeline(block.Timestamp)
		if err != nil || end <= start {
			return nil, "", fmt.Errorf("字幕%d时间无效", block.Index)
		}
		length := utf8.RuneCountInString(CompactSubtitleText(block.OriginLanguageSentence))
		if length == 0 {
			return nil, "", fmt.Errorf("字幕%d缺少原文", block.Index)
		}
		spans = append(spans, SubtitleTimingSpan{position, position + length, start, end})
		position += length
		texts = append(texts, block.OriginLanguageSentence)
	}
	return spans, strings.Join(texts, ""), nil
}

func SplitShortSubtitleBlocks(blocks []*subtitledata.SrtBlock, spans []SubtitleTimingSpan, maxChars, maxWords, hardLimit int) (map[int][]subtitledata.SrtBlock, error) {
	result := make(map[int][]subtitledata.SrtBlock)
	position := 0

	if maxChars <= 0 || maxChars > hardLimit {
		maxChars = hardLimit
	}
	fitsLine := func(text string) bool {
		return SubtitleTargetLength(text) <= hardLimit && (maxWords <= 0 || len(strings.Fields(text)) <= maxWords)
	}
	for _, block := range blocks {
		parts, err := SplitSubtitleText(block.OriginLanguageSentence, func(text string) bool {
			return SubtitleTargetLength(text) <= maxChars && fitsLine(text)
		})
		if err != nil {
			// 极小排版目标不能破坏字素簇或阻止产出完整字幕。
			parts = []string{block.OriginLanguageSentence}
		}
		// 保留短尾词回并，但不突破单行硬上限或音频短字幕词数限制。
		if len(parts) > 1 {
			last := parts[len(parts)-1]
			if len(strings.Fields(last)) == 1 && SubtitleTargetLength(last) <= 12 {
				tail := strings.TrimSpace(block.OriginLanguageSentence)
				for _, part := range parts[:len(parts)-2] {
					tail = strings.TrimSpace(tail[len(part):])
				}
				if fitsLine(tail) {
					parts[len(parts)-2] = tail
					parts = parts[:len(parts)-1]
				}
			}
		}
		blockStart := position
		invalidTiming := false
		for _, part := range parts {
			start := SubtitlePositionTime(spans, position, false)
			position += utf8.RuneCountInString(CompactSubtitleText(part))
			end := SubtitlePositionTime(spans, position, true)
			if end <= start {
				invalidTiming = true
			}
			result[block.Index] = append(result[block.Index], subtitledata.SrtBlock{Timestamp: FormatSRTTimeline(start, end), OriginLanguageSentence: part})
		}
		if invalidTiming {
			start, end := SubtitlePositionTime(spans, blockStart, false), SubtitlePositionTime(spans, position, true)
			if end <= start {
				return nil, fmt.Errorf("短字幕%d没有可用的时间区间", block.Index)
			}
			result[block.Index] = []subtitledata.SrtBlock{{Timestamp: FormatSRTTimeline(start, end), OriginLanguageSentence: block.OriginLanguageSentence}}
		}
	}
	return result, nil
}

func (t *Translator) TimedBlocks(paired []PairedSentence, spans []SubtitleTimingSpan, timingEstimated bool) ([]*subtitledata.SrtBlock, error) {
	var output []*subtitledata.SrtBlock
	position := 0
	for _, sentence := range paired {
		sentenceStart, outputStart := position, len(output)
		invalidTiming := false
		for i, source := range sentence.Source {
			start := SubtitlePositionTime(spans, position, false)
			position += utf8.RuneCountInString(CompactSubtitleText(source))
			end := SubtitlePositionTime(spans, position, true)
			if end <= start {
				invalidTiming = true
			}
			output = append(output, &subtitledata.SrtBlock{
				Index:                  len(output) + 1,
				Timestamp:              FormatSRTTimeline(start, end),
				OriginLanguageSentence: strings.TrimSpace(source),
				TargetLanguageSentence: strings.TrimSpace(sentence.Target[i]),
				SentenceKey:            sentence.ID,
				TimingEstimated:        timingEstimated,
			})
		}
		if invalidTiming {
			start, end := SubtitlePositionTime(spans, sentenceStart, false), SubtitlePositionTime(spans, position, true)
			if end <= start {
				return nil, fmt.Errorf("句子%s没有可用的字幕时间区间", sentence.ID)
			}
			output = append(output[:outputStart], &subtitledata.SrtBlock{
				Index:                  outputStart + 1,
				Timestamp:              FormatSRTTimeline(start, end),
				OriginLanguageSentence: sentence.FullSource,
				TargetLanguageSentence: sentence.FullTarget,
				SentenceKey:            sentence.ID,
				TimingEstimated:        timingEstimated,
			})
			t.TranslationNotice(fmt.Sprintf("第%s句分段时间不足，已合并为完整句字幕继续处理", sentence.ID))
		}
	}

	return output, nil
}
