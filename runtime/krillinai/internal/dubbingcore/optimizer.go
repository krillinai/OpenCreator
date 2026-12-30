package dubbingcore

import (
	"encoding/json"
	"fmt"
	util "krillin-ai/internal/jsonvalue"
	"krillin-ai/internal/types"
	"math"
	"strings"
	"unicode/utf8"
)

const MeasuredRewriteQualityTargetRatio = 1.05

func MergePrompt(left, right PlanItem, lang types.StandardLanguageCode) string {
	prompt := fmt.Sprintf(`判断下面相邻的两条字幕合在一个配音单元中是否更自然。
程序已根据实测配音时长确认存在时间问题；你只判断语义和自然停顿。只有两段属于同一个未完意群，或者第二段是极短的动作延续、重复指令，明确依赖前一句，即使前一句有句号，连起来口播更自然时才回答 true。两段目标语原样连读后还必须语法通顺、意思完整；若缺少必要谓语或衔接词、重复同一意思，或与源语事实冲突，回答 false。两个各自完整且独立的句子、话题相关但并无指代依赖，或两段之间有明显停顿，必须回答 false。不要因为字幕短就合并，不要改写任何文本。
只输出 JSON：{"merge":true} 或 {"merge":false}
目标语言：%s（%s）
两段间隔：%.3f 秒
第一段源语：%s
第一段目标语：%s
第二段源语：%s
第二段目标语：%s`, types.GetStandardLanguageName(lang), lang, right.OriginalStart-left.OriginalEnd, left.SourceText, left.SpokenText, right.SourceText, right.SpokenText)
	return prompt
}
func ParseMerge(response string) (bool, error) {
	var output struct {
		Merge bool `json:"merge"`
	}
	if err := json.Unmarshal([]byte(util.ExtractJSONObject(response, "merge")), &output); err != nil {
		return false, err
	}
	return output.Merge, nil
}

func OptimizerTextIsShorter(candidate, current string) bool {
	return utf8.RuneCountInString(NormalizeOptimizerText(candidate)) < utf8.RuneCountInString(NormalizeOptimizerText(current))
}

func RewriteCharacterBudget(text string, targetSeconds, actualSeconds float64) int {
	currentLength := SubtitleLength(text)
	if currentLength <= 1 || targetSeconds <= 0 || actualSeconds <= 0 {
		return MaxInt(1, currentLength)
	}
	budget := int(math.Floor(float64(currentLength) * targetSeconds / actualSeconds))
	if budget >= currentLength {
		budget = currentLength - 1
	}
	return MaxInt(1, budget)
}

func MaxInt(left, right int) int {
	if left > right {
		return left
	}
	return right
}

func NormalizeOptimizerText(text string) string {
	text = strings.TrimSpace(text)
	text = strings.ReplaceAll(text, "\r", " ")
	text = strings.ReplaceAll(text, "\n", " ")
	return strings.Join(strings.Fields(text), " ")
}
