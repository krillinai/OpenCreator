package service

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/clipperhouse/uax29/v2/graphemes"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"krillin-ai/pkg/whisper"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"go.uber.org/zap"
	"golang.org/x/sync/errgroup"
)

const translationBatchSize = 12

// filterStandaloneQuotes 过滤单独的双引号行
func filterStandaloneQuotes(text string) string {
	if strings.TrimSpace(text) == "\"" {
		return "" // 返回空字符串而不是单独的双引号
	}
	return text
}

// 翻译结果数据结构
type TranslatedItem struct {
	OriginText     string
	TranslatedText string
	SentenceKey    string
}

// 泛型数据结构，用于携带ID的数据
type DataWithId[T any] struct {
	Data T
	Id   int
}

// 音频片段结构体
type AudioSegment struct {
	AudioFile         string
	TranscriptionData *types.TranscriptionData
	SrtNoTsFile       string
}

type TranslationProgress struct {
	Fraction  float64
	Completed int
	Total     int
}

type contextChatCompleter interface {
	ChatCompletionContext(context.Context, string) (string, error)
}

func (s Service) audioToSubtitle(ctx context.Context, stepParam *types.SubtitleTaskStepParam) error {
	if stepParam.SubtitleResultType == types.SubtitleResultTypeOriginOnly {
		if err := s.audioToOriginSubtitle(ctx, stepParam); err != nil {
			return fmt.Errorf("audioToSubtitle audioToOriginSubtitle error: %w", err)
		}
		stepParam.TaskPtr.SetProgress(95)
		return nil
	}
	var err error
	err = s.audioToSrt(ctx, stepParam) // 这里进度更新到90%了
	if err != nil {
		return fmt.Errorf("audioToSubtitle audioToSrt error: %w", err)
	}
	err = splitSrt(stepParam)
	if err != nil {
		return fmt.Errorf("audioToSubtitle splitSrt error: %w", err)
	}
	// 更新字幕任务信息
	stepParam.TaskPtr.SetProgress(95)
	return nil
}

type originSubtitleCue struct {
	Start float64
	End   float64
	Text  string
}

type transcriptionSegmentError struct {
	error
	segmentNumber int
	attemptNumber int
}

func (err *transcriptionSegmentError) Unwrap() error { return err.error }

func (err *transcriptionSegmentError) TranscriptionPosition() (int, int) {
	return err.segmentNumber, err.attemptNumber
}

func (s Service) audioToOriginSubtitle(ctx context.Context, stepParam *types.SubtitleTaskStepParam) error {
	timePoints, err := s.getSplitPointsForAudio(stepParam)
	if err != nil {
		return err
	}
	cues := make([]originSubtitleCue, 0)
	var transcript sourceTranscript
	retainTranscript := shouldRetainSourceTranscript(config.Conf.Transcribe.Provider, stepParam.OriginLanguage, stepParam.TargetLanguage)
	transcriptEnd := timePoints[len(timePoints)-1]
	if retainTranscript && stepParam.InputVideoPath != "" {
		if duration, err := util.GetAudioDuration(stepParam.InputVideoPath); err == nil && duration > 0 {
			transcriptEnd = math.Min(transcriptEnd, duration)
		}
	}
	segmentCount := len(timePoints) - 1
	report := func(index, percent int) {
		fraction := float64(index) + clampFraction(float64(percent)/100)
		if index >= segmentCount {
			stepParam.TaskPtr.ReportProgress(types.TaskProgress{Phase: "transcribing_audio", Percent: 90, Message: fmt.Sprintf("语音识别完成 %d/%d 段", index, segmentCount), Completed: index, Total: segmentCount})
			return
		}
		stepParam.TaskPtr.ReportProgress(types.TaskProgress{Phase: "transcribing_audio", Percent: int(15 + fraction/float64(segmentCount)*75), Message: fmt.Sprintf("语音识别 %d/%d 段；正在识别第 %d 段（%d%%）", index, segmentCount, min(index+1, segmentCount), percent), Completed: index, Total: segmentCount})
	}
	for segmentIndex := 0; segmentIndex < segmentCount; segmentIndex++ {
		select {
		case <-ctx.Done():
			return ctx.Err()
		default:
		}

		report(segmentIndex, 0)
		audioPath := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitAudioFileNamePattern, segmentIndex))
		if err := ClipAudio(stepParam.AudioFilePath, audioPath, timePoints[segmentIndex], timePoints[segmentIndex+1]); err != nil {
			return err
		}
		var transcription *types.TranscriptionData
		attempts := config.Conf.App.TranscribeMaxAttempts
		if attempts < 1 {
			attempts = 1
		}
		attemptNumber := 0
		for range attempts {
			attemptNumber++
			transcription, err = s.transcribeAudio(
				segmentIndex,
				audioPath,
				string(stepParam.OriginLanguage),
				stepParam.TaskBasePath,
				func(percent int) {
					report(segmentIndex, percent)
				},
			)
			if err == nil {
				break
			}
			var classified *whisper.TranscriptionError
			if errors.As(err, &classified) && !classified.Retryable() {
				break
			}
		}
		if err != nil {
			return &transcriptionSegmentError{
				error:         fmt.Errorf("transcribe audio segment %d: %w", segmentIndex, err),
				segmentNumber: segmentIndex + 1,
				attemptNumber: attemptNumber,
			}
		}
		cues = append(cues, originCuesFromTranscription(
			transcription,
			timePoints[segmentIndex],
			timePoints[segmentIndex+1],
			stepParam.MaxWordOneLine,
			stepParam.OriginLanguage,
		)...)
		if retainTranscript && transcription != nil {
			transcript.append(transcription, timePoints[segmentIndex], math.Min(timePoints[segmentIndex+1], transcriptEnd))
		}
		report(segmentIndex+1, 0)
	}
	if len(cues) == 0 {
		return errors.New("transcription produced no subtitle cues")
	}
	if len(transcript.Words) > 0 {
		data, err := json.Marshal(transcript)
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(stepParam.TaskBasePath, sourceTranscriptFile), data, 0600); err != nil {
			return err
		}
	}
	return writeOriginSubtitleFile(
		filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskOriginLanguageSrtFileName),
		cues,
	)
}

func originCuesFromTranscription(
	transcription *types.TranscriptionData,
	offset float64,
	segmentEnd float64,
	maxWords int,
	language types.StandardLanguageCode,
) []originSubtitleCue {
	if transcription == nil {
		return nil
	}
	if maxWords <= 0 {
		maxWords = 12
	}
	words := make([]types.Word, 0, len(transcription.Words))
	for _, word := range transcription.Words {
		if strings.TrimSpace(word.Text) != "" {
			words = append(words, word)
		}
	}
	if len(words) == 0 {
		text := strings.TrimSpace(transcription.Text)
		if text == "" {
			return nil
		}
		return []originSubtitleCue{{Start: offset, End: segmentEnd, Text: text}}
	}
	if types.LanguageUsesWordSpaces(language) {
		if alignedWords, ok := alignTranscriptionWords(transcription.Text, words); ok {
			words = alignedWords
		}
	}

	cues := make([]originSubtitleCue, 0, (len(words)+maxWords-1)/maxWords)
	// Prefer contiguous original text, preserving Thai phrase spaces and punctuation.
	positions := validTranscriptionWordPositions(transcription.Text, words)
	boundaries := map[int]bool{0: true}
	iter := graphemes.FromString(transcription.Text)
	for iter.Next() {
		boundaries[iter.End()] = true
	}
	useFineCJKBreaks := false
	if !types.LanguageUsesWordSpaces(language) && positions != nil && len(words) > 2 {
		totalWordRunes := 0
		for _, word := range words {
			totalWordRunes += utf8.RuneCountInString(strings.TrimSpace(word.Text))
		}
		useFineCJKBreaks = totalWordRunes <= len(words)*4
	}
	for start := 0; start < len(words); {
		end := min(start+maxWords, len(words))
		if useFineCJKBreaks {
			end = nextFineCJKOriginCueEnd(transcription.Text, words, positions, start, maxWords)
		}
		if positions != nil {
			for end < len(words) && !boundaries[positions[end]] {
				end++
			}
		}
		parts := make([]string, 0, end-start)
		for _, word := range words[start:end] {
			parts = append(parts, strings.TrimSpace(word.Text))
		}
		separator := " "
		if !types.LanguageUsesWordSpaces(language) {
			separator = ""
		}
		cueStart := offset + words[start].Start
		cueEnd := offset + words[end-1].End
		if cueEnd <= cueStart {
			cueEnd = cueStart + 0.5
		}
		text := strings.Join(parts, separator)
		if positions != nil {
			text = strings.TrimSpace(transcription.Text[positions[start]:positions[end]])
		}
		cues = append(cues, originSubtitleCue{
			Start: cueStart,
			End:   cueEnd,
			Text:  text,
		})
		start = end
	}
	return cues
}

func shouldRetainSourceTranscript(provider string, origin, target types.StandardLanguageCode) bool {
	return origin != "" && target != "" && (provider == "whispercpp" || provider == "openai")
}

func nextFineCJKOriginCueEnd(text string, words []types.Word, positions []int, start, maxWords int) int {
	const (
		minRunesForBreak = 4
		pauseThreshold   = 0.25
		internalPauseGap = 0.08
	)
	softMaxRunes := max(maxWords*2, 24)
	bestPauseEnd := 0
	bestPauseGap := 0.0

	for i := start + 1; i <= len(words); i++ {
		cueText := strings.TrimSpace(text[positions[start]:positions[i]])
		cueRunes := utf8.RuneCountInString(cueText)
		lastRune, _ := utf8.DecodeLastRuneInString(cueText)
		if cueRunes >= 2 && strings.ContainsRune("。！？!?；;", lastRune) {
			return i
		}
		if cueRunes >= minRunesForBreak && strings.ContainsRune("，,、：:", lastRune) {
			return i
		}
		if i < len(words) {
			gap := words[i].Start - words[i-1].End
			if cueRunes >= minRunesForBreak && gap >= pauseThreshold {
				return i
			}
			if cueRunes >= minRunesForBreak && gap >= internalPauseGap {
				if bestPauseEnd == 0 || cueRunes >= softMaxRunes/2 && gap >= bestPauseGap {
					bestPauseEnd = i
					bestPauseGap = gap
				}
			}
		}
		if cueRunes >= softMaxRunes {
			if bestPauseEnd > start {
				return bestPauseEnd
			}
			return i
		}
	}
	return len(words)
}

func alignedVttWordsFromTranscription(transcription *types.TranscriptionData, start, end float64) []VttWord {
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
	positions := validTranscriptionWordPositions(transcription.Text, words)
	if positions == nil {
		if aligned, ok := alignTranscriptionWords(transcription.Text, words); ok {
			words = aligned
			positions = validTranscriptionWordPositions(transcription.Text, words)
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

func validTranscriptionWordPositions(text string, words []types.Word) []int {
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
	if m == 0 || n == 0 || m*n > 4_000_000 {
		return nil, false
	}
	cols := n + 1
	dp := make([]int, (m+1)*cols)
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
	lcsLen := dp[0]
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

func alignTranscriptionWords(text string, words []types.Word) ([]types.Word, bool) {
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

func writeOriginSubtitleFile(path string, cues []originSubtitleCue) error {
	file, err := os.Create(path)
	if err != nil {
		return err
	}
	defer file.Close()

	previousEnd := 0.0
	index := 0
	for _, cue := range cues {
		text := strings.TrimSpace(cue.Text)
		if text == "" {
			continue
		}
		start := cue.Start
		if start < previousEnd {
			start = previousEnd
		}
		end := cue.End
		if end <= start {
			end = start + 0.5
		}
		index++
		if _, err := fmt.Fprintf(
			file,
			"%d\n%s --> %s\n%s\n\n",
			index,
			util.FormatTime(float32(start)),
			util.FormatTime(float32(end)),
			text,
		); err != nil {
			return err
		}
		previousEnd = end
	}
	if index == 0 {
		return errors.New("transcription produced no subtitle cues")
	}
	return file.Sync()
}

//func splitAudio(stepParam *types.SubtitleTaskStepParam) error {
//	log.GetLogger().Info("audioToSubtitle.splitAudio start", zap.String("task id", stepParam.TaskId))
//	var err error
//	// 使用ffmpeg分割音频
//	outputPattern := filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskSplitAudioFileNamePattern) // 输出文件格式
//	segmentDuration := config.Conf.App.SegmentDuration * 60
//
//	cmd := exec.Command(
//		storage.FfmpegPath,
//		"-i", stepParam.AudioFilePath, // 输入
//		"-f", "segment", // 输出文件格式为分段
//		"-segment_time", fmt.Sprintf("%d", segmentDuration), // 每段时长（以秒为单位）
//		"-reset_timestamps", "1", // 重置每段时间戳
//		"-y", // 覆盖输出文件
//		outputPattern,
//	)
//	err = cmd.Run()
//	if err != nil {
//		log.GetLogger().Error("audioToSubtitle splitAudio ffmpeg err", zap.Any("stepParam", stepParam), zap.Error(err))
//		return fmt.Errorf("audioToSubtitle splitAudio ffmpeg err: %w", err)
//	}
//
//	// 获取分割后的文件列表
//	audioFiles, err := filepath.Glob(filepath.Join(stepParam.TaskBasePath, fmt.Sprintf("%s_*.mp3", types.SubtitleTaskSplitAudioFileNamePrefix)))
//	if err != nil {
//		log.GetLogger().Error("audioToSubtitle splitAudio filepath.Glob err", zap.Any("stepParam", stepParam), zap.Error(err))
//		return fmt.Errorf("audioToSubtitle splitAudio filepath.Glob err: %w", err)
//	}
//	if len(audioFiles) == 0 {
//		log.GetLogger().Error("audioToSubtitle splitAudio no audio files found", zap.Any("stepParam", stepParam))
//		return errors.New("audioToSubtitle splitAudio no audio files found")
//	}
//
//	for _, audioFile := range audioFiles {
//		stepParam.SmallAudios = append(stepParam.SmallAudios, &types.SmallAudio{
//			AudioFile: audioFile,
//		})
//	}
//
//	// 更新字幕任务信息
//	stepParam.TaskPtr.ProcessPct = 20
//
//	log.GetLogger().Info("audioToSubtitle.splitAudio end", zap.String("task id", stepParam.TaskId))
//	return nil
//}

func (s Service) transcribeAudio(
	id int,
	audioFilePath string,
	language string,
	taskBasePath string,
	reportProgress func(percent int),
) (transcriptionData *types.TranscriptionData, err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("audioToSubtitle transcribeAudio panic recovered: %v", r)
		}
	}()

	if transcriber, ok := s.Transcriber.(types.ProgressTranscriber); ok {
		transcriptionData, err = transcriber.TranscriptionWithProgress(
			audioFilePath,
			language,
			taskBasePath,
			reportProgress,
		)
	} else {
		transcriptionData, err = s.Transcriber.Transcription(audioFilePath, language, taskBasePath)
	}

	if err != nil {
		return nil, fmt.Errorf("audioToSubtitle transcribeAudio Transcription err: %w", err)
	}

	_ = util.SaveToDisk(transcriptionData, filepath.Join(taskBasePath, fmt.Sprintf(types.SubtitleTaskAudioTranscriptionDataPersistenceFileNamePattern, id)))

	if transcriptionData.Text == "" {
		log.GetLogger().Info("audioToSubtitle transcribeAudio TranscriptionData.Text is empty", zap.Any("audioFilePath", audioFilePath), zap.Any("taskBasePath", taskBasePath))
	}
	return transcriptionData, nil
}

func IsSplitUseSpace(language types.StandardLanguageCode) bool {
	if language == types.LanguageNameSimplifiedChinese || language == types.LanguageNameTraditionalChinese ||
		language == types.LanguageNameJapanese || language == types.LanguageNameKorean || language == types.LanguageNameThai {
		return true
	}

	return false
}

func (s Service) splitTextAndTranslateV2(
	ctx context.Context,
	basePath, inputText string,
	originLang, targetLang types.StandardLanguageCode,
	enableModalFilter bool,
	id int,
	reportProgress func(completed, total int) error,
	onProgress ...func(completed, total int),
) ([]*TranslatedItem, error) {
	return s.splitTextAndTranslateRecoverable(ctx, basePath, inputText, originLang, targetLang, enableModalFilter, id, nil, reportProgress, onProgress...)
}

func (s Service) splitTextAndTranslateRecoverable(
	ctx context.Context, basePath, inputText string,
	originLang, targetLang types.StandardLanguageCode,
	enableModalFilter bool, id int, task *types.SubtitleTask,
	reportProgress func(completed, total int) error,
	onProgress ...func(completed, total int),
) ([]*TranslatedItem, error) {
	return s.runPairedTranslationRecoverable(basePath, enableModalFilter, id, task, reportProgress, func(translator *Translator, onBatch func([]pairedSentence, int, int) error) ([]pairedSentence, error) {
		comparison := translator.groupSourceSentences(ctx, inputText, nil, true, originLang, nil)
		if comparison.fatalErr != nil {
			return nil, comparison.fatalErr
		}
		sentences := sourceSentenceTexts(comparison.After)
		if len(sentences) == 0 {
			sentences = splitTranslationSentences(inputText)
		}
		if basePath != "" {
			if writeErr := writeSourceSentenceComparison(basePath, comparison); writeErr != nil {
				log.GetLogger().Warn("write source-sentences.json failed", zap.Error(writeErr))
			}
		}
		return translator.translatePairedSentences(ctx, sentences, originLang, targetLang, subtitleTargetLimit(), translationBatchSize, onBatch, onProgress...)
	})
}

func (s Service) splitTranscriptionAndTranslateRecoverable(
	ctx context.Context, basePath string, transcription *types.TranscriptionData,
	segmentStart, segmentEnd float64,
	originLang, targetLang types.StandardLanguageCode,
	enableModalFilter bool, id int, task *types.SubtitleTask,
	reportProgress func(completed, total int) error,
	onProgress ...func(completed, total int),
) ([]*TranslatedItem, error) {
	if transcription == nil {
		return nil, nil
	}
	vttWords := alignedVttWordsFromTranscription(transcription, segmentStart, segmentEnd)
	if len(vttWords) == 0 {
		return s.splitTextAndTranslateRecoverable(ctx, basePath, transcription.Text, originLang, targetLang, enableModalFilter, id, task, reportProgress, onProgress...)
	}
	spans, err := whisperSentenceTimingSpans(vttWords, transcription.Text)
	if err != nil || len(spans) == 0 {
		return s.splitTextAndTranslateRecoverable(ctx, basePath, transcription.Text, originLang, targetLang, enableModalFilter, id, task, reportProgress, onProgress...)
	}
	unreliable := unreliableTranscriptionPauseOffsets(transcription)
	return s.runPairedTranslationRecoverable(basePath, enableModalFilter, id, task, reportProgress, func(translator *Translator, onBatch func([]pairedSentence, int, int) error) ([]pairedSentence, error) {
		comparison := translator.groupSourceSentences(ctx, transcription.Text, spans, false, originLang, unreliable)
		if comparison.fatalErr != nil {
			return nil, comparison.fatalErr
		}
		sentences := sourceSentenceTexts(comparison.After)
		if len(sentences) == 0 {
			sentences = splitTranslationSentences(transcription.Text)
		}
		if basePath != "" {
			if writeErr := writeSourceSentenceComparison(basePath, comparison); writeErr != nil {
				log.GetLogger().Warn("write source-sentences.json failed", zap.Error(writeErr))
			}
		}
		return translator.translatePairedSentencesWithTimings(ctx, sentences, spans, false, originLang, targetLang, subtitleTargetLimit(), translationBatchSize, onBatch, onProgress...)
	})
}

func (s Service) runPairedTranslationRecoverable(
	basePath string, enableModalFilter bool, id int, task *types.SubtitleTask,
	reportProgress func(completed, total int) error,
	translate func(*Translator, func([]pairedSentence, int, int) error) ([]pairedSentence, error),
) ([]*TranslatedItem, error) {
	translator := (&Translator{chatCompleter: s.ChatCompleter, filterNonSemanticFillers: enableModalFilter, terminologyEnabled: s.TerminologyEnabled, naturalizeEnabled: false}).withTranslationRecovery(basePath, task)
	var results []*TranslatedItem
	paired, err := translate(translator, func(batch []pairedSentence, completed, total int) error {
		results = append(results, flattenPairedSentences(batch)...)
		if basePath != "" {
			path := filepath.Join(basePath, fmt.Sprintf(types.SubtitleTaskTranslationDataPersistenceFileNamePattern, id))
			if err := util.SaveToDisk(results, path); err != nil {
				return fmt.Errorf("save translation checkpoint: %w", err)
			}
		}
		if reportProgress != nil {
			return reportProgress(completed, total)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	// 流式回调保留初译检查点，最终输出使用限时语义检查后的配对结果。
	results = flattenPairedSentences(paired)
	if basePath != "" {
		path := filepath.Join(basePath, fmt.Sprintf(types.SubtitleTaskTranslationDataPersistenceFileNamePattern, id))
		if err := util.SaveToDisk(results, path); err != nil {
			return nil, fmt.Errorf("save reviewed translation checkpoint: %w", err)
		}
	}
	return results, nil
}

func (s Service) translateSentenceRange(
	ctx context.Context,
	sentences []string,
	start, end int,
	targetLang types.StandardLanguageCode,
	enableModalFilter bool,
	onCompleted func(int, []*TranslatedItem) error,
) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	prompt, err := buildTranslationBatchPrompt(sentences, start, end, targetLang, enableModalFilter)
	if err == nil {
		var response string
		response, err = chatCompletionWithContext(ctx, s.ChatCompleter, prompt)
		if err == nil {
			var translations []string
			translations, err = parseTranslationBatch(response, end-start)
			if err == nil {
				items := make([]*TranslatedItem, len(translations))
				for offset, translatedText := range translations {
					items[offset] = &TranslatedItem{
						OriginText:     sentences[start+offset],
						TranslatedText: translatedText,
					}
				}
				return onCompleted(start, items)
			}
		}
	}

	if end-start <= 1 || isFatalTranslationError(err) {
		return fmt.Errorf("translate subtitle sentence %d: %w", start+1, err)
	}
	log.GetLogger().Warn("translation batch failed, splitting batch",
		zap.Int("start", start),
		zap.Int("end", end),
		zap.Error(err))
	middle := start + (end-start)/2
	if err := s.translateSentenceRange(ctx, sentences, start, middle, targetLang, enableModalFilter, onCompleted); err != nil {
		return err
	}
	return s.translateSentenceRange(ctx, sentences, middle, end, targetLang, enableModalFilter, onCompleted)
}

func buildTranslationBatchPrompt(
	sentences []string,
	start, end int,
	targetLang types.StandardLanguageCode,
	enableModalFilter bool,
) (string, error) {
	type inputItem struct {
		Index int    `json:"index"`
		Text  string `json:"text"`
	}
	type batchInput struct {
		ContextBefore []string    `json:"context_before,omitempty"`
		Items         []inputItem `json:"items"`
		ContextAfter  []string    `json:"context_after,omitempty"`
	}
	input := batchInput{Items: make([]inputItem, 0, end-start)}
	contextStart := start - 2
	if contextStart < 0 {
		contextStart = 0
	}
	input.ContextBefore = append(input.ContextBefore, sentences[contextStart:start]...)
	contextEnd := end + 2
	if contextEnd > len(sentences) {
		contextEnd = len(sentences)
	}
	input.ContextAfter = append(input.ContextAfter, sentences[end:contextEnd]...)
	for index := start; index < end; index++ {
		input.Items = append(input.Items, inputItem{Index: index - start + 1, Text: sentences[index]})
	}
	payload, err := json.Marshal(input)
	if err != nil {
		return "", err
	}
	modalRule := "保留有实际语义的语气词。"
	if enableModalFilter {
		modalRule = "忽略 um、uh、ah、oh 等无实际语义的语气词。"
	}
	return fmt.Sprintf(`你是专业字幕翻译员。把 items 中每条字幕翻译为%s。

要求：
1. 只返回一个 JSON 对象，不要 Markdown，不要解释。
2. 格式必须是 {"translations":[{"index":1,"text":"译文"}]}。
3. translations 必须与 items 数量完全相同，index 必须逐一对应，不能合并、拆分、遗漏或改变顺序。
4. 译文自然、简洁，并结合 context_before、items 和 context_after 保持术语与上下文一致。
5. 目标语言为中文时只能使用简体中文。
6. %s

输入 JSON：
%s`, types.GetStandardLanguageName(targetLang), modalRule, payload), nil
}

func chatCompletionWithContext(ctx context.Context, completer types.ChatCompleter, prompt string) (string, error) {
	if contextual, ok := completer.(contextChatCompleter); ok {
		return contextual.ChatCompletionContext(ctx, prompt)
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	return completer.ChatCompletion(prompt)
}

func parseTranslationBatch(response string, expected int) ([]string, error) {
	cleaned := strings.TrimSpace(response)
	if first, last := strings.Index(cleaned, "{"), strings.LastIndex(cleaned, "}"); first >= 0 && last > first {
		cleaned = cleaned[first : last+1]
	}
	var payload struct {
		Translations []struct {
			Index int    `json:"index"`
			Text  string `json:"text"`
		} `json:"translations"`
	}
	if err := json.Unmarshal([]byte(cleaned), &payload); err != nil {
		return nil, fmt.Errorf("invalid translation JSON: %w", err)
	}
	if len(payload.Translations) != expected {
		return nil, fmt.Errorf("translation count %d, want %d", len(payload.Translations), expected)
	}
	translations := make([]string, expected)
	seen := make([]bool, expected)
	for _, item := range payload.Translations {
		if item.Index < 1 || item.Index > expected || seen[item.Index-1] {
			return nil, fmt.Errorf("invalid translation index %d", item.Index)
		}
		text := strings.TrimSpace(item.Text)
		if text == "" {
			return nil, fmt.Errorf("translation %d is empty", item.Index)
		}
		seen[item.Index-1] = true
		translations[item.Index-1] = text
	}
	return translations, nil
}

func (s Service) audioToSrt(ctx context.Context, stepParam *types.SubtitleTaskStepParam) (err error) {
	defer func() {
		if r := recover(); r != nil {
			log.GetLogger().Error("audioToSubtitle audioToSrt panic recovered", zap.Any("panic", r), zap.String("stack", string(debug.Stack())))
			err = fmt.Errorf("audioToSubtitle audioToSrt panic recovered: %v", r)
		}
	}()

	log.GetLogger().Info("audioToSubtitle.audioToSrt start", zap.Any("taskId", stepParam.TaskId))

	// 1. 获取分割点
	timePoints, err := s.getSplitPointsForAudio(stepParam)
	if err != nil {
		return err
	}

	// 2. 处理音频分段和转录以及翻译
	audioSegments, err := s.processAudioSegments(ctx, stepParam, timePoints)
	if err != nil {
		return err
	}

	// 3. 合并字幕文件
	if err := s.mergeSubtitleFiles(stepParam, audioSegments, len(timePoints)-1); err != nil {
		return err
	}

	// 更新字幕任务信息
	stepParam.TaskPtr.SetProgress(90)

	log.GetLogger().Info("audioToSubtitle.audioToSrt end", zap.Any("taskId", stepParam.TaskId))
	return nil
}

// 获取音频分割点
func (s Service) getSplitPointsForAudio(stepParam *types.SubtitleTaskStepParam) ([]float64, error) {
	timePoints, err := GetSplitPoints(stepParam.AudioFilePath, float64(config.Conf.App.SegmentDuration)*60)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle getSplitPointsForAudio err", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return nil, fmt.Errorf("audioToSubtitle getSplitPointsForAudio err: %w", err)
	}
	log.GetLogger().Info("audioToSubtitle getSplitPointsForAudio completed", zap.Any("taskId", stepParam.TaskId), zap.Any("timePoints", timePoints))

	// 更新字幕任务信息
	stepParam.TaskPtr.SetProgress(15)
	return timePoints, nil
}

// 处理音频分段和转录
func (s Service) processAudioSegments(ctx context.Context, stepParam *types.SubtitleTaskStepParam, timePoints []float64) ([]AudioSegment, error) {
	segmentNum := len(timePoints) - 1

	pendingSplitQueue := make(chan DataWithId[[2]float64], segmentNum)
	splitResultQueue := make(chan DataWithId[string], segmentNum)
	pendingTranscriptionQueue := make(chan DataWithId[string], segmentNum)
	transcribedQueue := make(chan DataWithId[*types.TranscriptionData], segmentNum)
	transcriptionProgressQueue := make(chan DataWithId[float64], segmentNum*2)
	pendingTranslationQueue := make(chan DataWithId[string], segmentNum)
	translationProgressQueue := make(chan DataWithId[TranslationProgress], segmentNum*2)
	translatedQueue := make(chan DataWithId[[]*TranslatedItem], segmentNum)

	eg, ctx := errgroup.WithContext(ctx)

	// 构造音频片段切片
	audioSegments := make([]AudioSegment, segmentNum)

	// 输入音频文件到分割队列
	for i := range segmentNum {
		pendingSplitQueue <- DataWithId[[2]float64]{
			Data: [2]float64{timePoints[i], timePoints[i+1]},
			Id:   i,
		}
	}

	// 启动分割协程
	s.startSplitWorkers(ctx, eg, stepParam, pendingSplitQueue, splitResultQueue)

	// 启动转录协程
	s.startTranscribeWorkers(
		ctx,
		eg,
		stepParam,
		pendingTranscriptionQueue,
		transcriptionProgressQueue,
		transcribedQueue,
	)

	// 启动翻译协程
	s.startTranslateWorkerWithSegments(ctx, eg, stepParam, timePoints, audioSegments, pendingTranslationQueue, translationProgressQueue, translatedQueue)

	// 处理结果协程
	s.startResultHandler(ctx, eg, stepParam, segmentNum, timePoints, audioSegments,
		splitResultQueue, pendingTranscriptionQueue, transcriptionProgressQueue, transcribedQueue,
		pendingTranslationQueue, translationProgressQueue, translatedQueue, pendingSplitQueue)

	if err := eg.Wait(); err != nil {
		log.GetLogger().Error("audioToSubtitle processAudioSegments errgroup wait err", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return nil, fmt.Errorf("audioToSubtitle processAudioSegments errgroup wait err: %w", err)
	}

	return audioSegments, nil
}

// 启动分割工作协程
func (s Service) startSplitWorkers(ctx context.Context, eg *errgroup.Group, stepParam *types.SubtitleTaskStepParam,
	pendingSplitQueue chan DataWithId[[2]float64], splitResultQueue chan DataWithId[string]) {

	for range runtime.NumCPU() {
		eg.Go(func() error {
			for {
				select {
				case <-ctx.Done():
					return nil
				case splitItem, ok := <-pendingSplitQueue:
					if !ok {
						return nil
					}
					log.GetLogger().Info("Begin split audio", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", splitItem.Id))
					// 分割音频
					outputFileName := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitAudioFileNamePattern, splitItem.Id))
					err := ClipAudio(stepParam.AudioFilePath, outputFileName, splitItem.Data[0], splitItem.Data[1])
					if err != nil {
						return fmt.Errorf("audioToSubtitle audioToSrt ClipAudio err: %w", err)
					}
					log.GetLogger().Info("Split audio completed", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", splitItem.Id))

					// 发送分割结果
					splitResultQueue <- DataWithId[string]{
						Data: outputFileName,
						Id:   splitItem.Id,
					}
				}
			}
		})
	}
}

// 启动转录工作协程
func (s Service) startTranscribeWorkers(ctx context.Context, eg *errgroup.Group, stepParam *types.SubtitleTaskStepParam,
	pendingTranscriptionQueue chan DataWithId[string],
	transcriptionProgressQueue chan DataWithId[float64],
	transcribedQueue chan DataWithId[*types.TranscriptionData]) {

	for range config.Conf.App.TranscribeParallelNum {
		eg.Go(func() error {
			for {
				select {
				case <-ctx.Done():
					return nil
				case audioFileItem, ok := <-pendingTranscriptionQueue:
					if !ok {
						return nil
					}
					if transcriptionData, ok := loadTranscriptionCheckpoint(stepParam.TaskBasePath, audioFileItem.Id); ok {
						log.GetLogger().Info("Reuse transcription checkpoint", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", audioFileItem.Id))
						transcribedQueue <- DataWithId[*types.TranscriptionData]{
							Data: transcriptionData,
							Id:   audioFileItem.Id,
						}
						continue
					}
					var (
						err               error
						transcriptionData *types.TranscriptionData
					)
					log.GetLogger().Info("Begin transcribe", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", audioFileItem.Id))
					// 语音转文字
					attempts := max(1, config.Conf.App.TranscribeMaxAttempts)
					attemptNumber := 0
					for range attempts {
						attemptNumber++
						transcriptionData, err = s.transcribeAudio(
							audioFileItem.Id,
							audioFileItem.Data,
							string(stepParam.OriginLanguage),
							stepParam.TaskBasePath,
							func(percent int) {
								select {
								case transcriptionProgressQueue <- DataWithId[float64]{
									Data: float64(percent) / 100,
									Id:   audioFileItem.Id,
								}:
								case <-ctx.Done():
								}
							},
						)
						if err == nil {
							break
						}
						var classified *whisper.TranscriptionError
						if errors.As(err, &classified) && !classified.Retryable() {
							break
						}
					}
					if err != nil {
						return &transcriptionSegmentError{
							error:         fmt.Errorf("audioToSubtitle audioToSrt Transcription err: %w", err),
							segmentNumber: audioFileItem.Id + 1,
							attemptNumber: attemptNumber,
						}
					}
					log.GetLogger().Info("Transcribe completed", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", audioFileItem.Id))

					// 发送转录结果
					transcribedQueue <- DataWithId[*types.TranscriptionData]{
						Data: transcriptionData,
						Id:   audioFileItem.Id,
					}
				}
			}
		})
	}
}

func loadTranscriptionCheckpoint(taskBasePath string, id int) (*types.TranscriptionData, bool) {
	checkpointPath := filepath.Join(taskBasePath, fmt.Sprintf(types.SubtitleTaskAudioTranscriptionDataPersistenceFileNamePattern, id))
	content, err := os.ReadFile(checkpointPath)
	if err != nil {
		return nil, false
	}

	var transcriptionData types.TranscriptionData
	if err := json.Unmarshal(content, &transcriptionData); err != nil {
		return nil, false
	}
	if strings.TrimSpace(transcriptionData.Text) == "" && len(transcriptionData.Words) == 0 {
		return nil, false
	}
	return &transcriptionData, true
}

// 启动翻译工作协程
func (s Service) startTranslateWorker(ctx context.Context, eg *errgroup.Group, stepParam *types.SubtitleTaskStepParam,
	pendingTranslationQueue chan DataWithId[string], translationProgressQueue chan DataWithId[TranslationProgress],
	translatedQueue chan DataWithId[[]*TranslatedItem]) {
	s.startTranslateWorkerWithSegments(ctx, eg, stepParam, nil, nil, pendingTranslationQueue, translationProgressQueue, translatedQueue)
}

func (s Service) startTranslateWorkerWithSegments(ctx context.Context, eg *errgroup.Group, stepParam *types.SubtitleTaskStepParam,
	timePoints []float64, audioSegments []AudioSegment,
	pendingTranslationQueue chan DataWithId[string], translationProgressQueue chan DataWithId[TranslationProgress],
	translatedQueue chan DataWithId[[]*TranslatedItem]) {

	eg.Go(func() error {
		for {
			select {
			case <-ctx.Done():
				return nil
			case translateItem, ok := <-pendingTranslationQueue:
				if !ok {
					return nil
				}
				var translatedResults []*TranslatedItem
				var err error
				// 翻译文本
				log.GetLogger().Info("Begin to translate", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", translateItem.Id))

				reportProgress := func(completed, total int) {
					fraction := scaledProgress(completed, total, 0, 1)
					select {
					case translationProgressQueue <- DataWithId[TranslationProgress]{
						Data: TranslationProgress{Fraction: fraction, Completed: completed, Total: total},
						Id:   translateItem.Id,
					}:
					case <-ctx.Done():
					}
				}
				var transcription *types.TranscriptionData
				if translateItem.Id >= 0 && translateItem.Id < len(audioSegments) {
					transcription = audioSegments[translateItem.Id].TranscriptionData
				}
				if transcription != nil && len(transcription.Words) > 0 {
					var segStart, segEnd float64
					if translateItem.Id >= 0 && translateItem.Id+1 < len(timePoints) {
						segStart, segEnd = timePoints[translateItem.Id], timePoints[translateItem.Id+1]
					}
					translatedResults, err = s.splitTranscriptionAndTranslateRecoverable(ctx, stepParam.TaskBasePath, transcription, segStart, segEnd, stepParam.OriginLanguage, stepParam.TargetLanguage, stepParam.EnableModalFilter, translateItem.Id, stepParam.TaskPtr, nil, reportProgress)
				} else {
					translatedResults, err = s.splitTextAndTranslateRecoverable(ctx, stepParam.TaskBasePath, translateItem.Data, stepParam.OriginLanguage, stepParam.TargetLanguage, stepParam.EnableModalFilter, translateItem.Id, stepParam.TaskPtr, nil, reportProgress)
				}
				if err != nil {
					return fmt.Errorf("audioToSubtitle audioToSrt splitTextAndTranslate err: %w", err)
				}
				_ = util.SaveToDisk(translatedResults, filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskTranslationDataPersistenceFileNamePattern, translateItem.Id)))
				log.GetLogger().Info("Translate completed", zap.Any("taskId", stepParam.TaskId), zap.Any("splitId", translateItem.Id))
				reportTranslationProgress(ctx, translationProgressQueue, translateItem.Id, 1)
				select {
				case translatedQueue <- DataWithId[[]*TranslatedItem]{Data: translatedResults, Id: translateItem.Id}:
				case <-ctx.Done():
					return ctx.Err()
				}
			}
		}
	})
}

// 处理结果并更新进度
func (s Service) startResultHandler(ctx context.Context, eg *errgroup.Group, stepParam *types.SubtitleTaskStepParam,
	segmentNum int, timePoints []float64, audioSegments []AudioSegment,
	splitResultQueue chan DataWithId[string], pendingTranscriptionQueue chan DataWithId[string],
	transcriptionProgressQueue chan DataWithId[float64],
	transcribedQueue chan DataWithId[*types.TranscriptionData], pendingTranslationQueue chan DataWithId[string],
	translationProgressQueue chan DataWithId[TranslationProgress], translatedQueue chan DataWithId[[]*TranslatedItem],
	pendingSplitQueue chan DataWithId[[2]float64]) {

	eg.Go(func() error {
		// SPLIT_WEIGHT + TRANSCRIBE_WEIGHT + TRANSLATE_WEIGHT == 1
		const (
			SPLIT_WEIGHT      = 0.1
			TRANSCRIBE_WEIGHT = 0.4
			TRANSLATE_WEIGHT  = 0.5
		)
		splitCompleted := 0
		transcriptionProgress := make(map[int]float64, segmentNum)
		translationProgress := make(map[int]float64, segmentNum)
		sentenceProgress := make(map[int]TranslationProgress, segmentNum)
		transcribed, translated := 0, 0
		updateProgress := func() {
			percent := audioProcessPercent(
				segmentNum,
				splitCompleted,
				transcriptionProgress,
				translationProgress,
				SPLIT_WEIGHT,
				TRANSCRIBE_WEIGHT,
				TRANSLATE_WEIGHT,
			)
			phase := "processing_audio"
			if transcribed == segmentNum && translated < segmentNum {
				phase = "translating_audio"
			}
			message := fmt.Sprintf("音频分段 %d/%d；语音识别 %d/%d 段；字幕翻译 %d/%d 段", splitCompleted, segmentNum, transcribed, segmentNum, translated, segmentNum)
			for id := 0; id < segmentNum; id++ {
				if fraction := transcriptionProgress[id]; fraction > 0 && fraction < 1 {
					message += fmt.Sprintf("；第 %d 段识别 %d%%", id+1, int(fraction*100))
					break
				}
			}
			// Translation runs in source order, while transcription can overlap.
			for id := 0; id < segmentNum; id++ {
				if current, ok := sentenceProgress[id]; ok && current.Total > 0 && current.Completed < current.Total {
					message += fmt.Sprintf("；第 %d 段已翻译 %d/%d 句", id+1, current.Completed, current.Total)
					break
				}
			}
			stepParam.TaskPtr.ReportProgress(types.TaskProgress{Phase: phase, Percent: int(percent), Message: message, Completed: translated, Total: segmentNum})
		}
		updateProgress()
		// 完成的任务数量
		completedTasks := 0
		for {
			select {
			case <-ctx.Done():
				return nil
			case splitResultItem := <-splitResultQueue:
				splitCompleted++
				updateProgress()
				// 处理分割结果
				audioSegments[splitResultItem.Id].AudioFile = splitResultItem.Data
				// 发送转录任务
				pendingTranscriptionQueue <- DataWithId[string]{
					Data: splitResultItem.Data,
					Id:   splitResultItem.Id,
				}
			case progressItem := <-transcriptionProgressQueue:
				fraction := clampFraction(progressItem.Data)
				if fraction > transcriptionProgress[progressItem.Id] {
					transcriptionProgress[progressItem.Id] = fraction
					updateProgress()
				}
			case transcribedItem := <-transcribedQueue:
				transcriptionProgress[transcribedItem.Id] = 1
				transcribed++
				updateProgress()
				// 处理转录结果
				audioSegments[transcribedItem.Id].TranscriptionData = transcribedItem.Data
				// 发送翻译任务
				pendingTranslationQueue <- DataWithId[string]{
					Data: transcribedItem.Data.Text,
					Id:   transcribedItem.Id,
				}
			case progressItem := <-translationProgressQueue:
				fraction := clampFraction(progressItem.Data.Fraction)
				previous := sentenceProgress[progressItem.Id]
				// Completion and progress use separate queues; late events must not
				// re-open a segment whose result has already been processed.
				if translationProgress[progressItem.Id] < 1 && (fraction > translationProgress[progressItem.Id] || progressItem.Data.Total > previous.Total || progressItem.Data.Completed > previous.Completed) {
					translationProgress[progressItem.Id] = math.Max(fraction, translationProgress[progressItem.Id])
					sentenceProgress[progressItem.Id] = progressItem.Data
					updateProgress()
				}
			case translatedItems := <-translatedQueue:
				translationProgress[translatedItems.Id] = 1
				delete(sentenceProgress, translatedItems.Id)
				translated++
				updateProgress()
				// 处理翻译结果，保存不带时间戳的原始字幕
				originNoTsSrtFileName := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitSrtNoTimestampFileNamePattern, translatedItems.Id))
				originNoTsSrtFile, err := os.Create(originNoTsSrtFileName)
				if err != nil {
					return fmt.Errorf("audioToSubtitle audioToSrt create srt file err: %w", err)
				}
				// 保存不带时间戳的原始字幕
				for i, translatedItem := range translatedItems.Data {
					// if util.IsAsianLanguage(stepParam.TargetLanguage) {
					// 	translatedItem.TranslatedText = util.BeautifyAsianLanguageSentence(translatedItem.TranslatedText)
					// }
					// if util.IsAsianLanguage(stepParam.OriginLanguage) {
					// 	translatedItem.OriginText = util.BeautifyAsianLanguageSentence(translatedItem.OriginText)
					// }
					_, _ = originNoTsSrtFile.WriteString(fmt.Sprintf("%d\n", i+1))
					_, _ = originNoTsSrtFile.WriteString(fmt.Sprintf("%s\n", translatedItem.TranslatedText))
					_, _ = originNoTsSrtFile.WriteString(fmt.Sprintf("%s\n\n", translatedItem.OriginText))
				}

				// 此处是为了修复一个未知原因的文件不创建的问题
				originNoTsSrtFile.Sync()
				originNoTsSrtFile.Close()
				audioSegments[translatedItems.Id].SrtNoTsFile = originNoTsSrtFileName
				// 生成时间戳
				var srtBlocks []*util.SrtBlock
				for i, translatedItem := range translatedItems.Data {
					srtBlocks = append(srtBlocks, &util.SrtBlock{
						Index:                  i + 1,
						Timestamp:              "",
						OriginLanguageSentence: translatedItem.OriginText,
						TargetLanguageSentence: translatedItem.TranslatedText,
						SentenceKey:            translatedItem.SentenceKey,
					})
				}

				segmentIdx := translatedItems.Id

				err = generateSrtWithTimestamps(srtBlocks, timePoints[segmentIdx], audioSegments[segmentIdx].TranscriptionData.Words, segmentIdx, stepParam)
				if err != nil {
					return fmt.Errorf("audioToSubtitle audioToSrt generateTimestamps err: %w", err)
				}
				completedTasks++
				// 拆分、转录、翻译任务全部完成
				if completedTasks >= segmentNum {
					close(pendingSplitQueue)
					close(splitResultQueue)
					close(pendingTranscriptionQueue)
					close(transcriptionProgressQueue)
					close(transcribedQueue)
					close(pendingTranslationQueue)
					close(translationProgressQueue)
					close(translatedQueue)
					return nil
				}
			}
		}
	})
}

func reportTranslationProgress(
	ctx context.Context,
	queue chan DataWithId[TranslationProgress],
	id int,
	fraction float64,
) {
	select {
	case queue <- DataWithId[TranslationProgress]{
		Data: TranslationProgress{Fraction: clampFraction(fraction)},
		Id:   id,
	}:
	case <-ctx.Done():
	}
}

func scaledProgress(completed, total int, start, end float64) float64 {
	if total <= 0 {
		return end
	}
	return start + (end-start)*clampFraction(float64(completed)/float64(total))
}

func clampFraction(value float64) float64 {
	if value < 0 {
		return 0
	}
	if value > 1 {
		return 1
	}
	return value
}

func audioProcessPercent(
	segmentNum int,
	splitCompleted int,
	transcriptionProgress map[int]float64,
	translationProgress map[int]float64,
	splitWeight float64,
	transcribeWeight float64,
	translateWeight float64,
) uint8 {
	if segmentNum <= 0 {
		return 15
	}
	transcriptionTotal := 0.0
	for _, progress := range transcriptionProgress {
		transcriptionTotal += clampFraction(progress)
	}
	translationTotal := 0.0
	for _, progress := range translationProgress {
		translationTotal += clampFraction(progress)
	}
	processPct := 15.0 +
		float64(splitCompleted)/float64(segmentNum)*75*splitWeight +
		transcriptionTotal/float64(segmentNum)*75*transcribeWeight +
		translationTotal/float64(segmentNum)*75*translateWeight
	return uint8(processPct)
}

// 合并字幕文件
func (s Service) mergeSubtitleFiles(stepParam *types.SubtitleTaskStepParam, audioSegments []AudioSegment, segmentNum int) error {
	// 合并文件
	originNoTsFiles := make([]string, 0)
	bilingualFiles := make([]string, 0)
	shortOriginMixedFiles := make([]string, 0)
	shortOriginFiles := make([]string, 0)
	for i := range segmentNum {
		splitOriginNoTsFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitSrtNoTimestampFileNamePattern, i))
		originNoTsFiles = append(originNoTsFiles, splitOriginNoTsFile)
		splitBilingualFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitBilingualSrtFileNamePattern, i))
		bilingualFiles = append(bilingualFiles, splitBilingualFile)
		shortOriginMixedFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitShortOriginMixedSrtFileNamePattern, i))
		shortOriginMixedFiles = append(shortOriginMixedFiles, shortOriginMixedFile)
		shortOriginFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitShortOriginSrtFileNamePattern, i))
		shortOriginFiles = append(shortOriginFiles, shortOriginFile)
	}

	// 合并原始无时间戳字幕
	originNoTsFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, types.SubtitleTaskSrtNoTimestampFileName)
	err := util.MergeFile(originNoTsFile, originNoTsFiles...)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle audioToSrt merge originNoTsFile err",
			zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle audioToSrt merge originNoTsFile err: %w", err)
	}

	// 合并最终双语字幕
	bilingualFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, types.SubtitleTaskBilingualSrtFileName)
	err = util.MergeSrtFiles(bilingualFile, bilingualFiles...)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle audioToSrt merge BilingualFile err",
			zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle audioToSrt merge BilingualFile err: %w", err)
	}

	//合并最终双语字幕 长中文+短英文
	shortOriginMixedFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, types.SubtitleTaskShortOriginMixedSrtFileName)
	err = util.MergeSrtFiles(shortOriginMixedFile, shortOriginMixedFiles...)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle audioToSrt merge shortOriginMixedFile err",
			zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSrt merge shortOriginMixedFile err: %w", err)
	}
	stepParam.ShortOriginMixedSrtFilePath = shortOriginMixedFile

	// 合并最终原始字幕 短英文
	shortOriginFile := fmt.Sprintf("%s/%s", stepParam.TaskBasePath, types.SubtitleTaskShortOriginSrtFileName)
	err = util.MergeSrtFiles(shortOriginFile, shortOriginFiles...)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle audioToSrt mergeShortOriginFile err",
			zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSrt mergeShortOriginFile err: %w", err)
	}

	// 供后续分割单语使用
	stepParam.BilingualSrtFilePath = bilingualFile
	return nil
}

func splitSrt(stepParam *types.SubtitleTaskStepParam) error {
	log.GetLogger().Info("audioToSubtitle.splitSrt start", zap.Any("task id", stepParam.TaskId))

	originLanguageSrtFilePath := filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskOriginLanguageSrtFileName)
	targetLanguageSrtFilePath := filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskTargetLanguageSrtFileName)
	// 打开双语字幕文件
	file, err := os.Open(stepParam.BilingualSrtFilePath)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle splitSrt open bilingual srt file error", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle splitSrt open bilingual srt file error: %w", err)
	}
	defer file.Close()

	// 打开输出字幕文件
	originLanguageSrtFile, err := os.Create(originLanguageSrtFilePath)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle splitSrt create originLanguageSrtFile error", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle splitSrt create originLanguageSrtFile error: %w", err)
	}
	defer originLanguageSrtFile.Close()

	targetLanguageSrtFile, err := os.Create(targetLanguageSrtFilePath)
	if err != nil {
		log.GetLogger().Error("audioToSubtitle.splitSrt create targetLanguageSrtFile error", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle.splitSrt create targetLanguageSrtFile error: %w", err)
	}
	defer targetLanguageSrtFile.Close()

	isTargetOnTop := stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnTop

	scanner := bufio.NewScanner(file)
	var block []string

	for scanner.Scan() {
		line := scanner.Text()
		// 空行代表一个字幕块的结束
		if line == "" {
			if len(block) > 0 {
				util.ProcessBlock(block, targetLanguageSrtFile, nil, originLanguageSrtFile, nil, isTargetOnTop)
				block = nil
			}
		} else {
			block = append(block, line)
		}
	}
	// 处理文件末尾的字幕块
	if len(block) > 0 {
		util.ProcessBlock(block, targetLanguageSrtFile, nil, originLanguageSrtFile, nil, isTargetOnTop)
	}

	if err = scanner.Err(); err != nil {
		log.GetLogger().Error("audioToSubtitle splitSrt scan bilingual srt file error", zap.Any("taskId", stepParam.TaskId), zap.Error(err))
		return fmt.Errorf("audioToSubtitle splitSrt scan bilingual srt file error: %w", err)
	}
	// 两种语言先按原始配对分离，再对最终文件换行；多行回退不能混入另一语言。
	if err := originLanguageSrtFile.Close(); err != nil {
		return err
	}
	if err := targetLanguageSrtFile.Close(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	if err := ReportSubtitleLengthFallbacks(originLanguageSrtFilePath, targetLanguageSrtFilePath, stepParam.BilingualSrtFilePath,
		filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskShortOriginSrtFileName),
		filepath.Join(stepParam.TaskBasePath, types.SubtitleTaskShortOriginMixedSrtFileName)); err != nil {
		return err
	}
	if err := mergeChunkAlignmentsToManifest(stepParam.TaskBasePath, targetLanguageSrtFilePath, string(stepParam.OriginLanguage), string(stepParam.TargetLanguage)); err != nil {
		log.GetLogger().Warn("write dubbing_alignment.json failed", zap.Error(err))
	}
	// 添加原语言单语字幕
	subtitleInfo := types.SubtitleFileInfo{
		Path:               originLanguageSrtFilePath,
		LanguageIdentifier: string(stepParam.OriginLanguage),
	}
	if stepParam.UserUILanguage == types.LanguageNameEnglish {
		subtitleInfo.Name = types.GetStandardLanguageName(stepParam.OriginLanguage) + " Subtitle"
	} else if stepParam.UserUILanguage == types.LanguageNameSimplifiedChinese {
		subtitleInfo.Name = types.GetStandardLanguageName(stepParam.OriginLanguage) + " 单语字幕"
	}
	stepParam.SubtitleInfos = append(stepParam.SubtitleInfos, subtitleInfo)
	// 添加目标语言单语字幕
	if stepParam.SubtitleResultType == types.SubtitleResultTypeTargetOnly || stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnBottom || stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnTop {
		subtitleInfo = types.SubtitleFileInfo{
			Path:               targetLanguageSrtFilePath,
			LanguageIdentifier: string(stepParam.TargetLanguage),
		}
		if stepParam.UserUILanguage == types.LanguageNameEnglish {
			subtitleInfo.Name = types.GetStandardLanguageName(stepParam.TargetLanguage) + " Subtitle"
		} else if stepParam.UserUILanguage == types.LanguageNameSimplifiedChinese {
			subtitleInfo.Name = types.GetStandardLanguageName(stepParam.TargetLanguage) + " 单语字幕"
		}
		stepParam.SubtitleInfos = append(stepParam.SubtitleInfos, subtitleInfo)
	}
	// 添加双语字幕
	if stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnTop || stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnBottom {
		subtitleInfo = types.SubtitleFileInfo{
			Path:               stepParam.BilingualSrtFilePath,
			LanguageIdentifier: "bilingual",
		}
		if stepParam.UserUILanguage == types.LanguageNameEnglish {
			subtitleInfo.Name = "Bilingual Subtitle"
		} else if stepParam.UserUILanguage == types.LanguageNameSimplifiedChinese {
			subtitleInfo.Name = "双语字幕"
		}
		stepParam.SubtitleInfos = append(stepParam.SubtitleInfos, subtitleInfo)
	}

	// 供生成配音使用
	stepParam.TtsSourceFilePath = targetSRTPathForDubbing(stepParam.TaskBasePath)

	log.GetLogger().Info("audioToSubtitle.splitSrt end", zap.Any("task id", stepParam.TaskId))
	return nil
}

func getSentenceTimestamps(words []types.Word, sentence string, lastTs float64, language types.StandardLanguageCode) (types.SrtSentence, []types.Word, float64, error) {
	var srtSt types.SrtSentence
	var sentenceWordList []string
	sentenceWords := make([]types.Word, 0)
	if language == types.LanguageNameEnglish || language == types.LanguageNameGerman || language == types.LanguageNameTurkish || language == types.LanguageNameRussian { // 处理方式不同
		sentenceWordList = util.SplitSentence(sentence)
		if len(sentenceWordList) == 0 {
			return srtSt, sentenceWords, 0, fmt.Errorf("getSentenceTimestamps sentence is empty")
		}

		thisLastTs := lastTs
		sentenceWordIndex := 0
		wordNow := words[sentenceWordIndex]
		for _, sentenceWord := range sentenceWordList {
			for sentenceWordIndex < len(words) {
				for sentenceWordIndex < len(words) && !strings.EqualFold(words[sentenceWordIndex].Text, sentenceWord) {
					sentenceWordIndex++
				}

				if sentenceWordIndex >= len(words) {
					break
				}

				wordNow = words[sentenceWordIndex]
				if wordNow.Start < thisLastTs {
					sentenceWordIndex++
					continue
				} else {
					break
				}
			}

			if sentenceWordIndex >= len(words) {
				sentenceWords = append(sentenceWords, types.Word{
					Text: sentenceWord,
				})
				sentenceWordIndex = 0
				continue
			}

			sentenceWords = append(sentenceWords, wordNow)
			sentenceWordIndex = 0
		}
		beginWordIndex, endWordIndex := findMaxIncreasingSubArray(sentenceWords)
		if (endWordIndex - beginWordIndex) == 0 {
			return srtSt, sentenceWords, 0, errors.New("getSentenceTimestamps no valid sentence")
		}

		// 找到最大连续子数组后，再去找整个句子开始和结束的时间戳
		beginWord := sentenceWords[beginWordIndex]
		endWord := sentenceWords[endWordIndex-1]
		if endWordIndex-beginWordIndex == len(sentenceWords) {
			srtSt.Start = beginWord.Start
			srtSt.End = endWord.End
			thisLastTs = endWord.End
			return srtSt, sentenceWords, thisLastTs, nil
		}

		if beginWordIndex > 0 {
			for i, j := beginWordIndex-1, beginWord.Num-1; i >= 0 && j >= 0; {
				if words[j].Text == "" {
					j--
					continue
				}
				if strings.EqualFold(words[j].Text, sentenceWords[i].Text) {
					beginWord = words[j]
					sentenceWords[i] = beginWord
				} else {
					break
				}

				i--
				j--
			}
		}

		if endWordIndex < len(sentenceWords) {
			for i, j := endWordIndex, endWord.Num+1; i < len(sentenceWords) && j < len(words); {
				if words[j].Text == "" {
					j++
					continue
				}
				if strings.EqualFold(words[j].Text, sentenceWords[i].Text) {
					endWord = words[j]
					sentenceWords[i] = endWord
				} else {
					break
				}

				i++
				j++
			}
		}

		if beginWord.Num > sentenceWords[0].Num && beginWord.Num-sentenceWords[0].Num < 10 {
			beginWord = sentenceWords[0]
		}

		if sentenceWords[len(sentenceWords)-1].Num > endWord.Num && sentenceWords[len(sentenceWords)-1].Num-endWord.Num < 10 {
			endWord = sentenceWords[len(sentenceWords)-1]
		}

		srtSt.Start = beginWord.Start
		if srtSt.Start < thisLastTs {
			srtSt.Start = thisLastTs
		}
		srtSt.End = endWord.End
		if beginWord.Num != endWord.Num && endWord.End > thisLastTs {
			thisLastTs = endWord.End
		}

		return srtSt, sentenceWords, thisLastTs, nil
	} else {
		sentenceWordList = strings.Split(util.GetRecognizableString(sentence), "")
		if len(sentenceWordList) == 0 {
			return srtSt, sentenceWords, 0, errors.New("getSentenceTimestamps sentence is empty")
		}

		// 这里的sentence words不是字面上连续的，而是可能有重复，可读连续的用下面的readable
		var readableSentenceWords []types.Word
		thisLastTs := lastTs
		sentenceWordIndex := 0
		wordNow := words[sentenceWordIndex]
		for _, sentenceWord := range sentenceWordList {
			for sentenceWordIndex < len(words) {
				if !strings.EqualFold(words[sentenceWordIndex].Text, sentenceWord) && !strings.HasPrefix(words[sentenceWordIndex].Text, sentenceWord) {
					sentenceWordIndex++
				} else {
					wordNow = words[sentenceWordIndex]
					if wordNow.Start >= thisLastTs {
						// 记录下来，但还要继续往后找
						sentenceWords = append(sentenceWords, wordNow)
					}
					sentenceWordIndex++
				}
			}
			// 当前sentenceWord已经找完了
			sentenceWordIndex = 0

		}
		// 对于sentence每个词，已经尝试找到了它的[]Word
		var beginWordIndex, endWordIndex int
		beginWordIndex, endWordIndex, readableSentenceWords = jumpFindMaxIncreasingSubArray(sentenceWords)
		if (endWordIndex - beginWordIndex) == 0 {
			return srtSt, readableSentenceWords, 0, errors.New("getSentenceTimestamps no valid sentence")
		}

		beginWord := sentenceWords[beginWordIndex]
		endWord := sentenceWords[endWordIndex]
		//sequence := util.FindClosestConsecutiveWords(words, sentence)
		//beginWord := sequence[0]
		//endWord := sequence[len(sequence)-1]

		srtSt.Start = beginWord.Start
		if srtSt.Start < thisLastTs {
			srtSt.Start = thisLastTs
		}
		srtSt.End = endWord.End
		if beginWord.Num != endWord.Num && endWord.End > thisLastTs {
			thisLastTs = endWord.End
		}

		return srtSt, readableSentenceWords, thisLastTs, nil
	}
}

// 找到 Num 值递增的最大连续子数组
func findMaxIncreasingSubArray(words []types.Word) (int, int) {
	if len(words) == 0 {
		return 0, 0
	}

	// 用于记录当前最大递增子数组的起始索引和长度
	maxStart, maxLen := 0, 1
	// 用于记录当前递增子数组的起始索引和长度
	currStart, currLen := 0, 1

	for i := 1; i < len(words); i++ {
		if words[i].Num == words[i-1].Num+1 {
			// 当前元素比前一个元素大，递增序列继续
			currLen++
		} else {
			// 递增序列结束，检查是否是最长的递增序列
			if currLen > maxLen {
				maxStart = currStart
				maxLen = currLen
			}
			// 重新开始新的递增序列
			currStart = i
			currLen = 1
		}
	}

	// 最后需要再检查一次，因为最大递增子数组可能在数组的末尾
	if currLen > maxLen {
		maxStart = currStart
		maxLen = currLen
	}

	// 返回最大递增子数组
	return maxStart, maxStart + maxLen
}

// 跳跃（非连续）找到 Num 值递增的最大子数组
func jumpFindMaxIncreasingSubArray(words []types.Word) (int, int, []types.Word) {
	if len(words) == 0 {
		return -1, -1, nil
	}

	if len(words) == 1 {
		return 0, 0, words
	}

	// dp[i] 表示以 words[i] 结束的递增子数组的长度
	dp := make([]int, len(words))
	// prev[i] 用来记录与当前递增子数组相连的前一个元素的索引
	prev := make([]int, len(words))

	// 初始化，所有的 dp[i] 都是 1，因为每个元素本身就是一个长度为 1 的子数组
	for i := range len(words) {
		dp[i] = 1
		prev[i] = -1
	}

	maxLen := 0
	startIdx := -1
	endIdx := -1

	// 遍历每一个元素
	for i := 1; i < len(words); i++ {
		// 对比每个元素与之前的元素，检查是否可以构成递增子数组
		for j := 0; j < i; j++ {
			if words[i].Num == words[j].Num+1 {
				if dp[i] < dp[j]+1 {
					dp[i] = dp[j] + 1
					prev[i] = j
				}
			}
		}

		// 更新最大子数组长度和索引
		if dp[i] > maxLen {
			maxLen = dp[i]
			endIdx = i
		}
	}

	// 如果未找到递增子数组，直接返回
	if endIdx == -1 {
		return -1, -1, nil
	}

	// 回溯找到子数组的起始索引
	startIdx = endIdx
	for prev[startIdx] != -1 {
		startIdx = prev[startIdx]
	}

	// 构造结果子数组
	result := make([]types.Word, 0, maxLen)
	current := endIdx
	for current != -1 {
		result = append(result, words[current])
		current = prev[current]
	}

	// 由于是从后往前构造的子数组，需要反转
	for i, j := 0, len(result)-1; i < j; i, j = i+1, j-1 {
		result[i], result[j] = result[j], result[i]
	}

	return startIdx, endIdx, result
}

func generateSrtWithTimestamps(srtBlocks []*util.SrtBlock, tsOffset float64, words []types.Word, segmentIdx int, stepParam *types.SubtitleTaskStepParam) error {
	if len(srtBlocks) == 0 || len(words) == 0 {
		return nil
	}
	blocks, spans, err := pairedAudioTiming(srtBlocks, words, stepParam.OriginLanguage, tsOffset)
	if err != nil {
		return fmt.Errorf("generate paired subtitle timestamps: %w", err)
	}
	if err := normalizeSrtBlocks(blocks, false); err != nil {
		return err
	}
	for i := range blocks {
		srtBlocks[i].Timestamp = blocks[i].Timestamp
		srtBlocks[i].TimingEstimated = blocks[i].TimingEstimated
		if blocks[i].SentenceKey != "" {
			srtBlocks[i].SentenceKey = blocks[i].SentenceKey
		}
	}
	if err := writeChunkAlignmentSidecar(stepParam.TaskBasePath, segmentIdx, blocks); err != nil {
		return fmt.Errorf("write chunk alignment sidecar: %w", err)
	}
	// 普通和短字幕共享位置映射，允许边界落在转录器的一个词内部。
	maxWords := stepParam.MaxWordOneLine
	if maxWords <= 0 {
		maxWords = 12
	}
	shortOriginSrtMap, err := splitShortSubtitleBlocks(blocks, spans, subtitleTargetLimit(), maxWords)
	if err != nil {
		return err
	}
	var shortBlocks, mixedBlocks []*util.SrtBlock
	for _, block := range srtBlocks {
		for _, short := range shortOriginSrtMap[block.Index] {
			short.Index = len(shortBlocks) + 1
			shortBlocks = append(shortBlocks, &short)
		}
	}
	if err := normalizeSrtBlocks(shortBlocks, false); err != nil {
		return fmt.Errorf("normalize short subtitle timeline: %w", err)
	}
	shortIndex := 0
	for _, block := range srtBlocks {
		mixedBlocks = append(mixedBlocks, &util.SrtBlock{
			Index: len(mixedBlocks) + 1, Timestamp: block.Timestamp, OriginLanguageSentence: block.TargetLanguageSentence,
		})
		for range shortOriginSrtMap[block.Index] {
			short := *shortBlocks[shortIndex]
			short.Index = len(mixedBlocks) + 1
			mixedBlocks = append(mixedBlocks, &short)
			shortIndex++
		}
	}
	svc := &YouTubeSubtitleService{}
	targetFirst := stepParam.SubtitleResultType == types.SubtitleResultTypeBilingualTranslationOnTop
	bilingual := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitBilingualSrtFileNamePattern, segmentIdx))
	if err := svc.writeBilingualSrtFile(blocks, bilingual, targetFirst); err != nil {
		return err
	}
	mixed := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitShortOriginMixedSrtFileNamePattern, segmentIdx))
	if err := svc.writeOriginLanguageSrtFile(mixedBlocks, mixed); err != nil {
		return err
	}
	source := filepath.Join(stepParam.TaskBasePath, fmt.Sprintf(types.SubtitleTaskSplitShortOriginSrtFileNamePattern, segmentIdx))
	return svc.writeOriginLanguageSrtFile(shortBlocks, source)
}

func getSentenceTimestampsFromGeneratedBlock(
	words []types.Word,
	timestamp string,
	lastTs float64,
	tsOffset float64,
) (types.SrtSentence, []types.Word, float64, error) {
	startMillis, endMillis, err := parseSRTTimeline(timestamp)
	if err != nil {
		return types.SrtSentence{}, nil, 0, err
	}
	start := float64(startMillis)/1000 - tsOffset
	end := float64(endMillis)/1000 - tsOffset
	if start < lastTs {
		start = lastTs
	}
	if end <= start {
		return types.SrtSentence{}, nil, 0, fmt.Errorf("generated subtitle timestamp is not increasing: %s", timestamp)
	}

	matchedWords := make([]types.Word, 0)
	for _, word := range words {
		if strings.TrimSpace(word.Text) == "" || word.End <= start || word.Start >= end {
			continue
		}
		matchedWords = append(matchedWords, word)
	}
	if len(matchedWords) == 0 {
		return types.SrtSentence{}, nil, 0, fmt.Errorf("generated subtitle timestamp has no matching words: %s", timestamp)
	}

	return types.SrtSentence{Start: start, End: end}, matchedWords, end, nil
}

func parseAndCheckContent(splitContent, originalText string) ([]*TranslatedItem, error) {
	var result []*TranslatedItem

	// 处理空内容情况
	if splitContent == "" || originalText == "" {
		if splitContent == originalText {
			return result, nil
		} else if splitContent == "" {
			return nil, errors.New("splitContent is empty but originalText is not, originalText: " + originalText)
		} else {
			return nil, errors.New("originalText is empty but splitContent is not, splitContent: " + splitContent)
		}
	}

	// 处理无文本标记
	if strings.Contains(splitContent, "[无文本]") {
		// 检查原始文本是否是音乐标记或类似内容
		lowerOriginal := strings.ToLower(strings.TrimSpace(originalText))
		if len(lowerOriginal) < 30 && (strings.Contains(lowerOriginal, "music") ||
			strings.Contains(lowerOriginal, "playing") ||
			strings.Contains(lowerOriginal, "♪") ||
			strings.Contains(lowerOriginal, "♫") ||
			len(lowerOriginal) < 10) {
			// 如果原始文本是音乐标记或很短，则返回空结果
			return result, nil
		} else {
			// 记录警告但不返回错误，允许处理继续
			log.GetLogger().Warn("originalText might contain actual content but splitContent contains [无文本]",
				zap.String("originalText", originalText),
				zap.String("splitContent", splitContent))
			return result, nil
		}
	}

	lines := strings.Split(splitContent, "\n")
	if len(lines) < 3 { // 至少需要一个完整的块
		log.GetLogger().Error("audioToSubtitle invaild Format, not enough lines", zap.Any("splitContent", splitContent))
		return nil, fmt.Errorf("audioToSubtitle invaild Format, not enough lines")
	}

	// 验证格式并提取原文
	for i := 0; i < len(lines); i++ {
		line := strings.TrimSpace(lines[i])
		if line == "" {
			continue
		}

		// 检查是否为序号行
		if _, err := strconv.Atoi(line); err != nil {
			continue
		}

		if i+2 >= len(lines) {
			log.GetLogger().Error("audioToSubtitle invaild Format, block is not complete", zap.Any("splitContent", splitContent), zap.Any("line", line))
			return nil, fmt.Errorf("audioToSubtitle invaild Format, block is not complete")
		}
		// 获取翻译行和原文行
		translatedLine := strings.TrimSpace(lines[i+1])
		translatedLine = strings.TrimPrefix(translatedLine, "[")
		translatedLine = strings.TrimSuffix(translatedLine, "]")
		originalLine := strings.TrimSpace(lines[i+2])
		originalLine = strings.TrimPrefix(originalLine, "[")
		originalLine = strings.TrimSuffix(originalLine, "]")
		result = append(result, &TranslatedItem{
			OriginText:     originalLine,
			TranslatedText: translatedLine,
		})
		i += 2 // 跳过翻译行和原文行
	}

	// 合并原文并比较字数
	combinedLength := 0
	for _, translatedItem := range result {
		combinedLength += len(strings.TrimSpace(translatedItem.OriginText))
	}
	originalTextLength := len(strings.TrimSpace(originalText))

	lenError := originalTextLength - combinedLength
	if lenError < 0 {
		lenError = -lenError
	}

	if lenError > len(originalText)/10 {
		// return nil, fmt.Errorf("audioToSubtitle invaild Format, originalText and splitContent length not match", zap.Any("splitContent", splitContent), zap.Any("originalText", originalText))
		log.GetLogger().Warn("audioToSubtitle invaild Format, originalText and splitContent length not match", zap.Any("splitContent", splitContent), zap.Any("originalText", originalText))
	}
	return result, nil
}

// calcLength 计算文本视觉长度
func calcLength(text string) float64 {
	var length float64
	for _, r := range text {
		code := r
		switch {
		case (code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3040 && code <= 0x30FF): // 中日文
			length += 1.75
		case (code >= 0xAC00 && code <= 0xD7A3) || (code >= 0x1100 && code <= 0x11FF): // 韩文
			length += 1.5
		case code >= 0x0E00 && code <= 0x0E7F: // 泰文
			length += 1
		case code >= 0xFF01 && code <= 0xFF5E: // 全角符号
			length += 1.75
		default: // 其他字符（英文等）
			length += 1
		}
	}
	return length
}

// splitTranslateItem 根据字符权重和最大长度分割长句
func (s Service) splitTranslateItem(
	items []*TranslatedItem,
	reportProgress func(completed, total int),
) ([]*TranslatedItem, error) {
	var result []*TranslatedItem
	maxLength := config.Conf.App.MaxSentenceLength + 30
	longSentenceTotal := 0
	for _, item := range items {
		if calcLength(item.OriginText) > float64(maxLength) || calcLength(item.TranslatedText) > float64(maxLength) {
			longSentenceTotal++
		}
	}
	if reportProgress != nil {
		reportProgress(0, longSentenceTotal)
	}
	longSentenceCompleted := 0

	for _, item := range items {
		// 计算翻译文本的加权长度
		if calcLength(item.OriginText) <= float64(maxLength) && calcLength(item.TranslatedText) <= float64(maxLength) {
			result = append(result, item)
			continue
		}

		// 调用大模型进行分割
		log.GetLogger().Info("splitTranslateItem long sentence detected, need split", zap.Any("item", item))
		splitItems, err := s.splitLongSentence(item)
		if err != nil {
			log.GetLogger().Error("splitTranslateItem splitLongSentence error", zap.Error(err), zap.Any("item", item))
			return nil, fmt.Errorf("split long sentence error: %w", err)
		}
		result = append(result, splitItems...)
		longSentenceCompleted++
		if reportProgress != nil {
			reportProgress(longSentenceCompleted, longSentenceTotal)
		}
	}

	if longSentenceTotal == 0 && reportProgress != nil {
		reportProgress(1, 1)
	}
	return result, nil
}

// splitLongSentence 使用大模型分割长句并保持原文和译文对齐
func (s Service) splitLongSentence(item *TranslatedItem) ([]*TranslatedItem, error) {
	prompt := fmt.Sprintf(types.SplitLongSentencePrompt, item.OriginText, item.TranslatedText)

	response, err := s.ChatCompleter.ChatCompletion(prompt)
	if err != nil {
		return nil, fmt.Errorf("chat completion error: %w", err)
	}

	var splitResult struct {
		Align []struct {
			OriginPart     string `json:"origin_part"`
			TranslatedPart string `json:"translated_part"`
		} `json:"align"`
	}
	if err := json.Unmarshal([]byte(util.ExtractJSONObject(response, "align")), &splitResult); err != nil {
		log.GetLogger().Error("splitLongSentence parse split result error", zap.Error(err), zap.Any("response", response))
		return nil, fmt.Errorf("parse split result error: %w", err)
	}
	if len(splitResult.Align) == 0 {
		return nil, fmt.Errorf("splitLongSentence returned no aligned segments")
	}

	// 转换为TranslatedItem切片
	var splitItems []*TranslatedItem
	for _, part := range splitResult.Align {
		if strings.TrimSpace(part.OriginPart) == "" || strings.TrimSpace(part.TranslatedPart) == "" {
			return nil, fmt.Errorf("splitLongSentence returned an empty aligned segment")
		}
		splitItems = append(splitItems, &TranslatedItem{
			OriginText:     part.OriginPart,
			TranslatedText: part.TranslatedPart,
		})
	}

	return splitItems, nil
}

func (s Service) splitOriginLongSentence(sentence string) ([]string, error) {
	prompt := fmt.Sprintf(types.SplitOriginLongSentencePrompt, sentence)
	if len(sentence) > 200 {
		prompt = fmt.Sprintf(types.SplitLongTextByMeaningPrompt, sentence)
	}

	var response string
	var err error
	shortSentences := make([]string, 0)
	// 尝试调用3次
	for i := range 3 {
		response, err = s.ChatCompleter.ChatCompletion(prompt)
		if err != nil {
			if isFatalTranslationError(err) {
				return nil, err
			}
			log.GetLogger().Error("splitOriginLongSentence chat completion error", zap.Error(err), zap.String("sentence", sentence), zap.Any("time", i))
			continue
		}
		var splitResult struct {
			ShortSentences []struct {
				Text string `json:"text"`
			} `json:"short_sentences"`
		}

		cleanResponse := util.ExtractJSONObject(response, "short_sentences")
		if err = json.Unmarshal([]byte(cleanResponse), &splitResult); err != nil {
			log.GetLogger().Error("splitOriginLongSentence parse split result error", zap.Error(err), zap.Any("response", response))
			continue
		}
		if len(splitResult.ShortSentences) == 0 {
			err = fmt.Errorf("splitOriginLongSentence returned no sentences")
			continue
		}

		shortSentences = shortSentences[:0]
		for _, shortSentence := range splitResult.ShortSentences {
			if strings.TrimSpace(shortSentence.Text) == "" {
				err = fmt.Errorf("splitOriginLongSentence returned an empty sentence")
				break
			}
			shortSentences = append(shortSentences, shortSentence.Text)
		}
		if err != nil {
			continue
		}
		break
	}

	if err != nil {
		return nil, fmt.Errorf("parse split result error: %w", err)
	}

	return shortSentences, nil
}

// splitSentenceRecursively 递归拆分句子，保持顺序
func (s Service) splitSentenceRecursively(sentence string, depth int, maxDepth int) ([]string, error) {
	// 防止无限递归
	if depth >= maxDepth {
		log.GetLogger().Warn("reached max split depth", zap.Any("sentence", sentence), zap.Int("depth", depth))
		return []string{sentence}, nil
	}

	// 如果句子已经满足长度要求，直接返回
	if util.CountEffectiveChars(sentence) <= config.Conf.App.MaxSentenceLength {
		return []string{sentence}, nil
	}

	// 调用大模型进行分割
	log.GetLogger().Info("use llm split origin long sentence", zap.Any("sentence", sentence), zap.Int("depth", depth))
	splitItems, err := s.splitOriginLongSentence(sentence)
	if err != nil {
		log.GetLogger().Error("splitSentenceRecursively splitLongSentence error", zap.Error(err), zap.Any("sentence", sentence), zap.Int("depth", depth))
		return []string{sentence}, nil // 返回原句子而不是错误
	}

	// 如果没有拆分出多个部分，返回原句子
	if len(splitItems) <= 1 {
		return []string{sentence}, nil
	}

	// 递归处理每个拆分结果，保持顺序
	var result []string
	for _, item := range splitItems {
		subResults, err := s.splitSentenceRecursively(item, depth+1, maxDepth)
		if err != nil {
			log.GetLogger().Error("splitSentenceRecursively recursive error", zap.Error(err), zap.Any("item", item), zap.Int("depth", depth))
			result = append(result, item) // 如果递归失败，添加原项
		} else {
			result = append(result, subResults...)
		}
	}

	return result, nil
}

//func beautifyTranslateItems(language types.StandardLanguageCode, items []*TranslatedItem) {
//	if language != types.LanguageNameSimplifiedChinese && language != types.LanguageNameTraditionalChinese {
//		return
//	}
//	for _, item := range items {
//
//	}
//}
