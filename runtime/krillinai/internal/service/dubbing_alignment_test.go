package service

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"krillin-ai/internal/types"
	"krillin-ai/pkg/util"
	"os"
	"path/filepath"
	"testing"
)

func TestDubbingAlignmentMultiChunkMergeAndProtectedPause(t *testing.T) {
	dir := t.TempDir()
	chunk0 := []*util.SrtBlock{
		{Index: 1, Timestamp: "00:00:00,000 --> 00:00:01,200", OriginLanguageSentence: "Look left.", TargetLanguageSentence: "先看左边。", SentenceKey: "1", TimingEstimated: false},
		{Index: 2, Timestamp: "00:00:01,650 --> 00:00:03,000", OriginLanguageSentence: "Then right.", TargetLanguageSentence: "再看右边。", SentenceKey: "1", TimingEstimated: false},
	}
	chunk1 := []*util.SrtBlock{
		{Index: 1, Timestamp: "00:00:04,000 --> 00:00:05,500", OriginLanguageSentence: "Next part.", TargetLanguageSentence: "下一部分。", SentenceKey: "1", TimingEstimated: false},
		{Index: 2, Timestamp: "00:00:05,700 --> 00:00:07,000", OriginLanguageSentence: "Starts now.", TargetLanguageSentence: "现在开始。", SentenceKey: "1", TimingEstimated: false},
	}
	if err := writeChunkAlignmentSidecar(dir, 0, chunk0); err != nil {
		t.Fatal(err)
	}
	if err := writeChunkAlignmentSidecar(dir, 1, chunk1); err != nil {
		t.Fatal(err)
	}

	bilingualPath := filepath.Join(dir, "bilingual_srt.srt")
	targetPath := filepath.Join(dir, types.SubtitleTaskTargetLanguageSrtFileName)
	targetSRT := "1\n00:00:00,000 --> 00:00:01,200\n先看左边。\n\n" +
		"2\n00:00:01,650 --> 00:00:03,000\n再看右边。\n\n" +
		"3\n00:00:04,000 --> 00:00:05,500\n下一部分。\n\n" +
		"4\n00:00:05,700 --> 00:00:07,000\n现在开始。\n\n"
	if err := os.WriteFile(targetPath, []byte(targetSRT), 0600); err != nil {
		t.Fatal(err)
	}
	_ = bilingualPath
	if err := mergeChunkAlignmentsToManifest(dir, targetPath, "en", "zh_cn"); err != nil {
		t.Fatal(err)
	}

	raw, err := os.ReadFile(filepath.Join(dir, DubbingAlignmentFileName))
	if err != nil {
		t.Fatal(err)
	}
	var manifest SubtitleAlignmentManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(targetSRT))
	if manifest.TargetSRTSha256 != hex.EncodeToString(sum[:]) {
		t.Fatalf("sha mismatch: got %s", manifest.TargetSRTSha256)
	}
	if manifest.TimingConfidence != "word_aligned" || len(manifest.Cues) != 4 {
		t.Fatalf("manifest = %+v", manifest)
	}
	if manifest.Cues[0].GlobalSentence != 1 || manifest.Cues[1].GlobalSentence != 1 ||
		manifest.Cues[2].GlobalSentence != 2 || manifest.Cues[3].GlobalSentence != 2 {
		t.Fatalf("expected global monotonic sentence ids [1,1,2,2], got %+v", manifest.Cues)
	}
	if !manifest.Cues[0].ProtectedAfter || !manifest.Cues[1].ProtectedBefore || manifest.Cues[1].SubSegmentIndex != 1 {
		t.Fatalf("expected 450ms pause to split protected subsegment in sentence 1: %+v", manifest.Cues[:2])
	}
	if manifest.Cues[2].ProtectedAfter || manifest.Cues[3].ProtectedBefore || manifest.Cues[3].SubSegmentIndex != 0 {
		t.Fatalf("200ms gap in sentence 2 should not split subsegment: %+v", manifest.Cues[2:])
	}
}

func TestDubbingAlignmentInterpolatedDoesNotSplitProtectedPause(t *testing.T) {
	dir := t.TempDir()
	blocks := []*util.SrtBlock{
		{Index: 1, Timestamp: "00:00:00,000 --> 00:00:01,200", OriginLanguageSentence: "Look left.", TargetLanguageSentence: "先看左边。", SentenceKey: "1", TimingEstimated: true},
		{Index: 2, Timestamp: "00:00:01,800 --> 00:00:03,000", OriginLanguageSentence: "Then right.", TargetLanguageSentence: "再看右边。", SentenceKey: "1", TimingEstimated: true},
	}
	targetPath := filepath.Join(dir, types.SubtitleTaskTargetLanguageSrtFileName)
	targetSRT := "1\n00:00:00,000 --> 00:00:01,200\n先看左边。\n\n2\n00:00:01,800 --> 00:00:03,000\n再看右边。\n\n"
	if err := os.WriteFile(targetPath, []byte(targetSRT), 0600); err != nil {
		t.Fatal(err)
	}
	if err := WriteSubtitleAlignmentManifestFromBlocks(dir, targetPath, "en", "zh_cn", "", blocks); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, DubbingAlignmentFileName))
	if err != nil {
		t.Fatal(err)
	}
	var manifest SubtitleAlignmentManifest
	if err := json.Unmarshal(raw, &manifest); err != nil {
		t.Fatal(err)
	}
	if manifest.TimingConfidence != "interpolated" {
		t.Fatalf("confidence = %q, want interpolated", manifest.TimingConfidence)
	}
	if manifest.Cues[0].ProtectedAfter || manifest.Cues[1].ProtectedBefore || manifest.Cues[1].SubSegmentIndex != 0 {
		t.Fatalf("interpolated timings must not split protected pauses: %+v", manifest.Cues)
	}
}
