package dubbingcore

import (
	"krillin-ai/internal/types"
	"regexp"
	"strings"
	"unicode"

	"github.com/clipperhouse/uax29/v2/graphemes"
)

var (
	acronymPattern = regexp.MustCompile(`^[A-Z0-9]{1,5}$`)
)

func SubtitleLength(text string) int {
	length := 0
	iter := graphemes.FromString(text)
	for iter.Next() {
		length++
	}
	return length
}

func extractUnicodeSpokenTokens(text string) []string {
	var tokens []string
	var buf []rune
	isWordRune := func(r rune) bool {
		return unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r)
	}
	runes := []rune(text)
	for i, r := range runes {
		if isWordRune(r) {
			buf = append(buf, r)
			continue
		}
		if (r == '\'' || r == '’') && len(buf) > 0 && i+1 < len(runes) && isWordRune(runes[i+1]) {
			buf = append(buf, '\'')
			continue
		}
		if len(buf) > 0 {
			tokens = append(tokens, string(buf))
			buf = buf[:0]
		}
	}
	if len(buf) > 0 {
		tokens = append(tokens, string(buf))
	}
	return tokens
}

func foldLatinRune(r rune) rune {
	if unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Mc, r) || unicode.Is(unicode.Me, r) {
		return -1
	}
	r = unicode.ToLower(r)
	switch r {
	case 'à', 'á', 'â', 'ã', 'ä', 'å', 'ă', 'ắ', 'ằ', 'ẳ', 'ẵ', 'ặ', 'ấ', 'ầ', 'ẩ', 'ẫ', 'ậ', 'ā', 'ą':
		return 'a'
	case 'ç', 'ć', 'č', 'ĉ', 'ċ':
		return 'c'
	case 'đ', 'ď':
		return 'd'
	case 'è', 'é', 'ê', 'ë', 'ě', 'ē', 'ė', 'ę', 'ế', 'ề', 'ể', 'ễ', 'ệ':
		return 'e'
	case 'ğ', 'ĝ', 'ġ', 'ģ':
		return 'g'
	case 'ì', 'í', 'î', 'ï', 'ĩ', 'ī', 'į', 'ı':
		return 'i'
	case 'ł', 'ĺ', 'ļ', 'ľ':
		return 'l'
	case 'ñ', 'ń', 'ň', 'ņ':
		return 'n'
	case 'ò', 'ó', 'ô', 'õ', 'ö', 'ø', 'ō', 'ő', 'ơ', 'ớ', 'ờ', 'ở', 'ỡ', 'ợ', 'ố', 'ồ', 'ổ', 'ỗ', 'ộ':
		return 'o'
	case 'ř', 'ŕ', 'ŗ':
		return 'r'
	case 'ś', 'š', 'ş', 'ŝ', 'ß':
		return 's'
	case 'ť', 'ţ', 'ŧ':
		return 't'
	case 'ù', 'ú', 'û', 'ü', 'ũ', 'ū', 'ů', 'ű', 'ų', 'ư', 'ứ', 'ừ', 'ử', 'ữ', 'ự':
		return 'u'
	case 'ỳ', 'ý', 'ÿ', 'ỷ', 'ỹ', 'ŷ':
		return 'y'
	case 'ź', 'ž', 'ż':
		return 'z'
	case 'æ':
		return 'a'
	case 'œ':
		return 'o'
	default:
		return r
	}
}

func isSpokenVowelRune(r rune) bool {
	switch r {
	case 'a', 'e', 'i', 'o', 'u', 'y':
		return true
	case 'а', 'е', 'ё', 'и', 'о', 'у', 'ы', 'э', 'ю', 'я':
		return true
	case 'α', 'ε', 'η', 'ι', 'ο', 'υ', 'ω', 'ά', 'έ', 'ή', 'ί', 'ό', 'ύ', 'ώ', 'ϊ', 'ϋ', 'ΐ', 'ΰ':
		return true
	default:
		return false
	}
}

func countUnicodeWordSyllables(word string, lang types.StandardLanguageCode) int {
	if acronymPattern.MatchString(word) {
		return len(word)
	}
	var letters []rune
	for _, r := range word {
		if unicode.IsMark(r) || unicode.IsDigit(r) || r == '\'' {
			continue
		}
		folded := foldLatinRune(r)
		if folded < 0 || !unicode.IsLetter(folded) {
			continue
		}
		letters = append(letters, folded)
	}
	if len(letters) == 0 {
		return MaxInt(1, SubtitleLength(word))
	}
	if len(letters) <= 3 && letters[0] <= unicode.MaxASCII {
		return 1
	}
	if (lang == "" || lang == types.LanguageNameEnglish) && len(letters) >= 2 && letters[len(letters)-1] == 'e' {
		if len(letters) < 3 || letters[len(letters)-2] != 'l' || isSpokenVowelRune(letters[len(letters)-3]) {
			letters = letters[:len(letters)-1]
		}
	}
	syllables := 0
	inVowel := false
	for _, r := range letters {
		v := isSpokenVowelRune(r)
		if v && !inVowel {
			syllables++
		}
		inVowel = v
	}
	return MaxInt(1, syllables)
}

func isCJKScriptChar(r rune) bool {
	return unicode.Is(unicode.Han, r) || unicode.Is(unicode.Hiragana, r) || unicode.Is(unicode.Katakana, r) || unicode.Is(unicode.Hangul, r)
}

func EstimateSpokenUnits(text string, targetLang types.StandardLanguageCode) int {
	lang := types.NormalizeLanguage(string(targetLang))
	if isCJKLanguage(lang) || (lang != "" && !types.LanguageUsesWordSpaces(lang)) {
		if lang == types.LanguageNameThai {
			baseThai := 0
			var nonThai strings.Builder
			for _, r := range text {
				if unicode.Is(unicode.Thai, r) {
					if !unicode.Is(unicode.Mn, r) && !unicode.Is(unicode.Me, r) {
						baseThai++
					}
					nonThai.WriteByte(' ')
				} else {
					nonThai.WriteRune(r)
				}
			}
			extra := 0
			for _, tok := range extractUnicodeSpokenTokens(nonThai.String()) {
				extra += countUnicodeWordSyllables(tok, lang)
			}
			if baseThai+extra > 0 {
				return baseThai + extra
			}
			return MaxInt(1, SubtitleLength(strings.TrimSpace(text)))
		}

		cjk := 0
		var nonCJK strings.Builder
		for _, r := range text {
			if isCJKScriptChar(r) {
				cjk++
				nonCJK.WriteByte(' ')
			} else {
				nonCJK.WriteRune(r)
			}
		}
		extra := 0
		for _, tok := range extractUnicodeSpokenTokens(nonCJK.String()) {
			extra += countUnicodeWordSyllables(tok, lang)
		}
		if cjk+extra > 0 {
			return cjk + extra
		}
		return MaxInt(1, SubtitleLength(strings.TrimSpace(text)))
	}

	tokens := extractUnicodeSpokenTokens(text)
	if len(tokens) == 0 {
		return MaxInt(1, SubtitleLength(strings.TrimSpace(text)))
	}
	units := 0
	for _, tok := range tokens {
		units += countUnicodeWordSyllables(tok, lang)
	}
	return MaxInt(1, units)
}
