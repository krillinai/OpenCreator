package subtitlecore

import (
	"context"
	"krillin-ai/internal/types"
	"math"
	"strings"
	"unicode"
	"unicode/utf8"
)

type TranslatedItem struct {
	OriginText     string
	TranslatedText string
	SentenceKey    string
}

type ContextChatCompleter interface {
	ChatCompletionContext(context.Context, string) (string, error)
}

func AlignedVttWordsFromTranscription(transcription *types.TranscriptionData, start, end float64) []VttWord {
	if transcription == nil {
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
		if lcsWords, ok := alignWordsByRuneLCS(transcription.Text, words, start, end); ok {
			return lcsWords
		}
	}
	vttWords := make([]VttWord, 0, len(words))
	for i, word := range words {
		text := word.Text
		if positions != nil && i+1 < len(positions) {
			text = transcription.Text[positions[i]:positions[i+1]]
		}
		wordStart := start + math.Max(0, word.Start)
		wordEnd := start + math.Max(0, word.End)
		if end > start {
			wordStart = math.Min(end, wordStart)
			wordEnd = math.Min(end, wordEnd)
		}
		if wordEnd < wordStart {
			wordEnd = wordStart
		}
		vttWords = append(vttWords, VttWord{
			Text:  text,
			Start: formatSourceTokenTime(wordStart),
			End:   formatSourceTokenTime(wordEnd),
		})
	}
	return vttWords
}

func ValidTranscriptionWordPositions(text string, words []types.Word) []int {
	positions := transcriptionWordTextPositions(text, words)
	if positions == nil {
		return nil
	}
	for i, word := range words {
		spanRunes := utf8.RuneCountInString(text[positions[i]:positions[i+1]])
		wordRunes := utf8.RuneCountInString(strings.TrimSpace(word.Text))
		if spanRunes-wordRunes > 24 {
			return nil
		}
	}
	return positions
}

// Reconcile minor ASR character omissions/substitutions against the full transcript
// using monotonic rune LCS so downstream timing retains real word anchors.
func alignWordsByRuneLCS(text string, words []types.Word, startOffset, endCap float64) ([]VttWord, bool) {
	type textRuneEntry struct {
		raw   rune
		lower rune
	}
	type wordRuneEntry struct {
		lower rune
		start float64
		end   float64
	}
	type runeTiming struct {
		has   bool
		start float64
		end   float64
	}

	var textRunes []textRuneEntry
	for _, r := range text {
		if !unicode.IsSpace(r) {
			textRunes = append(textRunes, textRuneEntry{raw: r, lower: unicode.ToLower(r)})
		}
	}
	var wordRunes []wordRuneEntry
	for _, word := range words {
		var nonSpace []rune
		for _, r := range word.Text {
			if !unicode.IsSpace(r) {
				nonSpace = append(nonSpace, unicode.ToLower(r))
			}
		}
		k := len(nonSpace)
		if k == 0 {
			continue
		}
		wStart := math.Max(0, word.Start)
		wEnd := math.Max(wStart, word.End)
		for idx, r := range nonSpace {
			wordRunes = append(wordRunes, wordRuneEntry{
				lower: r,
				start: wStart + (wEnd-wStart)*float64(idx)/float64(k),
				end:   wStart + (wEnd-wStart)*float64(idx+1)/float64(k),
			})
		}
	}
	m, n := len(textRunes), len(wordRunes)
	if m == 0 || n == 0 || m > 4_000_000/n {
		return nil, false
	}
	cols := n + 1
	// Every LCS length is bounded by min(m,n) <= sqrt(4,000,000) = 2,000.
	dp := make([]uint16, (m+1)*cols)
	for i := m - 1; i >= 0; i-- {
		row := i * cols
		nextRow := (i + 1) * cols
		ti := textRunes[i].lower
		for j := n - 1; j >= 0; j-- {
			if ti == wordRunes[j].lower {
				dp[row+j] = dp[nextRow+j+1] + 1
			} else if dp[nextRow+j] >= dp[row+j+1] {
				dp[row+j] = dp[nextRow+j]
			} else {
				dp[row+j] = dp[row+j+1]
			}
		}
	}
	lcsLen := int(dp[0])
	if lcsLen == 0 || lcsLen*10 < min(m, n)*7 {
		return nil, false
	}

	assigned := make([]runeTiming, m)
	anchors := make([]int, 0, lcsLen)
	for i, j := 0, 0; i < m && j < n; {
		if textRunes[i].lower == wordRunes[j].lower {
			assigned[i] = runeTiming{has: true, start: wordRunes[j].start, end: wordRunes[j].end}
			anchors = append(anchors, i)
			i++
			j++
		} else if dp[(i+1)*cols+j] >= dp[i*cols+j+1] {
			i++
		} else {
			j++
		}
	}
	if len(anchors) == 0 {
		return nil, false
	}

	firstAnchor := anchors[0]
	for i := 0; i < firstAnchor; i++ {
		assigned[i] = runeTiming{has: true, start: assigned[firstAnchor].start, end: assigned[firstAnchor].start}
	}
	for k := 0; k+1 < len(anchors); k++ {
		a, b := anchors[k], anchors[k+1]
		gapCount := b - a - 1
		if gapCount <= 0 {
			continue
		}
		prevEnd := assigned[a].end
		nextStart := assigned[b].start
		for g := 0; g < gapCount; g++ {
			if nextStart > prevEnd {
				gs := prevEnd + (nextStart-prevEnd)*float64(g)/float64(gapCount)
				ge := prevEnd + (nextStart-prevEnd)*float64(g+1)/float64(gapCount)
				assigned[a+1+g] = runeTiming{has: true, start: gs, end: ge}
			} else {
				assigned[a+1+g] = runeTiming{has: true, start: prevEnd, end: prevEnd}
			}
		}
	}
	lastAnchor := anchors[len(anchors)-1]
	for i := lastAnchor + 1; i < m; i++ {
		assigned[i] = runeTiming{has: true, start: assigned[lastAnchor].end, end: assigned[lastAnchor].end}
	}

	vttWords := make([]VttWord, 0, m)
	for i := 0; i < m; i++ {
		ws := startOffset + math.Max(0, assigned[i].start)
		we := startOffset + math.Max(0, assigned[i].end)
		if endCap > startOffset {
			ws = math.Min(endCap, ws)
			we = math.Min(endCap, we)
		}
		if we < ws {
			we = ws
		}
		vttWords = append(vttWords, VttWord{
			Text:  string(textRunes[i].raw),
			Start: formatSourceTokenTime(ws),
			End:   formatSourceTokenTime(we),
		})
	}
	return vttWords, true
}

func transcriptionWordTextPositions(text string, words []types.Word) []int {
	positions := make([]int, len(words)+1)
	offset := 0
	for i, word := range words {
		token := strings.TrimSpace(word.Text)
		index := strings.Index(text[offset:], token)
		if index < 0 || token == "" {
			return nil
		}
		positions[i] = offset + index
		offset += index + len(token)
	}
	positions[0], positions[len(words)] = 0, len(text)
	return positions
}

func AlignTranscriptionWords(text string, words []types.Word) ([]types.Word, bool) {
	textTokens := strings.Fields(text)
	if len(textTokens) == 0 {
		return nil, false
	}

	timedWords := make([]types.Word, 0, len(words))
	for _, word := range words {
		if normalizeTranscriptionToken(word.Text) != "" {
			timedWords = append(timedWords, word)
		}
	}
	if len(timedWords) == 0 {
		return nil, false
	}

	aligned := make([]types.Word, 0, len(textTokens))
	wordIndex := 0
	prefix := ""
	for _, textToken := range textTokens {
		target := normalizeTranscriptionToken(textToken)
		if target == "" {
			if len(aligned) == 0 {
				prefix += textToken + " "
			} else {
				aligned[len(aligned)-1].Text += " " + textToken
			}
			continue
		}

		start := wordIndex
		matched := ""
		for wordIndex < len(timedWords) && len(matched) < len(target) {
			matched += normalizeTranscriptionToken(timedWords[wordIndex].Text)
			wordIndex++
			if !strings.HasPrefix(target, matched) {
				return nil, false
			}
		}
		if matched != target {
			return nil, false
		}
		aligned = append(aligned, types.Word{
			Text:  prefix + textToken,
			Start: timedWords[start].Start,
			End:   timedWords[wordIndex-1].End,
		})
		prefix = ""
	}
	if wordIndex != len(timedWords) {
		return nil, false
	}
	if prefix != "" && len(aligned) > 0 {
		aligned[len(aligned)-1].Text += " " + strings.TrimSpace(prefix)
	}
	return aligned, len(aligned) > 0
}

func normalizeTranscriptionToken(text string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, text)
}

func ChatCompletionWithContext(ctx context.Context, completer types.ChatCompleter, prompt string) (string, error) {
	if contextual, ok := completer.(ContextChatCompleter); ok {
		return contextual.ChatCompletionContext(ctx, prompt)
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return completer.ChatCompletion(prompt)
}

// VttWord 表示VTT文件中的一个单词及其时间戳信息
type VttWord struct {
	Text  string // 单词文本，包含标点符号
	Start string // 开始时间戳字符串 (HH:MM:SS.mmm)
	End   string // 结束时间戳字符串 (HH:MM:SS.mmm)
	Num   int    // 序号
}
