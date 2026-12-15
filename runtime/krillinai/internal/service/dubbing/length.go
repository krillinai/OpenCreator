package dubbing

import (
	"krillin-ai/internal/types"
	"regexp"
	"strings"
	"unicode"

	"github.com/clipperhouse/uax29/v2/graphemes"
)

var (
	latinWordPattern = regexp.MustCompile(`[A-Za-z0-9]+(?:'[A-Za-z]+)?`)
	acronymPattern   = regexp.MustCompile(`^[A-Z0-9]{1,5}$`)
	latinAlphaOnly   = regexp.MustCompile(`[^a-z]`)
	trailingSilentE  = regexp.MustCompile(`[^aeiouy]le$`)
	vowelRunPattern  = regexp.MustCompile(`[aeiouy]+`)
)

func subtitleLength(text string) int {
	length := 0
	iter := graphemes.FromString(text)
	for iter.Next() {
		length++
	}
	return length
}

func countEnglishWordSyllables(word string) int {
	if acronymPattern.MatchString(word) {
		return len(word)
	}
	norm := latinAlphaOnly.ReplaceAllString(strings.ToLower(word), "")
	if norm == "" {
		return len(word)
	}
	if len(norm) <= 3 {
		return 1
	}
	if strings.HasSuffix(norm, "e") && !trailingSilentE.MatchString(norm) {
		norm = norm[:len(norm)-1]
	}
	matches := vowelRunPattern.FindAllString(norm, -1)
	if len(matches) == 0 {
		return 1
	}
	return len(matches)
}

func estimateSpokenUnits(text string, targetLang types.StandardLanguageCode) int {
	if targetLang != "" && !types.LanguageUsesWordSpaces(targetLang) {
		cjk := 0
		for _, r := range text {
			if unicode.Is(unicode.Han, r) || unicode.Is(unicode.Hiragana, r) || unicode.Is(unicode.Katakana, r) || unicode.Is(unicode.Hangul, r) {
				cjk++
			}
		}
		latin := 0
		for _, tok := range latinWordPattern.FindAllString(text, -1) {
			latin += countEnglishWordSyllables(tok)
		}
		if cjk+latin > 0 {
			return cjk + latin
		}
		return maxInt(1, subtitleLength(strings.TrimSpace(text)))
	}
	tokens := latinWordPattern.FindAllString(text, -1)
	if len(tokens) == 0 {
		return maxInt(1, subtitleLength(strings.TrimSpace(text)))
	}
	units := 0
	for _, tok := range tokens {
		units += countEnglishWordSyllables(tok)
	}
	return maxInt(1, units)
}
