package service

import (
	"context"
	"encoding/json"
	"errors"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestSplitLongSentenceForBudgetUsesLLMSemanticBoundaryForCJK(t *testing.T) {
	partA := strings.Repeat("哈喽大家好今天给大家带来四通道红外气体探测器产品介绍", 8) +
		"它可以实现对辐射和光信号的由光到电的转化当光信号转化成电信号我们就可以用相应的解调对它进行转化"
	partB := "再进行后端的相应的嵌入式软件的开发实现气体模型的建模和物质的分析在底端可以看到电路板结构我们经过十年研发实现探测器的高响应率高信噪比"
	partC := "那我们最下端是做了一些特殊的加工结构" + strings.Repeat("实现晶体稳定牢固同时避免麦克风效应应用在气体分析和火焰报警", 8)
	fullText := partA + partB + " " + partC
	// Confirm total rune count exceeds CJK hardMax (530) and partA+partB crosses byte 798 cleanly.
	if runes := utf8.RuneCountInString(fullText); runes <= 530 {
		t.Fatalf("expected CJK fixture > 530 runes, got %d", runes)
	}

	calls := 0
	var capturedPayload struct {
		Language       string `json:"language"`
		ContextBefore  string `json:"context_before"`
		SearchableText string `json:"searchable_text"`
		ContextAfter   string `json:"context_after"`
	}
	translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
		calls++
		_, rawJSON, found := strings.Cut(prompt, "Input JSON:\n")
		if !found {
			t.Fatalf("missing Input JSON in prompt: %s", prompt)
		}
		if err := json.Unmarshal([]byte(rawJSON), &capturedPayload); err != nil {
			t.Fatalf("invalid prompt JSON: %v", err)
		}
		return `{"before":"实现探测器的高响应率高信噪比","after":"那我们最下端是做了一些"}`, nil
	}}}
	// Ensure anchor phrase is verbatim in partB.
	partB = strings.Replace(partB, "实现了高响应率高信噪比", "实现探测器的高响应率高信噪比", 1)
	fullText = partA + partB + " " + partC

	parts, err := translator.splitLongSentenceForBudget(context.Background(), fullText, types.LanguageNameSimplifiedChinese, 60)
	if err != nil {
		t.Fatalf("splitLongSentenceForBudget failed: %v", err)
	}
	if calls != 1 {
		t.Fatalf("expected 1 LLM boundary call, got %d", calls)
	}
	if capturedPayload.Language == "" || capturedPayload.SearchableText == "" {
		t.Fatalf("expected populated language and searchable_text, got %+v", capturedPayload)
	}
	if !strings.Contains(capturedPayload.SearchableText, "实现探测器的高响应率高信噪比") {
		t.Fatalf("searchable window missed target boundary: %q", capturedPayload.SearchableText)
	}
	if len(parts) != 2 {
		t.Fatalf("expected 2 clean chunks, got %d: %+v", len(parts), parts)
	}
	if !strings.HasSuffix(parts[0], "实现探测器的高响应率高信噪比") || !strings.HasPrefix(parts[1], "那我们最下端") {
		t.Fatalf("unexpected split boundary:\nparts[0]=%q\nparts[1]=%q", parts[0], parts[1])
	}
	if !strings.Contains(parts[0], "当光信号转化成电信号我们就可以用相应的解调") {
		t.Fatalf("old 800-byte seam was not eliminated: parts[0]=%q", parts[0])
	}
	if !subtitleSegmentsPreserveText(fullText, parts) {
		t.Fatalf("text coverage lost after split: %+v", parts)
	}
	for i, part := range parts {
		if len(part) > translationSentenceBytes || utf8.RuneCountInString(part) > 530 {
			t.Fatalf("part %d exceeded budget: bytes=%d runes=%d", i, len(part), utf8.RuneCountInString(part))
		}
	}
}

func TestSplitLongSentenceForBudgetUsesLLMSemanticBoundaryForEnglishAndOtherLanguages(t *testing.T) {
	t.Run("en", func(t *testing.T) {
		first := strings.Repeat("our four channel pyroelectric gas detector uses optical filters to separate specific wavelengths ", 7) +
			"at 4.3 microns for Dr. Smith and the team"
		second := "after ten years of continuous research we achieved high responsivity and reliable gas concentration measurements " +
			strings.Repeat("for industrial safety monitoring and flame alarm systems across demanding field environments ", 6)
		fullText := first + " " + strings.TrimSpace(second)
		if len(fullText) <= 1100 {
			t.Fatalf("expected English fixture > 1100 chars, got %d", len(fullText))
		}
		calls := 0
		translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
			calls++
			return `{"before":"4.3 microns for Dr. Smith and the team","after":"after ten years of continuous research"}`, nil
		}}}
		parts, err := translator.splitLongSentenceForBudget(context.Background(), fullText, types.LanguageNameEnglish, 60)
		if err != nil {
			t.Fatalf("splitLongSentenceForBudget(en) failed: %v", err)
		}
		if calls != 1 || len(parts) != 2 {
			t.Fatalf("expected 1 call and 2 parts, got calls=%d len=%d", calls, len(parts))
		}
		if !strings.HasSuffix(parts[0], "Dr. Smith and the team") || !strings.HasPrefix(parts[1], "after ten years of continuous research") {
			t.Fatalf("unexpected English boundary: left_tail=%q right_head=%q", parts[0][max(0, len(parts[0])-45):], parts[1][:min(len(parts[1]), 45)])
		}
		if !subtitleSegmentsPreserveText(fullText, parts) {
			t.Fatal("English split lost source characters")
		}
	})

	t.Run("ja", func(t *testing.T) {
		first := strings.Repeat("この四チャンネル赤外線ガス検出器は光学フィルターで波長を分離します", 11) + "高感度と高い信号対雑音比を実現しました"
		second := "下部の特許構造により振動によるマイクロフォニック効果を抑制します" + strings.Repeat("ガス分析や火災警報に広く活用できます", 9)
		fullText := first + second
		if utf8.RuneCountInString(fullText) <= 530 {
			t.Fatalf("expected Japanese fixture > 530 runes, got %d", utf8.RuneCountInString(fullText))
		}
		translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
			return `{"before":"高い信号対雑音比を実現しました","after":"下部の特許構造により"}`, nil
		}}}
		parts, err := translator.splitLongSentenceForBudget(context.Background(), fullText, types.LanguageNameJapanese, 60)
		if err != nil {
			t.Fatalf("splitLongSentenceForBudget(ja) failed: %v", err)
		}
		if len(parts) != 2 || !strings.HasSuffix(parts[0], "高い信号対雑音比を実現しました") || !strings.HasPrefix(parts[1], "下部の特許構造により") {
			t.Fatalf("unexpected Japanese split: parts=%+v", parts)
		}
		if !subtitleSegmentsPreserveText(fullText, parts) {
			t.Fatal("Japanese split lost source characters")
		}
	})
}

func TestSplitLongSentenceForBudgetRejectsDependentParticleCut(t *testing.T) {
	t.Run("zh_possessive_de", func(t *testing.T) {
		prefix := strings.Repeat("这是一个完整的前置技术说明句子", 24) // ~336 runes
		targetPhrase := "我们经过多年深入研发实现了小信号的高精度的放大实现探测器的高响应率"
		tail := strings.Repeat("后续还有更多的产品介绍内容", 12)
		text := prefix + targetPhrase + tail
		translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
			return `{"before":"深入研发实现了小信号","after":"的高精度的放大实现"}`, nil
		}}}
		parts, err := translator.splitLongSentenceForBudget(context.Background(), text, types.LanguageNameSimplifiedChinese, 60)
		if err != nil || len(parts) < 2 || !subtitleSegmentsPreserveText(text, parts) {
			t.Fatalf("unexpected fallback result: parts=%d err=%v", len(parts), err)
		}
		for _, part := range parts {
			if strings.HasSuffix(strings.TrimSpace(part), "实现了小信号") {
				t.Fatalf("should reject cutting right before '的': %q", part)
			}
		}
	})

	t.Run("ja_possessive_no", func(t *testing.T) {
		prefix := strings.Repeat("これはテスト用の長い説明文です", 32) // 480 runes
		targetPhrase := "今日は新しい温度センサーの構造を順番に紹介します"
		tail := strings.Repeat("続いて次の章を説明します", 10)
		text := prefix + targetPhrase + tail
		translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
			return `{"before":"新しい温度センサー","after":"の構造を順番に紹介します"}`, nil
		}}}
		parts, err := translator.splitLongSentenceForBudget(context.Background(), text, types.LanguageNameJapanese, 60)
		if err != nil || len(parts) < 2 || !subtitleSegmentsPreserveText(text, parts) {
			t.Fatalf("unexpected fallback result: parts=%d err=%v", len(parts), err)
		}
		for _, part := range parts {
			if strings.HasSuffix(strings.TrimSpace(part), "温度センサー") {
				t.Fatalf("should reject cutting right before Japanese 'の': %q", part)
			}
		}
	})
}

func TestSplitLongSentenceForBudgetRejectsUnsafeAnchorAndFallsBackDeterministically(t *testing.T) {
	shortCalls := 0
	shortTranslator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
		shortCalls++
		return "", nil
	}}}
	shortParts, err := shortTranslator.splitLongSentenceForBudget(context.Background(), strings.Repeat("短句测试", 80), types.LanguageNameSimplifiedChinese, 60)
	if err != nil || shortCalls != 0 || len(shortParts) != 1 {
		t.Fatalf("short text must not invoke LLM: calls=%d len=%d err=%v", shortCalls, len(shortParts), err)
	}

	enText := strings.Repeat("gas concentration wavelength detector ", 22) + "the value is 4.35 microns " + strings.Repeat("for industrial safety analysis ", 22)
	for _, tc := range []struct {
		name string
		resp string
		err  error
	}{
		{"llm_error", "", errors.New("timeout")},
		{"invalid_json", "not json", nil},
		{"split_mid_word", `{"before":"conc","after":"entration wavelength"}`, nil},
		{"split_mid_decimal", `{"before":"the value is 4.","after":"35 microns"}`, nil},
		{"rewritten_anchor", `{"before":"completely different words","after":"that do not exist"}`, nil},
		{"too_short_prefix", `{"before":"gas","after":"concentration"}`, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
				return tc.resp, tc.err
			}}}
			parts, err := translator.splitLongSentenceForBudget(context.Background(), enText, types.LanguageNameEnglish, 60)
			if err != nil {
				t.Fatalf("fallback failed on %s: %v", tc.name, err)
			}
			if len(parts) < 2 || !subtitleSegmentsPreserveText(enText, parts) || !subtitleSegmentsHaveSafeBoundariesInText(enText, parts) {
				t.Fatalf("unsafe fallback on %s: len=%d", tc.name, len(parts))
			}
			for _, part := range parts {
				if strings.Contains(part, "conc") && !strings.Contains(part, "concentration") {
					t.Fatalf("fallback split inside 'concentration': %q", part)
				}
				if strings.HasSuffix(part, "4.") || strings.HasPrefix(part, "35") {
					t.Fatalf("fallback split inside '4.35': %q", part)
				}
				if len(part) > translationSentenceBytes {
					t.Fatalf("part exceeded translationSentenceBytes: %d", len(part))
				}
			}
		})
	}
}

func TestProtectedTranslationTextsUsesLLMBoundarySplitForNonChineseLanguages(t *testing.T) {
	previous := config.Conf
	t.Cleanup(func() { config.Conf = previous })
	config.Conf.App.TranslateParallelNum = 1

	first := strings.Repeat("this optical sensor measures infrared light ", 18) + "around the detector chamber today"
	second := "meanwhile our embedded algorithm filters background noise " + strings.Repeat("to deliver stable concentration output ", 18)
	fullText := first + " " + strings.TrimSpace(second)

	compact := []rune(compactSubtitleText(fullText))
	spans := make([]subtitleTimingSpan, len(compact))
	for i := range compact {
		spans[i] = subtitleTimingSpan{from: i, to: i + 1, start: int64(i * 40), end: int64((i + 1) * 40)}
	}

	boundaryCalls := 0
	var translatedSources []string
	var sawTimedDuration bool
	translator := &Translator{chatCompleter: budgetedTranslationTestCompleter{complete: func(ctx context.Context, prompt string, maxTokens int) (string, error) {
		if strings.HasPrefix(prompt, translationTerminologyPrompt) {
			return `{"terms":[]}`, nil
		}
		if strings.HasPrefix(prompt, translationSemanticReviewPrompt) {
			return `{"corrections":[]}`, nil
		}
		if strings.Contains(prompt, `"searchable_text"`) {
			boundaryCalls++
			return `{"before":"around the detector chamber today","after":"meanwhile our embedded algorithm"}`, nil
		}
		input, err := decodePairedTestInput(prompt)
		if err != nil {
			return "", err
		}
		for _, s := range input.Sentences {
			translatedSources = append(translatedSources, s.Text)
			if s.SourceSpeechDurationMS > 0 {
				sawTimedDuration = true
			}
		}
		return echoPairedTestResponse(input)
	}}}

	_, err := translator.translatePairedSentencesWithTimings(context.Background(), []string{fullText}, spans, false, types.LanguageNameEnglish, types.LanguageNameSimplifiedChinese, 60, 12, nil)
	if err != nil {
		t.Fatalf("translatePairedSentencesWithTimings failed: %v", err)
	}
	if boundaryCalls != 1 {
		t.Fatalf("expected 1 LLM boundary call, got %d", boundaryCalls)
	}
	if len(translatedSources) != 2 || !strings.HasSuffix(translatedSources[0], "today") || !strings.HasPrefix(translatedSources[1], "meanwhile") {
		t.Fatalf("expected 2 clean semantic sources, got %+v", translatedSources)
	}
	if !sawTimedDuration {
		t.Fatal("expected non-zero source_speech_duration_ms after LLM boundary split")
	}
}
