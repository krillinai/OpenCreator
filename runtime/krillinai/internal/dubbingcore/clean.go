package dubbingcore

import (
	"regexp"
	"strings"
)

var (
	parenNoisePattern     = regexp.MustCompile(`(?i)[(（][^()（）]*(music|applause|laughter|laugh|noise|sound|silence|inaudible|掌声|音乐|笑声|噪音|静音)[^()（）]*[)）]`)
	latinAmpersandPattern = regexp.MustCompile(`([A-Za-z0-9])\s*&\s*([A-Za-z0-9])`)
	spacePattern          = regexp.MustCompile(`\s+`)
)

func CleanTextForSpeech(text string) string {
	text = parenNoisePattern.ReplaceAllString(text, "")
	text = strings.ReplaceAll(text, "®", "")
	text = strings.ReplaceAll(text, "™", "")
	text = strings.ReplaceAll(text, "©", "")
	text = strings.ReplaceAll(text, "——", "")
	text = strings.ReplaceAll(text, "--", "")
	for {
		next := latinAmpersandPattern.ReplaceAllString(text, "$1 and $2")
		if next == text {
			break
		}
		text = next
	}
	text = strings.ReplaceAll(text, "&", "")
	text = spacePattern.ReplaceAllString(text, " ")
	return strings.TrimSpace(text)
}

func IsSilenceOnlyText(text string) bool {
	return CleanTextForSpeech(text) == ""
}
