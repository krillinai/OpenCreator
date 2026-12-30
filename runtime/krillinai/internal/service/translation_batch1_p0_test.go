package service

import (
	"encoding/json"
	"krillin-ai/internal/types"
	"strings"
	"testing"
	"unicode"
	"unicode/utf8"
)

func containsHanRune(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Han, r) {
			return true
		}
	}
	return false
}

func TestBatch1PairedPromptHasNoChineseContaminationAndAnchorsTargetLanguage(t *testing.T) {
	if containsHanRune(pairedTranslationPrompt) {
		t.Fatalf("pairedTranslationPrompt should not contain Chinese Han characters: %q", pairedTranslationPrompt)
	}
	if !strings.Contains(pairedTranslationRetry, "{{TARGET_LANGUAGE}}") {
		t.Fatalf("pairedTranslationRetry should contain {{TARGET_LANGUAGE}} placeholder")
	}

	translator := &Translator{}
	targets := []struct {
		code      types.StandardLanguageCode
		wantLabel string
		nonHan    bool
	}{
		{"vi", "Vietnamese (Tiếng Việt)", true},
		{"fr", "French (Français)", true},
		{"de", "German (Deutsch)", true},
		{"es", "Spanish (Español)", true},
		{"ko", "Korean (한국어)", true},
		{"ja", "Japanese (日本語)", true},
		{"zh_cn", "Chinese (Simplified) (简体中文)", false},
	}

	for _, tc := range targets {
		t.Run(string(tc.code), func(t *testing.T) {
			input := pairedTranslationInput{
				SourceLanguage:    types.GetStandardLanguageName("en"),
				TargetLanguage:    types.GetStandardLanguageName(tc.code),
				MaxSourceChars:    60,
				MaxTargetChars:    60,
				MaxFullwidthChars: 60,
				Sentences:         []pairedTranslationSource{{ID: "1", Text: "Hello."}},
			}
			prompt := translator.pairedPrompt(input)
			if !strings.Contains(prompt, "current limit is 60") {
				t.Fatalf("pairedPrompt(%s) missing limit text", tc.code)
			}
			if !strings.Contains(prompt, tc.wantLabel) {
				t.Fatalf("pairedPrompt(%s) missing formatted target label %q", tc.code, tc.wantLabel)
			}
			prefix, _, found := strings.Cut(prompt, "\nInput JSON:\n")
			if !found {
				t.Fatalf("pairedPrompt(%s) missing Input JSON separator", tc.code)
			}
			if tc.nonHan && containsHanRune(strings.ReplaceAll(prefix, tc.wantLabel, "")) {
				t.Fatalf("pairedPrompt(%s) prefix before Input JSON contains unexpected Han characters", tc.code)
			}
			if tc.code != "ja" && tc.nonHan && containsHanRune(prefix) {
				t.Fatalf("pairedPrompt(%s) prefix before Input JSON contains Han characters", tc.code)
			}
		})
	}
}

func TestBatch1TargetScriptValidationAndSameScriptCognates(t *testing.T) {
	translator := &Translator{}

	// Chinese collapse into non-Chinese targets must be rejected.
	for _, lang := range []types.StandardLanguageCode{"vi", "fr", "de", "es", "ko", "ru", "ar", "hi", "th"} {
		t.Run("reject_chinese_collapse/"+string(lang), func(t *testing.T) {
			if translator.isTranslationValid("Spoiler right now, you'd be the joke of the episode.", "先剧透一下，你会成为这集的笑柄。", "en", lang) {
				t.Fatalf("expected pure Chinese translation for %s to be rejected", lang)
			}
		})
	}

	// Hybrid Chinese + target glossary must be rejected.
	if translator.isTranslationValid("Imagine your crush watching you scroll through Tik Tok for 40 straight minutes instead of opening a damn book.", "想象一下，你暗恋的人看着你刷틱톡整整40分钟，而不是翻开那本该死的书。", "en", "ko") {
		t.Fatal("expected hybrid Chinese+Korean translation to be rejected")
	}
	if translator.isTranslationValid("That phrase has zero power, zero commitment, and zero results, just like your current GPA.", "那句话毫无力量、毫无承诺、毫无结果，就像你现在的 điểm trung bình tích lũy 一样。", "en", "vi") {
		t.Fatal("expected hybrid Chinese+Vietnamese translation to be rejected")
	}

	// Chinese collapse into Japanese must be rejected.
	for _, jaCollapsed := range []struct {
		src string
		tgt string
	}{
		{"Spoiler right now, you'd be the joke of the episode.", "先剧透一下，你会成为这集的笑柄。"},
		{"Imagine your crush watching you scroll through Tik Tok for 40 straight minutes instead of opening a damn book.", "想象一下，你暗恋的人看着你刷TikTok整整40分钟，却连本书都不肯翻开。"},
		{"Think they'd be impressed?", "你觉得他们会佩服你吗？"},
	} {
		if translator.isTranslationValid(jaCollapsed.src, jaCollapsed.tgt, "en", "ja") {
			t.Fatalf("expected Chinese collapse in Japanese to be rejected: %q", jaCollapsed.tgt)
		}
	}

	// Valid target scripts (including short Japanese Kanji words and loanwords) must be accepted.
	validCases := []struct {
		lang types.StandardLanguageCode
		src  string
		tgt  string
	}{
		{"ja", "Five.", "5分。"},
		{"ja", "Start.", "開始。"},
		{"ja", "Six.", "六。"},
		{"ja", "Warning.", "注意。"},
		{"ja", "You know you should be studying right now.", "今勉強すべきだと分かってるのに。"},
		{"ko", "You know you should be studying right now.", "지금 공부해야 하는 걸 알면서도"},
		{"vi", "So, let's get started.", "Vậy, bắt đầu thôi."},
		{"vi", "Six.", "Sáu."},
		{"fr", "Pretend you're being watched.", "Fais comme si on te regardait."},
		{"de", "Pretend you're being watched.", "Tu so, als würdest du beobachtet."},
		{"es", "Pretend you're being watched.", "Finge que te están mirando."},
		{"ru", "Open TikTok.", "Открой TikTok."},
		{"ar", "Open the book now.", "افتح الكتاب الآن."},
		{"hi", "Open the book now.", "अभी किताब खोलो।"},
		{"th", "Open the book now.", "เปิดหนังสือเดี๋ยวนี้"},
	}
	for _, tc := range validCases {
		if !translator.isTranslationValid(tc.src, tc.tgt, "en", tc.lang) {
			t.Fatalf("expected valid translation for %s (%q -> %q) to pass", tc.lang, tc.src, tc.tgt)
		}
	}

	// Same-script single-word cognates must pass.
	cognates := []struct {
		lang types.StandardLanguageCode
		text string
	}{
		{"fr", "Six."},
		{"es", "No."},
		{"de", "Stop."},
		{"vi", "OK."},
	}
	for _, tc := range cognates {
		if !translator.isTranslationValid(tc.text, tc.text, "en", tc.lang) {
			t.Fatalf("expected same-script cognate %q for en->%s to pass", tc.text, tc.lang)
		}
	}

	// Untranslated non-cognates, multi-word sentences, and cross-script identical strings must fail.
	rejectedIdentical := []struct {
		lang types.StandardLanguageCode
		src  string
	}{
		{"zh_cn", "Six."},
		{"ja", "Six."},
		{"ko", "Six."},
		{"fr", "Hello."},
		{"fr", "Five."},
		{"fr", "I was 20 years old."},
	}
	for _, tc := range rejectedIdentical {
		if translator.isTranslationValid(tc.src, tc.src, "en", tc.lang) {
			t.Fatalf("expected identical non-cognate/cross-script %q for en->%s to fail", tc.src, tc.lang)
		}
	}

	// parsePairedTranslation checks.
	viInput := pairedTranslationInput{
		SourceLanguage:    types.GetStandardLanguageName("en"),
		TargetLanguage:    types.GetStandardLanguageName("vi"),
		MaxSourceChars:    60,
		MaxTargetChars:    60,
		MaxFullwidthChars: 60,
		Sentences:         []pairedTranslationSource{{ID: "1", Text: "Spoiler right now."}},
	}
	viPayload, _ := json.Marshal(pairedTranslationOutput{Sentences: []pairedTranslationOutputSentence{{
		ID:       "1",
		Segments: []pairedTranslationSegment{{Source: "Spoiler right now.", Target: "先剧透一下。"}},
	}}})
	if _, err := translator.parsePairedTranslation(string(viPayload), viInput, "en", "vi"); err == nil {
		t.Fatal("expected parsePairedTranslation to reject Chinese target for Vietnamese")
	} else {
		if !strings.Contains(err.Error(), "Vietnamese") || containsHanRune(err.Error()) {
			t.Fatalf("expected Vietnamese error without Han characters, got: %v", err)
		}
	}

	frInput := pairedTranslationInput{
		SourceLanguage:    types.GetStandardLanguageName("en"),
		TargetLanguage:    types.GetStandardLanguageName("fr"),
		MaxSourceChars:    60,
		MaxTargetChars:    60,
		MaxFullwidthChars: 60,
		Sentences:         []pairedTranslationSource{{ID: "1", Text: "Six."}},
	}
	frPayload, _ := json.Marshal(pairedTranslationOutput{Sentences: []pairedTranslationOutputSentence{{
		ID:       "1",
		Segments: []pairedTranslationSegment{{Source: "Six.", Target: "Six."}},
	}}})
	if parsed, err := translator.parsePairedTranslation(string(frPayload), frInput, "en", "fr"); err != nil || len(parsed) != 1 {
		t.Fatalf("expected French cognate Six. to pass parsePairedTranslation, got parsed=%+v err=%v", parsed, err)
	}
}

func TestBatch1SemanticReviewNegationRiskMultilingual(t *testing.T) {
	translator := &Translator{}

	validNegations := []struct {
		lang types.StandardLanguageCode
		src  string
		tgt  string
	}{
		{"ja", "This will not run.", "これは動きません。"},
		{"ko", "This will not run.", "이건 실행되지 않아요."},
		{"vi", "This will not run.", "Cái này sẽ không chạy."},
		{"fr", "This will not run.", "Ça ne marchera pas."},
		{"fr", "It won't work.", "Ça n'ira pas."},
		{"de", "This will not run.", "Das wird nicht laufen."},
		{"de", "No problem.", "Kein Problem."},
		{"es", "This will not run.", "Esto no funcionará."},
		{"zh_tw", "This will not run.", "這沒辦法運行。"},
	}
	for _, tc := range validNegations {
		sentence := pairedSentence{
			ID:         "1",
			FullSource: tc.src,
			FullTarget: tc.tgt,
			Source:     []string{tc.src},
			Target:     []string{tc.tgt},
		}
		if semanticReviewRisk(translator, sentence, "en", tc.lang, 60, nil) {
			t.Fatalf("valid %s negation %q -> %q should not trigger semanticReviewRisk", tc.lang, tc.src, tc.tgt)
		}
	}

	droppedNegations := []struct {
		lang types.StandardLanguageCode
		src  string
		tgt  string
	}{
		{"ja", "This will not run.", "これは動きます。"},
		{"ko", "This will not run.", "이건 실행돼요."},
		{"vi", "This will not run.", "Cái này sẽ chạy."},
		{"fr", "This will not run.", "Ça marchera."},
		{"de", "This will not run.", "Das wird laufen."},
		{"es", "This will not run.", "Esto funcionará."},
	}
	for _, tc := range droppedNegations {
		sentence := pairedSentence{
			ID:         "1",
			FullSource: tc.src,
			FullTarget: tc.tgt,
			Source:     []string{tc.src},
			Target:     []string{tc.tgt},
		}
		if !semanticReviewRisk(translator, sentence, "en", tc.lang, 60, nil) {
			t.Fatalf("dropped %s negation %q -> %q must trigger semanticReviewRisk", tc.lang, tc.src, tc.tgt)
		}
	}

	// Unsupported target language without negation lexicon must not trigger Chinese false positive.
	ruSentence := pairedSentence{
		ID:         "1",
		FullSource: "This will not run.",
		FullTarget: "Это не сработает.",
		Source:     []string{"This will not run."},
		Target:     []string{"Это не сработает."},
	}
	if semanticReviewRisk(translator, ruSentence, "en", "ru", 60, nil) {
		t.Fatal("unsupported target language without negation lexicon should not falsely trigger semanticReviewRisk")
	}

	// Valid cognate should not trigger semanticReviewRisk.
	cognateSentence := pairedSentence{
		ID:         "1",
		FullSource: "Six.",
		FullTarget: "Six.",
		Source:     []string{"Six."},
		Target:     []string{"Six."},
	}
	if semanticReviewRisk(translator, cognateSentence, "en", "fr", 60, nil) {
		t.Fatal("valid French cognate Six. should not trigger semanticReviewRisk")
	}
}

func TestBatch1MechanicalSplitPrefersWordBoundaries(t *testing.T) {
	isWordRune := func(r rune) bool {
		return unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r) || r == '\'' || r == '’'
	}
	assertNoMidWordSplit := func(t *testing.T, parts []string) {
		t.Helper()
		for i := 0; i+1 < len(parts); i++ {
			leftLast, _ := utf8.DecodeLastRuneInString(parts[i])
			rightFirst, _ := utf8.DecodeRuneInString(parts[i+1])
			if isWordRune(leftLast) && isWordRune(rightFirst) {
				t.Fatalf("mid-word split between %q and %q", parts[i], parts[i+1])
			}
		}
	}

	// Exact ko #129 source that previously split "link" into "lin" | "k".
	ko129 := "And don't forget to click the link in the description or comments "
	parts, ok := mechanicallySplitText(ko129, 2, 65)
	if !ok || len(parts) != 2 || strings.Join(parts, "") != ko129 {
		t.Fatalf("unexpected split result: ok=%v parts=%q", ok, parts)
	}
	for _, part := range parts {
		if subtitleTargetLength(part) > 65 {
			t.Fatalf("part exceeded limit 65: %d (%q)", subtitleTargetLength(part), part)
		}
	}
	assertNoMidWordSplit(t, parts)

	// Long multi-word sentence with parts=4, limit=65.
	longText := "This is a deliberately extended educational explanation covering how focus, momentum, and daily habits compound steadily over many weeks when students avoid endless scrolling "
	longParts, ok := mechanicallySplitText(longText, 4, 65)
	if !ok || len(longParts) != 4 || strings.Join(longParts, "") != longText {
		t.Fatalf("unexpected long split: ok=%v parts=%q", ok, longParts)
	}
	for _, part := range longParts {
		if subtitleTargetLength(part) > 65 {
			t.Fatalf("long part exceeded limit 65: %d (%q)", subtitleTargetLength(part), part)
		}
	}
	assertNoMidWordSplit(t, longParts)

	// Unbroken 100-char string still succeeds within limit.
	unbroken := strings.Repeat("a", 100)
	unbrokenParts, ok := mechanicallySplitText(unbroken, 2, 65)
	if !ok || len(unbrokenParts) != 2 || strings.Join(unbrokenParts, "") != unbroken {
		t.Fatalf("expected unbroken string split to succeed: ok=%v parts=%q", ok, unbrokenParts)
	}
	for _, part := range unbrokenParts {
		if subtitleTargetLength(part) > 65 {
			t.Fatalf("unbroken part exceeded limit 65: %d", subtitleTargetLength(part))
		}
	}

	// Tail-feasibility case: must not pick position 3 leaving a 70-char tail exceeding limit 65.
	tailCase := "Hi " + strings.Repeat("word ", 14)
	tailParts, ok := mechanicallySplitText(tailCase, 2, 65)
	if !ok || len(tailParts) != 2 || strings.Join(tailParts, "") != tailCase {
		t.Fatalf("tail feasibility split failed: ok=%v parts=%q", ok, tailParts)
	}
	for _, part := range tailParts {
		if subtitleTargetLength(part) > 65 {
			t.Fatalf("tail part exceeded limit 65: %d (%q)", subtitleTargetLength(part), part)
		}
	}
	assertNoMidWordSplit(t, tailParts)
}
