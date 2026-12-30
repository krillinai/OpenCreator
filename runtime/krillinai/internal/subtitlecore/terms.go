package subtitlecore

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

type TranslationTerm struct {
	Source string `json:"src"`
	Target string `json:"tgt"`
	Note   string `json:"note"`
}

type TranslationGuide struct {
	Tone     string `json:"tone,omitempty"`
	Register string `json:"register,omitempty"`
	Context  string `json:"context,omitempty"`
}

func (g *TranslationGuide) IsEmpty() bool {
	return g == nil || (g.Tone == "" && g.Register == "" && g.Context == "")
}

type TranslationBrief struct {
	Terms []TranslationTerm `json:"terms"`
	Guide *TranslationGuide `json:"guide,omitempty"`
}

func TranslationTermOccurs(text, source string) bool {
	text, source = strings.ToLower(text), strings.ToLower(source)
	for offset := 0; offset < len(text); {
		index := strings.Index(text[offset:], source)
		if index < 0 {
			return false
		}
		index += offset
		end := index + len(source)
		first, _ := utf8.DecodeRuneInString(source)
		last, _ := utf8.DecodeLastRuneInString(source)
		before, after := rune(0), rune(0)
		if index > 0 {
			before, _ = utf8.DecodeLastRuneInString(text[:index])
		}
		if end < len(text) {
			after, _ = utf8.DecodeRuneInString(text[end:])
		}
		asciiWord := func(r rune) bool { return r < utf8.RuneSelf && (unicode.IsLetter(r) || unicode.IsDigit(r)) }
		if (!asciiWord(first) || !asciiWord(before)) && (!asciiWord(last) || !asciiWord(after)) {
			return true
		}
		offset = index + len(source)
	}
	return false
}

func RelevantTranslationTerms(terms []TranslationTerm, sourceTexts []string) []TranslationTerm {
	var relevant []TranslationTerm
	for _, term := range terms {
		for _, text := range sourceTexts {
			if TranslationTermOccurs(text, term.Source) {
				relevant = append(relevant, term)
				break
			}
		}
		if len(relevant) == terminologyBatchTerms {
			break
		}
	}
	return relevant
}

const terminologyBatchTerms = 20
