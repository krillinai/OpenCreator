package util

import "krillin-ai/internal/jsonvalue"

func ExtractJSONObject(response, requiredKey string) string {
	return jsonvalue.ExtractJSONObject(response, requiredKey)
}
func CleanMarkdownCodeBlock(response string) string {
	return jsonvalue.CleanMarkdownCodeBlock(response)
}
func StripJSONTrailingCommas(response string) string {
	return jsonvalue.StripJSONTrailingCommas(response)
}
