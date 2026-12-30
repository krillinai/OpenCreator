package budget

import (
	"krillin-ai/internal/types"
	"math"
	"strings"
)

const MinTargetSpeechBudgetDurationMS int64 = 1200

type SpeechRateProfile struct {
	RunePerSecond float64
	SpaceFactor   float64
	MinBudget     int
	Confidence    float64
	PauseWeight   float64
	NumberWeight  float64
	AcronymWeight float64
}

var speechProfiles = map[types.StandardLanguageCode]SpeechRateProfile{
	types.LanguageNameSimplifiedChinese:  {RunePerSecond: 4.2, SpaceFactor: 1.00, MinBudget: 8, Confidence: 0.95, PauseWeight: 0.30, NumberWeight: 0.22, AcronymWeight: 0.12},
	types.LanguageNameTraditionalChinese: {RunePerSecond: 4.1, SpaceFactor: 1.00, MinBudget: 8, Confidence: 0.95, PauseWeight: 0.30, NumberWeight: 0.22, AcronymWeight: 0.12},
	types.LanguageNameJapanese:           {RunePerSecond: 4.8, SpaceFactor: 1.00, MinBudget: 9, Confidence: 0.94, PauseWeight: 0.28, NumberWeight: 0.20, AcronymWeight: 0.12},
	types.LanguageNameKorean:             {RunePerSecond: 4.3, SpaceFactor: 1.26, MinBudget: 10, Confidence: 0.93, PauseWeight: 0.28, NumberWeight: 0.20, AcronymWeight: 0.12},
	types.LanguageNameEnglish:            {RunePerSecond: 13.5, SpaceFactor: 1.18, MinBudget: 20, Confidence: 0.92, PauseWeight: 0.24, NumberWeight: 0.26, AcronymWeight: 0.32},
	types.LanguageNameGerman:             {RunePerSecond: 11.8, SpaceFactor: 1.17, MinBudget: 20, Confidence: 0.91, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.28},
	types.LanguageNameRussian:            {RunePerSecond: 10.8, SpaceFactor: 1.18, MinBudget: 18, Confidence: 0.90, PauseWeight: 0.24, NumberWeight: 0.24, AcronymWeight: 0.24},
	types.LanguageNameTurkish:            {RunePerSecond: 12.0, SpaceFactor: 1.17, MinBudget: 18, Confidence: 0.91, PauseWeight: 0.24, NumberWeight: 0.24, AcronymWeight: 0.26},
	types.LanguageNameFrench:             {RunePerSecond: 13.5, SpaceFactor: 1.18, MinBudget: 20, Confidence: 0.91, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.28},
	types.LanguageNameSpanish:            {RunePerSecond: 14.2, SpaceFactor: 1.17, MinBudget: 20, Confidence: 0.91, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.28},
	types.LanguageNameVietnamese:         {RunePerSecond: 15.5, SpaceFactor: 1.26, MinBudget: 20, Confidence: 0.90, PauseWeight: 0.26, NumberWeight: 0.22, AcronymWeight: 0.24},
	types.LanguageNamePortuguese:         {RunePerSecond: 13.5, SpaceFactor: 1.18, MinBudget: 20, Confidence: 0.90, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.26},
	types.LanguageNameItalian:            {RunePerSecond: 13.8, SpaceFactor: 1.18, MinBudget: 20, Confidence: 0.90, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.26},
	types.LanguageNameDutch:              {RunePerSecond: 12.5, SpaceFactor: 1.17, MinBudget: 20, Confidence: 0.89, PauseWeight: 0.24, NumberWeight: 0.25, AcronymWeight: 0.26},
	types.LanguageNamePolish:             {RunePerSecond: 12.0, SpaceFactor: 1.17, MinBudget: 18, Confidence: 0.89, PauseWeight: 0.24, NumberWeight: 0.24, AcronymWeight: 0.26},
	types.LanguageNameIndonesian:         {RunePerSecond: 12.5, SpaceFactor: 1.16, MinBudget: 18, Confidence: 0.89, PauseWeight: 0.24, NumberWeight: 0.24, AcronymWeight: 0.24},
	types.LanguageNameMalaysian:          {RunePerSecond: 12.5, SpaceFactor: 1.16, MinBudget: 18, Confidence: 0.89, PauseWeight: 0.24, NumberWeight: 0.24, AcronymWeight: 0.24},
	types.LanguageNameArabic:             {RunePerSecond: 10.5, SpaceFactor: 1.20, MinBudget: 16, Confidence: 0.86, PauseWeight: 0.26, NumberWeight: 0.22, AcronymWeight: 0.20},
	types.LanguageNameHindi:              {RunePerSecond: 12.5, SpaceFactor: 1.20, MinBudget: 18, Confidence: 0.86, PauseWeight: 0.26, NumberWeight: 0.22, AcronymWeight: 0.20},
	types.LanguageNameThai:               {RunePerSecond: 12.5, SpaceFactor: 1.00, MinBudget: 16, Confidence: 0.86, PauseWeight: 0.26, NumberWeight: 0.22, AcronymWeight: 0.18},
}

func NormalizeProfileLanguage(language types.StandardLanguageCode) types.StandardLanguageCode {
	if strings.TrimSpace(string(language)) == "" {
		return ""
	}
	return types.NormalizeLanguage(string(language))
}

// TargetSpeechCharBudget returns a soft spoken-character budget (including spaces
// and punctuation) calibrated to durationMS in language, or 0 for short cues
// under 1.2s where strict budgeting risks semantic omissions.
func TargetSpeechCharBudget(durationMS int64, language types.StandardLanguageCode, estimated bool) int {
	if durationMS < MinTargetSpeechBudgetDurationMS {
		return 0
	}
	normalized := NormalizeProfileLanguage(language)
	profile, ok := speechProfiles[normalized]
	if !ok {
		if normalized != "" && !types.LanguageUsesWordSpaces(normalized) {
			profile = SpeechRateProfile{RunePerSecond: 4.5, SpaceFactor: 1.00, MinBudget: 8}
		} else {
			profile = SpeechRateProfile{RunePerSecond: 12.0, SpaceFactor: 1.18, MinBudget: 18}
		}
	}
	scale := 1.0
	if estimated {
		scale = 1.10
	}
	budget := int(math.Round((float64(durationMS) / 1000.0) * profile.RunePerSecond * profile.SpaceFactor * scale))
	if budget < profile.MinBudget {
		budget = profile.MinBudget
	}
	return budget
}

func Lookup(language types.StandardLanguageCode) (SpeechRateProfile, bool) {
	p, ok := speechProfiles[language]
	return p, ok
}
