package service

import (
	"context"
	"encoding/json"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBatch2TerminologyAcceptsAliasesRuneLimitsOptionalNoteAndNoNullCache(t *testing.T) {
	log.InitLogger()
	previous := config.Conf
	t.Cleanup(func() { config.Conf = previous })
	config.Conf.App.TranslateParallelNum = 1

	texts := []string{
		"Use implementation intentions to overcome procrastination, avoid scrolling Tik Tok, and raise your GPA.",
	}
	viNote95Runes := strings.Repeat("ệ", 95) // 95 runes (~285 UTF-8 bytes > 180 bytes)

	// 1. Accepts aliases (source/target/meaning), >180-byte valid Vietnamese note (<=180 runes),
	//    optional empty note, and rejects Chinese-collapsed term tgt for vi.
	var sawPrompt string
	translator := &Translator{
		terminologyEnabled: true,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(_ context.Context, prompt string, _ int) (string, error) {
				sawPrompt = prompt
				return `{
					"terms": [
						{"source": "implementation intentions", "target": "ý định thực hiện", "meaning": "` + viNote95Runes + `"},
						{"src": "procrastination", "tgt": "sự trì hoãn", "note": ""},
						{"src": "GPA", "tgt": "平均绩点", "note": "grade point average"}
					]
				}`, nil
			},
		},
	}

	terms, err := translator.extractTranslationTerminology(context.Background(), texts, "en", "vi")
	if err != nil {
		t.Fatalf("extractTranslationTerminology returned error: %v", err)
	}
	if !strings.HasPrefix(sawPrompt, translationTerminologyPrompt) {
		t.Fatalf("terminology prompt lost expected prefix for telemetry/tests")
	}
	if !strings.Contains(sawPrompt, "Vietnamese (Tiếng Việt)") {
		t.Fatalf("terminology prompt should explicitly anchor target language Vietnamese (Tiếng Việt)")
	}
	if len(terms) != 2 {
		t.Fatalf("expected 2 valid terms (alias + 95-rune vi note, empty-note term; Chinese GPA rejected), got %d: %+v", len(terms), terms)
	}
	if terms[0].Source != "implementation intentions" || terms[0].Target != "ý định thực hiện" || terms[0].Note != viNote95Runes {
		t.Fatalf("unexpected first term parsed from aliases/runes: %+v", terms[0])
	}
	if terms[1].Source != "procrastination" || terms[1].Target != "sự trì hoãn" {
		t.Fatalf("unexpected optional-note term: %+v", terms[1])
	}

	// 2. When all returned candidates fail validation on attempt 1, retry once with schema feedback.
	retryCalls := 0
	retryTranslator := &Translator{
		terminologyEnabled: true,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(_ context.Context, _ string, _ int) (string, error) {
				retryCalls++
				if retryCalls == 1 {
					return `{"terms":[{"src":"nonexistent term","tgt":"thuật ngữ","note":"bad"}]}`, nil
				}
				return `{"terms":[{"src":"GPA","tgt":"điểm trung bình","note":"grades"}]}`, nil
			},
		},
	}
	retriedTerms, err := retryTranslator.extractTranslationTerminology(context.Background(), texts, "en", "vi")
	if err != nil || retryCalls != 2 || len(retriedTerms) != 1 || retriedTerms[0].Target != "điểm trung bình" {
		t.Fatalf("expected single schema retry when all candidates dropped: calls=%d terms=%+v err=%v", retryCalls, retriedTerms, err)
	}

	// 3. Empty terms must never serialize as JSON "null" on disk.
	dir := t.TempDir()
	emptyTranslator := &Translator{
		terminologyEnabled: true,
		checkpointDir:      dir,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(_ context.Context, _ string, _ int) (string, error) {
				return `{"terms":[]}`, nil
			},
		},
	}
	emptyTerms, err := emptyTranslator.translationTerminology(context.Background(), texts, "en", "vi")
	if err != nil || len(emptyTerms) != 0 {
		t.Fatalf("expected empty terms without error, got %+v err=%v", emptyTerms, err)
	}
	files, err := filepath.Glob(filepath.Join(dir, "translation-terminology", "*.json"))
	if err != nil || len(files) != 1 {
		t.Fatalf("expected 1 terminology cache file, got %v err=%v", files, err)
	}
	rawBytes, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatal(err)
	}
	raw := strings.TrimSpace(string(rawBytes))
	if raw == "null" {
		t.Fatalf("terminology cache must not be written as JSON null, got %q", raw)
	}
	if !strings.Contains(raw, "[]") {
		t.Fatalf("terminology cache should encode empty array [], got %q", raw)
	}
}

func TestBatch2SemanticReviewRiskChecksPerSegmentLengthNotFullSentence(t *testing.T) {
	translator := &Translator{}

	validMultiSegs := []struct {
		lang   types.StandardLanguageCode
		src    []string
		tgt    []string
	}{
		{
			lang: "vi",
			src:  []string{"Your idol, your favorite teacher, ", "or that one person you want to flex on."},
			tgt:  []string{"Thần tượng, giáo viên yêu thích của bạn, ", "hay người bạn muốn khoe khoang cùng."},
		},
		{
			lang: "fr",
			src:  []string{"Imagine your crush watching you ", "scroll TikTok for 40 minutes instead."},
			tgt:  []string{"Imagine ton crush te voir scroller sur TikTok ", "pendant 40 minutes au lieu d'étudier."},
		},
		{
			lang: "de",
			src:  []string{"Because updating the shared calendar ", "does not have a fixed deadline today."},
			tgt:  []string{"Weil die Aktualisierung des Kalenders ", "heute keine feste Frist hat."},
		},
		{
			lang: "es",
			src:  []string{"This same system is helping students ", "get insane results while studying less."},
			tgt:  []string{"Este mismo sistema ayuda a estudiantes ", "a lograr resultados increíbles estudiando menos."},
		},
	}

	for _, tc := range validMultiSegs {
		sentence := pairedSentence{
			ID:         "1",
			FullSource: strings.Join(tc.src, ""),
			FullTarget: strings.Join(tc.tgt, ""),
			Source:     tc.src,
			Target:     tc.tgt,
		}
		if subtitleTargetLength(sentence.FullTarget) <= 65 {
			t.Fatalf("test fixture %s FullTarget should exceed 65 chars to test regression, got %d", tc.lang, subtitleTargetLength(sentence.FullTarget))
		}
		if semanticReviewRisk(translator, sentence, "en", tc.lang, 60, nil) {
			t.Fatalf("valid multi-segment %s sentence (each segment <= 60, FullTarget=%d) should NOT trigger semanticReviewRisk", tc.lang, subtitleTargetLength(sentence.FullTarget))
		}
	}

	// One segment exceeding accepted limit (68 > 65) MUST trigger semanticReviewRisk.
	overlongSeg := pairedSentence{
		ID:         "2",
		FullSource: "First short phrase. Second longer phrase.",
		FullTarget: "Première phrase courte. " + strings.Repeat("a", 68) + ".",
		Source:     []string{"First short phrase. ", "Second longer phrase."},
		Target:     []string{"Première phrase courte. ", strings.Repeat("a", 68) + "."},
	}
	if !semanticReviewRisk(translator, overlongSeg, "en", "fr", 60, nil) {
		t.Fatal("sentence with a 69-char target segment must trigger semanticReviewRisk")
	}

	// Single-segment sentence exceeding accepted limit (70 > 65) MUST trigger semanticReviewRisk.
	singleOverlong := pairedSentence{
		ID:         "3",
		FullSource: "Short English source sentence.",
		FullTarget: "Voici une phrase française beaucoup trop longue pour tenir sur une ligne.",
		Source:     []string{"Short English source sentence."},
		Target:     []string{"Voici une phrase française beaucoup trop longue pour tenir sur une ligne."},
	}
	if !semanticReviewRisk(translator, singleOverlong, "en", "fr", 60, nil) {
		t.Fatal("single-segment 73-char sentence must trigger semanticReviewRisk")
	}
}

func TestBatch2CompleteTargetRestoresWordSpacesBetweenSegments(t *testing.T) {
	translator := &Translator{}

	cases := []struct {
		name       string
		lang       types.StandardLanguageCode
		source     string
		segs       []pairedTranslationSegment
		wantTarget string
	}{
		{
			name:   "korean_restores_space_after_comma",
			lang:   "ko",
			source: "Although you know, instead you watch.",
			segs: []pairedTranslationSegment{
				{Source: "Although you know, ", Target: "알면서도,"},
				{Source: "instead you watch.", Target: "대신 보고 있죠."},
			},
			wantTarget: "알면서도, 대신 보고 있죠.",
		},
		{
			name:   "spanish_restores_space_after_comma",
			lang:   "es",
			source: "Your brain loves to lie to you, but your voice is harder to ignore.",
			segs: []pairedTranslationSegment{
				{Source: "Your brain loves to lie to you, ", Target: "Tu cerebro adora mentirte,"},
				{Source: "but your voice is harder to ignore.", Target: "pero tu voz es más difícil de ignorar."},
			},
			wantTarget: "Tu cerebro adora mentirte, pero tu voz es más difícil de ignorar.",
		},
		{
			name:   "french_restores_space_after_colon",
			lang:   "fr",
			source: "Spoiler: you would be the joke.",
			segs: []pairedTranslationSegment{
				{Source: "Spoiler: ", Target: "Spoiler:"},
				{Source: "you would be the joke.", Target: "tu serais la risée."},
			},
			wantTarget: "Spoiler: tu serais la risée.",
		},
		{
			name:   "english_restores_space_after_sentence_period",
			lang:   "en",
			source: "Done. Next.",
			segs: []pairedTranslationSegment{
				{Source: "Done. ", Target: "Done."},
				{Source: "Next.", Target: "Next."},
			},
			wantTarget: "Done. Next.",
		},
		{
			name:   "english_preserves_mid_word_split",
			lang:   "en",
			source: "Cafeteria.",
			segs: []pairedTranslationSegment{
				{Source: "Cafe", Target: "cafe"},
				{Source: "teria.", Target: "teria."},
			},
			wantTarget: "cafeteria.",
		},
		{
			name:   "english_preserves_time_colon_digits",
			lang:   "en",
			source: "12:30",
			segs: []pairedTranslationSegment{
				{Source: "12:", Target: "12:"},
				{Source: "30", Target: "30"},
			},
			wantTarget: "12:30",
		},
		{
			name:   "french_preserves_elision_apostrophe",
			lang:   "fr",
			source: "We watch episode one now.",
			segs: []pairedTranslationSegment{
				{Source: "We watch ", Target: "C'est l'"},
				{Source: "episode one now.", Target: "épisode."},
			},
			wantTarget: "C'est l'épisode.",
		},
		{
			name:   "chinese_does_not_insert_space",
			lang:   "zh_cn",
			source: "Today's weather is really nice.",
			segs: []pairedTranslationSegment{
				{Source: "Today's weather ", Target: "今天天气"},
				{Source: "is really nice.", Target: "真不错。"},
			},
			wantTarget: "今天天气真不错。",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			input := pairedTranslationInput{
				SourceLanguage:    types.GetStandardLanguageName("en"),
				TargetLanguage:    types.GetStandardLanguageName(tc.lang),
				MaxSourceChars:    60,
				MaxTargetChars:    60,
				MaxFullwidthChars: 60,
				Sentences:         []pairedTranslationSource{{ID: "1", Text: tc.source}},
			}
			payload, _ := json.Marshal(pairedTranslationOutput{
				Sentences: []pairedTranslationOutputSentence{{ID: "1", Segments: tc.segs}},
			})
			parsed, err := translator.parsePairedTranslation(string(payload), input, "en", tc.lang)
			if err != nil {
				t.Fatalf("parsePairedTranslation failed: %v", err)
			}
			if parsed[0].FullTarget != tc.wantTarget {
				t.Fatalf("FullTarget = %q, want %q", parsed[0].FullTarget, tc.wantTarget)
			}
		})
	}

	// repairPairedBoundaries must preserve trailing space on merged non-final segments.
	t.Run("repair_boundaries_preserves_trailing_space", func(t *testing.T) {
		fullSrc := "Here is a trick for your lazy brain that keeps making excuses."
		fullTgt := "Voici une astuce pour ton cerveau paresseux qui trouve des excuses."
		item := pairedTranslationOutputSentence{
			ID:         "1",
			FullTarget: fullTgt,
			Segments: []pairedTranslationSegment{
				{Source: "Here is a trick for your ", Target: "Voici une astuce pour ton "},
				{Source: "lazy brain ", Target: "cerveau paresseux "},
				{Source: "that keeps making excuses.", Target: "qui trouve des excuses."},
			},
		}
		repaired, changed := repairPairedBoundaries(item, fullSrc, 60)
		if !changed || len(repaired.Segments) != 2 {
			t.Fatalf("expected repairPairedBoundaries to merge first two segments, changed=%v segs=%+v", changed, repaired.Segments)
		}
		var joinedSrc, joinedTgt strings.Builder
		for _, seg := range repaired.Segments {
			joinedSrc.WriteString(seg.Source)
			joinedTgt.WriteString(seg.Target)
		}
		if joinedSrc.String() != fullSrc {
			t.Fatalf("merged non-final source lost trailing space: %q != %q", joinedSrc.String(), fullSrc)
		}
		if joinedTgt.String() != fullTgt {
			t.Fatalf("merged non-final target lost trailing space: %q != %q", joinedTgt.String(), fullTgt)
		}
	})

	if !strings.Contains(pairedTranslationPrompt, "if EITHER the source OR the target exceeds {{MAX_TARGET_CHARS}}") {
		t.Fatalf("pairedTranslationPrompt should instruct first-pass split when EITHER source or target exceeds limit")
	}
}

func TestBatch2TranslationGuideExtractedCachedSanitizedAndInjected(t *testing.T) {
	log.InitLogger()
	previous := config.Conf
	t.Cleanup(func() { config.Conf = previous })
	config.Conf.App.TranslateParallelNum = 1
	config.Conf.App.MaxSentenceLength = 60

	texts := []string{
		"Six.",
		"Five.",
		"Let's stop scrolling and study now.",
	}

	dir := t.TempDir()
	extractions := 0
	var sawPairedPrompts []string
	var sawReviewPrompt string
	translator := &Translator{
		terminologyEnabled: true,
		checkpointDir:      dir,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(_ context.Context, prompt string, _ int) (string, error) {
				if strings.HasPrefix(prompt, translationTerminologyPrompt) {
					extractions++
					return `{
						"terms":[{"src":"scrolling","tgt":"glisser","note":"social media feed"}],
						"guide":{
							"tone":"direct casual coaching",
							"register":"informal tu (never switch to vous); 请勿混用",
							"context":"numbered countdown list (Six, Five, ...) before each tip"
						}
					}`, nil
				}
				if strings.HasPrefix(prompt, translationSemanticReviewPrompt) {
					sawReviewPrompt = prompt
					return `{"corrections":[]}`, nil
				}
				sawPairedPrompts = append(sawPairedPrompts, prompt)
				input, err := decodePairedTestInput(prompt)
				if err != nil {
					return "", err
				}
				var out pairedTranslationOutput
				for _, s := range input.Sentences {
					tgt := "Tu arrêtes de scroller pour étudier."
					if s.Text == "Six." {
						tgt = "Six."
					} else if s.Text == "Five." {
						tgt = "Cinq."
					} else if s.Text == texts[2] {
						tgt = "Arrête de glisser et étudie maintenant sans excuse."
					}
					out.Sentences = append(out.Sentences, pairedTranslationOutputSentence{
						ID:       s.ID,
						Segments: []pairedTranslationSegment{{Source: s.Text, Target: tgt}},
					})
				}
				data, _ := json.Marshal(out)
				return string(data), nil
			},
		},
	}

	// 1. Backward compatibility when LLM omits guide completely.
	legacyTranslator := &Translator{
		terminologyEnabled: true,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(_ context.Context, _ string, _ int) (string, error) {
				return `{"terms":[{"src":"scrolling","tgt":"glisser","note":"feed"}]}`, nil
			},
		},
	}
	legacyBrief, err := legacyTranslator.translationBrief(context.Background(), texts, "en", "fr")
	if err != nil || len(legacyBrief.Terms) != 1 || legacyBrief.Guide != nil {
		t.Fatalf("expected backward-compatible brief without guide, got %+v err=%v", legacyBrief, err)
	}

	// 2. Extraction, Han sanitization on guide register, caching, paired prompt injection, and semantic review injection.
	brief, err := translator.translationBrief(context.Background(), texts, "en", "fr")
	if err != nil {
		t.Fatalf("translationBrief failed: %v", err)
	}
	if brief.Guide == nil || brief.Guide.Tone != "direct casual coaching" {
		t.Fatalf("expected guide tone extracted, got %+v", brief.Guide)
	}
	// Han-contaminated Register field should be cleared for French so Chinese cannot leak into prompts.
	if brief.Guide.Register != "" {
		t.Fatalf("expected Han-contaminated register field stripped for non-Han target fr, got %q", brief.Guide.Register)
	}
	if !strings.Contains(brief.Guide.Context, "numbered countdown") {
		t.Fatalf("expected guide context preserved, got %q", brief.Guide.Context)
	}

	// Re-loading from cache must hit disk (extractions stays 1).
	cachedBrief, err := translator.translationBrief(context.Background(), texts, "en", "fr")
	if err != nil || extractions != 1 || cachedBrief.Guide == nil || cachedBrief.Guide.Context != brief.Guide.Context {
		t.Fatalf("expected cached brief reuse without second call: extractions=%d cached=%+v err=%v", extractions, cachedBrief, err)
	}

	// Full paired pipeline run with clean guide: rewrites cache with clean register to verify full end-to-end injection.
	dir2 := t.TempDir()
	translator2 := &Translator{
		terminologyEnabled: true,
		checkpointDir:      dir2,
		chatCompleter: budgetedTranslationTestCompleter{
			complete: func(ctx context.Context, prompt string, maxTok int) (string, error) {
				if strings.HasPrefix(prompt, translationTerminologyPrompt) {
					return `{
						"terms":[{"src":"scrolling","tgt":"glisser","note":"social media feed"}],
						"guide":{
							"tone":"direct casual coaching",
							"register":"informal tu (never switch to vous)",
							"context":"numbered countdown list (Six, Five, ...) before each tip"
						}
					}`, nil
				}
				return translator.chatCompleter.(budgetedTranslationTestCompleter).complete(ctx, prompt, maxTok)
			},
		},
	}
	sawPairedPrompts = nil
	sawReviewPrompt = ""
	res, err := translator2.translatePairedSentences(context.Background(), texts, "en", "fr", 60, 3, nil)
	if err != nil || len(res) != 3 {
		t.Fatalf("translatePairedSentences failed: len=%d err=%v", len(res), err)
	}
	if len(sawPairedPrompts) == 0 {
		t.Fatal("expected paired translation prompt call")
	}
	for _, p := range sawPairedPrompts {
		if !strings.Contains(p, "Follow translation_guide consistently") {
			t.Fatalf("pairedPrompt missing guide instruction")
		}
		in, err := decodePairedTestInput(p)
		if err != nil || in.Guide == nil || in.Guide.Register != "informal tu (never switch to vous)" {
			t.Fatalf("pairedTranslationInput missing translation_guide: %+v err=%v", in.Guide, err)
		}
	}

	// Checkpoint fingerprint must distinguish different guides.
	cp1, err := translator2.openTranslationCheckpointWithGuide(texts, "en", "fr", &translationGuide{Register: "tu"})
	if err != nil {
		t.Fatal(err)
	}
	if err := cp1.save(pairedSentence{ID: "1", FullSource: texts[0], FullTarget: "Six.", Source: []string{texts[0]}, Target: []string{"Six."}}); err != nil {
		t.Fatal(err)
	}
	cp2, err := translator2.openTranslationCheckpointWithGuide(texts, "en", "fr", &translationGuide{Register: "vous"})
	if err != nil {
		t.Fatal(err)
	}
	if len(cp2.sentences) != 0 {
		t.Fatalf("expected different translation_guide to use a distinct checkpoint dir")
	}

	// Verify semanticReviewBatchesWithGuide and reviewPairedSemanticRisksWithGuide propagate Guide.
	reviewBatches := semanticReviewBatchesWithGuide(res, "en", "fr", 60, brief.Guide, brief.Terms...)
	if len(reviewBatches) != 1 || reviewBatches[0].Guide == nil || reviewBatches[0].Guide.Context != brief.Guide.Context {
		t.Fatalf("expected semanticReviewBatchesWithGuide to preserve guide: %+v", reviewBatches)
	}
	sawReviewPrompt = ""
	if _, err := translator2.reviewPairedSemanticRisksWithGuide(context.Background(), []pairedSentence{{
		ID: "3", FullSource: texts[2], FullTarget: "Arrête de glisser et étudie maintenant sans excuse.",
		Source: []string{texts[2]}, Target: []string{"Arrête de glisser et étudie maintenant sans excuse."},
		LayoutFallback: true,
	}}, "en", "fr", 60, nil, &translationGuide{Tone: "direct casual coaching", Register: "informal tu (never switch to vous)", Context: "numbered countdown"}, brief.Terms...); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(sawReviewPrompt, "Use translation_guide to verify whole-video context") || !strings.Contains(sawReviewPrompt, "informal tu (never switch to vous)") {
		t.Fatalf("semantic review prompt missing guide instruction or JSON payload: %q", sawReviewPrompt)
	}
}
