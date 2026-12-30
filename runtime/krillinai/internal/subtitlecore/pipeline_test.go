package subtitlecore

import (
	"context"
	"errors"
	"krillin-ai/internal/types"
	"strings"
	"testing"
)

func TestSeparateSourceAndTargetLimits(t *testing.T) {
	cfg := Config{MaxSourceCharacters: 16, MaxTargetCharacters: 36, HardSourceCharacters: 18, HardTargetCharacters: 40}
	if !cfg.fitsPair(strings.Repeat("文", 18), strings.Repeat("a", 40), 60) ||
		cfg.fitsPair(strings.Repeat("文", 19), "word", 60) || cfg.fitsPair("文", strings.Repeat("a", 41), 60) {
		t.Fatal("portrait limits")
	}
	if !(Config{}).fitsPair(strings.Repeat("文", 65), "word", 60) || (Config{}).fitsPair("文", strings.Repeat("a", 66), 60) {
		t.Fatal("desktop tolerance")
	}
}

func TestOutputBudgetAndCancellation(t *testing.T) {
	cfg := Config{MaxOutputTokens: 4096}
	if cfg.outputBudget() != 3250 || New(nil, cfg).tokens(8192) != 4096 {
		t.Fatal("token budget")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	engine := New(mockChat(func(string) (string, error) { t.Fatal("called after abort"); return "", context.Canceled }), cfg)
	_, err := engine.Run(ctx, &types.TranscriptionData{Text: "hello", Words: []types.Word{{Text: "hello", End: 1}}}, "en", "fr", 1, nil)
	if !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestMissingRunesAreInterpolated(t *testing.T) {
	text := "a" + strings.Repeat("文", 30) + "z"
	words := AlignedVttWordsFromTranscription(&types.TranscriptionData{Text: text, Words: []types.Word{{Text: "a", End: 1}, {Text: "z", Start: 4, End: 5}}}, 0, 5)
	if len(words) != 32 || words[1].Start != "00:00:01,000" || words[30].End != "00:00:04,000" {
		t.Fatalf("unexpected interpolation: %d", len(words))
	}
}

type mockChat func(string) (string, error)

func (f mockChat) ChatCompletion(prompt string) (string, error) { return f(prompt) }

func TestAlignedTranscriptAndPairedTimings(t *testing.T) {
	text := "今天学习新的知识"
	var words []types.Word
	for i, char := range []rune(text) {
		if i != 4 {
			words = append(words, types.Word{Text: string(char), Start: float64(i), End: float64(i + 1)})
		}
	}
	data := &types.TranscriptionData{Text: text, Words: words}
	chat := mockChat(func(prompt string) (string, error) {
		if strings.Contains(prompt, `"max_source_characters":16,"max_fullwidth_chars"`) &&
			strings.Contains(prompt, `"max_target_characters":36`) {
			return `{"sentences":[{"sentence_id":"1","segments":[{"source":"今天学习新的知识","target":"Learn something new today."}]}]}`, nil
		}
		return `{"corrections":[]}`, nil
	})
	tr := New(chat, Config{MaxOutputTokens: 4096, MaxSourceCharacters: 16, MaxTargetCharacters: 36, HardSourceCharacters: 18, HardTargetCharacters: 40})
	result, err := tr.Run(context.Background(), data, "zh_cn", "en", 8, nil)
	if err != nil || len(result) != 1 || result[0].Source != text || result[0].Target != "Learn something new today." || result[0].EndMS != 8000 {
		t.Fatalf("unexpected result %#v, %v", result, err)
	}
}
