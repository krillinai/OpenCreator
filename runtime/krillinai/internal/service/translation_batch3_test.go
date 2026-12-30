package service

import (
	"context"
	"encoding/json"
	"krillin-ai/internal/types"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestBatch3PairedBatchesEmitCalibratedTargetSpeechMaxChars(t *testing.T) {
	texts := []string{
		"Six.",
		"Stop trusting your feelings.",
		"Because updating the shared calendar does not have a fixed deadline today.",
	}
	measuredTimings := []sourceSpeechTiming{
		{StartMS: 0, EndMS: 400, Estimated: false},
		{StartMS: 1000, EndMS: 2600, Estimated: false},
		{StartMS: 3000, EndMS: 13000, Estimated: false},
	}

	cases := []struct {
		lang      types.StandardLanguageCode
		want1600  int
		want10000 int
	}{
		{"zh_cn", 8, 42},
		{"ja", 9, 48},
		{"ko", 10, 54},
		{"de", 22, 138},
	}

	for _, tc := range cases {
		t.Run(string(tc.lang), func(t *testing.T) {
			batches, err := buildPairedTranslationBatchesWithTimings(texts, measuredTimings, "en", tc.lang, 60, 10)
			if err != nil {
				t.Fatalf("buildPairedTranslationBatchesWithTimings(%s) error = %v", tc.lang, err)
			}
			if len(batches) != 1 || len(batches[0].Sentences) != 3 {
				t.Fatalf("unexpected batches: %+v", batches)
			}
			s := batches[0].Sentences
			if s[0].TargetSpeechMaxChars != 0 {
				t.Fatalf("%s sentence #1 (400ms) TargetSpeechMaxChars = %d, want 0", tc.lang, s[0].TargetSpeechMaxChars)
			}
			if s[1].TargetSpeechMaxChars != tc.want1600 {
				t.Fatalf("%s sentence #2 (1600ms) TargetSpeechMaxChars = %d, want %d", tc.lang, s[1].TargetSpeechMaxChars, tc.want1600)
			}
			if s[2].TargetSpeechMaxChars != tc.want10000 {
				t.Fatalf("%s sentence #3 (10000ms) TargetSpeechMaxChars = %d, want %d", tc.lang, s[2].TargetSpeechMaxChars, tc.want10000)
			}

			raw0, _ := json.Marshal(s[0])
			if strings.Contains(string(raw0), `"target_speech_max_chars"`) {
				t.Fatalf("short 400ms sentence JSON should omit target_speech_max_chars: %s", raw0)
			}
			raw1, _ := json.Marshal(s[1])
			if !strings.Contains(string(raw1), `"target_speech_max_chars"`) {
				t.Fatalf("1600ms sentence JSON should include target_speech_max_chars: %s", raw1)
			}
		})
	}

	// Estimated timings relax budget (~+10%).
	estTimings := []sourceSpeechTiming{
		{StartMS: 0, EndMS: 400, Estimated: true},
		{StartMS: 1000, EndMS: 2600, Estimated: true},
		{StartMS: 3000, EndMS: 13000, Estimated: true},
	}
	estBatches, err := buildPairedTranslationBatchesWithTimings(texts, estTimings, "en", "zh_cn", 60, 10)
	if err != nil {
		t.Fatal(err)
	}
	if estBatches[0].Sentences[2].TargetSpeechMaxChars != 46 {
		t.Fatalf("zh_cn estimated 10000ms TargetSpeechMaxChars = %d, want 46", estBatches[0].Sentences[2].TargetSpeechMaxChars)
	}

	// Nil timings must omit target_speech_max_chars everywhere.
	nilBatches, err := buildPairedTranslationBatchesWithTimings(texts, nil, "en", "zh_cn", 60, 10)
	if err != nil {
		t.Fatal(err)
	}
	for i, sent := range nilBatches[0].Sentences {
		if sent.TargetSpeechMaxChars != 0 {
			t.Fatalf("sentence %d with nil timings got TargetSpeechMaxChars = %d, want 0", i, sent.TargetSpeechMaxChars)
		}
	}
}

func TestBatch3PairedPromptDefinesSpeechBudgetAndContextBleedGuard(t *testing.T) {
	if !strings.HasPrefix(pairedTranslationPrompt, "Create natural, concise, aligned bilingual subtitle pairs") {
		t.Fatalf("pairedTranslationPrompt lost expected telemetry prefix")
	}
	if containsHanRune(pairedTranslationPrompt) {
		t.Fatalf("pairedTranslationPrompt must not contain Chinese Han characters")
	}
	for _, want := range []string{
		"target_speech_max_chars",
		"max_target_characters",
		"NEVER drop a fact",
		"NEVER drop required sentence-ending punctuation",
		"context_before",
		"context_after",
	} {
		if !strings.Contains(pairedTranslationPrompt, want) {
			t.Fatalf("pairedTranslationPrompt missing %q", want)
		}
	}

	prompt := (&Translator{}).pairedPrompt(pairedTranslationInput{
		SourceLanguage: "English",
		TargetLanguage: "Japanese (日本語)",
		MaxSourceChars: 60,
		MaxTargetChars: 60,
		Sentences:      []pairedTranslationSource{{ID: "1", Text: "Hello."}},
	})
	if !strings.Contains(prompt, "target_speech_max_chars") || !strings.Contains(prompt, "context_after") {
		t.Fatalf("rendered pairedPrompt missing speech budget or context bleed instructions")
	}
	_ = context.Background()
}

func TestBatch3SanitizeGuideFieldTruncatesAtWordBoundary(t *testing.T) {
	// 270-char English sentence ending in "repeated promotion of a free masterclass".
	longContext := "This video is a fast-paced motivational lecture addressed directly to a procrastinating student, featuring a numbered countdown from six to one with real university study experiments, psychological tricks, and repeated promotion of a free masterclass."
	if utf8.RuneCountInString(longContext) <= 200 || utf8.RuneCountInString(longContext) > 260 {
		// Make sure longContext tests both 230-245 preservation and >260 truncation below.
		t.Fatalf("unexpected fixture rune len %d", utf8.RuneCountInString(longContext))
	}

	over260 := strings.TrimSuffix(longContext, ".") + " plus a closing call to share the entire video now."
	if utf8.RuneCountInString(over260) <= 260 {
		t.Fatalf("over260 fixture should exceed 260 runes, got %d", utf8.RuneCountInString(over260))
	}

	truncated := sanitizeGuideField(over260, 260, "fr")
	if utf8.RuneCountInString(truncated) > 260 || truncated == "" {
		t.Fatalf("truncated len = %d out of bounds", utf8.RuneCountInString(truncated))
	}
	if strings.HasSuffix(truncated, " ") || strings.HasSuffix(truncated, ",") || strings.HasSuffix(truncated, ";") || strings.HasSuffix(truncated, ":") {
		t.Fatalf("truncated guide should not end with dangling space or clause punctuation: %q", truncated)
	}
	// Verify the last token in truncated is a complete word in over260 (not cut mid-word).
	lastWord := truncated[strings.LastIndex(truncated, " ")+1:]
	if lastWord != "" {
		idx := strings.Index(over260, truncated)
		if idx < 0 {
			t.Fatalf("truncated %q is not a prefix of input", truncated)
		}
		if len(over260) > len(truncated) {
			nextChar := over260[len(truncated)]
			if (nextChar >= 'a' && nextChar <= 'z') || (nextChar >= 'A' && nextChar <= 'Z') {
				t.Fatalf("mid-word truncation detected: %q followed by %q", truncated, over260[len(truncated):])
			}
		}
	}

	// 242-char context (which was clipped at 200 in Batch 2) must now survive intact via cap 260.
	guide := sanitizeTranslationGuide(&rawTranslationGuide{
		Tone:     "direct casual coaching",
		Register: "informal tu",
		Context:  longContext,
	}, "fr")
	if guide == nil || guide.Context != longContext {
		t.Fatalf("sanitizeTranslationGuide should preserve 242-rune context under 260 cap, got %+v", guide)
	}

	// CJK truncation prefers CJK sentence/clause punctuation when present in second half.
	cjk := strings.Repeat("这是一个关于高效学习的完整视频讲解。", 4) // 64 runes
	cjkTruncated := sanitizeGuideField(cjk, 40, "zh_cn")
	if utf8.RuneCountInString(cjkTruncated) > 40 || !strings.HasSuffix(cjkTruncated, "。") {
		t.Fatalf("expected CJK truncation at sentence boundary '。', got %q (len=%d)", cjkTruncated, utf8.RuneCountInString(cjkTruncated))
	}

	// Invalid UTF-8 / Han leakage rejection for non-Han languages remains active.
	if got := sanitizeGuideField("informal tu 请勿切换 vous", 160, "fr"); got != "" {
		t.Fatalf("expected Han-contaminated field rejected for fr, got %q", got)
	}
}

func TestBatch4TerminologyPromptRequiresSingleConcreteRegister(t *testing.T) {
	if !strings.HasPrefix(translationTerminologyPrompt, "Extract a small video-specific glossary") {
		t.Fatalf("translationTerminologyPrompt lost expected prefix")
	}
	for _, want := range []string{
		"commit to ONE concrete",
		"Never offer alternatives",
	} {
		if !strings.Contains(translationTerminologyPrompt, want) {
			t.Fatalf("translationTerminologyPrompt missing %q", want)
		}
	}
}
