package dubbingcore

import (
	"context"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"

	"krillin-ai/internal/types"
)

// Request contains only text and timings. The host owns audio and billable calls.
type Request struct {
	Language      types.StandardLanguageCode
	Cues          []InputCue
	Plan          []PlanItem
	TailLimit     float64
	Round         int
	PassMode      string
	Only          []string
	ForceCompress bool
	Response      string
	Items         []BatchAdaptItemInput
	Durations     map[string]float64
	Feedback      map[string]*BatchAdaptFeedback
}

type InputCue struct {
	StartSec, EndSec                float64
	SourceText, TargetText          string
	SentenceID, SubSegmentIndex     int
	ProtectedBefore, ProtectedAfter bool
}

type Unit struct {
	PlanItem
	SkipTTS bool `json:"skipTts"`
}

type Batch struct {
	Prompt string                `json:"prompt"`
	Items  []BatchAdaptItemInput `json:"items"`
}

type Merge struct {
	Left     string   `json:"left"`
	Right    string   `json:"right"`
	Prompt   string   `json:"prompt"`
	Combined PlanItem `json:"combined"`
}

func silent(text string) bool {
	return strings.IndexFunc(CleanTextForSpeech(text), func(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }) < 0
}

func (r Request) units() ([]Unit, error) {
	cues := make([]Cue, len(r.Cues))
	meta := make([]alignmentCueRecord, len(cues))
	for i, c := range r.Cues {
		text := strings.TrimSpace(c.TargetText)
		if text == "" {
			text = c.SourceText
		}
		cues[i] = Cue{i + 1, c.StartSec, c.EndSec, text}
		m := alignmentCueRecord{GlobalSentence: c.SentenceID, SubSegmentIndex: c.SubSegmentIndex, SourceText: c.SourceText, ProtectedBefore: c.ProtectedBefore, ProtectedAfter: c.ProtectedAfter}
		if c.SentenceID <= 0 {
			m.GlobalSentence = -i - 1
		}
		if i > 0 {
			prev := &meta[i-1]
			if m.ProtectedBefore || prev.ProtectedAfter || math.Round((c.StartSec-cues[i-1].End)*1000) >= types.ProtectedPauseGapMS {
				m.ProtectedBefore, prev.ProtectedAfter = true, true
			}
			if m.GlobalSentence == prev.GlobalSentence {
				m.SubSegmentIndex = max(m.SubSegmentIndex, prev.SubSegmentIndex)
				if m.ProtectedBefore {
					m.SubSegmentIndex = max(m.SubSegmentIndex, prev.SubSegmentIndex+1)
				}
			}
		}
		meta[i] = m
	}
	plan, err := NewPlanner(DefaultConfig(), nil).PlanAligned(context.Background(), cues, &AlignmentManifestRecord{Cues: meta}, r.Language)
	if err != nil {
		return nil, err
	}
	out := make([]Unit, len(plan))
	seen := make(map[string]bool)
	for i, p := range plan {
		// An edited project may reuse a sentence key after an intervening cue.
		if seen[p.UnitID] {
			p.UnitID = "C" + strconv.Itoa(p.CueIndexes[0]) + "_0"
		}
		seen[p.UnitID] = true
		out[i] = Unit{p, silent(p.SpokenText)}
		if out[i].SkipTTS {
			out[i].SpokenText = ""
		}
	}
	return out, nil
}

func (r Request) batches() ([]Batch, error) {
	cfg := DefaultConfig()
	ceiling := CompressTriggerCeiling(cfg.SpeedMax)
	pass := AdaptPassBidirectional
	switch r.PassMode {
	case "", "bidirectional":
	case "post_reborrow_compress":
		pass = AdaptPassPostReborrowCompress
	case "hard_overrun_rescue":
		pass = AdaptPassHardOverrunRescue
	default:
		return nil, errors.New("unknown_adapt_pass")
	}
	indices, modes, initial := AdaptTargets(r.Plan, pass, cfg.SpeedMin, cfg.SpeedMax, ceiling, MaxLLMRounds)
	allowed := map[string]bool{}
	for _, id := range r.Only {
		allowed[id] = true
	}
	if r.ForceCompress {
		indices = nil
		modes = map[int]string{}
		for i, p := range r.Plan {
			if allowed[p.UnitID] {
				indices = append(indices, i)
				modes[i] = "compress"
			}
		}
	}
	items := []BatchAdaptItemInput{}
	for _, i := range indices {
		p := r.Plan[i]
		if !allowed[p.UnitID] || silent(p.SpokenText) {
			continue
		}
		ref, dur := p.SpokenText, p.ActualDuration
		fb := r.Feedback[p.UnitID]
		if fb == nil {
			fb = initial[i]
		}
		if fb != nil && fb.MeasuredMS > 0 && fb.PreviousCandidate != "" {
			ref, dur = fb.PreviousCandidate, float64(fb.MeasuredMS)/1000
		}
		item := AdaptInput(r.Plan, i, modes[i], ref, dur, r.Round, r.Language, ceiling, cfg.SpeedMin, fb)
		item.EstimatedMS = int64(math.Round(p.EstimatedDuration * 1000))
		item.TargetCharBudget = TargetSpeechCharBudget(item.TargetWindowMS, r.Language, false)
		items = append(items, item)
	}
	out := []Batch{}
	for len(items) > 0 {
		n := min(MvpBatchSize, len(items))
		prompt, err := BatchPrompt(items[:n], r.Language, r.Round)
		if err != nil {
			return nil, err
		}
		out = append(out, Batch{prompt, items[:n]})
		items = items[n:]
	}
	return out, nil
}

type Decision struct {
	Text     string              `json:"text,omitempty"`
	Missing  bool                `json:"missing,omitempty"`
	Adopt    bool                `json:"adopt"`
	Feedback *BatchAdaptFeedback `json:"feedback,omitempty"`
}

var dottedAcronym = regexp.MustCompile(`\b[A-Z]\.\d+\b`)

// Keep the web editor's additional constraints without changing desktop validation.
func dialogueRejection(p PlanItem, text string, lang types.StandardLanguageCode) string {
	switch {
	case text == "":
		return "missing_candidate"
	case text == p.SpokenText:
		return "unchanged: NEVER repeat current_text verbatim"
	case silent(text):
		return "silent_candidate"
	case utf8.RuneCountInString(text) > 1000:
		return "candidate_too_long"
	}
	if err := ValidateRewriteCandidate(p.SourceText, p.OriginalText, text, lang); err != nil {
		return err.Error()
	}
	if len(ExtractNormalizedNumbers(text, lang)) != len(ExtractNormalizedNumbers(p.OriginalText, lang)) {
		return "number_count_mismatch"
	}
	for _, token := range dottedAcronym.FindAllString(p.OriginalText, -1) {
		if !strings.Contains(strings.ToUpper(text), token) {
			return "missing_acronym:" + token
		}
	}
	return ""
}

func durationFeedback(reason, mode string, duration, limit float64) string {
	measuredMS, limitMS := math.Round(duration*1000), math.Round(limit*1000)
	change := math.Ceil(math.Abs(duration-limit) / math.Max(.001, duration) * 100)
	if mode == "compress" && duration > limit {
		return fmt.Sprintf("%s: measured %.0fms still exceeds max_allowed_1x_ms %.0fms (must cut ~%.0f%% more)", reason, measuredMS, limitMS, change)
	}
	if mode == "expand" && duration < limit {
		return fmt.Sprintf("%s: measured %.0fms still below min_target_1x_ms %.0fms (need ~%.0f%% fuller phrasing)", reason, measuredMS, limitMS, change)
	}
	return reason
}

func (r Request) validate() (map[string]Decision, error) {
	proposed, err := ParseBatch(r.Response)
	if err != nil {
		return nil, err
	}
	requested := map[string]string{}
	for _, item := range r.Items {
		requested[item.UnitID] = item.Mode
	}
	cfg := DefaultConfig()
	ceiling := CompressTriggerCeiling(cfg.SpeedMax)
	out := map[string]Decision{}
	for i, p := range r.Plan {
		id := p.UnitID
		mode, ok := requested[id]
		if !ok {
			continue
		}
		text := proposed[id]
		expandWin, borrWin := EffectiveExpandWindow(r.Plan, i, ceiling), BorrowedWindowDuration(p)
		limit := borrWin * ceiling
		if mode == "expand" {
			limit = expandWin * cfg.SpeedMin
		}
		rejection := dialogueRejection(p, text, r.Language)
		if rejection == "" && mode == "compress" && r.PassMode != "" &&
			utf8.RuneCountInString(text) >= utf8.RuneCountInString(p.SpokenText) &&
			EstimateSpokenUnits(text, r.Language) >= EstimateSpokenUnits(p.SpokenText, r.Language) {
			rejection = "not_shorter: reduce spoken length"
		}
		if rejection != "" {
			out[id] = Decision{Missing: text == "", Feedback: &BatchAdaptFeedback{PreviousCandidate: text,
				Outcome: durationFeedback(rejection, mode, p.ActualDuration, limit)}}
			continue
		}
		d := Decision{Text: text}
		if measured := r.Durations[id]; measured > 0 {
			candidate := p
			candidate.ActualDuration = measured
			adopt, retry, reason := AssessCandidate(r.Plan, i, candidate, mode, expandWin, borrWin, ceiling, cfg.SpeedMin)
			d.Adopt = adopt
			if retry {
				if adopt {
					reason = map[string]string{"compress": "still_too_long", "expand": "still_too_short"}[mode]
				}
				outcome := durationFeedback(reason, mode, measured, limit)
				if r.PassMode == "hard_overrun_rescue" && measured > borrWin*cfg.SpeedMax {
					outcome = fmt.Sprintf("hard_overrun_blocker: hard limit %.0fms, %s; NEVER repeat current_text", math.Round(borrWin*cfg.SpeedMax*1000), outcome)
				}
				d.Feedback = &BatchAdaptFeedback{PreviousCandidate: text, MeasuredMS: int64(math.Round(measured * 1000)), Outcome: outcome}
			}
		}
		out[id] = d
	}
	return out, nil
}

func (r Request) merges() []Merge {
	cfg := DefaultConfig()
	out := []Merge{}
	seen := map[int]bool{}
	for i, p := range r.Plan {
		if p.ActualDuration <= BorrowedWindowDuration(p)*cfg.SpeedMax+timelineComparisonEpsilon {
			continue
		}
		choices, _ := MergeCandidates(r.Plan, i, cfg, r.Language)
		for _, pair := range choices {
			left, right := r.Plan[pair.Left], r.Plan[pair.Right]
			if seen[pair.Left] || silent(left.SpokenText) || silent(right.SpokenText) {
				continue
			}
			seen[pair.Left] = true
			combined := Combine(left, right)
			combined.ProtectedAfter = right.ProtectedAfter
			out = append(out, Merge{left.UnitID, right.UnitID, MergePrompt(left, right, r.Language), combined})
		}
	}
	return out
}

func (r Request) Execute(method string) (any, error) {
	switch method {
	case "planDubbingUnits":
		return r.units()
	case "allocateDubbingBorrowing":
		e := NewStatisticalEstimator()
		for _, p := range r.Plan {
			if p.EstimatedDuration > 0 && p.ActualDuration > 0 && !silent(p.SpokenText) {
				estimated, _, err := e.Estimate(p.SpokenText, r.Language)
				if err != nil {
					return nil, err
				}
				e.Calibrate(r.Language, estimated, p.ActualDuration)
			}
		}
		for i := range r.Plan {
			p := &r.Plan[i]
			p.EstimatedDuration, p.EstimateConfidence, _ = e.Estimate(p.SpokenText, r.Language)
		}
		return AllocateSafeBorrowing(r.Plan, r.TailLimit), nil
	case "buildBatchRewritePrompts":
		return r.batches()
	case "validateBatchRewrite":
		return r.validate()
	case "planStubbornMerges":
		if r.Response != "" {
			return ParseMerge(r.Response)
		}
		return r.merges(), nil
	case "fitDubbingTimeline":
		out, _, err := FitSegmentsWithConfig(r.Plan, DefaultConfig())
		return out, err
	}
	return nil, errors.New("unknown_dubbing_method")
}
