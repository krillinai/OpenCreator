package dubbing

import (
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"krillin-ai/internal/types"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"
)

func resolveTestFFmpegPath() string {
	if p, err := exec.LookPath("ffmpeg"); err == nil {
		return p
	}
	for _, cand := range []string{"/Users/wulien/.local/bin/ffmpeg", "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"} {
		if info, err := os.Stat(cand); err == nil && !info.IsDir() {
			return cand
		}
	}
	return ""
}

func runRealFFmpeg(ffmpegPath string) CommandRunner {
	return func(args []string) error {
		cmd := exec.Command(ffmpegPath, args...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			return fmt.Errorf("ffmpeg failed: %w: %s", err, string(out))
		}
		return nil
	}
}

func writeSyntheticToneWAV(path string, durationSec float64) error {
	const sampleRate = 24000
	numSamples := int(math.Round(durationSec * sampleRate))
	dataSize := numSamples * 2
	buf := make([]byte, 44+dataSize)
	copy(buf[0:4], "RIFF")
	binary.LittleEndian.PutUint32(buf[4:8], uint32(36+dataSize))
	copy(buf[8:12], "WAVE")
	copy(buf[12:16], "fmt ")
	binary.LittleEndian.PutUint32(buf[16:20], 16)
	binary.LittleEndian.PutUint16(buf[20:22], 1)
	binary.LittleEndian.PutUint16(buf[22:24], 1)
	binary.LittleEndian.PutUint32(buf[24:28], sampleRate)
	binary.LittleEndian.PutUint32(buf[28:32], sampleRate*2)
	binary.LittleEndian.PutUint16(buf[32:34], 2)
	binary.LittleEndian.PutUint16(buf[34:36], 16)
	copy(buf[36:40], "data")
	binary.LittleEndian.PutUint32(buf[40:44], uint32(dataSize))
	for i := 0; i < numSamples; i++ {
		val := int16(8000 * math.Sin(2*math.Pi*440*float64(i)/sampleRate))
		binary.LittleEndian.PutUint16(buf[44+i*2:44+i*2+2], uint16(val))
	}
	return os.WriteFile(path, buf, 0600)
}

func TestMVPPlanWithAlignmentMergesSentencesAndRespectsProtectedPauseAndHash(t *testing.T) {
	dir := t.TempDir()
	srtPath := filepath.Join(dir, "target_language_srt.srt")
	srtContent := strings.Join([]string{
		"1", "00:00:00,000 --> 00:00:01,500", "As you can see,", "",
		"2", "00:00:01,550 --> 00:00:03,000", "our four-channel detector", "",
		"3", "00:00:03,550 --> 00:00:05,000", "has a complex structure.", "",
	}, "\n")
	if err := os.WriteFile(srtPath, []byte(srtContent), 0600); err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256([]byte(srtContent))
	manifest := map[string]any{
		"version":           1,
		"target_srt_sha256": hex.EncodeToString(sum[:]),
		"timing_confidence": "word_aligned",
		"cues": []map[string]any{
			{"cue_index": 1, "global_sentence_id": 1, "sub_segment_index": 0, "start_ms": 0, "end_ms": 1500, "source_text": "大家可以看到", "target_text": "As you can see,"},
			{"cue_index": 2, "global_sentence_id": 1, "sub_segment_index": 0, "start_ms": 1550, "end_ms": 3000, "source_text": "我们的四通道探测器", "target_text": "our four-channel detector", "protected_after": true},
			{"cue_index": 3, "global_sentence_id": 1, "sub_segment_index": 1, "start_ms": 3550, "end_ms": 5000, "source_text": "有复杂结构", "target_text": "has a complex structure.", "protected_before": true},
		},
	}
	raw, _ := json.Marshal(manifest)
	manifestPath := filepath.Join(dir, DubbingAlignmentFile)
	if err := os.WriteFile(manifestPath, raw, 0600); err != nil {
		t.Fatal(err)
	}

	cues, err := ParseSRTFile(srtPath)
	if err != nil {
		t.Fatal(err)
	}
	planner := NewPlanner(DefaultConfig(), NewStatisticalEstimator())
	plan, err := planner.PlanWithAlignment(context.Background(), cues, manifestPath, srtPath, types.LanguageNameEnglish)
	if err != nil {
		t.Fatalf("PlanWithAlignment() error = %v", err)
	}
	if len(plan) != 2 {
		t.Fatalf("len(plan) = %d, want 2 (1 merged sub-segment + 1 split after protected >=400ms pause)", len(plan))
	}
	if plan[0].UnitID != "S1_0" || len(plan[0].CueIndexes) != 2 || !plan[0].ProtectedAfter {
		t.Fatalf("plan[0] = %+v, want S1_0 merging cues 1..2 with protected_after", plan[0])
	}
	if plan[1].UnitID != "S1_1" || len(plan[1].CueIndexes) != 1 || !plan[1].ProtectedBefore {
		t.Fatalf("plan[1] = %+v, want S1_1 cue 3 with protected_before", plan[1])
	}

	// Tampering SRT must safely reject the manifest and fall back to single-cue units.
	if err := os.WriteFile(srtPath, []byte(strings.ReplaceAll(srtContent, "As you can see,", "Manual edit,")), 0600); err != nil {
		t.Fatal(err)
	}
	editedCues, err := ParseSRTFile(srtPath)
	if err != nil {
		t.Fatal(err)
	}
	fallback, err := planner.PlanWithAlignment(context.Background(), editedCues, manifestPath, srtPath, types.LanguageNameEnglish)
	if err != nil {
		t.Fatal(err)
	}
	if len(fallback) != 3 || fallback[0].UnitID != "C1_0" {
		t.Fatalf("tampered fallback = %+v, want 3 per-cue C*_0 items", fallback)
	}
}

func TestMVPAllocateSafeBorrowingDeduplicatesAndBlocksProtectedSeams(t *testing.T) {
	plan := []PlanItem{
		{Index: 1, OriginalStart: 0.20, OriginalEnd: 1.20, ActualDuration: 1.40, ProtectedAfter: false},  // needs 0.20s, gap to #2 is 0.40s (usable 0.28s)
		{Index: 2, OriginalStart: 1.60, OriginalEnd: 2.60, ActualDuration: 1.30, ProtectedBefore: false}, // needs 0.30s; left gap only has 0.08s left after #1!
		{Index: 3, OriginalStart: 2.68, OriginalEnd: 3.68, ActualDuration: 1.20},                         // gap 0.08s < 120ms -> 0 borrow from #2-#3 seam
		{Index: 4, OriginalStart: 4.50, OriginalEnd: 5.50, ActualDuration: 1.30, ProtectedBefore: true},  // protected seam before #4 -> 0 lead borrow even with 0.82s gap
	}
	plan[2].ProtectedAfter = true

	got := AllocateSafeBorrowing(plan, 6.0)
	if math.Abs(got[0].TrailBorrow-0.25) > 1e-6 {
		t.Fatalf("item 0 trailBorrow = %.4f, want 0.2500", got[0].TrailBorrow)
	}
	// Remaining gap between 0 and 1 is 0.40 - 0.12 - 0.25 = 0.03s!
	if math.Abs(got[1].LeadBorrow-0.03) > 1e-6 {
		t.Fatalf("item 1 leadBorrow = %.4f, want 0.0300 (no double-spend)", got[1].LeadBorrow)
	}
	if got[1].TrailBorrow != 0 || got[2].LeadBorrow != 0 {
		t.Fatalf("narrow 80ms gap borrowed: item1.trail=%.4f item2.lead=%.4f, want 0", got[1].TrailBorrow, got[2].LeadBorrow)
	}
	if got[2].NewEnd+0.12 > got[3].NewStart+1e-6 && got[2].TrailBorrow > 0 {
		t.Fatalf("protected pause seam violated between item 2 and 3")
	}
	if got[3].LeadBorrow != 0 {
		t.Fatalf("protected_before item 3 leadBorrow = %.4f, want 0", got[3].LeadBorrow)
	}
	if got[3].TrailBorrow > 0.250+1e-6 {
		t.Fatalf("item 3 trailBorrow = %.4f, exceeds 250ms cap", got[3].TrailBorrow)
	}
}

func TestMVPValidateRewriteCandidateGuardrails(t *testing.T) {
	lang := types.LanguageNameEnglish
	src := "像我们的二氧化碳是4.3，碳氢类是3.3。"
	orig := "For CO2 it's 4.3, and for hydrocarbons it's 3.3."

	if err := ValidateRewriteCandidate(src, orig, "CO2 is 4.3, hydrocarbons 3.3.", lang); err != nil {
		t.Fatalf("valid concise candidate rejected: %v", err)
	}
	for _, tc := range []struct {
		name, cand string
	}{
		{"dropped_number", "For CO2 it's 4.3 and hydrocarbons."},
		{"dropped_acronym", "Carbon dioxide is 4.3, hydrocarbons are 3.3."},
		{"negation_flip", "For CO2 it's not 4.3, and for hydrocarbons it's 3.3."},
		{"consecutive_repeat", "For CO2 it is model model 4.3 and hydrocarbons 3.3."},
		{"filler_inflation", "Well, you know, for CO2 it's 4.3, and for hydrocarbons it's 3.3."},
	} {
		if err := ValidateRewriteCandidate(src, orig, tc.cand, lang); err == nil {
			t.Fatalf("%s: expected guardrail rejection for %q", tc.name, tc.cand)
		}
	}
}

func TestMVPFitSegmentsBreathAndNeighborSmoothing(t *testing.T) {
	plan := []PlanItem{
		{Index: 1, OriginalStart: 0.0, OriginalEnd: 10.0, ActualDuration: 9.3, SpokenText: "in band long tail"}, // ratio 0.93 -> target 9.775s -> speed ~0.9514
		{Index: 2, OriginalStart: 10.2, OriginalEnd: 12.2, ActualDuration: 2.16, SpokenText: "slightly fast"},   // 1.08x
		{Index: 3, OriginalStart: 12.4, OriginalEnd: 15.4, ActualDuration: 1.8, SpokenText: "underrun"},         // 0.60 -> lifted toward 1.08 - 0.08 = 0.96
	}
	fitted, report, err := FitSegments(plan)
	if err != nil {
		t.Fatalf("FitSegments() error = %v", err)
	}
	if fitted[0].SpeedFactor < 0.94 || fitted[0].SpeedFactor > 0.96 {
		t.Fatalf("item 0 speed = %.4f, want smooth breath-preserving ~0.9514", fitted[0].SpeedFactor)
	}
	if fitted[1].SpeedFactor < 1.08 || fitted[1].SpeedFactor > 1.085 {
		t.Fatalf("item 1 speed = %.4f, want ~1.0827 with 5ms safety margin", fitted[1].SpeedFactor)
	}
	if fitted[2].IssueState != IssueStateUnderrun || fitted[2].SpeedFactor != 0.96 || report.UnderrunCount != 1 {
		t.Fatalf("item 2 = %+v, report = %+v, want lifted neighbor-smoothed underrun at 0.96x", fitted[2], report)
	}
}

func TestMVPBuildItemShortCuesStrictGraphemesAndLosslessRejoin(t *testing.T) {
	longEN := "As you can see, our four-channel pyroelectric detector has a supercalifragilistic internal optical filter chamber."
	itemEN := PlanItem{
		UnitID:        "S1_0",
		OriginalStart: 0.0,
		OriginalEnd:   6.0,
		NewStart:      0.0,
		NewEnd:        5.8,
		SpokenText:    longEN,
		SourceText:    "中文原文",
	}
	cuesEN, err := BuildItemShortCues(itemEN, types.LanguageNameEnglish, nil, nil)
	if err != nil {
		t.Fatalf("BuildItemShortCues(EN) error = %v", err)
	}
	if len(cuesEN) < 2 {
		t.Fatalf("expected split short cues for long EN line, got %+v", cuesEN)
	}
	partsEN := make([]string, len(cuesEN))
	for i, c := range cuesEN {
		if utf8.RuneCountInString(c.Text) > 60 {
			t.Fatalf("EN cue %d exceeds 60 graphemes: %q", i, c.Text)
		}
		if c.End <= c.Start {
			t.Fatalf("EN cue %d non-positive duration: %+v", i, c)
		}
		partsEN[i] = c.Text
	}
	if compactSameText(strings.Join(partsEN, " ")) != compactSameText(longEN) {
		t.Fatalf("lossy rejoin EN: %q vs %q", strings.Join(partsEN, " "), longEN)
	}

	longZH := "大家好今天给大家揭秘北厉严选之热释电四通道探测器内部滤光片结构的精密光学设计原理。"
	itemZH := PlanItem{
		UnitID:        "S2_0",
		OriginalStart: 6.0,
		OriginalEnd:   12.0,
		NewStart:      6.0,
		NewEnd:        11.8,
		SpokenText:    longZH,
	}
	cuesZH, err := BuildItemShortCues(itemZH, types.LanguageNameSimplifiedChinese, nil, nil)
	if err != nil {
		t.Fatalf("BuildItemShortCues(ZH) error = %v", err)
	}
	partsZH := make([]string, len(cuesZH))
	for i, c := range cuesZH {
		if utf8.RuneCountInString(c.Text) > 24 {
			t.Fatalf("ZH cue %d exceeds 24 graphemes: %q", i, c.Text)
		}
		partsZH[i] = c.Text
	}
	if compactSameText(strings.Join(partsZH, "")) != compactSameText(longZH) {
		t.Fatalf("lossy rejoin ZH: %q vs %q", strings.Join(partsZH, ""), longZH)
	}
}

func TestMVPRealFFmpegBoundedWAVRenderEnforcesHardEnvelopeZeroTruncation(t *testing.T) {
	ffmpegPath := resolveTestFFmpegPath()
	if ffmpegPath == "" {
		t.Skip("ffmpeg not found on PATH; skipping real WAV verification")
	}
	run := runRealFFmpeg(ffmpegPath)
	dir := t.TempDir()
	rawDir := filepath.Join(dir, "raw")
	if err := os.MkdirAll(rawDir, 0755); err != nil {
		t.Fatal(err)
	}

	// Segment 1: 2.12s 1x audio in [0.0, 2.0] with 0.0s borrow (only needs ~1.06x) -> fits inside [0.90, 1.10]
	// Segment 2: 1.85s 1x audio in [2.3, 4.3] -> breath rule slows smoothly
	if err := writeSyntheticToneWAV(filepath.Join(rawDir, "1.wav"), 2.12); err != nil {
		t.Fatal(err)
	}
	if err := writeSyntheticToneWAV(filepath.Join(rawDir, "2.wav"), 1.85); err != nil {
		t.Fatal(err)
	}
	plan := []PlanItem{
		{Index: 1, UnitID: "C1_0", OriginalStart: 0.0, OriginalEnd: 2.0, ActualDuration: 2.12, SpokenText: "segment one"},
		{Index: 2, UnitID: "C2_0", OriginalStart: 2.3, OriginalEnd: 4.3, ActualDuration: 1.85, SpokenText: "segment two"},
	}

	fitted, report, err := FitAndRenderSegmentsBounded(plan, DefaultConfig(), dir, run, nil, nil)
	if err != nil {
		t.Fatalf("FitAndRenderSegmentsBounded() error = %v", err)
	}
	if report.OverrunCount != 0 {
		t.Fatalf("unexpected overrun report: %+v", report)
	}
	for i, item := range fitted {
		realDur, err := wavDurationSeconds(fittedSegmentPath(dir, item.Index))
		if err != nil {
			t.Fatalf("wavDurationSeconds(%d): %v", i, err)
		}
		eff := item.ActualDuration / realDur
		if eff < 0.895 || eff > 1.105 {
			t.Fatalf("segment %d effective speed %.4f (1x=%.3fs fitted=%.3fs) escaped [0.90, 1.10]", item.Index, eff, item.ActualDuration, realDur)
		}
		if item.NewEnd > item.OriginalEnd+0.005 {
			t.Fatalf("segment %d NewEnd %.3f overflowed OriginalEnd %.3f", item.Index, item.NewEnd, item.OriginalEnd)
		}
	}
	outAudio := filepath.Join(dir, "master.wav")
	if err := concatRenderedSegments(fitted, dir, outAudio, run); err != nil {
		t.Fatalf("concatRenderedSegments() error = %v", err)
	}
	masterDur, err := wavDurationSeconds(outAudio)
	if err != nil || masterDur <= 3.5 {
		t.Fatalf("master.wav invalid: dur=%.3f err=%v", masterDur, err)
	}
}

func TestMVPAdaptOutOfBandBatchedBidirectionalAndRejectionFeedback(t *testing.T) {
	dir := t.TempDir()
	targetSRT := filepath.Join(dir, "target.srt")
	sourceSRT := filepath.Join(dir, "source.srt")
	// Segment 1: compress (2.0s in 1.0s window with 0ms gap -> ratio 2.0 > 1.10)
	// Segment 2: expand (1.0s in 3.0s window -> ratio 0.33 < 0.90)
	if err := WriteSRTFile(targetSRT, []Cue{
		{Index: 1, Start: 0.0, End: 1.0, Text: "This is an unnecessarily long detector introduction."},
		{Index: 2, Start: 1.05, End: 4.05, Text: "Short line."},
	}); err != nil {
		t.Fatal(err)
	}
	if err := WriteSRTFile(sourceSRT, []Cue{
		{Index: 1, Start: 0.0, End: 1.0, Text: "这是一个非常冗长的探测器介绍。"},
		{Index: 2, Start: 1.05, End: 4.05, Text: "这是一个用于清晰扩展说明的完整原句。"},
	}); err != nil {
		t.Fatal(err)
	}
	var prompts []string
	round := 0
	chat := &funcChat{fn: func(q string) (string, error) {
		prompts = append(prompts, q)
		round++
		if round == 1 {
			// Segment 1 repeats unchanged (rejected in Round 1); Segment 2 expands smoothly to 2.75s (within [0.90, 1.10]).
			return `{"items":[{"unit_id":"C1_0","target_text":"This is an unnecessarily long detector introduction."},{"unit_id":"C2_0","target_text":"Here is a clear and complete spoken explanation."}]}`, nil
		}
		// Round 2 only retries Segment 1 with Round-1 feedback.
		return `{"items":[{"unit_id":"C1_0","target_text":"Brief detector intro."}]}`, nil
	}}
	tts := &fakeTTS{writeOnReturn: true}
	result, err := NewRunner(Dependencies{
		TTS:         tts,
		Chat:        chat,
		Language:    types.LanguageNameEnglish,
		SourceSRT:   sourceSRT,
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    targetSRT,
		AudioOnly:   true,
		OutputAudio: filepath.Join(dir, "out.wav"),
		Config:      DefaultConfig(),
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			txt := tts.texts[len(tts.texts)-1]
			switch txt {
			case "Brief detector intro.":
				return 0.96, nil
			case "Here is a clear and complete spoken explanation.":
				return 2.75, nil
			case "Short line.":
				return 1.00, nil
			default:
				return 2.00, nil
			}
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if round != 2 {
		t.Fatalf("LLM rounds = %d, want 2 (Round 1 bidirectional + Round 2 compress retry only)", round)
	}
	if !strings.Contains(prompts[1], "unchanged_or_missing") {
		t.Fatalf("Round 2 prompt missing Round 1 rejection feedback: %s", prompts[1])
	}
	if result.Plan[0].SpokenText != "Brief detector intro." || result.Plan[1].SpokenText != "Here is a clear and complete spoken explanation." {
		t.Fatalf("final adapted texts = %+v", result.Plan)
	}
	if result.Report.OverrunCount != 0 || result.Report.UnderrunCount != 0 {
		t.Fatalf("expected both compress and expand segments resolved within [0.90, 1.10], got report = %+v", result.Report)
	}
}

type funcChat struct {
	fn func(string) (string, error)
}

func (f *funcChat) ChatCompletion(query string) (string, error) {
	return f.fn(query)
}

func TestMVPCompressHeadroomAndRound2StillTooLongFeedback(t *testing.T) {
	dir := t.TempDir()
	targetSRT := filepath.Join(dir, "target.srt")
	sourceSRT := filepath.Join(dir, "source.srt")
	if err := WriteSRTFile(targetSRT, []Cue{
		{Index: 1, Start: 0.0, End: 3.00, Text: "We achieved high-precision amplification of small signals."},             // slot 3.00s + 0.02s right borrow (gap 0.14s) = 3.02s -> 3.318/3.02 = 1.0987 > 1.085 headroom
		{Index: 2, Start: 3.14, End: 5.66, Text: "as well as our flame alarm and radiation measurement scenarios."}, // slot 2.52s + 0.00s left (spent by #1? Wait: 0.14-0.12=0.02s gap) + 0.04s right (gap 0.16s) -> borr 2.56s
		{Index: 3, Start: 5.82, End: 10.82, Text: "Circuit board iteration."},                                        // slot 5.00s, natural 3.50s (ratio 0.70, post-0.90x slack 1.11s > 0.25s) -> expand
		{Index: 4, Start: 11.10, End: 13.12, Text: "We apply film molding."},                                         // slot 2.02s, natural 1.662s (post-0.90x 1.847s, slack 0.173s <= 0.25s) -> skip expand!
	}); err != nil {
		t.Fatal(err)
	}
	if err := WriteSRTFile(sourceSRT, []Cue{
		{Index: 1, Start: 0.0, End: 3.00, Text: "实现了小信号的高精度的放大"},
		{Index: 2, Start: 3.14, End: 5.66, Text: "以及我们火焰报警辐射测量的场景"},
		{Index: 3, Start: 5.82, End: 10.82, Text: "整个电路板结构经过多年迭代和研发"},
		{Index: 4, Start: 11.10, End: 13.12, Text: "对它进行塑膜转化"},
	}); err != nil {
		t.Fatal(err)
	}

	var prompts []string
	chat := &funcChat{fn: func(q string) (string, error) {
		prompts = append(prompts, q)
		if len(prompts) == 1 {
			return `{"items":[` +
				`{"unit_id":"C1_0","target_text":"We amplify tiny signals with high precision."},` +
				`{"unit_id":"C2_0","target_text":"plus our flame alarm and radiation measurement scenes."},` +
				`{"unit_id":"C3_0","target_text":"Circuit board iteration."}` +
				`]}`, nil
		}
		return `{"items":[` +
			`{"unit_id":"C2_0","target_text":"and fire-alarm or radiation detection."},` +
			`{"unit_id":"C3_0","target_text":"This circuit board went through years of continuous iteration and R&D."}` +
			`]}`, nil
	}}

	tts := &fakeTTS{writeOnReturn: true}
	cfg := DefaultConfig()
	result, err := NewRunner(Dependencies{
		TTS:         tts,
		Chat:        chat,
		Language:    types.LanguageNameEnglish,
		SourceSRT:   sourceSRT,
		Voice:       "voice",
		Workdir:     dir,
		InputSRT:    targetSRT,
		AudioOnly:   true,
		OutputAudio: filepath.Join(dir, "out.wav"),
		Config:      cfg,
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			txt := tts.texts[len(tts.texts)-1]
			switch txt {
			case "We achieved high-precision amplification of small signals.":
				return 3.318, nil
			case "We amplify tiny signals with high precision.":
				return 2.850, nil
			case "as well as our flame alarm and radiation measurement scenarios.":
				return 3.474, nil
			case "plus our flame alarm and radiation measurement scenes.":
				return 3.021, nil
			case "and fire-alarm or radiation detection.":
				return 2.600, nil
			case "Circuit board iteration.":
				return 3.500, nil
			case "This circuit board went through years of continuous iteration and R&D.":
				return 4.600, nil
			case "We apply film molding.":
				return 1.662, nil
			default:
				return 2.000, nil
			}
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(prompts) != 2 {
		t.Fatalf("LLM rounds = %d, want 2; prompts=%v", len(prompts), prompts)
	}
	if !strings.Contains(prompts[0], `"unit_id":"C1_0"`) {
		t.Fatalf("expected headroom item C1_0 (1.0987x > 1.085x) in Round 1 prompt: %s", prompts[0])
	}
	if strings.Contains(prompts[0], `"unit_id":"C4_0"`) {
		t.Fatalf("expected short-slot C4_0 (post-0.90x slack 173ms <= 250ms) to skip LLM expand: %s", prompts[0])
	}
	if strings.Contains(prompts[1], `"unit_id":"C1_0"`) {
		t.Fatalf("expected resolved C1_0 to leave Round 2: %s", prompts[1])
	}
	if !strings.Contains(prompts[1], `"still_too_long`) || !strings.Contains(prompts[1], `"max_allowed_1x_ms":`) {
		t.Fatalf("expected Round 2 compress feedback still_too_long + max_allowed_1x_ms in prompt: %s", prompts[1])
	}
	if !strings.Contains(prompts[1], "fuller") || strings.Contains(prompts[1], "must produce a shorter") {
		t.Fatalf("expected Round 2 expand unchanged feedback to ask for fuller phrasing, never shorter: %s", prompts[1])
	}

	idx1 := strings.Index(prompts[1], "Input JSON:\n")
	if idx1 < 0 {
		t.Fatalf("missing Input JSON in prompt 2")
	}
	var payload struct {
		Items []batchAdaptItemInput `json:"items"`
	}
	if err := json.Unmarshal([]byte(prompts[1][idx1+len("Input JSON:\n"):]), &payload); err != nil {
		t.Fatalf("unmarshal prompt 2 payload: %v", err)
	}
	var c2Item *batchAdaptItemInput
	for i := range payload.Items {
		if payload.Items[i].UnitID == "C2_0" {
			c2Item = &payload.Items[i]
		}
	}
	if c2Item == nil {
		t.Fatalf("C2_0 missing from Round 2 payload")
	}
	if c2Item.MaxTargetUnits > c2Item.CurrentUnits-2 {
		t.Fatalf("C2_0 max_target_spoken_units = %d (cur=%d), want <= %d for stubborn Round 2 compress", c2Item.MaxTargetUnits, c2Item.CurrentUnits, c2Item.CurrentUnits-2)
	}
	if result.Report.OverrunCount != 0 {
		t.Fatalf("expected 0 overruns, got %+v", result.Report)
	}
}

func TestMVPPostFitUnderrunClassification(t *testing.T) {
	// #12-like (5.04s slot, 4.458s -> fitted ~4.91s, slack 130ms, fill 97.4%) -> OK
	// #1-like (6.00s slot, 5.111s -> fitted ~5.63s, slack 370ms, fill 93.8%) -> OK
	// genuine underrun (2.72s slot, 1.95s -> fitted ~2.15s, slack 570ms > 500ms, fill 79.0% < 85%) -> Underrun
	plan := []PlanItem{
		{Index: 1, UnitID: "S1_0", OriginalStart: 0.74, OriginalEnd: 6.74, ActualDuration: 5.111, SpokenText: "line one"},
		{Index: 12, UnitID: "S12_0", OriginalStart: 48.98, OriginalEnd: 54.02, ActualDuration: 4.458, SpokenText: "line twelve"},
		{Index: 17, UnitID: "S17_0", OriginalStart: 68.08, OriginalEnd: 70.80, ActualDuration: 1.950, SpokenText: "line seventeen"},
	}

	fitted, report, err := FitSegments(plan)
	if err != nil {
		t.Fatalf("FitSegments() error = %v", err)
	}
	if fitted[0].IssueState != IssueStateOK || fitted[1].IssueState != IssueStateOK {
		t.Fatalf("expected S1_0 and S12_0 to be IssueStateOK after slow-down fit, got %s and %s", fitted[0].IssueState, fitted[1].IssueState)
	}
	if fitted[2].IssueState != IssueStateUnderrun || report.UnderrunCount != 1 {
		t.Fatalf("expected only S17_0 to be IssueStateUnderrun (count=1), got %s count=%d", fitted[2].IssueState, report.UnderrunCount)
	}

	ffmpegPath := resolveTestFFmpegPath()
	if ffmpegPath == "" {
		t.Skip("ffmpeg not found on PATH; skipping real WAV post-fit underrun verification")
	}
	dir := t.TempDir()
	rawDir := filepath.Join(dir, "raw")
	if err := os.MkdirAll(rawDir, 0755); err != nil {
		t.Fatal(err)
	}
	for _, it := range plan {
		if err := writeSyntheticToneWAV(filepath.Join(rawDir, fmt.Sprintf("%d.wav", it.Index)), it.ActualDuration); err != nil {
			t.Fatal(err)
		}
	}
	rendered, rReport, err := FitAndRenderSegmentsBounded(plan, DefaultConfig(), dir, runRealFFmpeg(ffmpegPath), nil, nil)
	if err != nil {
		t.Fatalf("FitAndRenderSegmentsBounded() error = %v", err)
	}
	if rendered[0].IssueState != IssueStateOK || rendered[1].IssueState != IssueStateOK || rendered[2].IssueState != IssueStateUnderrun || rReport.UnderrunCount != 1 {
		t.Fatalf("rendered post-fit issueStates = [%s, %s, %s] underrun=%d, want [ok, ok, needs_action_underrun] count=1",
			rendered[0].IssueState, rendered[1].IssueState, rendered[2].IssueState, rReport.UnderrunCount)
	}
}

func TestMVPShortCuesBalancedSplitUnchangedPreserveAndSourceSlicing(t *testing.T) {
	// 1. Unchanged text even when RewriteAttempts > 0 must preserve origCuesByIndex and 1:1 sourceByCue.
	itemPreserved := PlanItem{
		UnitID:          "S1_0",
		CueIndexes:      []int{1, 2, 3},
		OriginalStart:   0.74,
		OriginalEnd:     6.74,
		NewStart:        0.82,
		NewEnd:          6.43,
		SpokenText:      "Hello everyone, today I'm bringing you Beili Select's thermopile four-channel detector.",
		OriginalText:    "Hello everyone, today I'm bringing you Beili Select's thermopile four-channel detector.",
		SourceText:      "哈喽大家好 今天给大家带来 北历严选之热室电四通道探测器",
		RewriteAttempts: 2,
	}
	origCues := map[int]Cue{
		1: {Index: 1, Start: 0.74, End: 1.84, Text: "Hello everyone,"},
		2: {Index: 2, Start: 2.06, End: 3.44, Text: "today I'm bringing you"},
		3: {Index: 3, Start: 3.44, End: 6.74, Text: "Beili Select's thermopile four-channel detector."},
	}
	sourceByCue := map[int]string{
		1: "哈喽大家好",
		2: "今天给大家带来",
		3: "北历严选之热室电四通道探测器",
	}
	preservedCues, err := BuildItemShortCues(itemPreserved, types.LanguageNameEnglish, origCues, sourceByCue)
	if err != nil {
		t.Fatalf("BuildItemShortCues(preserved) error = %v", err)
	}
	if len(preservedCues) != 3 || preservedCues[0].Text != "Hello everyone," || preservedCues[0].SourceText != "哈喽大家好" {
		t.Fatalf("expected unchanged RewriteAttempts=2 unit to preserve original 3 cues and 1:1 source, got %+v", preservedCues)
	}

	// 2. Balanced split avoids 1-word orphan ("filter.")
	line := "The colored part that is attached to the cap is our green filter."
	pieces := SplitShortCuesStrict(line, types.LanguageNameEnglish, 60)
	if len(pieces) != 2 {
		t.Fatalf("expected 2 balanced pieces for %q, got %+v", line, pieces)
	}
	for i, p := range pieces {
		if l := utf8.RuneCountInString(p); l < 12 || l > 60 {
			t.Fatalf("piece %d = %q (len=%d) out of balanced [12, 60] range", i, p, l)
		}
	}
	if compactSameText(strings.Join(pieces, " ")) != compactSameText(line) {
		t.Fatalf("lossy split: %+v vs %q", pieces, line)
	}

	// 3. Rewritten multi-piece short cues slice SourceText proportionally instead of repeating whole sentence.
	itemSliced := PlanItem{
		UnitID:        "S5_0",
		OriginalStart: 23.38,
		OriginalEnd:   28.70,
		NewStart:      23.46,
		NewEnd:        28.28,
		SpokenText:    "So the function of this green filter is to filter different wavelengths for different gases.",
		SourceText:    "那这一个绿光片的它的功能 就是实现对不同气体不同波长的一个过滤的功能",
	}
	slicedCues, err := BuildItemShortCues(itemSliced, types.LanguageNameEnglish, nil, nil)
	if err != nil {
		t.Fatalf("BuildItemShortCues(sliced) error = %v", err)
	}
	if len(slicedCues) != 2 {
		t.Fatalf("expected 2 short cues, got %+v", slicedCues)
	}
	if slicedCues[0].SourceText == itemSliced.SourceText || slicedCues[1].SourceText == itemSliced.SourceText {
		t.Fatalf("expected SourceText to be sliced rather than duplicated verbatim across pieces: %+v", slicedCues)
	}
	joinedSrc := slicedCues[0].SourceText + slicedCues[1].SourceText
	if compactSameText(joinedSrc) != compactSameText(itemSliced.SourceText) {
		t.Fatalf("sliced SourceText mismatch: %q vs %q", joinedSrc, itemSliced.SourceText)
	}
}
