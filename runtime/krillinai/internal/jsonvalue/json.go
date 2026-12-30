package jsonvalue

import (
	"encoding/json"
	"regexp"
	"strings"
)

// ExtractJSONObject 从大模型返回的文本中提取顶层带有 requiredKey 字段的 JSON 对象。
// 本地模型（如通过 Ollama 运行的 llama3.1）经常在 JSON 前后附带对话式说明，
// 或在 } 、] 之前多输出一个逗号，这两种情况都会让 encoding/json 解析失败。
// 说明里还可能带上示例或解释用的 JSON（如 {} 或 {"note":"..."}），
// 因此这里扫描所有完整 JSON 值，跳过空的示例；多个有效回答则保留原始输入，
// 让调用方走现有的解析错误路径，而不是猜测一个结果。
func ExtractJSONObject(response, requiredKey string) string {
	trimmed := strings.TrimSpace(response)
	var selected string

	for offset := 0; offset < len(trimmed); {
		value, end, ok := extractFirstJSONValue(trimmed, offset)
		if !ok {
			break
		}
		if hasTopLevelKey(value, requiredKey) {
			if selected != "" {
				return trimmed
			}
			selected = value
		}
		offset = end
	}

	if selected != "" {
		return selected
	}
	return CleanMarkdownCodeBlock(response)
}

// extractFirstJSONValue 从 from 开始找到第一个 { 或 [，按嵌套深度取到匹配的结束符，
// 返回该 JSON 值、它在 s 中结束后的下一个位置，以及是否找到完整结构。
// 扫描会跳过字符串字面量中的内容，因此正文里的括号、引号和逗号不会被破坏。
// 结构不完整（缺少结束符）时不做猜测。
func extractFirstJSONValue(s string, from int) (string, int, bool) {
	start := strings.IndexAny(s[from:], "{[")
	if start < 0 {
		return "", len(s), false
	}
	start += from

	var depth int
	var inString, escaped bool
	for i := start; i < len(s); i++ {
		c := s[i]

		if inString {
			switch {
			case escaped:
				escaped = false
			case c == '\\':
				escaped = true
			case c == '"':
				inString = false
			}
			continue
		}

		switch c {
		case '"':
			inString = true
		case '{', '[':
			depth++
		case '}', ']':
			depth--
		}

		if depth == 0 {
			return StripJSONTrailingCommas(s[start : i+1]), i + 1, true
		}
	}

	return "", len(s), false
}

// hasTopLevelKey 判断 value 是不是顶层含有 key 字段的 JSON 对象。
// 数组、标量以及解析失败的内容都不算，嵌套在下层的同名字段也不算。
func hasTopLevelKey(value, key string) bool {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal([]byte(value), &fields); err != nil {
		return false
	}
	field, ok := fields[key]
	if !ok {
		return false
	}
	valueText := strings.TrimSpace(string(field))
	return valueText != "null" && valueText != "[]"
}

var fenceLangPattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_+.-]*\b`)

// 清理 Markdown 的 ```json 标记
// 若回复中存在围栏代码块，则只取第一个围栏代码块的内容，
// 避免把大模型在代码块前后的说明性文字（如"以下是分割后的结果："）一起交给 JSON 解析器
func CleanMarkdownCodeBlock(response string) string {
	if block, ok := extractFencedBlock(response); ok {
		return block
	}
	re := regexp.MustCompile("(?m)^```(json|[a-zA-Z]*)?\n?|```$")
	cleaned := re.ReplaceAllString(response, "")
	return strings.TrimSpace(cleaned)
}

// 提取回复中第一个围栏代码块的内容，回复中没有围栏代码块时返回 false
func extractFencedBlock(response string) (string, bool) {
	lines := strings.Split(response, "\n")
	open := -1
	for i, line := range lines {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			open = i
			break
		}
	}
	if open < 0 {
		return "", false
	}

	// 开栏行 ```lang 之后的内容：只有语言标记时不算正文，其余情况视为正文首行
	body := []string{unwrapFenceInfo(strings.TrimSpace(lines[open]))}
	for _, line := range lines[open+1:] {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			return strings.TrimSpace(strings.Join(body, "\n")), true
		}
		body = append(body, line)
	}
	// 没有闭合的围栏，取剩余全部内容
	return strings.TrimSpace(strings.Join(body, "\n")), true
}

// 取掉围栏开栏行的 ``` 前缀，语言标记返回空字符串，其余内容视为正文首行
func unwrapFenceInfo(line string) string {
	info := strings.TrimSpace(strings.TrimPrefix(line, "```"))
	if m := fenceLangPattern.FindStringSubmatch(info); m != nil {
		return strings.TrimSpace(info[len(m[0]):])
	}
	return info
}

// StripJSONTrailingCommas 移除 JSON 中对象或数组结尾的多余逗号，如 {"a": 1,} -> {"a": 1}
// 字符串字面量内部的逗号会被保留
func StripJSONTrailingCommas(jsonText string) string {
	if !strings.Contains(jsonText, ",") {
		return jsonText
	}
	var out strings.Builder
	out.Grow(len(jsonText))
	inString := false
	escaped := false
	for i := 0; i < len(jsonText); i++ {
		c := jsonText[i]
		if inString {
			out.WriteByte(c)
			switch {
			case escaped:
				escaped = false
			case c == '\\':
				escaped = true
			case c == '"':
				inString = false
			}
			continue
		}
		if c == '"' {
			inString = true
			out.WriteByte(c)
			continue
		}
		if c == ',' && closesAfterWhitespace(jsonText, i+1) {
			continue
		}
		out.WriteByte(c)
	}
	return out.String()
}

// 判断 from 处开始跳过空白后是否遇到 } 或 ]，即当前位置的逗号是否多余
func closesAfterWhitespace(jsonText string, from int) bool {
	for i := from; i < len(jsonText); i++ {
		switch jsonText[i] {
		case ' ', '\t', '\n', '\r', ',':
			continue
		case '}', ']':
			return true
		default:
			return false
		}
	}
	return false
}
