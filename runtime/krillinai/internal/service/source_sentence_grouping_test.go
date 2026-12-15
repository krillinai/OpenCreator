package service

import (
	"context"
	"encoding/json"
	"fmt"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"krillin-ai/pkg/util"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode"
	"unicode/utf8"
)

type groupingRequestRecord struct {
	Text   string            `json:"text"`
	Pauses []sourcePauseHint `json:"pauses,omitempty"`
}

func decodeGroupingRequest(t *testing.T, prompt string) groupingRequestRecord {
	t.Helper()
	if !strings.HasPrefix(prompt, sourceSentencePrompt) {
		t.Fatalf("unexpected non-grouping prompt: %q", prompt[:min(120, len(prompt))])
	}
	raw := util.ExtractJSONObject(prompt[len(sourceSentencePrompt):], "text")
	var req groupingRequestRecord
	if err := json.Unmarshal([]byte(raw), &req); err != nil {
		t.Fatalf("failed to decode grouping payload %q: %v", raw, err)
	}
	return req
}

func TestSourceSentenceGroupingTriggerThresholds(t *testing.T) {
	log.InitLogger()
	cases := []struct {
		name       string
		lang       types.StandardLanguageCode
		text       string
		wantCalled bool
	}{
		{
			name:       "zh_short_27_runes_skips",
			lang:       types.LanguageNameSimplifiedChinese,
			text:       "哈喽大家好 今天给大家带来北历严选之热室电四通道探测器", // 27 non-space runes
			wantCalled: false,
		},
		{
			name:       "zh_trailing_period_only_36_runes_triggers",
			lang:       types.LanguageNameSimplifiedChinese,
			text:       "那这一个绿光片的它的功能就是实现对不同气体不同波长的过滤，让特定波长通过。", // >28 non-space runes, only trailing period
			wantCalled: true,
		},
		{
			name:       "ja_unpunctuated_triggers",
			lang:       types.LanguageNameJapanese,
			text:       "みなさんこんにちは 今日は新しい温度センサーの内部構造を順番に説明します", // >28 non-space runes
			wantCalled: true,
		},
		{
			name:       "th_unpunctuated_triggers",
			lang:       types.LanguageNameThai,
			text:       "สวัสดีครับ ทุกคน วันนี้ เราจะ มาดู โครงสร้าง ของ เซนเซอร์ วัดแก๊ส ตัวใหม่กัน", // >28 non-space runes
			wantCalled: true,
		},
		{
			name:       "en_punctuated_short_sentences_skip",
			lang:       types.LanguageNameEnglish,
			text:       "We can inspect the sensor cap first. Then we examine the optical filter. Next we test the signal amplifier board.",
			wantCalled: false,
		},
		{
			name:       "de_long_compound_under_22_words_triggers",
			lang:       types.LanguageNameGerman,
			// 14 words, >= 160 runes, only trailing period -> must still trigger!
			text:       "Temperaturkompensationsschaltungen und Mehrkanalinfrarotgasdetektorgehäusekonstruktionen verbessern Präzisionsmessinstrumentenentwicklungsprozesse erheblich unter Extrembedingungen.",
			wantCalled: true,
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			called := 0
			translator := &Translator{chatCompleter: translationCompleterFunc(func(prompt string) (string, error) {
				if strings.HasPrefix(prompt, sourceSentencePrompt) {
					called++
					return `{"boundaries":[]}`, nil
				}
				return `{}`, fmt.Errorf("unexpected prompt: %s", prompt)
			})}
			comparison := translator.groupSourceSentences(context.Background(), tc.text, nil, true, tc.lang, nil)
			if (called > 0) != tc.wantCalled {
				t.Fatalf("called=%d wantCalled=%v (len=%d, compactRunes=%d, skippedReason=%q)",
					called, tc.wantCalled, utf8.RuneCountInString(tc.text), utf8.RuneCountInString(compactSubtitleText(tc.text)), comparison.SkippedReason)
			}
			if !tc.wantCalled && comparison.SkippedReason == "" {
				t.Fatalf("expected non-empty SkippedReason when grouping skipped")
			}
		})
	}
}

func TestSourceSentenceGroupingExtractReliablePauses(t *testing.T) {
	// Include:
	// - "哈喽大家好 今天带来" gap 220ms (< 250ms, filtered)
	// - "四通道探测器 大家可以看到" gap 1320ms (>= 250ms, KEPT)
	// - "我们碳氢类的是3.3 相关波长" where Words has "3" (35.56->35.78) and "3" (36.30->36.70) -> 520ms FAKE decimal pause, MUST be filtered!
	// - "进行塑膜转化 再进行后端" gap 480ms (>= 250ms, KEPT)
	text := "哈喽大家好 今天带来四通道探测器 大家可以看到我们的二氧化碳是4.3 我们碳氢类的是3.3 相关波长进行塑膜转化 再进行后端嵌入式软件的开发"
	words := []types.Word{
		{Num: 0, Text: "哈喽大家好", Start: 0.0, End: 0.90},
		{Num: 1, Text: "今天带来", Start: 1.12, End: 1.80}, // 220ms pause before -> filtered (<250)
		{Num: 2, Text: "四通道探测器", Start: 1.80, End: 2.80},
		{Num: 3, Text: "大家可以看到我们的二氧化碳是", Start: 4.12, End: 6.20}, // 1320ms pause before -> KEPT
		{Num: 4, Text: "4", Start: 6.20, End: 6.40},
		{Num: 5, Text: "3", Start: 6.45, End: 6.65}, // missing '.' absorbed into '4.'
		{Num: 6, Text: "我们碳氢类的是", Start: 6.70, End: 7.40},
		{Num: 7, Text: "3", Start: 7.40, End: 7.62},
		{Num: 8, Text: "3", Start: 8.14, End: 8.54}, // 520ms inside '3.3' -> MUST BE FILTERED!
		{Num: 9, Text: "相关波长进行塑膜转化", Start: 8.54, End: 9.70},
		{Num: 10, Text: "再进行后端嵌入式软件的开发", Start: 10.18, End: 11.60}, // 480ms pause before -> KEPT
	}

	transcription := &types.TranscriptionData{Text: text, Words: words}
	vttWords := alignedVttWordsFromTranscription(transcription, 0, 45)
	spans, err := whisperSentenceTimingSpans(vttWords, text)
	if err != nil {
		t.Fatalf("whisperSentenceTimingSpans failed: %v", err)
	}
	unreliable := unreliableTranscriptionPauseOffsets(transcription)

	pauses := extractReliableSourcePauses(text, spans, 0, false, types.LanguageNameSimplifiedChinese, unreliable)
	if len(pauses) != 2 {
		t.Fatalf("expected exactly 2 reliable pauses (1320ms and 480ms), got %+v", pauses)
	}
	if !strings.HasSuffix(pauses[0].Before, "四通道探测器") || !strings.HasPrefix(pauses[0].After, "大家可以看到") || pauses[0].MS != 1320 {
		t.Fatalf("unexpected first pause: %+v", pauses[0])
	}
	if !strings.HasSuffix(pauses[1].Before, "进行塑膜转化") || !strings.HasPrefix(pauses[1].After, "再进行后端") || pauses[1].MS != 480 {
		t.Fatalf("unexpected second pause: %+v", pauses[1])
	}

	// Imported path where source-transcript.json had already absorbed "3." into VttWord.Text
	// MUST STILL suppress the 520ms decimal-internal gap via original-text lexical boundary check!
	pausesNoUnreliableMap := extractReliableSourcePauses(text, spans, 0, false, types.LanguageNameSimplifiedChinese, nil)
	for _, p := range pausesNoUnreliableMap {
		if strings.HasSuffix(p.Before, "3.") || strings.HasPrefix(p.After, "3") {
			t.Fatalf("expected decimal-internal 520ms pause to be blocked even without raw transcription map, got %+v", pausesNoUnreliableMap)
		}
	}

	// Estimated timing (SRT cue fallback) MUST produce zero pauses
	if estimated := extractReliableSourcePauses(text, spans, 0, true, types.LanguageNameSimplifiedChinese, unreliable); len(estimated) != 0 {
		t.Fatalf("expected 0 pauses for timingEstimated=true, got %+v", estimated)
	}

	// Coarse segment fallback (>12 compact runes in single span for CJK) MUST filter coarse boundary pause
	coarseSpans := []subtitleTimingSpan{
		{from: 0, to: 15, start: 0, end: 2000},
		{from: 15, to: 30, start: 2600, end: 4000},
	}
	if coarsePauses := extractReliableSourcePauses(text[:len("哈喽大家好 今天带来四通道探测器 大家可以看到我们的")], coarseSpans, 0, false, types.LanguageNameSimplifiedChinese, nil); len(coarsePauses) != 0 {
		t.Fatalf("expected coarse segment fallback pauses to be filtered, got %+v", coarsePauses)
	}
}

func TestSourceSentenceGroupingApplyBoundaries(t *testing.T) {
	// Duplicate phrase "大家可以看到" appears twice; only dual anchor (before+after) resolves uniquely.
	// Mix valid boundaries + invalid boundaries (not found, ambiguous, inside 3.3, inside U.S., mid-word, non-monotonic)
	// and preserve meaningful short standalone answer "对。"
	text := "对。在前面大家可以看到我们的探测器 碳氢类的是3.3 接下来我们看看U.S.标准版 在底端大家可以看到我们的电路板"
	compactRunes := utf8.RuneCountInString(compactSubtitleText(text))
	spans := make([]subtitleTimingSpan, compactRunes)
	for i := range spans {
		spans[i] = subtitleTimingSpan{from: i, to: i + 1, start: int64(i * 100), end: int64((i + 1) * 100)}
	}

	candidates := []sourceSentenceBoundary{
		{End: "对。"},                                // valid short standalone opening sentence "对。" without next
		{End: "不存在的片段", Next: "不存在的后文"}, // invalid: not found -> skipped only
		{End: "碳氢类的是3.", Next: "3 接下来"},        // invalid: inside decimal 3.3 -> skipped only
		{End: "我们看看U.", Next: "S.标准版"},         // invalid: inside initialism U.S. -> skipped only
		{End: "S.标准版", Next: "在底端"},             // valid with short next disambiguation
		{End: "我们的探测器"},                         // valid out of order without next
		{End: "的电路板"},                           // EOF boundary -> silently ignored
	}
	got := applySourceSentenceBoundaries(text, spans, 0, types.LanguageNameSimplifiedChinese, candidates)
	if len(got) != 4 {
		t.Fatalf("expected 4 sentences after per-boundary rejection of invalid anchors (keeping short '对。'), got %d: %+v", len(got), got)
	}
	wantTexts := []string{
		"对。",
		"在前面大家可以看到我们的探测器",
		"碳氢类的是3.3 接下来我们看看U.S.标准版",
		"在底端大家可以看到我们的电路板",
	}
	var gotTexts []string
	for i, s := range got {
		gotTexts = append(gotTexts, s.Text)
		if s.EndMS <= s.StartMS {
			t.Fatalf("sentence %d non-positive duration: %+v", i, s)
		}
		if i > 0 && s.StartMS < got[i-1].EndMS {
			t.Fatalf("non-monotonic timing between %d and %d: %+v vs %+v", i-1, i, got[i-1], s)
		}
	}
	if strings.Join(gotTexts, "|") != strings.Join(wantTexts, "|") {
		t.Fatalf("got=%q, want=%q", gotTexts, wantTexts)
	}
	if !subtitleSegmentsPreserveText(text, gotTexts) {
		t.Fatalf("source preservation failed: %q vs %q", gotTexts, text)
	}

	// Unspaced dependent particles ("的", "の", "を") and right-attaching punctuation must be rejected per-boundary,
	// while keeping valid cuts (including normal words starting with "了"/"地"/"过", such as "了解").
	zhText := "在底端可以看到电路板 我们经过研发实现了小信号的高精度的放大 了解更多请留言。"
	zhGot := applySourceSentenceBoundaries(zhText, nil, 0, types.LanguageNameSimplifiedChinese, []sourceSentenceBoundary{
		{End: "在底端可以看到电路板"},                         // valid without next
		{End: "过研发实现了小信号", Next: "的高精度的"},        // BAD: cuts before '的' -> must reject!
		{End: "的高精度的放大", Next: "了解更多"},           // valid: '了解' starts a normal verb phrase!
		{End: "了解更多请留言", Next: "。"},               // BAD: short / right-attaching period -> must reject!
		{End: "了解更多请留言。"},                          // EOF boundary -> silently ignored
	})
	if len(zhGot) != 3 || zhGot[0].Text != "在底端可以看到电路板" || zhGot[1].Text != "我们经过研发实现了小信号的高精度的放大" || zhGot[2].Text != "了解更多请留言。" {
		t.Fatalf("expected 3 clean Chinese sentences with '的' cut rejected and '了解' kept, got %+v", zhGot)
	}

	jaText := "今日は新しい温度センサーの構造を紹介します。次のモデルも確認します。"
	jaGot := applySourceSentenceBoundaries(jaText, nil, 0, types.LanguageNameJapanese, []sourceSentenceBoundary{
		{End: "新しい温度センサー", Next: "の構造"}, // BAD: cuts before 'の'
		{End: "構造を紹介します。", Next: "次のモデル"}, // valid
		{End: "次のモデルも確認します。"},                 // EOF boundary -> silently ignored
	})
	if len(jaGot) != 2 || jaGot[0].Text != "今日は新しい温度センサーの構造を紹介します。" || jaGot[1].Text != "次のモデルも確認します。" {
		t.Fatalf("expected Japanese 'の' cut rejected while valid boundary kept, got %+v", jaGot)
	}

	dupText := "左侧是进气口大家可以看到 右侧是电路板大家可以看到 顶部是传感器外壳"
	dupGot := applySourceSentenceBoundaries(dupText, nil, 0, types.LanguageNameSimplifiedChinese, []sourceSentenceBoundary{
		{End: "家可以看到"},                       // ambiguous (appears twice) without next -> skipped
		{End: "家可以看到", Next: "右侧是电路"},      // uniquely disambiguated by short next
		{End: "顶部是传感器外壳"},                  // EOF boundary -> silently ignored
	})
	if len(dupGot) != 2 || dupGot[0].Text != "左侧是进气口大家可以看到" || dupGot[1].Text != "右侧是电路板大家可以看到 顶部是传感器外壳" {
		t.Fatalf("expected duplicate End disambiguation + EOF ignore to yield 2 sentences, got %+v", dupGot)
	}
}

func TestSourceSentenceGroupingSeamReflowAcrossBudgetWindow(t *testing.T) {
	log.InitLogger()
	// Build >530-rune unpunctuated Chinese text (> hardMaxRunes for CJK budget chunking)
	// where the Layer 1 budget boundary falls inside the sentence before the final complete thought,
	// so carrying the trailing sentence of chunk 1 into chunk 2 heals the seam cleanly.
	partA := strings.Repeat("这是一个独立完整的测试陈述句用来填满第一段预算窗口", 10) // 240 runes
	partB := strings.Repeat("这是紧接着的另一句完整说明确保接近预算上限", 10)       // 200 runes
	seamSentenceLeft := "在经过长期多轮迭代验证和底层工程优化之后"                  // 20 runes (incomplete subordinate clause)
	seamSentenceRight := "我们的系统在极端低照度环境里依然保持极高的信号稳定性"           // 23 runes (main clause of same sentence)
	tailSentence := "这就是我们全新一代传感器的整体架构介绍感谢大家的观看"               // 22 runes

	// Total = 240 + 200 + 20 + 23 + 22 + 30 filler > 530 runes
	extra := "因此团队在硬件设计阶段同时对温度漂移进行了全面建模补偿" // 23 runes
	// Pad to >540 runes without punctuation
	text := partA + extra + partB + seamSentenceLeft + " " + seamSentenceRight + " " + tailSentence

	compactLen := utf8.RuneCountInString(compactSubtitleText(text))
	if compactLen <= 530 {
		t.Fatalf("test fixture too short: %d", compactLen)
	}
	spans := make([]subtitleTimingSpan, compactLen)
	for i := range spans {
		spans[i] = subtitleTimingSpan{from: i, to: i + 1, start: int64(i * 50), end: int64((i + 1) * 50)}
	}

	var groupingCalls int
	completer := &contextMockCompleter{fn: func(ctx context.Context, prompt string) (string, error) {
		if strings.HasPrefix(prompt, sentenceBoundarySplitPrompt) {
			// Layer 1 cuts deliberately at the space between seamSentenceLeft and seamSentenceRight!
			return fmt.Sprintf(`{"before":%q,"after":%q}`, seamSentenceLeft[len(seamSentenceLeft)-18:], seamSentenceRight[:18]), nil
		}
		if strings.HasPrefix(prompt, sourceSentencePrompt) {
			groupingCalls++
			req := decodeGroupingRequest(t, prompt)
			var boundaries []sourceSentenceBoundary
			if strings.Contains(req.Text, extra) {
				// Window 1 includes everything before seamSentenceLeft, plus seamSentenceLeft at the tail!
				boundaries = append(boundaries, sourceSentenceBoundary{
					End:  "全面建模补偿",
					Next: "这是紧接着",
				})
				boundaries = append(boundaries, sourceSentenceBoundary{
					End:  "接近预算上限",
					Next: "在经过长期",
				})
			}
			// Carried window (contains both seamSentenceLeft + seamSentenceRight + tailSentence)
			if strings.Contains(req.Text, seamSentenceLeft) && strings.Contains(req.Text, seamSentenceRight) {
				// Semantic grouping sees the complete sentence (seamSentenceLeft + seamSentenceRight) and ONLY cuts before tailSentence!
				boundaries = append(boundaries, sourceSentenceBoundary{
					End:  "极高的信号稳定性",
					Next: "这就是我们",
				})
			}
			data, _ := json.Marshal(struct {
				Boundaries []sourceSentenceBoundary `json:"boundaries"`
			}{Boundaries: boundaries})
			return string(data), nil
		}
		return `{}`, nil
	}}

	translator := &Translator{chatCompleter: completer}
	comparison := translator.groupSourceSentences(context.Background(), text, spans, false, types.LanguageNameSimplifiedChinese, nil)
	if groupingCalls < 2 {
		t.Fatalf("expected Layer 2 grouping across carried windows, calls=%d", groupingCalls)
	}

	var texts []string
	var foundStitchedSeam bool
	wantStitched := seamSentenceLeft + " " + seamSentenceRight
	for i, s := range comparison.After {
		texts = append(texts, s.Text)
		if strings.Contains(s.Text, wantStitched) || s.Text == wantStitched {
			foundStitchedSeam = true
		}
		if s.EndMS <= s.StartMS {
			t.Fatalf("non-positive duration on stitched sentence %d: %+v", i, s)
		}
		if i > 0 && s.StartMS < comparison.After[i-1].EndMS {
			t.Fatalf("non-monotonic stitched timing between %d and %d", i-1, i)
		}
	}
	if !foundStitchedSeam {
		t.Fatalf("expected seam sentence %q to be repaired into one complete sentence, got %q", wantStitched, texts)
	}
	if !subtitleSegmentsPreserveText(text, texts) {
		t.Fatalf("text preservation broken after seam reflow: %q", texts)
	}
}

func TestSourceSentenceGroupingMultilingualEntrypointsAndNoSpans(t *testing.T) {
	log.InitLogger()
	previous := config.Conf
	t.Cleanup(func() { config.Conf = previous })
	config.Conf.App.TranslateParallelNum = 1
	config.Conf.App.MaxSentenceLength = 60

	// Case A: zh_cn -> ja (previously skipped by zh_cn->en guard) via audio transcription + source-sentences.json output
	t.Run("zh_cn_to_ja_writes_source_sentences", func(t *testing.T) {
		dir := t.TempDir()
		text := "哈喽大家好今天我们测试全新的四通道气体探测器 那这一个滤光片的功能就是过滤不同波长"
		var words []types.Word
		pos := 0.2
		for _, r := range text {
			if unicode.IsSpace(r) {
				pos += 0.3
				continue
			}
			words = append(words, types.Word{Num: len(words), Text: string(r), Start: pos, End: pos + 0.1})
			pos += 0.12
		}
		svc := Service{ChatCompleter: translationCompleterFunc(func(prompt string) (string, error) {
			if strings.HasPrefix(prompt, sourceSentencePrompt) {
				return `{"boundaries":[{"end":"四通道气体探测器","next":"那这一个"}]}`, nil
			}
			if strings.HasPrefix(prompt, translationTerminologyPrompt) {
				return `{"terms":[]}`, nil
			}
			if strings.HasPrefix(prompt, translationSemanticReviewPrompt) {
				return `{"corrections":[]}`, nil
			}
			input, err := decodePairedTestInput(prompt)
			if err != nil {
				return "", err
			}
			if len(input.Sentences) != 2 {
				return "", fmt.Errorf("expected 2 grouped zh sentences for ja target, got %+v", input.Sentences)
			}
			return echoPairedTestResponse(input)
		})}
		items, err := svc.splitTranscriptionAndTranslateRecoverable(
			context.Background(), dir, &types.TranscriptionData{Text: text, Words: words}, 0, 20,
			types.LanguageNameSimplifiedChinese, types.LanguageNameJapanese, false, 0, nil, nil,
		)
		if err != nil || len(items) != 2 {
			t.Fatalf("items=%+v err=%v", items, err)
		}
		rawComparison, err := os.ReadFile(filepath.Join(dir, sourceSentenceComparisonFile))
		if err != nil {
			t.Fatalf("expected source-sentences.json written for zh_cn -> ja: %v", err)
		}
		var comp sourceSentenceComparison
		if err := json.Unmarshal(rawComparison, &comp); err != nil || len(comp.After) != 2 || comp.OriginLanguage != "zh_cn" {
			t.Fatalf("invalid source-sentences.json: %s (%v)", rawComparison, err)
		}
	})

	// Case B: spans == nil text path (splitTextAndTranslateRecoverable + GenerateTimestamps fallback) for en -> zh_cn
	t.Run("no_spans_unpunctuated_english_path_and_timestamp_alignment", func(t *testing.T) {
		dir := t.TempDir()
		text := "good morning everyone today we are testing the 3.5 millimeter optical sensor inside our lab " +
			"once you open the cover you can see the amplifier board mounted right below the main chip"
		grouped := false
		svc := Service{ChatCompleter: translationCompleterFunc(func(prompt string) (string, error) {
			if strings.HasPrefix(prompt, sourceSentencePrompt) {
				grouped = true
				req := decodeGroupingRequest(t, prompt)
				if len(req.Pauses) != 0 {
					t.Fatalf("expected no pauses on spans==nil path, got %+v", req.Pauses)
				}
				return `{"boundaries":[{"end":"inside our lab","next":"once you"}]}`, nil
			}
			if strings.HasPrefix(prompt, translationTerminologyPrompt) {
				return `{"terms":[]}`, nil
			}
			if strings.HasPrefix(prompt, translationSemanticReviewPrompt) {
				return `{"corrections":[]}`, nil
			}
			input, err := decodePairedTestInput(prompt)
			if err != nil {
				return "", err
			}
			if len(input.Sentences) != 2 {
				return "", fmt.Errorf("expected 2 grouped sentences, got %d", len(input.Sentences))
			}
			out := []pairedSentence{
				{
					ID:         input.Sentences[0].ID,
					FullTarget: "大家早上好，今天我们在实验室测试3.5毫米光学传感器。",
					Source: []string{
						"good morning everyone today we are testing ",
						"the 3.5 millimeter optical sensor inside our lab",
					},
					Target: []string{
						"大家早上好，今天我们在实验室测试",
						"3.5毫米光学传感器。",
					},
				},
				{
					ID:         input.Sentences[1].ID,
					FullTarget: "打开盖子后，就能看到安装在主芯片正下方的放大电路板。",
					Source: []string{
						"once you open the cover you can see ",
						"the amplifier board mounted right below the main chip",
					},
					Target: []string{
						"打开盖子后，就能看到",
						"安装在主芯片正下方的放大电路板。",
					},
				},
			}
			b, _ := encodePairedTestResponse(out)
			return string(b), nil
		})}
		items, err := svc.splitTextAndTranslateRecoverable(context.Background(), dir, text, types.LanguageNameEnglish, types.LanguageNameSimplifiedChinese, false, 0, nil, nil)
		if err != nil || !grouped || len(items) != 4 {
			t.Fatalf("grouped=%v items=%+v err=%v", grouped, items, err)
		}
		if _, err := os.Stat(filepath.Join(dir, sourceSentenceComparisonFile)); err != nil {
			t.Fatalf("expected source-sentences.json on no-spans path: %v", err)
		}
		// Verify GenerateTimestamps alignment with synthesized word timings when spans was nil
		var blocks []*util.SrtBlock
		for i, it := range items {
			blocks = append(blocks, &util.SrtBlock{Index: i + 1, OriginLanguageSentence: it.OriginText, TargetLanguageSentence: it.TranslatedText})
		}
		fields := strings.Fields(text)
		words := make([]types.Word, len(fields))
		for i, f := range fields {
			words[i] = types.Word{Num: i, Text: f, Start: float64(i) * 0.3, End: float64(i+1) * 0.3}
		}
		timed, spans, err := pairedAudioTiming(blocks, words, types.LanguageNameEnglish, 0)
		if err != nil || len(timed) != 4 || len(spans) == 0 {
			t.Fatalf("pairedAudioTiming failed on no-spans grouped blocks: timed=%+v err=%v", timed, err)
		}
	})

	// Case C: Imported subtitle mismatch with stale source-transcript.json uses imported cue text, NOT stale transcript
	t.Run("imported_mismatch_uses_imported_cues_and_writes_comparison", func(t *testing.T) {
		dir := t.TempDir()
		staleTranscript := `{"text":"这是旧的转录内容和旧词时间记录不能被用来覆盖当前导入字幕","words":[{"Text":"这是","Start":"00:00:00.000","End":"00:00:01.000"}]}`
		if err := os.WriteFile(filepath.Join(dir, sourceTranscriptFile), []byte(staleTranscript), 0600); err != nil {
			t.Fatal(err)
		}
		importedCues := []*util.SrtBlock{
			{Index: 1, Timestamp: "00:00:00,000 --> 00:00:04,000", OriginLanguageSentence: "วันนี้เราจะมาดูโครงสร้างของเซนเซอร์วัดแก๊สตัวใหม่กัน"},
			{Index: 2, Timestamp: "00:00:04,000 --> 00:00:08,000", OriginLanguageSentence: "เมื่อเปิดฝาครอบออกจะเห็นแผงวงจรหลักอยู่ตรงกลาง"},
		}
		sawThaiPrompt := false
		svc := Service{YouTubeSubtitleSrv: &YouTubeSubtitleService{translator: &Translator{chatCompleter: translationCompleterFunc(func(prompt string) (string, error) {
			if strings.HasPrefix(prompt, sourceSentencePrompt) {
				sawThaiPrompt = true
				req := decodeGroupingRequest(t, prompt)
				if strings.Contains(req.Text, "旧的转录") || len(req.Pauses) != 0 {
					t.Fatalf("mismatched transcript leaked into grouping or emitted estimated pauses: %+v", req)
				}
				return `{"boundaries":[{"end":"วัดแก๊สตัวใหม่กัน","next":"เมื่อเปิด"}]}`, nil
			}
			input, err := decodePairedTestInput(prompt)
			if err != nil {
				return "", err
			}
			return echoPairedTestResponse(input)
		})}}}
		out, err := svc.TranslateSubtitleBlocks(context.Background(), importedCues, &types.SubtitleTaskStepParam{
			TaskBasePath: dir, OriginLanguage: "th", TargetLanguage: "en",
		})
		if err != nil || !sawThaiPrompt || len(out) != 2 {
			t.Fatalf("sawThaiPrompt=%v out=%+v err=%v", sawThaiPrompt, out, err)
		}
		if _, err := os.Stat(filepath.Join(dir, sourceSentenceComparisonFile)); err != nil {
			t.Fatalf("expected source-sentences.json for imported subtitle mismatch case: %v", err)
		}
	})

	// Case D: ja -> en via imported subtitle cues (even without source-transcript.json)
	t.Run("ja_to_en_imported_cues_triggers_grouping", func(t *testing.T) {
		dir := t.TempDir()
		importedCues := []*util.SrtBlock{
			{Index: 1, Timestamp: "00:00:00,000 --> 00:00:04,000", OriginLanguageSentence: "みなさん こんにちは 今日は 新しい 温度センサーの 構造を 紹介します "},
			{Index: 2, Timestamp: "00:00:04,000 --> 00:00:08,000", OriginLanguageSentence: "上の カバーを 外すと 中に 小さな 制御基板が あります"},
		}
		grouped := false
		svc := Service{YouTubeSubtitleSrv: &YouTubeSubtitleService{translator: &Translator{chatCompleter: translationCompleterFunc(func(prompt string) (string, error) {
			if strings.HasPrefix(prompt, sourceSentencePrompt) {
				grouped = true
				return `{"boundaries":[{"end":"構造を 紹介します","next":"上の"}]}`, nil
			}
			input, err := decodePairedTestInput(prompt)
			if err != nil {
				return "", err
			}
			if len(input.Sentences) != 2 {
				return "", fmt.Errorf("expected 2 grouped Japanese sentences, got %+v", input.Sentences)
			}
			return echoPairedTestResponse(input)
		})}}}
		out, err := svc.TranslateSubtitleBlocks(context.Background(), importedCues, &types.SubtitleTaskStepParam{
			TaskBasePath: dir, OriginLanguage: "ja", TargetLanguage: "en",
		})
		if err != nil || !grouped || len(out) != 2 {
			t.Fatalf("grouped=%v out=%+v err=%v", grouped, out, err)
		}
		if _, err := os.Stat(filepath.Join(dir, sourceSentenceComparisonFile)); err != nil {
			t.Fatalf("expected source-sentences.json written for ja -> en: %v", err)
		}
	})
}

type contextMockCompleter struct {
	fn func(context.Context, string) (string, error)
}

func (c *contextMockCompleter) ChatCompletion(prompt string) (string, error) {
	return c.fn(context.Background(), prompt)
}

func (c *contextMockCompleter) ChatCompletionContext(ctx context.Context, prompt string) (string, error) {
	return c.fn(ctx, prompt)
}
