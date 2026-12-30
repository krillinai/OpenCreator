package service

import (
	"context"
	_ "embed"
	"fmt"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
	"strings"
	"unicode/utf8"
)

func subtitleTargetLimit() int {
	limit := config.Conf.App.MaxSentenceLength
	if limit <= 0 {
		limit = 60
	}
	return limit
}

func (t *Translator) BatchTranslateSrtBlocks(ctx context.Context, blocks []*util.SrtBlock, originLang, targetLang string, taskPtr *types.SubtitleTask, wordTimings ...[]VttWord) ([]*util.SrtBlock, error) {
	var words []VttWord
	if len(wordTimings) > 0 {
		words = wordTimings[0]
	}
	return t.batchTranslateSrtBlocks(ctx, blocks, originLang, targetLang, taskPtr, words, nil, "")
}

func (t *Translator) batchTranslateSrtBlocks(ctx context.Context, blocks []*util.SrtBlock, originLang, targetLang string, taskPtr *types.SubtitleTask, wordTimings []VttWord, transcript *sourceTranscript, workdir string) ([]*util.SrtBlock, error) {
	var texts []string
	var spans []subtitleTimingSpan
	position := 0
	for _, block := range blocks {
		if block == nil || !hasSubtitleContent(block.OriginLanguageSentence) {
			return nil, fmt.Errorf("输入字幕缺少原文")
		}
		start, end, err := parseSRTTimeline(block.Timestamp)
		if err != nil || start < 0 || end <= start {
			return nil, fmt.Errorf("第%d条原文字幕时间无效", block.Index)
		}
		text := strings.Join(strings.Fields(block.OriginLanguageSentence), " ")
		length := utf8.RuneCountInString(compactSubtitleText(text))
		spans = append(spans, subtitleTimingSpan{position, position + length, start, end})
		position += length
		texts = append(texts, text)
	}
	timingEstimated := true
	// cue 是时间边界，不是语义句界；先连起全文，让同一分句器看到跨 cue 的缩写和姓名。
	if len(texts) > 0 {
		texts = []string{strings.Join(texts, " ")}
	}
	matchedTranscript := transcript != nil && len(texts) > 0 && compactSubtitleText(transcript.Text) == compactSubtitleText(texts[0])
	if matchedTranscript {
		texts[0] = strings.Join(strings.Fields(transcript.Text), " ")
		wordTimings = transcript.Words
	}
	if len(wordTimings) > 0 {
		wordTiming := subtitleWordTimingSpans
		if matchedTranscript {
			wordTiming = whisperSentenceTimingSpans
		}
		wordSpans, err := wordTiming(wordTimings, strings.Join(texts, ""))
		if err != nil {
			t.translationNotice("词级时间无法完整匹配，已保留全部字幕并改用原字幕时间区间")
		} else {
			spans = wordSpans
			timingEstimated = false
		}
	}
	var comparison sourceSentenceComparison
	if len(texts) > 0 {
		comparison = t.groupSourceSentences(ctx, texts[0], spans, timingEstimated, types.StandardLanguageCode(originLang), nil)
		if comparison.FatalErr != nil {
			return nil, comparison.FatalErr
		}
		if grouped := sourceSentenceTexts(comparison.After); len(grouped) > 0 {
			texts = grouped
		}
	}
	batchSize := config.Conf.App.VttBatchSize
	if batchSize <= 0 {
		batchSize = 10
	}
	batchSize = min(3, batchSize)
	var onProgress func(completed, total int)
	if taskPtr != nil {
		onProgress = taskPtr.SetTranslationProgress
	}
	paired, err := t.translatePairedSentencesWithTimings(ctx, texts, spans, timingEstimated, types.StandardLanguageCode(originLang), types.StandardLanguageCode(targetLang), subtitleTargetLimit(), batchSize, nil, onProgress)
	if err != nil {
		if len(blocks) > 0 {
			return nil, fmt.Errorf("字幕%d-%d: %w", blocks[0].Index, blocks[len(blocks)-1].Index, err)
		}
		return nil, err
	}
	output, err := t.subtitleCore().TimedBlocks(paired, coreSpans(spans), timingEstimated)
	if err != nil {
		return nil, err
	}
	if t.durationShorteningEnabled {
		output, err = t.shortenTimedSubtitleBlocks(ctx, output, originLang, targetLang)
		if err != nil {
			return nil, err
		}
	}
	if workdir != "" && len(texts) > 0 {
		if err := writeSourceSentenceComparison(workdir, comparison); err != nil {
			return nil, err
		}
	}
	return output, nil
}
