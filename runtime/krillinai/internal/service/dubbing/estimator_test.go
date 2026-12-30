package dubbing

import (
	"krillin-ai/internal/types"
	"testing"
)

func TestStatisticalEstimatorAddsPunctuationAndNumberPenalty(t *testing.T) {
	est := NewStatisticalEstimator()
	plain, _, err := est.Estimate("你好世界", types.LanguageNameSimplifiedChinese)
	if err != nil {
		t.Fatal(err)
	}
	withPause, _, err := est.Estimate("你好，世界。2026", types.LanguageNameSimplifiedChinese)
	if err != nil {
		t.Fatal(err)
	}
	if withPause <= plain {
		t.Fatalf("withPause = %v, plain = %v; want punctuation and number to add duration", withPause, plain)
	}
}

func TestEstimatorCalibrationAdjustsFutureEstimates(t *testing.T) {
	est := NewStatisticalEstimator()
	before, _, _ := est.Estimate("这是一个测试句子", types.LanguageNameSimplifiedChinese)
	est.Calibrate(types.LanguageNameSimplifiedChinese, before, before*1.5)
	after, _, _ := est.Estimate("这是一个测试句子", types.LanguageNameSimplifiedChinese)
	if after <= before {
		t.Fatalf("after = %v, before = %v; want calibration to increase estimate", after, before)
	}
}

func TestEstimatorCalibrationClampsOutliers(t *testing.T) {
	est := NewStatisticalEstimator()
	before, _, _ := est.Estimate("这是一个测试句子", types.LanguageNameSimplifiedChinese)
	est.Calibrate(types.LanguageNameSimplifiedChinese, before, before*100)
	afterHigh, _, _ := est.Estimate("这是一个测试句子", types.LanguageNameSimplifiedChinese)
	if afterHigh > before*1.6 {
		t.Fatalf("outlier high calibration after = %v, before = %v", afterHigh, before)
	}
	est.Calibrate(types.LanguageNameSimplifiedChinese, before, before*0.01)
	afterLow, _, _ := est.Estimate("这是一个测试句子", types.LanguageNameSimplifiedChinese)
	if afterLow < before*0.6 {
		t.Fatalf("outlier low calibration after = %v, before = %v", afterLow, before)
	}
}

func TestHeuristicFallbackReturnsLowConfidence(t *testing.T) {
	est := NewHeuristicEstimator()
	seconds, confidence, err := est.Estimate("hello world", "")
	if err != nil {
		t.Fatal(err)
	}
	if seconds <= 0 || confidence >= 0.7 {
		t.Fatalf("seconds=%v confidence=%v", seconds, confidence)
	}
}

func TestStatisticalEstimatorSupportsRequiredProfiles(t *testing.T) {
	est := NewStatisticalEstimator()
	languages := []types.StandardLanguageCode{
		types.LanguageNameSimplifiedChinese,
		types.LanguageNameTraditionalChinese,
		types.LanguageNameJapanese,
		types.LanguageNameKorean,
		types.LanguageNameEnglish,
		types.LanguageNameGerman,
		types.LanguageNameRussian,
		types.LanguageNameTurkish,
	}
	for _, language := range languages {
		seconds, confidence, err := est.Estimate("hello 世界", language)
		if err != nil {
			t.Fatalf("Estimate(%s) error = %v", language, err)
		}
		if seconds <= 0 || confidence < 0.75 {
			t.Fatalf("Estimate(%s) seconds=%v confidence=%v", language, seconds, confidence)
		}
	}
}

func TestStatisticalEstimatorSupportsExpandedMajorLanguageProfiles(t *testing.T) {
	est := NewStatisticalEstimator()
	expanded := []types.StandardLanguageCode{
		types.LanguageNameFrench,
		types.LanguageNameSpanish,
		types.LanguageNameVietnamese,
		types.LanguageNamePortuguese,
		types.LanguageNameItalian,
		types.LanguageNameDutch,
		types.LanguageNamePolish,
		types.LanguageNameIndonesian,
		types.LanguageNameMalaysian,
		types.LanguageNameArabic,
		types.LanguageNameHindi,
		types.LanguageNameThai,
	}
	for _, language := range expanded {
		seconds, confidence, err := est.Estimate("Bonjour tout le monde, comment allez-vous ?", language)
		if err != nil {
			t.Fatalf("Estimate(%s) error = %v", language, err)
		}
		if seconds <= 0 || confidence < 0.85 {
			t.Fatalf("Estimate(%s) seconds=%v confidence=%v, want >0 and >=0.85", language, seconds, confidence)
		}
	}

	for _, alias := range []types.StandardLanguageCode{"zh-CN", "FR", "en-US"} {
		seconds, confidence, err := est.Estimate("Bonjour tout le monde.", alias)
		if err != nil {
			t.Fatalf("Estimate(%s) error = %v", alias, err)
		}
		if seconds <= 0 || confidence < 0.85 {
			t.Fatalf("Estimate(%s) alias should resolve to StatisticalEstimator profile: seconds=%v confidence=%v", alias, seconds, confidence)
		}
	}

	for _, unknown := range []types.StandardLanguageCode{"", "xx"} {
		seconds, confidence, err := est.Estimate("hello world", unknown)
		if err != nil {
			t.Fatalf("Estimate(%q) error = %v", unknown, err)
		}
		if seconds <= 0 || confidence >= 0.7 {
			t.Fatalf("Estimate(%q) should fall back to HeuristicEstimator: seconds=%v confidence=%v", unknown, seconds, confidence)
		}
	}

	frSeconds, frConfidence, err := est.Estimate("Tu crois que ça l'impressionnerait ?", types.LanguageNameFrench)
	if err != nil {
		t.Fatal(err)
	}
	if frConfidence < 0.85 || frSeconds >= 3.0 {
		t.Fatalf("fr realistic estimate = %vs (confidence=%v), want < 3.0s and >= 0.85", frSeconds, frConfidence)
	}

	jaSeconds, _, err := est.Estimate("お前は今勉強すべきだと分かってる。", types.LanguageNameJapanese)
	if err != nil {
		t.Fatal(err)
	}
	zhSeconds, _, err := est.Estimate("你现在心里很清楚自己应该去学习。", types.LanguageNameSimplifiedChinese)
	if err != nil {
		t.Fatal(err)
	}
	if jaSeconds >= zhSeconds {
		t.Fatalf("ja estimate = %vs >= zh_cn estimate = %vs for 16 runes; expected ja calibrated rate (4.8) faster than zh_cn (4.2)", jaSeconds, zhSeconds)
	}
}

func TestTargetSpeechCharBudget(t *testing.T) {
	for _, shortMS := range []int64{-500, 0, 310, 400, 720, 1199} {
		if got := TargetSpeechCharBudget(shortMS, types.LanguageNameSimplifiedChinese, false); got != 0 {
			t.Fatalf("TargetSpeechCharBudget(%dms) = %d, want 0 below 1200ms", shortMS, got)
		}
	}

	floorCases := []struct {
		lang types.StandardLanguageCode
		want int
	}{
		{types.LanguageNameSimplifiedChinese, 8},
		{types.LanguageNameJapanese, 9},
		{types.LanguageNameKorean, 10},
		{types.LanguageNameFrench, 20},
		{types.LanguageNameGerman, 20},
		{types.LanguageNameSpanish, 20},
		{types.LanguageNameVietnamese, 20},
	}
	for _, tc := range floorCases {
		if got := TargetSpeechCharBudget(MinTargetSpeechBudgetDurationMS, tc.lang, false); got < tc.want {
			t.Fatalf("TargetSpeechCharBudget(1200ms, %s) = %d, want >= %d", tc.lang, got, tc.want)
		}
	}

	tenSecCases := []struct {
		lang types.StandardLanguageCode
		want int
	}{
		{types.LanguageNameSimplifiedChinese, 42},
		{types.LanguageNameJapanese, 48},
		{types.LanguageNameKorean, 54},
		{types.LanguageNameGerman, 138},
		{types.LanguageNameFrench, 159},
		{types.LanguageNameVietnamese, 195},
		{types.LanguageNameSpanish, 166},
	}
	for _, tc := range tenSecCases {
		got := TargetSpeechCharBudget(10000, tc.lang, false)
		if got != tc.want {
			t.Fatalf("TargetSpeechCharBudget(10000ms, %s, measured) = %d, want %d", tc.lang, got, tc.want)
		}
		gotEst := TargetSpeechCharBudget(10000, tc.lang, true)
		if gotEst <= got {
			t.Fatalf("TargetSpeechCharBudget(10000ms, %s, estimated=%d) should exceed measured=%d", tc.lang, gotEst, got)
		}
	}

	if got := TargetSpeechCharBudget(10000, "zh_cn", true); got != 46 {
		t.Fatalf("TargetSpeechCharBudget(10000ms, zh_cn, estimated) = %d, want 46", got)
	}
	for _, unknown := range []types.StandardLanguageCode{"sw", "xx"} {
		if got := TargetSpeechCharBudget(3000, unknown, false); got <= 0 {
			t.Fatalf("TargetSpeechCharBudget(3000ms, %s) = %d, want positive fallback budget", unknown, got)
		}
	}
}
