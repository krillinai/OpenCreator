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
	if m == 0 || n == 0 {
		return nil, false
	}
	windowed := m > 4_000_000/n
	rows, width := m, n
	if windowed {
		rows, width = min(m, 1024), min(n, 1024)
	}
	// Reuse one bounded matrix. The last quarter provides lookahead only:
	// commit through the last matched pair and restart after both coordinates.
	dp := make([]uint16, (rows+1)*(width+1))
	assigned := make([]runeTiming, m)
	anchors := make([]int, 0, min(m, n))
	for a, b := 0, 0; a < m && b < n; {
		h, w := min(rows, m-a), min(width, n-b)
		cols := w + 1
		clear(dp[:(h+1)*cols])
		for i := h - 1; i >= 0; i-- {
			row, next := i*cols, (i+1)*cols
			for j := w - 1; j >= 0; j-- {
				if textRunes[a+i].lower == wordRunes[b+j].lower {
					dp[row+j] = dp[next+j+1] + 1
				} else {
					dp[row+j] = max(dp[next+j], dp[row+j+1])
				}
			}
		}
		endI, endJ := h, w
		if a+h < m {
			endI = h * 3 / 4
		}
		if b+w < n {
			endJ = w * 3 / 4
		}
		nextA, nextB := a, b
		i, j := 0, 0
		for i < endI && j < endJ {
			if textRunes[a+i].lower == wordRunes[b+j].lower {
				word := wordRunes[b+j]
				assigned[a+i] = runeTiming{has: true, start: word.start, end: word.end}
				anchors = append(anchors, a+i)
				i++
				j++
				nextA, nextB = a+i, b+j
			} else if dp[(i+1)*cols+j] >= dp[i*cols+j+1] {
				i++
			} else {
				j++
			}
		}
		if endI == h && endJ == w {
			break
		}
		if nextA == a {
			nextA, nextB = a+i, b+j
		}
		a, b = nextA, nextB
	}
	if len(anchors) == 0 || len(anchors)*10 < min(m, n)*7 {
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
	previousMS := int64(math.Round(startOffset * 1000))
	lastMS := int64(math.Round(endCap * 1000))
	if windowed && endCap > startOffset && lastMS-previousMS < int64(m) {
		return nil, false
	}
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
		if windowed {
			// Reserve at least one millisecond for each remaining rune, including
			// missing edge tokens and overlapping recognition timestamps.
			start := max(previousMS, int64(math.Round(ws*1000)))
			if endCap > startOffset {
				start = min(start, lastMS-int64(m-i))
			}
			end := max(start+1, int64(math.Round(we*1000)))
			if endCap > startOffset {
				end = min(end, lastMS-int64(m-i-1))
			}
			ws, we = float64(start)/1000, float64(end)/1000
			previousMS = end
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
