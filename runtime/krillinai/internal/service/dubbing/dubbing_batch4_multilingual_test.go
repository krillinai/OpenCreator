package dubbing

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"krillin-ai/internal/types"
	"math"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func TestBatch4ValidateRewriteCandidateMultilingualUnicodeWords(t *testing.T) {
	// Real Vietnamese candidates that previously triggered false consecutive_duplicate_word:th/ng/nh/ch.
	viValidCases := []struct {
		name string
		src  string
		orig string
		cand string
	}{
		{
			name: "vi_th_thay_and_nhung_nham",
			src:  "If you don't show up, well, you're even dumber than I thought.",
			orig: "Nếu bạn không đến, thì bạn còn ngu hơn tôi tưởng đấy.",
			cand: "Còn nếu bạn không chịu đến, thì thật lòng mà nói, bạn còn ngu ngốc hơn.",
		},
		{
			name: "vi_nham_nhi",
			src:  "There's something powerful about hearing your own BS spoken out loud.",
			orig: "Có một sức mạnh nào đó khi nghe chính những lời nhảm nhí của bạn nói to lên.",
			cand: "Có một sức mạnh khi nghe những lời nhảm nhí của mình.",
		},
		{
			name: "vi_thi_thay",
			src:  "And once you're in, you usually keep going because now it feels stupid to stop.",
			orig: "Và khi đã vào rồi, bạn thường làm tiếp vì giờ dừng lại thấy ngu lắm.",
			cand: "Bạn thường làm tiếp vì giờ dừng lại thì thấy ngu ngốc lắm.",
		},
		{
			name: "vi_chang_chac",
			src:  "Your 'I will study later' is useless.",
			orig: "Câu 'Tôi sẽ học sau' của bạn vô ích thôi.",
			cand: "Cũng vô ích chẳng khác nào đánh rắm giữa cơn bão.",
		},
	}
	for _, tc := range viValidCases {
		t.Run(tc.name, func(t *testing.T) {
			if err := ValidateRewriteCandidate(tc.src, tc.orig, tc.cand, types.LanguageNameVietnamese); err != nil {
				t.Fatalf("unexpected guardrail rejection on valid Vietnamese candidate: %v", err)
			}
		})
	}

	// Valid accented sentences in French, German, Spanish, and Russian must pass cleanly.
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		src  string
		orig string
		cand string
	}{
		{types.LanguageNameFrench, "She was already disappointed.", "Elle était déjà très déçue de cela.", "J'ai été étonné de voir qu'elle était déjà déçue."},
		{types.LanguageNameGerman, "We have to speak about practicing for five minutes.", "Wir müssen über das Üben und über fünf Minuten reden.", "Wir müssen über üben und für fünf Minuten sprechen."},
		{types.LanguageNameSpanish, "It is much easier when it actually works.", "Es mucho más fácil cuando realmente funciona bien.", "Es mucho más fácil cuando sí señaló el problema."},
		{types.LanguageNameRussian, "He walks well and reads fast.", "Он очень хорошо ходит и быстро читает каждый день.", "Он хорошо ходит и быстро читает каждый день."},
	} {
		t.Run("valid_"+string(tc.lang), func(t *testing.T) {
			if err := ValidateRewriteCandidate(tc.src, tc.orig, tc.cand, tc.lang); err != nil {
				t.Fatalf("ValidateRewriteCandidate(%s) unexpected error: %v", tc.lang, err)
			}
		})
	}

	// Genuine consecutive duplicates must be caught across languages.
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		src  string
		orig string
		cand string
		want string
	}{
		{types.LanguageNameVietnamese, "Study right now.", "Bạn học ngay đi.", "bạn bạn học ngay", "consecutive_duplicate_word"},
		{types.LanguageNameFrench, "You must review fast.", "Tu dois vite réviser.", "tu dois très très vite réviser", "consecutive_duplicate_word"},
		{types.LanguageNameGerman, "Don't give up.", "Du darfst nicht aufgeben.", "du musst nicht nicht aufgeben", "consecutive_duplicate_word"},
		{types.LanguageNameSpanish, "You have to study now.", "Tienes que estudiar ahora.", "tienes que estudiar estudiar ahora", "consecutive_duplicate_word"},
		{types.LanguageNameRussian, "You must try very hard.", "Ты должен очень стараться.", "ты должен очень очень стараться", "consecutive_duplicate_word"},
		{types.LanguageNameSimplifiedChinese, "Study seriously.", "你要认真学习。", "你必须认真认真学习", "consecutive_cjk_repetition"},
		{types.LanguageNameJapanese, "Study now.", "お前は勉強しろ。", "お前は勉強勉強しろ", "consecutive_cjk_repetition"},
		{types.LanguageNameKorean, "You have to study.", "너는 공부해야 해.", "공부공부 해야 해", "consecutive_cjk_repetition"},
	} {
		t.Run("dup_"+string(tc.lang), func(t *testing.T) {
			err := ValidateRewriteCandidate(tc.src, tc.orig, tc.cand, tc.lang)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("ValidateRewriteCandidate(%s, %q) = %v, want error containing %q", tc.lang, tc.cand, err, tc.want)
			}
		})
	}

	// Legitimate reduplication already present in origTargetText must remain allowed.
	if err := ValidateRewriteCandidate("Everyone studies hard.", "Người người đều học chăm chỉ.", "Người người đều đang học rất chăm chỉ.", types.LanguageNameVietnamese); err != nil {
		t.Fatalf("valid reduplication in orig vi rejected: %v", err)
	}
	if err := ValidateRewriteCandidate("No way, go study.", "不行不行，快去学。", "不行不行，马上去学。", types.LanguageNameSimplifiedChinese); err != nil {
		t.Fatalf("valid reduplication in orig zh_cn rejected: %v", err)
	}
}

func TestBatch4ValidateRewriteCandidateMultilingualScriptAndNegation(t *testing.T) {
	// Reject Han leakage into non-Han languages.
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		orig string
		cand string
	}{
		{types.LanguageNameVietnamese, "Bạn nên học ngay đi.", "Bạn nên 学习 ngay đi."},
		{types.LanguageNameFrench, "Tu dois réviser.", "Tu dois 学习 maintenant."},
		{types.LanguageNameGerman, "Du musst lernen.", "Du musst 现在 lernen."},
		{types.LanguageNameSpanish, "Tienes que estudiar.", "Tienes que 学习 ahora."},
		{types.LanguageNameKorean, "지금 공부해야 해.", "지금 学习 해야 해."},
		{types.LanguageNameRussian, "Ты должен учиться.", "Ты должен 学习 сейчас."},
		{types.LanguageNameArabic, "يجب أن تدرس الآن.", "يجب أن 学习 الآن."},
		{types.LanguageNameThai, "คุณต้องตั้งใจเรียน", "คุณต้อง 学习"},
		{types.LanguageNameEnglish, "You should study.", "You should 学习."},
	} {
		t.Run("han_leak_"+string(tc.lang), func(t *testing.T) {
			if err := ValidateRewriteCandidate("You should study.", tc.orig, tc.cand, tc.lang); err == nil {
				t.Fatalf("expected Han leakage into %s to be rejected: %q", tc.lang, tc.cand)
			}
		})
	}

	// Reject Simplified-Chinese-only collapse into Japanese.
	if err := ValidateRewriteCandidate("Stop trusting your feelings.", "自分の感情を信じるのはやめろ。", "不要相信你的感觉。", types.LanguageNameJapanese); err == nil {
		t.Fatal("expected Simplified-Chinese-only collapse into Japanese to be rejected")
	}

	// Reject script loss (replacing target script with pure English).
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		orig string
		cand string
	}{
		{types.LanguageNameKorean, "지금 공부해야 해.", "Study right now."},
		{types.LanguageNameRussian, "Ты должен учиться.", "You must study."},
		{types.LanguageNameArabic, "يجب أن تدرس الآن.", "Study right now."},
		{types.LanguageNameThai, "คุณต้องตั้งใจเรียน", "Study right now."},
		{types.LanguageNameJapanese, "自分の感情を信じるのはやめろ。", "Stop trusting feelings."},
	} {
		t.Run("script_loss_"+string(tc.lang), func(t *testing.T) {
			if err := ValidateRewriteCandidate("Study right now.", tc.orig, tc.cand, tc.lang); err == nil {
				t.Fatalf("expected script loss in %s to be rejected", tc.lang)
			}
		})
	}

	// Valid native rewrites must pass across all scripts.
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		src  string
		orig string
		cand string
	}{
		{types.LanguageNameSimplifiedChinese, "Sit down and study.", "你快给我坐下学习。", "坐下学习。"},
		{types.LanguageNameJapanese, "Stop trusting your feelings.", "自分の感情を信じるのはやめろ。", "感情を信じるな。"},
		{types.LanguageNameKorean, "Stop trusting your feelings.", "네 감정을 믿지 마.", "감정은 믿지 마."},
		{types.LanguageNameVietnamese, "Stop being an idiot.", "Vậy nên, đừng có ngu nữa.", "Vậy đừng ngu nữa."},
		{types.LanguageNameFrench, "Stop trusting your feelings.", "Arrête de faire confiance à tes émotions.", "Arrête de suivre tes émotions."},
		{types.LanguageNameGerman, "Make a public bet with a friend.", "Schließ eine öffentliche Wette mit einem Freund ab.", "Wette öffentlich mit einem Freund."},
		{types.LanguageNameSpanish, "You are not taking a break.", "No te estás tomando un descanso.", "No estás descansando."},
		{types.LanguageNameRussian, "You are not relaxing.", "Ты совсем не расслабляешься сейчас.", "Ты не расслабляешься."},
		{types.LanguageNameArabic, "Sit down and study right now.", "اجلس الآن وابدأ في الدراسة فورًا.", "اجلس وادرس الآن."},
		{types.LanguageNameThai, "Sit down and study right now.", "นั่งลงแล้วเริ่มอ่านหนังสือเดี๋ยวนี้เลย", "นั่งลงแล้วอ่านหนังสือเลย"},
	} {
		t.Run("valid_native_"+string(tc.lang), func(t *testing.T) {
			if err := ValidateRewriteCandidate(tc.src, tc.orig, tc.cand, tc.lang); err != nil {
				t.Fatalf("ValidateRewriteCandidate(%s) rejected valid rewrite: %v", tc.lang, err)
			}
		})
	}

	// Negation drops must fail across all supported languages.
	for _, tc := range []struct {
		lang types.StandardLanguageCode
		src  string
		orig string
		cand string
	}{
		{types.LanguageNameVietnamese, "Don't give up.", "Bạn không nên bỏ cuộc.", "Bạn nên bỏ cuộc."},
		{types.LanguageNameFrench, "Don't trust your feelings.", "Ne te fie pas à tes émotions.", "Fie-toi à tes émotions."},
		{types.LanguageNameGerman, "You're not relaxing.", "Du entspannst dich nicht.", "Du entspannst dich."},
		{types.LanguageNameSpanish, "You're not taking a break.", "No te estás tomando un descanso.", "Te estás tomando un descanso."},
		{types.LanguageNameJapanese, "You're not taking a break.", "お前は休憩していない。", "お前は休憩している。"},
		{types.LanguageNameKorean, "Don't trust your feelings.", "네 감정을 믿지 마.", "네 감정을 믿어."},
		{types.LanguageNameRussian, "You're not relaxing now.", "Ты не отдыхаешь сейчас.", "Ты отдыхаешь сейчас."},
	} {
		t.Run("neg_drop_"+string(tc.lang), func(t *testing.T) {
			err := ValidateRewriteCandidate(tc.src, tc.orig, tc.cand, tc.lang)
			if err == nil || !strings.Contains(err.Error(), "negation_polarity_changed") {
				t.Fatalf("ValidateRewriteCandidate(%s) = %v, want negation_polarity_changed", tc.lang, err)
			}
		})
	}

	// Affirmative Japanese colloquial particle 〜だな must NOT trigger false negation mismatch.
	if err := ValidateRewriteCandidate("You're an idiot.", "お前はバカだな。", "お前は本当にバカだ。", types.LanguageNameJapanese); err != nil {
		t.Fatalf("Japanese affirmative 〜だな false-flagged as negation: %v", err)
	}
}

func TestBatch4EstimateSpokenUnitsMultilingual(t *testing.T) {
	viText := "Cầm lấy một viên và lắc như thể tương lai bạn phụ thuộc vào nó vì nó cũng đúng là như vậy."
	if got := estimateSpokenUnits(viText, types.LanguageNameVietnamese); got < 20 || got > 24 {
		t.Fatalf("estimateSpokenUnits(vi) = %d, want [20, 24]", got)
	}
	if got := estimateSpokenUnits("지금 공부해야 하는 거 알잖아", types.LanguageNameKorean); got != 12 {
		t.Fatalf("estimateSpokenUnits(ko) = %d, want 12 Hangul syllables (ignoring spaces)", got)
	}
	if got := estimateSpokenUnits("Étudier l'émission efficacement", types.LanguageNameFrench); got < 7 || got > 12 {
		t.Fatalf("estimateSpokenUnits(fr) = %d, want [7, 12]", got)
	}
	if got := estimateSpokenUnits("Öffentlich üben und lernen", types.LanguageNameGerman); got < 7 || got > 10 {
		t.Fatalf("estimateSpokenUnits(de) = %d, want [7, 10]", got)
	}
	if got := estimateSpokenUnits("Привет мир сегодня", types.LanguageNameRussian); got != 6 {
		t.Fatalf("estimateSpokenUnits(ru) = %d, want 6 Cyrillic syllables", got)
	}
	thaiText := "สวัสดีครับเพื่อน"
	if got := estimateSpokenUnits(thaiText, types.LanguageNameThai); got <= 0 || got >= len([]rune(thaiText)) {
		t.Fatalf("estimateSpokenUnits(th) = %d, want >0 and < rune len %d (base chars only)", got, len([]rune(thaiText)))
	}
	if got := estimateSpokenUnits("For CO2 it's 4.3 and hydrocarbons", types.LanguageNameEnglish); got != 12 {
		t.Fatalf("estimateSpokenUnits(en) = %d, want 12", got)
	}
}

func TestBatch4AllocateSafeBorrowingUsesMeasuredNeighborSlack(t *testing.T) {
	// Exact #54 / #55 ("Boom.") / #56 contiguous timing layout from Batch 3 Vietnamese dubbing.
	plan := []PlanItem{
		{Index: 54, OriginalStart: 192.800, OriginalEnd: 200.879, ActualDuration: 7.503, SpokenText: "line 54"},
		{Index: 55, OriginalStart: 200.879, OriginalEnd: 201.190, ActualDuration: 0.382, SpokenText: "Bùm."},
		{Index: 56, OriginalStart: 201.200, OriginalEnd: 205.670, ActualDuration: 4.272, SpokenText: "line 56"},
	}
	borrowed := AllocateSafeBorrowing(plan, 210.0)
	if got := borrowed[1].LeadBorrow + borrowed[1].TrailBorrow; got < 0.040 {
		t.Fatalf("#55 LeadBorrow+TrailBorrow = %.4fs, want >= 0.040s from neighbor slack", got)
	}
	fitted, report, err := FitSegments(borrowed)
	if err != nil {
		t.Fatalf("FitSegments(borrowed) error = %v", err)
	}
	if fitted[1].IssueState != IssueStateOK || fitted[1].SpeedFactor > 1.10 || report.OverrunCount != 0 {
		t.Fatalf("#55 fitted = %+v, report = %+v; want IssueStateOK, speed <= 1.10, OverrunCount == 0", fitted[1], report)
	}
	for i := 1; i < len(fitted); i++ {
		if fitted[i].NewStart+timelineComparisonEpsilon < fitted[i-1].NewEnd {
			t.Fatalf("overlap at %d: prev End=%.3f > curr Start=%.3f", i, fitted[i-1].NewEnd, fitted[i].NewStart)
		}
	}
	if fitted[2].NewEnd > fitted[2].OriginalEnd+timelineComparisonEpsilon {
		t.Fatalf("#56 NewEnd=%.3f exceeds OriginalEnd=%.3f", fitted[2].NewEnd, fitted[2].OriginalEnd)
	}

	// Protected seams must NEVER be violated even if neighbors have abundant slack.
	protPlan := []PlanItem{
		{Index: 54, OriginalStart: 192.800, OriginalEnd: 200.879, ActualDuration: 7.503, ProtectedAfter: true},
		{Index: 55, OriginalStart: 200.879, OriginalEnd: 201.190, ActualDuration: 0.382},
		{Index: 56, OriginalStart: 201.200, OriginalEnd: 205.670, ActualDuration: 4.272, ProtectedBefore: true},
	}
	protBorrowed := AllocateSafeBorrowing(protPlan, 210.0)
	if protBorrowed[1].LeadBorrow != 0 || protBorrowed[1].TrailBorrow != 0 {
		t.Fatalf("protected seams allowed borrow: lead=%.4f trail=%.4f", protBorrowed[1].LeadBorrow, protBorrowed[1].TrailBorrow)
	}

	// No double-spend: #55 borrows trailing slack from #56, leaving zero/bounded slack for #57 on #56's trailing seam.
	chainPlan := []PlanItem{
		{Index: 55, OriginalStart: 10.000, OriginalEnd: 10.300, ActualDuration: 0.450},                      // needs 0.15s from #56
		{Index: 56, OriginalStart: 10.300, OriginalEnd: 12.300, ActualDuration: 1.720},                      // 2.00s slot, fitted ~1.775s, slack ~0.225s
		{Index: 57, OriginalStart: 12.300, OriginalEnd: 12.600, ActualDuration: 0.450},                      // tries to borrow left from #56
	}
	chainBorrowed := AllocateSafeBorrowing(chainPlan, 15.0)
	if chainBorrowed[0].TrailBorrow+chainBorrowed[2].LeadBorrow > 0.250 {
		t.Fatalf("neighbors over-borrowed shared #56 slack: trail55=%.4f lead57=%.4f", chainBorrowed[0].TrailBorrow, chainBorrowed[2].LeadBorrow)
	}
	chainFitted, _, err := FitSegments(chainBorrowed)
	if err != nil {
		t.Fatalf("FitSegments(chainBorrowed) overlap or error: %v", err)
	}
	for i := 1; i < len(chainFitted); i++ {
		if chainFitted[i].NewStart+timelineComparisonEpsilon < chainFitted[i-1].NewEnd {
			t.Fatalf("chain overlap at %d: prev End=%.3f > curr Start=%.3f", i, chainFitted[i-1].NewEnd, chainFitted[i].NewStart)
		}
	}
	_ = math.Abs(0)
}

func writeSyntheticPCMWAV(t *testing.T, path string, durationSec float64) {
	t.Helper()
	const sampleRate = 44100
	const channels = 1
	const bitsPerSample = 16
	const byteRate = sampleRate * channels * bitsPerSample / 8
	dataSize := uint32(math.Round(durationSec * byteRate))
	if dataSize%2 == 1 {
		dataSize++
	}
	if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 44+dataSize)
	copy(buf[0:4], "RIFF")
	binary.LittleEndian.PutUint32(buf[4:8], 36+dataSize)
	copy(buf[8:12], "WAVE")
	copy(buf[12:16], "fmt ")
	binary.LittleEndian.PutUint32(buf[16:20], 16)
	binary.LittleEndian.PutUint16(buf[20:22], 1)
	binary.LittleEndian.PutUint16(buf[22:24], channels)
	binary.LittleEndian.PutUint32(buf[24:28], sampleRate)
	binary.LittleEndian.PutUint32(buf[28:32], byteRate)
	binary.LittleEndian.PutUint16(buf[32:34], channels*bitsPerSample/8)
	binary.LittleEndian.PutUint16(buf[34:36], bitsPerSample)
	copy(buf[36:40], "data")
	binary.LittleEndian.PutUint32(buf[40:44], dataSize)
	if err := os.WriteFile(path, buf, 0644); err != nil {
		t.Fatal(err)
	}
}

func parseAtempoArg(args []string) float64 {
	for i := 0; i < len(args)-1; i++ {
		if args[i] == "-filter:a" {
			parts := strings.Split(args[i+1], ",")
			for _, part := range parts {
				if strings.HasPrefix(part, "atempo=") {
					v, err := strconv.ParseFloat(strings.TrimPrefix(part, "atempo="), 64)
					if err == nil {
						return v
					}
				}
			}
		}
	}
	return 1.0
}

func TestBatch4FitAndRenderSegmentsBoundedClampsNudgeToSpeedMax(t *testing.T) {
	t.Run("clamps_nudge_and_recovers_within_hard_speed_max", func(t *testing.T) {
		segDir := t.TempDir()
		rawPath := filepath.Join(segDir, "raw", "85.wav")
		writeSyntheticPCMWAV(t, rawPath, 0.778208)

		plan := []PlanItem{
			{
				Index:          85,
				OriginalStart:  318.56,
				OriginalEnd:    319.28,
				ActualDuration: 0.778208,
				SpokenText:     "Không đời nào.",
			},
		}

		var speeds []float64
		runner := func(args []string) error {
			speed := parseAtempoArg(args)
			speeds = append(speeds, speed)
			outPath := args[len(args)-1]
			if speed >= 1.099 {
				writeSyntheticPCMWAV(t, outPath, 0.719)
			} else {
				writeSyntheticPCMWAV(t, outPath, 0.728)
			}
			return nil
		}

		fitted, report, err := FitAndRenderSegmentsBounded(plan, DefaultConfig(), segDir, runner, nil, nil)
		if err != nil {
			t.Fatalf("FitAndRenderSegmentsBounded unexpected error: %v", err)
		}
		if report.OverrunCount != 0 || len(report.FailedIndexes) != 0 {
			t.Fatalf("report overrun = %+v, want OverrunCount 0 and empty FailedIndexes", report)
		}
		if fitted[0].IssueState != IssueStateOK {
			t.Fatalf("fitted[0].IssueState = %s, want %s (warning=%q)", fitted[0].IssueState, IssueStateOK, fitted[0].Warning)
		}
		if math.Abs(fitted[0].SpeedFactor-1.10) > 1e-4 {
			t.Fatalf("fitted[0].SpeedFactor = %.4f, want 1.1000", fitted[0].SpeedFactor)
		}
		if fitted[0].EffectiveSpeed > 1.10+timelineComparisonEpsilon {
			t.Fatalf("fitted[0].EffectiveSpeed = %.4f, want <= 1.10", fitted[0].EffectiveSpeed)
		}
		if fitted[0].FittedDuration > 0.725 {
			t.Fatalf("fitted[0].FittedDuration = %.3fs, want <= 0.725s", fitted[0].FittedDuration)
		}
		if len(speeds) != 2 || speeds[1] < 1.099 {
			t.Fatalf("expected 2 ffmpeg calls with clamped nudge >= 1.10, got speeds=%v", speeds)
		}
	})

	t.Run("still_blocks_true_overrun_after_clamped_nudge", func(t *testing.T) {
		segDir := t.TempDir()
		rawPath := filepath.Join(segDir, "raw", "85.wav")
		writeSyntheticPCMWAV(t, rawPath, 0.778208)

		plan := []PlanItem{
			{
				Index:          85,
				OriginalStart:  318.56,
				OriginalEnd:    319.28,
				ActualDuration: 0.778208,
				SpokenText:     "Không đời nào.",
			},
		}

		runner := func(args []string) error {
			outPath := args[len(args)-1]
			writeSyntheticPCMWAV(t, outPath, 0.735)
			return nil
		}

		fitted, report, err := FitAndRenderSegmentsBounded(plan, DefaultConfig(), segDir, runner, nil, nil)
		if err != nil {
			t.Fatalf("FitAndRenderSegmentsBounded unexpected error: %v", err)
		}
		if report.OverrunCount != 1 || fitted[0].IssueState != IssueStateOverrun {
			t.Fatalf("expected blocked overrun, got report=%+v item=%+v", report, fitted[0])
		}
		if fitted[0].SpeedFactor != 1.0 {
			t.Fatalf("blocked overrun SpeedFactor = %.2f, want 1.0", fitted[0].SpeedFactor)
		}
		if !strings.Contains(fitted[0].Warning, "post_fit_wav_exceeds_borrowed_window") {
			t.Fatalf("warning = %q, want post_fit_wav_exceeds_borrowed_window", fitted[0].Warning)
		}
		if strings.Contains(fitted[0].Warning, "> 1.10") {
			t.Fatalf("warning falsely claims effSpeed > 1.10: %q", fitted[0].Warning)
		}
	})
}

func TestBatch4ExpandRespectsCommittedLenderSlackAndOwnSlotCap(t *testing.T) {
	t.Run("preserves_committed_left_lender_slack", func(t *testing.T) {
		t.Setenv("OPENCREATOR_KRILLIN_DUBBING_CACHE", t.TempDir())
		dir := t.TempDir()
		targetSRT := filepath.Join(dir, "target.srt")
		sourceSRT := filepath.Join(dir, "source.srt")
		// Reproduces #30 / #31: Cue 1 (slot 2.48s, actual 2.80s) borrows +0.25s from Cue 2 (slot 1.84s, actual 0.90s),
		// so Cue 1 is 2.80/2.73=1.026 <= 1.085 and skips compress. Cue 2's effectiveExpandWindow must reserve Cue 1's lent slack.
		if err := WriteSRTFile(targetSRT, []Cue{
			{Index: 1, Start: 0.00, End: 2.48, Text: "Chỉ cần làm 2 phút thôi. 2 phút."},
			{Index: 2, Start: 2.48, End: 4.32, Text: "Chỉ hai phút thôi."},
		}); err != nil {
			t.Fatal(err)
		}
		if err := WriteSRTFile(sourceSRT, []Cue{
			{Index: 1, Start: 0.00, End: 2.48, Text: "Just do 2 minutes. 2 minutes."},
			{Index: 2, Start: 2.48, End: 4.32, Text: "Just two freaking minutes."},
		}); err != nil {
			t.Fatal(err)
		}

		// Verify effectiveExpandWindow math directly before Runner invocation.
		checkPlan := AllocateSafeBorrowing([]PlanItem{
			{Index: 1, OriginalStart: 0.00, OriginalEnd: 2.48, ActualDuration: 2.80},
			{Index: 2, OriginalStart: 2.48, OriginalEnd: 4.32, ActualDuration: 0.90},
		}, 10.0)
		compressMax := compressTriggerCeiling(DefaultConfig().SpeedMax)
		if got := effectiveExpandWindow(checkPlan, 1, compressMax); math.Abs(got-1.465) > 0.002 {
			t.Fatalf("effectiveExpandWindow(cue 2) = %.4fs, want 1.465s", got)
		}

		var prompts []string
		chat := &funcChat{fn: func(q string) (string, error) {
			prompts = append(prompts, q)
			if len(prompts) == 1 {
				return `{"items":[{"unit_id":"C2_0","target_text":"Chỉ hai phút thôi, đúng hai phút thôi."}]}`, nil
			}
			return `{"items":[{"unit_id":"C2_0","target_text":"Chỉ hai phút thôi mà."}]}`, nil
		}}
		tts := &fakeTTS{writeOnReturn: true}
		result, err := NewRunner(Dependencies{
			TTS:         tts,
			Chat:        chat,
			Language:    types.LanguageNameVietnamese,
			SourceSRT:   sourceSRT,
			Voice:       "rex",
			Workdir:     dir,
			InputSRT:    targetSRT,
			AudioOnly:   true,
			OutputAudio: filepath.Join(dir, "out.wav"),
			Config:      DefaultConfig(),
			FFmpeg:      fakeRunnerWritingOutputs(dir),
			Duration: func(string) (float64, error) {
				txt := tts.texts[len(tts.texts)-1]
				switch txt {
				case "Chỉ cần làm 2 phút thôi. 2 phút.":
					return 2.80, nil
				case "Chỉ hai phút thôi.":
					return 0.90, nil
				case "Chỉ hai phút thôi, đúng hai phút thôi.":
					return 1.72, nil
				case "Chỉ hai phút thôi mà.":
					return 1.38, nil
				default:
					return 1.00, nil
				}
			},
		}).Run(context.Background())
		if err != nil {
			t.Fatalf("Run() error = %v", err)
		}
		if len(prompts) != 2 || !strings.Contains(prompts[1], "overshoot_") {
			t.Fatalf("expected Round 1 1.72s rejected with overshoot feedback into Round 2, got %d prompts: %v", len(prompts), prompts)
		}
		if result.Plan[1].SpokenText != "Chỉ hai phút thôi mà." {
			t.Fatalf("Cue 2 SpokenText = %q, want 1.38s candidate", result.Plan[1].SpokenText)
		}
		if result.Plan[0].TrailBorrow <= 0.15 || result.Report.OverrunCount != 0 {
			t.Fatalf("Cue 1 TrailBorrow = %.3f, OverrunCount = %d; want retained borrow and 0 overruns", result.Plan[0].TrailBorrow, result.Report.OverrunCount)
		}
	})

	t.Run("caps_standalone_expand_at_own_slot_duration", func(t *testing.T) {
		t.Setenv("OPENCREATOR_KRILLIN_DUBBING_CACHE", t.TempDir())
		dir := t.TempDir()
		targetSRT := filepath.Join(dir, "target.srt")
		sourceSRT := filepath.Join(dir, "source.srt")
		// Reproduces #79: slot 2.56s, actual 2.07s. Round 1 expand returns 2.625s (> 2.56s, though <= 2.56*1.10); must be rejected.
		if err := WriteSRTFile(targetSRT, []Cue{
			{Index: 1, Start: 0.00, End: 2.56, Text: "Nếu ra từ một đến năm, chúc mừng mày."},
		}); err != nil {
			t.Fatal(err)
		}
		if err := WriteSRTFile(sourceSRT, []Cue{
			{Index: 1, Start: 0.00, End: 2.56, Text: "If it lands on one to five, congratulations."},
		}); err != nil {
			t.Fatal(err)
		}

		var prompts []string
		chat := &funcChat{fn: func(q string) (string, error) {
			prompts = append(prompts, q)
			if len(prompts) == 1 {
				return `{"items":[{"unit_id":"C1_0","target_text":"Nếu nó ra từ một đến năm, thì chúc mừng mày nhé."}]}`, nil
			}
			return `{"items":[{"unit_id":"C1_0","target_text":"Nếu ra từ một đến năm thì chúc mừng mày."}]}`, nil
		}}
		tts := &fakeTTS{writeOnReturn: true}
		result, err := NewRunner(Dependencies{
			TTS:         tts,
			Chat:        chat,
			Language:    types.LanguageNameVietnamese,
			SourceSRT:   sourceSRT,
			Voice:       "rex",
			Workdir:     dir,
			InputSRT:    targetSRT,
			AudioOnly:   true,
			OutputAudio: filepath.Join(dir, "out.wav"),
			Config:      DefaultConfig(),
			FFmpeg:      fakeRunnerWritingOutputs(dir),
			Duration: func(string) (float64, error) {
				txt := tts.texts[len(tts.texts)-1]
				switch txt {
				case "Nếu nó ra từ một đến năm, thì chúc mừng mày nhé.":
					return 2.625, nil
				case "Nếu ra từ một đến năm thì chúc mừng mày.":
					return 2.42, nil
				default:
					return 2.07, nil
				}
			},
		}).Run(context.Background())
		if err != nil {
			t.Fatalf("Run() error = %v", err)
		}
		if len(prompts) != 2 || !strings.Contains(prompts[1], "overshoot_") {
			t.Fatalf("expected 2.625s > origWin 2.56s rejected as overshoot into Round 2, got %d prompts", len(prompts))
		}
		if result.Plan[0].SpokenText != "Nếu ra từ một đến năm thì chúc mừng mày." || result.Report.OverrunCount != 0 {
			t.Fatalf("got %+v report=%+v, want 2.42s candidate with 0 overruns", result.Plan[0], result.Report)
		}
	})
}

func TestBatch4PostReborrowCompressReconcilesLostBorrow(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLIN_DUBBING_CACHE", t.TempDir())
	dir := t.TempDir()
	targetSRT := filepath.Join(dir, "target.srt")
	sourceSRT := filepath.Join(dir, "source.srt")
	// Reproduces #77 / #78 / #79: Cue 2 borrows +0.25s from Cue 1 & Cue 3; Round 1 compresses Cue 2 to 3.84s (fits 3.69s),
	// while Cue 1 & Cue 3 expand (2.25s and 2.45s), eliminating Cue 2's borrow -> post-reborrow AdaptCompressOnly must rescue Cue 2.
	if err := WriteSRTFile(targetSRT, []Cue{
		{Index: 1, Start: 0.00, End: 2.40, Text: "Để xúc xắc quyết định đi, đồ ngốc."},
		{Index: 2, Start: 2.40, End: 5.84, Text: "Cầm lấy một viên và lắc như thể tương lai mày phụ thuộc vào nó vì nó cũng đúng là như vậy đấy."},
		{Index: 3, Start: 5.84, End: 8.40, Text: "Nếu ra từ một đến năm, chúc mừng mày."},
	}); err != nil {
		t.Fatal(err)
	}
	if err := WriteSRTFile(sourceSRT, []Cue{
		{Index: 1, Start: 0.00, End: 2.40, Text: "Let the dice decide, idiot."},
		{Index: 2, Start: 2.40, End: 5.84, Text: "Grab one and roll it like your future depends on it because it kind of does."},
		{Index: 3, Start: 5.84, End: 8.40, Text: "If it lands on one to five, congratulations."},
	}); err != nil {
		t.Fatal(err)
	}

	var prompts []string
	chat := &funcChat{fn: func(q string) (string, error) {
		prompts = append(prompts, q)
		if len(prompts) == 1 {
			return `{"items":[` +
				`{"unit_id":"C2_0","target_text":"Cầm một viên và lắc như thể tương lai mày phụ thuộc vào nó, vì đúng là vậy."},` +
				`{"unit_id":"C1_0","target_text":"Cứ để cho xúc xắc quyết định đi, đồ ngốc ạ."},` +
				`{"unit_id":"C3_0","target_text":"Nếu ra từ một đến năm thì chúc mừng mày nhé."}` +
				`]}`, nil
		}
		return `{"items":[{"unit_id":"C2_0","target_text":"Cầm và lắc đi, tương lai mày tùy vào nó đấy."}]}`, nil
	}}
	tts := &fakeTTS{writeOnReturn: true}
	cfg := DefaultConfig()
	cfg.MaxSubtitleChars = 120
	result, err := NewRunner(Dependencies{
		TTS:         tts,
		Chat:        chat,
		Language:    types.LanguageNameVietnamese,
		SourceSRT:   sourceSRT,
		Voice:       "rex",
		Workdir:     dir,
		InputSRT:    targetSRT,
		AudioOnly:   true,
		OutputAudio: filepath.Join(dir, "out.wav"),
		Config:      cfg,
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			txt := tts.texts[len(tts.texts)-1]
			switch txt {
			case "Để xúc xắc quyết định đi, đồ ngốc.":
				return 1.70, nil
			case "Cầm lấy một viên và lắc như thể tương lai mày phụ thuộc vào nó vì nó cũng đúng là như vậy đấy.":
				return 4.30, nil
			case "Nếu ra từ một đến năm, chúc mừng mày.":
				return 2.05, nil
			case "Cầm một viên và lắc như thể tương lai mày phụ thuộc vào nó, vì đúng là vậy.":
				return 3.84, nil
			case "Cứ để cho xúc xắc quyết định đi, đồ ngốc ạ.":
				return 2.15, nil
			case "Nếu ra từ một đến năm thì chúc mừng mày nhé.":
				return 2.25, nil
			case "Cầm và lắc đi, tương lai mày tùy vào nó đấy.":
				return 3.55, nil
			default:
				return 2.00, nil
			}
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(prompts) < 2 || !strings.Contains(prompts[len(prompts)-1], `"unit_id":"C2_0"`) || !strings.Contains(prompts[len(prompts)-1], "still_too_long") {
		t.Fatalf("expected post-reborrow AdaptCompressOnly for C2_0 with still_too_long feedback, got prompts=%v", prompts)
	}
	if result.Plan[1].SpokenText != "Cầm và lắc đi, tương lai mày tùy vào nó đấy." || result.Report.OverrunCount != 0 {
		t.Fatalf("Cue 2 = %+v, report = %+v; want reconciled 3.55s candidate with 0 overruns", result.Plan[1], result.Report)
	}
}

func TestBatch4HardOverrunFinalRescueShortensStubbornCue(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLIN_DUBBING_CACHE", t.TempDir())
	dir := t.TempDir()
	targetSRT := filepath.Join(dir, "target.srt")
	sourceSRT := filepath.Join(dir, "source.srt")
	// Reproduces #109 + tight neighbor #110: "Make it real." -> "Biến nó thành sự thật đi." (0.96s slot, zero neighbor borrow).
	// Round 1 shortens to 1.145s, Round 2 repeats verbatim, final hard-overrun rescue achieves 0.78s.
	if err := WriteSRTFile(targetSRT, []Cue{
		{Index: 1, Start: 0.00, End: 0.96, Text: "Biến nó thành sự thật đi."},
		{Index: 2, Start: 0.96, End: 2.24, Text: "Nói với mọi người ngay đi."},
	}); err != nil {
		t.Fatal(err)
	}
	if err := WriteSRTFile(sourceSRT, []Cue{
		{Index: 1, Start: 0.00, End: 0.96, Text: "Make it real."},
		{Index: 2, Start: 0.96, End: 2.24, Text: "Tell everyone now."},
	}); err != nil {
		t.Fatal(err)
	}

	var prompts []string
	chat := &funcChat{fn: func(q string) (string, error) {
		prompts = append(prompts, q)
		switch len(prompts) {
		case 1:
			return `{"items":[{"unit_id":"C1_0","target_text":"Biến nó thành thật đi."}]}`, nil
		case 2:
			return `{"items":[{"unit_id":"C1_0","target_text":"Biến nó thành thật đi."}]}`, nil
		default:
			return `{"items":[{"unit_id":"C1_0","target_text":"Làm thật đi."}]}`, nil
		}
	}}
	tts := &fakeTTS{writeOnReturn: true}
	cfg := DefaultConfig()
	cfg.MaxSubtitleChars = 120
	result, err := NewRunner(Dependencies{
		TTS:         tts,
		Chat:        chat,
		Language:    types.LanguageNameVietnamese,
		SourceSRT:   sourceSRT,
		Voice:       "rex",
		Workdir:     dir,
		InputSRT:    targetSRT,
		AudioOnly:   true,
		OutputAudio: filepath.Join(dir, "out.wav"),
		Config:      cfg,
		FFmpeg:      fakeRunnerWritingOutputs(dir),
		Duration: func(string) (float64, error) {
			txt := tts.texts[len(tts.texts)-1]
			switch txt {
			case "Biến nó thành sự thật đi.":
				return 1.24, nil
			case "Biến nó thành thật đi.":
				return 1.145, nil
			case "Làm thật đi.":
				return 0.78, nil
			default:
				return 1.23, nil
			}
		},
	}).Run(context.Background())
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	if len(prompts) < 3 {
		t.Fatalf("expected >= 3 prompts including hard overrun rescue, got %d", len(prompts))
	}
	if !strings.Contains(prompts[1], "shorter, punchier idiomatic equivalent") {
		t.Fatalf("Round 2 prompt missing idiomatic shortening instruction: %s", prompts[1])
	}
	rescuePrompt := prompts[len(prompts)-1]
	if !strings.Contains(rescuePrompt, "hard_overrun_blocker") {
		t.Fatalf("hard-overrun rescue prompt missing hard_overrun_blocker feedback: %s", rescuePrompt)
	}
	idx := strings.Index(rescuePrompt, "Input JSON:\n")
	if idx < 0 {
		t.Fatalf("missing Input JSON in rescue prompt")
	}
	var payload struct {
		Items []batchAdaptItemInput `json:"items"`
	}
	if err := json.Unmarshal([]byte(rescuePrompt[idx+len("Input JSON:\n"):]), &payload); err != nil || len(payload.Items) != 1 {
		t.Fatalf("unmarshal rescue prompt payload failed: err=%v items=%+v", err, payload.Items)
	}
	if payload.Items[0].MaxTargetUnits > 3 {
		t.Fatalf("rescue max_target_spoken_units = %d, want <= 3", payload.Items[0].MaxTargetUnits)
	}
	if result.Plan[0].SpokenText != "Làm thật đi." || result.Report.OverrunCount != 0 {
		t.Fatalf("got %+v report=%+v; want Làm thật đi. with 0 overruns", result.Plan[0], result.Report)
	}
}
