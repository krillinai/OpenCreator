package subtitlecore

import (
	"krillin-ai/internal/types"
	"strings"
	"unicode"
)

func (t *Translator) IsTranslationValid(originText, translatedText string, originLang, targetLang types.StandardLanguageCode) bool {
	originText = strings.Join(strings.Fields(originText), " ")
	translatedText = strings.Join(strings.Fields(translatedText), " ")
	if translatedText == "" {
		return false
	}
	if originLang == targetLang {
		return true
	}
	if strings.EqualFold(originText, translatedText) {
		return t.IsSpecialContent(originText) || IsValidSameScriptCognate(originText, originLang, targetLang)
	}

	return t.hasTargetLanguageCharacteristics(translatedText, targetLang)
}

var universalLatinCognates = map[string]bool{
	"ok": true, "okay": true, "oh": true, "ah": true, "eh": true, "hm": true, "hmm": true,
	"hey": true, "wow": true, "aha": true, "haha": true, "hahaha": true, "bravo": true, "bingo": true,
	"boom": true, "stop": true, "pause": true, "super": true, "cool": true, "extra": true, "ultra": true,
	"mega": true, "mini": true, "video": true, "audio": true, "radio": true, "taxi": true, "menu": true,
	"hotel": true, "club": true, "bar": true, "wifi": true, "email": true, "app": true, "blog": true,
	"podcast": true, "spoiler": true, "tiktok": true, "google": true, "instagram": true, "reddit": true,
	"netflix": true, "spotify": true, "apple": true, "microsoft": true, "amazon": true, "tesla": true,
	"meta": true, "iphone": true, "android": true, "linux": true, "python": true, "docker": true, "github": true,
}

var languageLatinCognates = map[types.StandardLanguageCode]map[string]bool{
	types.LanguageNameFrench: {
		"six": true, "silence": true, "action": true, "attention": true, "exact": true, "correct": true,
		"normal": true, "simple": true, "important": true, "impossible": true, "possible": true,
		"terrible": true, "horrible": true, "excellent": true, "courage": true, "respect": true,
		"effort": true, "patience": true, "chance": true, "question": true, "solution": true,
		"option": true, "mission": true, "passion": true, "version": true, "vision": true, "plan": true,
		"test": true, "guide": true, "table": true, "orange": true, "minute": true, "million": true,
		"billion": true, "focus": true, "stress": true, "zero": true, "double": true, "triple": true,
		"unique": true, "public": true, "classic": true, "plastic": true, "panic": true, "magic": true,
		"logic": true, "music": true, "comic": true, "ironic": true, "tragic": true, "toxic": true, "epic": true,
	},
	types.LanguageNameSpanish: {
		"no": true, "plan": true, "final": true, "normal": true, "simple": true, "natural": true,
		"real": true, "total": true, "brutal": true, "fatal": true, "legal": true, "local": true,
		"global": true, "social": true, "mental": true, "error": true, "color": true, "honor": true,
		"motor": true, "doctor": true, "actor": true, "director": true, "control": true, "hospital": true,
		"animal": true, "festival": true, "material": true, "capital": true, "terrible": true, "horrible": true,
		"ideal": true, "crucial": true, "vital": true, "viral": true, "original": true, "personal": true,
		"general": true, "central": true, "digital": true, "visual": true, "manual": true, "regular": true,
		"popular": true, "similar": true, "familiar": true, "particular": true, "singular": true, "solar": true,
		"nuclear": true, "radar": true, "laser": true, "horror": true, "humor": true, "mentor": true,
		"editor": true, "creator": true, "monitor": true, "factor": true, "sector": true, "vector": true,
	},
	types.LanguageNameGerman: {
		"start": true, "test": true, "plan": true, "name": true, "hand": true, "finger": true,
		"arm": true, "ring": true, "gold": true, "wind": true, "warm": true, "mild": true, "wild": true,
		"auto": true, "film": true, "text": true, "link": true, "moment": true, "problem": true,
		"system": true, "bank": true, "park": true, "sport": true, "hospital": true, "boss": true,
		"job": true, "team": true, "hit": true, "fit": true, "bit": true, "plus": true, "minus": true,
		"focus": true, "stress": true, "standard": true, "trend": true, "trick": true, "trip": true,
		"tip": true, "top": true, "pop": true, "rock": true, "jazz": true, "punk": true, "metal": true,
		"rap": true, "star": true, "fan": true, "bus": true, "zoo": true, "baby": true, "party": true,
		"hobby": true, "euro": true, "cent": true, "dollar": true, "meter": true, "liter": true,
		"gram": true, "kilo": true, "watt": true, "volt": true, "normal": true, "ideal": true,
		"real": true, "total": true, "brutal": true, "fatal": true, "legal": true, "local": true,
		"global": true, "mental": true, "original": true, "digital": true, "minimal": true,
		"maximal": true, "optimal": true,
	},
}

func IsValidSameScriptCognate(text string, originLang, targetLang types.StandardLanguageCode) bool {
	originMeta, ok1 := types.LookupLanguage(originLang)
	targetMeta, ok2 := types.LookupLanguage(targetLang)
	if !ok1 || !ok2 || originMeta.Script != "Latn" || targetMeta.Script != "Latn" {
		return false
	}
	fields := strings.Fields(text)
	if len(fields) != 1 {
		return false
	}
	word := strings.ToLower(strings.TrimFunc(fields[0], func(r rune) bool {
		return unicode.IsPunct(r) || unicode.IsSymbol(r)
	}))
	if word == "" {
		return false
	}
	if universalLatinCognates[word] {
		return true
	}
	if cognates, ok := languageLatinCognates[types.NormalizeLanguage(string(targetLang))]; ok {
		return cognates[word]
	}
	return false
}

// IsSpecialContent 检查是否是专有名词、数字等特殊内容
func (t *Translator) IsSpecialContent(text string) bool {
	text = strings.TrimSpace(text)
	if len(text) == 0 {
		return false
	}

	letterCount := 0
	allUpper := true
	for _, r := range text {
		if unicode.IsLetter(r) {
			letterCount++
			if r < 'A' || r > 'Z' {
				allUpper = false
			}
		}
	}
	if letterCount == 0 {
		return true
	}
	if allUpper && letterCount >= 2 && letterCount <= 10 && len(strings.Fields(text)) == 1 {
		return true
	}

	// 仅允许完整的已知专名；句子包含专名不代表整句可以不翻译。
	commonProperNouns := []string{
		"Dr.", "Mr.", "Mrs.", "Ms.", "Prof.",
		"Andrew", "Huberman", "OpenAI", "ChatGPT", "YouTube",
	}
	trimPunctuation := func(r rune) bool { return unicode.IsPunct(r) || unicode.IsSpace(r) }
	for _, word := range strings.Fields(text) {
		known := false
		for _, noun := range commonProperNouns {
			if strings.EqualFold(strings.TrimFunc(word, trimPunctuation), strings.TrimFunc(noun, trimPunctuation)) {
				known = true
				break
			}
		}
		if !known {
			return false
		}
	}
	return true
}

func ContainsSimplifiedChineseOnlyRune(text string) bool {
	return strings.ContainsAny(text, "你您们这吗么呢吧啊咱哪啥俩还说对时个为给让过从话请谢错关开书样种应帮选习笔评费课讲觉现经问题频视脑东该剧")
}

func unicodeScriptTable(script string) *unicode.RangeTable {
	switch script {
	case "Cyrl":
		return unicode.Cyrillic
	case "Arab":
		return unicode.Arabic
	case "Deva":
		return unicode.Devanagari
	case "Thai":
		return unicode.Thai
	case "Beng":
		return unicode.Bengali
	case "Hebr":
		return unicode.Hebrew
	case "Grek":
		return unicode.Greek
	case "Ethi":
		return unicode.Ethiopic
	case "Guru":
		return unicode.Gurmukhi
	case "Taml":
		return unicode.Tamil
	case "Telu":
		return unicode.Telugu
	case "Mlym":
		return unicode.Malayalam
	case "Knda":
		return unicode.Kannada
	case "Orya":
		return unicode.Oriya
	case "Khmr":
		return unicode.Khmer
	case "Laoo":
		return unicode.Lao
	case "Geor":
		return unicode.Georgian
	case "Armn":
		return unicode.Armenian
	case "Sinh":
		return unicode.Sinhala
	case "Gujr":
		return unicode.Gujarati
	case "Mymr":
		return unicode.Myanmar
	case "Tibt":
		return unicode.Tibetan
	default:
		return nil
	}
}

// hasTargetLanguageCharacteristics 检查文本是否具有目标语言特征
func (t *Translator) hasTargetLanguageCharacteristics(text string, targetLang types.StandardLanguageCode) bool {
	var totalLetters, hanCount, kanaCount, hangulCount, latinCount int
	for _, r := range text {
		if unicode.IsLetter(r) {
			totalLetters++
		}
		if unicode.Is(unicode.Han, r) {
			hanCount++
		}
		if unicode.Is(unicode.Hiragana, r) || unicode.Is(unicode.Katakana, r) {
			kanaCount++
		}
		if unicode.Is(unicode.Hangul, r) {
			hangulCount++
		}
		if unicode.Is(unicode.Latin, r) {
			latinCount++
		}
	}

	meta, ok := types.LookupLanguage(targetLang)
	script := meta.Script
	if !ok {
		switch targetLang {
		case types.LanguageNameSimplifiedChinese, types.LanguageNameTraditionalChinese:
			script = "Han"
		case types.LanguageNameJapanese:
			script = "Jpan"
		case types.LanguageNameKorean:
			script = "Hang"
		case types.LanguageNameEnglish:
			script = "Latn"
		}
	}

	switch script {
	case "Han":
		return hanCount > 0
	case "Jpan":
		if kanaCount == 0 && hanCount == 0 {
			return false
		}
		if ContainsSimplifiedChineseOnlyRune(text) {
			return false
		}
		if kanaCount == 0 && hanCount >= 6 {
			return false
		}
		return true
	case "Hang":
		return hangulCount > 0 && hanCount == 0
	case "Latn":
		return latinCount > 0 && hanCount == 0 && kanaCount == 0 && hangulCount == 0 && latinCount*2 >= totalLetters
	default:
		if table := unicodeScriptTable(script); table != nil {
			scriptCount := 0
			for _, r := range text {
				if unicode.Is(table, r) {
					scriptCount++
				}
			}
			return scriptCount > 0 && hanCount == 0
		}
		return hanCount == 0
	}
}

// enhanceTranslationPrompt 增强翻译提示词
