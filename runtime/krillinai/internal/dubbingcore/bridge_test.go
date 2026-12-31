package dubbingcore

import (
	"strings"
	"testing"
)

func TestUnitsAndPause(t *testing.T) {
	r := Request{Language: "en", Cues: []InputCue{
		{SentenceID: 1, TargetText: "A®", EndSec: 1}, {SentenceID: 1, TargetText: "test", StartSec: 1, EndSec: 2},
		{SentenceID: 1, TargetText: "(music)", StartSec: 2.4, EndSec: 3}, {StartSec: 3, EndSec: 4, TargetText: "Hi"},
		{StartSec: 4, EndSec: 5, TargetText: "there"},
	}}
	u, err := r.units()
	if err != nil || len(u) != 4 || u[0].SpokenText != "A test" || !u[0].ProtectedAfter || !u[1].ProtectedBefore || !u[1].SkipTTS {
		t.Fatal(u, err)
	}
	for _, p := range u {
		r.Plan = append(r.Plan, p.PlanItem)
	}
	for i := range r.Plan {
		r.Plan[i].ActualDuration = 1
	}
	r.Plan[0].ActualDuration = 2.3
	plan := AllocateSafeBorrowing(r.Plan, 5)
	if plan[0].TrailBorrow != 0 {
		t.Fatal(plan)
	}
	plan[0].ProtectedAfter = false
	plan[1].ProtectedBefore = false
	if AllocateSafeBorrowing(plan, 5)[0].TrailBorrow != 0.25 {
		t.Fatal(plan)
	}
	fitted, _, err := FitSegments(plan)
	if err != nil {
		t.Fatal(err)
	}
	for i, p := range fitted {
		if p.SpeedFactor < .9 || p.SpeedFactor > 1.1 || i > 0 && p.NewStart < fitted[i-1].NewEnd {
			t.Fatal(p)
		}
	}
}

func TestBatchModesAndGuard(t *testing.T) {
	r := Request{Language: "en", Round: 1}
	for i, id := range []string{"a", "b", "c", "d", "e", "f", "g", "h"} {
		d := 1.3
		if i > 3 {
			d = .5
		}
		r.Plan = append(r.Plan, PlanItem{UnitID: id, OriginalText: "Never drop 42", SpokenText: "Never drop 42", OriginalStart: float64(i), OriginalEnd: float64(i + 1), ActualDuration: d})
		r.Only = append(r.Only, id)
	}
	b, err := r.batches()
	if err != nil || len(b) != 2 || len(b[0].Items) != 6 || len(b[1].Items) != 2 || !strings.Contains(b[0].Prompt, `"mode":"expand"`) || b[0].Items[0].Mode != "compress" {
		t.Fatal(b, err)
	}
	r.Items = b[0].Items
	r.Response = `{"items":[{"unit_id":"a","target_text":"Drop 42"},{"unit_id":"b","target_text":"Never drop 12"},{"unit_id":"c","target_text":"Never lose 42"}]}`
	d, err := r.validate()
	if err != nil || d["a"].Text != "" || d["b"].Text != "" || d["c"].Text == "" {
		t.Fatal(d, err)
	}
}

func TestMergeBoundaries(t *testing.T) {
	r := Request{Language: "en", Plan: []PlanItem{{UnitID: "A", CueIndexes: []int{1}, SpokenText: "please", OriginalEnd: 1, ActualDuration: 1.3}, {UnitID: "B", CueIndexes: []int{2}, SpokenText: "stay", OriginalStart: 1, OriginalEnd: 2, ActualDuration: .5}}}
	if m := r.merges(); len(m) != 1 || m[0].Combined.SpokenText != "please stay" {
		t.Fatal(m)
	}
	r.Plan[1].ProtectedBefore = true
	if len(r.merges()) != 0 {
		t.Fatal("protected boundary")
	}
}

func TestMeasuredRescuePasses(t *testing.T) {
	for _, text := range []string{"Wait one second", "Wait 1 second"} {
		if nums := ExtractNormalizedNumbers(text, "en"); len(nums) != 1 || nums[0] != "1" {
			t.Fatal(text, nums)
		}
	}
	r := Request{Language: "en", Round: 1, Only: []string{"A"}, Plan: []PlanItem{{
		UnitID: "A", OriginalText: "Step one: close the book.", SpokenText: "Step one: close the book.",
		OriginalEnd: 1, ActualDuration: 1.5, RewriteAttempts: 1,
	}}}
	for _, pass := range []string{"bidirectional", "post_reborrow_compress", "hard_overrun_rescue"} {
		r.PassMode = pass
		if pass == "hard_overrun_rescue" {
			r.Round = 3
		}
		b, err := r.batches()
		if err != nil || len(b) != 1 || !strings.Contains(b[0].Prompt, "MUST be strictly shorter") {
			t.Fatal(b, err)
		}
		r.Items = b[0].Items
		if pass != "bidirectional" && !strings.Contains(b[0].Prompt, "must cut ~") {
			t.Fatal(b[0].Prompt)
		}
	}
	r.Response = `{"items":[{"unit_id":"A","target_text":"First, close the book."}]}`
	r.Durations = map[string]float64{"A": 1.2}
	d, err := r.validate()
	if err != nil || !d["A"].Adopt || d["A"].Feedback == nil || !strings.Contains(d["A"].Feedback.Outcome, "hard limit 1100ms") ||
		!strings.Contains(d["A"].Feedback.Outcome, "measured 1200ms still exceeds max_allowed_1x_ms 1085ms (must cut ~10% more)") {
		t.Fatal(d, err)
	}
	r.Response = `{"items":[{"unit_id":"A","target_text":"Third, close the book."}]}`
	d, err = r.validate()
	if err != nil || d["A"].Text != "" || !strings.Contains(d["A"].Feedback.Outcome, "number_mismatch") {
		t.Fatal(d, err)
	}
}
