package dubbing

import (
	"krillin-ai/internal/service/dubbing/budget"
	"math"
	"strings"
	"sync"
	"unicode"

	"krillin-ai/internal/types"
)

type DurationEstimator interface {
	Estimate(text string, language types.StandardLanguageCode) (float64, float64, error)
}

type CalibratingEstimator interface {
	DurationEstimator
	Calibrate(language types.StandardLanguageCode, estimatedSeconds, actualSeconds float64)
}

const MinTargetSpeechBudgetDurationMS = budget.MinTargetSpeechBudgetDurationMS

func normalizeProfileLanguage(language types.StandardLanguageCode) types.StandardLanguageCode {
	return budget.NormalizeProfileLanguage(language)
}
func TargetSpeechCharBudget(durationMS int64, language types.StandardLanguageCode, estimated bool) int {
	return budget.TargetSpeechCharBudget(durationMS, language, estimated)
}

type StatisticalEstimator struct {
	mu          sync.RWMutex
	calibration map[types.StandardLanguageCode]float64
}

func NewStatisticalEstimator() *StatisticalEstimator {
	return &StatisticalEstimator{
		calibration: map[types.StandardLanguageCode]float64{},
	}
}

func (e *StatisticalEstimator) Estimate(text string, language types.StandardLanguageCode) (float64, float64, error) {
	normalized := normalizeProfileLanguage(language)
	profile, ok := budget.Lookup(normalized)
	if !ok {
		return NewHeuristicEstimator().Estimate(text, language)
	}

	runeCount := nonSpaceRuneCount(text)
	if runeCount == 0 {
		return 0, profile.Confidence, nil
	}

	baseDuration := float64(runeCount) / profile.RunePerSecond
	duration := baseDuration + punctuationPause(text, profile) + numberPenalty(text, profile) + acronymPenalty(text, profile)
	duration *= e.calibrationFactor(normalized)
	if duration < 0 {
		duration = 0
	}
	return duration, profile.Confidence, nil
}

func (e *StatisticalEstimator) Calibrate(language types.StandardLanguageCode, estimatedSeconds, actualSeconds float64) {
	if estimatedSeconds <= 0 || actualSeconds <= 0 {
		return
	}

	target := actualSeconds / estimatedSeconds
	if target <= 0 || math.IsNaN(target) || math.IsInf(target, 0) {
		return
	}
	target = math.Max(0.5, math.Min(1.5, target))

	normalized := normalizeProfileLanguage(language)
	e.mu.Lock()
	defer e.mu.Unlock()

	current := e.calibration[normalized]
	if current == 0 {
		current = 1.0
	}
	e.calibration[normalized] = current*0.7 + target*0.3
}

func (e *StatisticalEstimator) calibrationFactor(language types.StandardLanguageCode) float64 {
	normalized := normalizeProfileLanguage(language)
	e.mu.RLock()
	defer e.mu.RUnlock()

	if factor, ok := e.calibration[normalized]; ok && factor > 0 {
		return factor
	}
	return 1.0
}

type HeuristicEstimator struct{}

func NewHeuristicEstimator() *HeuristicEstimator {
	return &HeuristicEstimator{}
}

func (e *HeuristicEstimator) Estimate(text string, language types.StandardLanguageCode) (float64, float64, error) {
	runeCount := nonSpaceRuneCount(text)
	if runeCount == 0 {
		return 0, 0.5, nil
	}

	wordCount := len(strings.Fields(text))
	letterCount := 0
	digitCount := 0
	for _, r := range text {
		switch {
		case unicode.IsDigit(r):
			digitCount++
		case unicode.IsLetter(r):
			letterCount++
		}
	}

	baseDuration := float64(runeCount) / 8.5
	if wordCount > 0 {
		baseDuration += float64(wordCount) * 0.12
	}
	baseDuration += float64(digitCount) * 0.08
	baseDuration += float64(letterCount) * 0.01
	baseDuration += punctuationPause(text, budget.SpeechRateProfile{PauseWeight: 0.18, NumberWeight: 0.10, AcronymWeight: 0.10})
	baseDuration += numberPenalty(text, budget.SpeechRateProfile{PauseWeight: 0.18, NumberWeight: 0.10, AcronymWeight: 0.10})
	baseDuration += acronymPenalty(text, budget.SpeechRateProfile{PauseWeight: 0.18, NumberWeight: 0.10, AcronymWeight: 0.10})
	if baseDuration < 0.2 {
		baseDuration = 0.2
	}
	return baseDuration, 0.5, nil
}

func nonSpaceRuneCount(text string) int {
	count := 0
	for _, r := range text {
		if !unicode.IsSpace(r) {
			count++
		}
	}
	return count
}

func punctuationPause(text string, profile budget.SpeechRateProfile) float64 {
	var pauses float64
	for _, r := range text {
		switch r {
		case ',', '，', '、', ';', '；', ':', '：':
			pauses += 0.22 * profile.PauseWeight
		case '.', '。', '!', '！', '?', '？':
			pauses += 0.28 * profile.PauseWeight
		case '…', '—', '～':
			pauses += 0.34 * profile.PauseWeight
		}
	}
	return pauses
}

func numberPenalty(text string, profile budget.SpeechRateProfile) float64 {
	var count int
	for _, r := range text {
		if unicode.IsDigit(r) {
			count++
		}
	}
	return float64(count) * 0.12 * profile.NumberWeight
}

func acronymPenalty(text string, profile budget.SpeechRateProfile) float64 {
	var penalty float64
	var run int
	for _, r := range text {
		if unicode.IsUpper(r) {
			run++
			continue
		}
		if run >= 2 {
			penalty += float64(run) * 0.18 * profile.AcronymWeight
		}
		run = 0
	}
	if run >= 2 {
		penalty += float64(run) * 0.18 * profile.AcronymWeight
	}
	return penalty
}
