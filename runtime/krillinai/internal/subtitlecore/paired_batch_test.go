package subtitlecore

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func webConfig() Config {
	return Config{MaxOutputTokens: 4096, Parallelism: 3, MaxSourceCharacters: 16, HardSourceCharacters: 18, MaxTargetCharacters: 42, HardTargetCharacters: 48,
		RequestBytes: 32000, DeduplicateBatchContext: true, BatchLengthRepair: true}
}

func TestWebBatchBudgetAndContext(t *testing.T) {
	texts := make([]string, 26)
	timings := make([]SourceSpeechTiming, len(texts))
	for i := range texts {
		texts[i] = fmt.Sprintf("第%03d课今天学习如何做好充足的准备", i+1)
		timings[i] = SourceSpeechTiming{StartMS: 100, EndMS: 3100}
	}
	batches, err := webConfig().buildPairedTranslationBatchesWithGuide(texts, timings, "zh_cn", "en", 16, 12, nil)
	if err != nil || len(batches) != 3 || len(batches[0].Sentences) != 12 || len(batches[1].Sentences) != 12 {
		t.Fatalf("expected 12+12+2, got %d batches: %v", len(batches), err)
	}
	for i, s := range batches[1].Sentences {
		if (i == 0 && strings.Join(s.Before, "") != strings.Join(texts[10:12], "")) || (i != 0 && len(s.Before) != 0) ||
			(i == 11 && strings.Join(s.After, "") != strings.Join(texts[24:], "")) || (i != 11 && len(s.After) != 0) {
			t.Fatalf("incorrect boundary context: %+v", s)
		}
	}
	desktop, err := BuildPairedTranslationBatchesWithTimings(texts, timings, "zh_cn", "en", 16, 12)
	if err != nil || len(desktop) <= 3 || len(desktop[0].Sentences[1].Before) != 1 {
		t.Fatalf("desktop default changed: %v", err)
	}
}

func TestWebThreeConcurrentBatches(t *testing.T) {
	var calls atomic.Int32
	ready := make(chan struct{})
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	chat := mockChat(func(prompt string) (string, error) {
		if calls.Add(1) == 3 {
			close(ready)
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-ready:
		}
		var input PairedTranslationInput
		_, raw, _ := strings.Cut(prompt, "Input JSON:\n")
		if err := json.Unmarshal([]byte(raw), &input); err != nil {
			return "", err
		}
		s := input.Sentences[0]
		return fmt.Sprintf(`{"sentences":[{"sentence_id":%q,"segments":[{"source":%q,"target":"Ready."}]}]}`, s.ID, s.Text), nil
	})
	result, err := New(chat, webConfig()).TranslatePairedSentences(ctx, []string{"请准备", "请开始", "请继续"}, "zh_cn", "en", 16, 1, nil)
	if err != nil || len(result) != 3 || calls.Load() != 3 || result[2].ID != "3" {
		t.Fatalf("calls=%d result=%v err=%v", calls.Load(), result, err)
	}
}

func TestWebRepairRetriesOnlyMissingPairs(t *testing.T) {
	cfg := webConfig()
	cfg.MaxSourceCharacters, cfg.HardSourceCharacters = 42, 48
	cfg.MaxTargetCharacters, cfg.HardTargetCharacters = 16, 18
	const first = "Make sure you are prepared "
	const last = "before setting off tomorrow."
	input := PairedTranslationInput{MaxSourceChars: 42, MaxTargetChars: 16}
	var candidates []lengthCandidate
	for _, id := range []string{"1", "2"} {
		source := PairedTranslationSource{ID: id, Text: first + last}
		sentence := PairedSentence{ID: id, FullSource: source.Text, FullTarget: "请做好准备明天出发", Source: []string{source.Text}, Target: []string{"请做好准备明天出发"}}
		candidates = append(candidates, lengthCandidate{source, sentence})
	}
	calls := 0
	chat := mockChat(func(prompt string) (string, error) {
		calls++
		if !strings.Contains(prompt, "source: 42 (hard ceiling 48)") || !strings.Contains(prompt, "target: 16 (hard ceiling 18)") ||
			!strings.Contains(prompt, `"sentence_id":"2.1"`) || strings.Contains(prompt, `"sentence_id":"1.1"`) != (calls == 1) {
			t.Fatalf("incorrect repair prompt on call %d: %s", calls, prompt)
		}
		return fmt.Sprintf(`{"sentences":[{"sentence_id":"%d.1","segments":[{"source":%q,"target":"请做好准备"},{"source":%q,"target":"明天出发"}]}]}`, calls, first, last), nil
	})
	requests := map[string]int{}
	err := New(chat, cfg).repairLengths(context.Background(), input, candidates, requests, 2, func(PairedSentence, bool) error { return nil })
	if err != nil || calls != 2 || requests["1"] != 1 || requests["2"] != 2 {
		t.Fatalf("calls=%d requests=%v err=%v", calls, requests, err)
	}
	for _, c := range candidates {
		if c.sentence.LayoutFallback || len(c.sentence.Source) != 2 || strings.Join(c.sentence.Source, "") != c.source.Text {
			t.Fatalf("lost validated repair: %+v", c)
		}
	}
}

func TestWebBatchLengthRepair(t *testing.T) {
	input := PairedTranslationInput{MaxSourceChars: 16, MaxTargetChars: 42, Sentences: []PairedTranslationSource{
		{ID: "1", Text: "今天出发明天到达"}, {ID: "2", Text: "现在准备明天出发"}, {ID: "3", Text: "晚上好"},
	}}
	const first = "Make sure you are prepared "
	const last = "before setting off tomorrow."
	var repairs []string
	chat := mockChat(func(prompt string) (string, error) {
		if !strings.HasPrefix(prompt, "Split only") {
			if !strings.Contains(prompt, "42-character limit, prefer natural phrases around 21-31 characters") || strings.Contains(prompt, "60-character limit") {
				t.Error("stale length anchor")
			}
			return fmt.Sprintf(`{"sentences":[{"sentence_id":"1","segments":[{"source":"今天出发明天到达","target":%q}]},{"sentence_id":"2","segments":[{"source":"现在准备明天出发","target":%q}]},{"sentence_id":"3","segments":[{"source":"晚上好","target":"By night you're too drained to even talk."}]}]}`, first+last, first+last), nil
		}
		if !strings.Contains(prompt, "source: 16 (hard ceiling 18)") || !strings.Contains(prompt, "target: 42 (hard ceiling 48)") {
			t.Error("missing independent limits")
		}
		repairs = append(repairs, prompt)
		return fmt.Sprintf(`{"sentences":[{"sentence_id":"2.1","segments":[{"source":"现在准备","target":%q},{"source":"明天出发","target":%q}]},{"sentence_id":"1.1","segments":[{"source":"今天出发","target":%q},{"source":"明天到达","target":%q}]}]}`, first, last, first, last), nil
	})
	done := map[string]PairedSentence{}
	remaining, err := New(chat, webConfig()).TranslatePairedBatch(context.Background(), input, "zh_cn", "en", func(s PairedSentence, complete bool) error {
		if complete {
			done[s.ID] = s
		}
		return nil
	})
	if err != nil || len(remaining.Sentences) != 0 || len(repairs) != 1 || len(done) != 3 || len(done["3"].Source) != 1 {
		t.Fatalf("repairs=%d completed=%v err=%v", len(repairs), done, err)
	}
	for _, s := range input.Sentences[:2] {
		out := done[s.ID]
		if len(out.Source) != 2 || strings.Join(out.Source, "") != s.Text || strings.Join(out.Target, "") != first+last || out.LayoutFallback {
			t.Fatalf("invalid repair %+v", out)
		}
	}
}
