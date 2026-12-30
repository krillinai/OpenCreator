package service

import (
	"encoding/json"
	"krillin-ai/internal/types"
	"os"
	"path/filepath"
)

const (
	sourceTranscriptFile         = "source-transcript.json"
	sourceSentenceComparisonFile = "source-sentences.json"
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
