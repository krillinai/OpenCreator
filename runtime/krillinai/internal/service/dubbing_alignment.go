package service

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

const (
	DubbingAlignmentFileName = "dubbing_alignment.json"
	ProtectedPauseGapMS      = types.ProtectedPauseGapMS
	splitAlignmentPrefix     = "split_alignment_"
	splitAlignmentSuffix     = ".json"
)

type SubtitleAlignmentCue struct {
	CueIndex        int    `json:"cue_index"`
	GlobalSentence  int    `json:"global_sentence_id"`
	SubSegmentIndex int    `json:"sub_segment_index"`
	StartMS         int64  `json:"start_ms"`
	EndMS           int64  `json:"end_ms"`
	SourceText      string `json:"source_text,omitempty"`
	TargetText      string `json:"target_text"`
	ProtectedBefore bool   `json:"protected_before,omitempty"`
	ProtectedAfter  bool   `json:"protected_after,omitempty"`
}

type SubtitleAlignmentManifest struct {
	Version          int                    `json:"version"`
	TargetSRTSha256  string                 `json:"target_srt_sha256"`
	OriginLanguage   string                 `json:"origin_language,omitempty"`
	TargetLanguage   string                 `json:"target_language,omitempty"`
	TimingConfidence string                 `json:"timing_confidence"`
	Cues             []SubtitleAlignmentCue `json:"cues"`
}

type chunkAlignmentEntry struct {
	SentenceKey     string `json:"sentence_key,omitempty"`
	TimingEstimated bool   `json:"timing_estimated,omitempty"`
	StartMS         int64  `json:"start_ms"`
	EndMS           int64  `json:"end_ms"`
	SourceText      string `json:"source_text,omitempty"`
	TargetText      string `json:"target_text"`
}

func splitAlignmentFilePath(basePath string, segmentIdx int) string {
	return filepath.Join(basePath, fmt.Sprintf("%s%d%s", splitAlignmentPrefix, segmentIdx, splitAlignmentSuffix))
}

func writeChunkAlignmentSidecar(basePath string, segmentIdx int, blocks []*util.SrtBlock) error {
	if strings.TrimSpace(basePath) == "" || len(blocks) == 0 {
		return nil
	}
	entries := make([]chunkAlignmentEntry, 0, len(blocks))
	for _, b := range blocks {
		if b == nil {
			continue
		}
		targetText := strings.TrimSpace(b.TargetLanguageSentence)
		if targetText == "" {
			targetText = strings.TrimSpace(b.OriginLanguageSentence)
		}
		if targetText == "" {
			continue
		}
		startMS, endMS, err := parseSRTTimeline(b.Timestamp)
		if err != nil || endMS <= startMS {
			continue
		}
		entries = append(entries, chunkAlignmentEntry{
			SentenceKey:     strings.TrimSpace(b.SentenceKey),
			TimingEstimated: b.TimingEstimated,
			StartMS:         startMS,
			EndMS:           endMS,
			SourceText:      strings.TrimSpace(b.OriginLanguageSentence),
			TargetText:      targetText,
		})
	}
	if len(entries) == 0 {
		return nil
	}
	return util.SaveToDisk(entries, splitAlignmentFilePath(basePath, segmentIdx))
}

type indexedChunkSidecar struct {
	chunkIdx int
	entries  []chunkAlignmentEntry
}

func mergeChunkAlignmentsToManifest(basePath, targetSRTPath, originLang, targetLang string) error {
	if strings.TrimSpace(basePath) == "" || strings.TrimSpace(targetSRTPath) == "" {
		return nil
	}
	dirEntries, err := os.ReadDir(basePath)
	if err != nil {
		return err
	}
	var chunks []indexedChunkSidecar
	for _, de := range dirEntries {
		name := de.Name()
		if de.IsDir() || !strings.HasPrefix(name, splitAlignmentPrefix) || !strings.HasSuffix(name, splitAlignmentSuffix) {
			continue
		}
		numStr := strings.TrimSuffix(strings.TrimPrefix(name, splitAlignmentPrefix), splitAlignmentSuffix)
		chunkIdx, parseErr := strconv.Atoi(numStr)
		if parseErr != nil {
			continue
		}
		raw, readErr := os.ReadFile(filepath.Join(basePath, name))
		if readErr != nil {
			return readErr
		}
		var list []chunkAlignmentEntry
		if unmarshalErr := json.Unmarshal(raw, &list); unmarshalErr != nil {
			return unmarshalErr
		}
		chunks = append(chunks, indexedChunkSidecar{chunkIdx: chunkIdx, entries: list})
	}
	if len(chunks) == 0 {
		return nil
	}
	sort.Slice(chunks, func(i, j int) bool { return chunks[i].chunkIdx < chunks[j].chunkIdx })

	var merged []chunkAlignmentEntry
	var chunkIndexes []int
	anyEstimated := false
	for _, ch := range chunks {
		for _, entry := range ch.entries {
			merged = append(merged, entry)
			chunkIndexes = append(chunkIndexes, ch.chunkIdx)
			if entry.TimingEstimated {
				anyEstimated = true
			}
		}
	}
	confidence := "word_aligned"
	if anyEstimated {
		confidence = "interpolated"
	}
	return writeSubtitleAlignmentManifestInternal(basePath, targetSRTPath, originLang, targetLang, confidence, merged, chunkIndexes)
}

func WriteSubtitleAlignmentManifestFromBlocks(basePath, targetSRTPath, originLang, targetLang, timingConfidence string, blocks []*util.SrtBlock) error {
	if strings.TrimSpace(basePath) == "" || strings.TrimSpace(targetSRTPath) == "" || len(blocks) == 0 {
		return nil
	}
	entries := make([]chunkAlignmentEntry, 0, len(blocks))
	chunkIndexes := make([]int, 0, len(blocks))
	allWordAligned := true
	for _, b := range blocks {
		if b == nil {
			continue
		}
		targetText := strings.TrimSpace(b.TargetLanguageSentence)
		if targetText == "" {
			targetText = strings.TrimSpace(b.OriginLanguageSentence)
		}
		if targetText == "" {
			continue
		}
		startMS, endMS, err := parseSRTTimeline(b.Timestamp)
		if err != nil || endMS <= startMS {
			continue
		}
		if b.TimingEstimated {
			allWordAligned = false
		}
		entries = append(entries, chunkAlignmentEntry{
			SentenceKey:     strings.TrimSpace(b.SentenceKey),
			TimingEstimated: b.TimingEstimated,
			StartMS:         startMS,
			EndMS:           endMS,
			SourceText:      strings.TrimSpace(b.OriginLanguageSentence),
			TargetText:      targetText,
		})
		chunkIndexes = append(chunkIndexes, 0)
	}
	if timingConfidence == "" {
		if allWordAligned {
			timingConfidence = "word_aligned"
		} else {
			timingConfidence = "interpolated"
		}
	}
	return writeSubtitleAlignmentManifestInternal(basePath, targetSRTPath, originLang, targetLang, timingConfidence, entries, chunkIndexes)
}

func writeSubtitleAlignmentManifestInternal(
	basePath, targetSRTPath, originLang, targetLang, timingConfidence string,
	entries []chunkAlignmentEntry,
	chunkIndexes []int,
) error {
	if len(entries) == 0 {
		return nil
	}
	targetBytes, err := os.ReadFile(targetSRTPath)
	if err != nil {
		return err
	}
	parsedTarget, err := parseSRTBlocksFromText(string(targetBytes))
	if err != nil || len(parsedTarget) != len(entries) {
		// Safety guard: never bind a mismatched manifest to target_language_srt.srt.
		return nil
	}
	sum := sha256.Sum256(targetBytes)
	srtSha := hex.EncodeToString(sum[:])

	cues := make([]SubtitleAlignmentCue, len(entries))
	globalSentenceID := 0
	subSegIdx := 0
	prevChunk := -1
	prevKey := ""
	for i, entry := range entries {
		parsedStart, parsedEnd, parseErr := parseSRTTimeline(parsedTarget[i].Timestamp)
		if parseErr != nil {
			return nil
		}
		if normalizeAlignmentMatchText(parsedTarget[i].TargetLanguageSentence) != normalizeAlignmentMatchText(entry.TargetText) {
			return nil
		}
		chunkIdx := 0
		if i < len(chunkIndexes) {
			chunkIdx = chunkIndexes[i]
		}
		sameSentence := i > 0 && entry.SentenceKey != "" && entry.SentenceKey == prevKey && chunkIdx == prevChunk
		if !sameSentence {
			globalSentenceID++
			subSegIdx = 0
		} else {
			gapMS := parsedStart - cues[i-1].EndMS
			if timingConfidence == "word_aligned" && !entry.TimingEstimated && !entries[i-1].TimingEstimated && gapMS >= ProtectedPauseGapMS {
				cues[i-1].ProtectedAfter = true
				subSegIdx++
			}
		}
		cues[i] = SubtitleAlignmentCue{
			CueIndex:        parsedTarget[i].Index,
			GlobalSentence:  globalSentenceID,
			SubSegmentIndex: subSegIdx,
			StartMS:         parsedStart,
			EndMS:           parsedEnd,
			SourceText:      entry.SourceText,
			TargetText:      parsedTarget[i].TargetLanguageSentence,
			ProtectedBefore: sameSentence && subSegIdx > 0 && cues[i-1].ProtectedAfter,
		}
		prevChunk = chunkIdx
		prevKey = entry.SentenceKey
	}

	manifest := SubtitleAlignmentManifest{
		Version:          1,
		TargetSRTSha256:  srtSha,
		OriginLanguage:   strings.TrimSpace(originLang),
		TargetLanguage:   strings.TrimSpace(targetLang),
		TimingConfidence: timingConfidence,
		Cues:             cues,
	}
	data, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return os.WriteFile(filepath.Join(basePath, DubbingAlignmentFileName), data, 0600)
}

func parseSRTBlocksFromText(raw string) ([]*util.SrtBlock, error) {
	normalized := strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n")
	rawBlocks := strings.Split(strings.TrimSpace(normalized), "\n\n")
	blocks := make([]*util.SrtBlock, 0, len(rawBlocks))
	for _, blk := range rawBlocks {
		lines := make([]string, 0, 4)
		for _, line := range strings.Split(blk, "\n") {
			trimmed := strings.TrimSpace(line)
			if trimmed != "" {
				lines = append(lines, trimmed)
			}
		}
		if len(lines) < 3 {
			continue
		}
		idx, err := strconv.Atoi(strings.TrimPrefix(lines[0], "\ufeff"))
		if err != nil {
			return nil, err
		}
		blocks = append(blocks, &util.SrtBlock{
			Index:                  idx,
			Timestamp:              lines[1],
			TargetLanguageSentence: strings.Join(lines[2:], " "),
		})
	}
	return blocks, nil
}

func normalizeAlignmentMatchText(s string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(s)), " ")
}
