package dubbingcore

import (
	"context"
	"fmt"
	"krillin-ai/internal/types"
	"strings"
)

type alignmentCueRecord struct {
	CueIndex        int    `json:"cue_index"`
	GlobalSentence  int    `json:"global_sentence_id"`
	SubSegmentIndex int    `json:"sub_segment_index"`
	StartMS         int64  `json:"start_ms"`
	EndMS           int64  `json:"end_ms"`
	SourceText      string `json:"source_text,omitempty"`
	TargetText      string `json:"target_text"`
	ProtectedBefore bool   `json:"protected_before,omitempty"`
	ProtectedAfter  bool   `json:"protected_after,omitempty"`
}

type AlignmentManifestRecord struct {
	Version          int                  `json:"version"`
	TargetSRTSha256  string               `json:"target_srt_sha256"`
	TimingConfidence string               `json:"timing_confidence"`
	Cues             []alignmentCueRecord `json:"cues"`
}

func (p *Planner) PlanAligned(ctx context.Context, cues []Cue, manifest *AlignmentManifestRecord, language types.StandardLanguageCode) ([]PlanItem, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if manifest == nil {
		items, err := p.PlanContext(ctx, cues, language)
		if err != nil {
			return nil, err
		}
		for i := range items {
			items[i].UnitID = fmt.Sprintf("C%d_0", items[i].Index)
			items[i].SentenceID = i + 1
			items[i].SubSegmentIndex = 0
		}
		return items, nil
	}

	type groupKey struct {
		sentence int
		subSeg   int
	}
	plan := make([]PlanItem, 0, len(cues))
	i := 0
	nextUnitIdx := 1
	for i < len(cues) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		key := groupKey{sentence: manifest.Cues[i].GlobalSentence, subSeg: manifest.Cues[i].SubSegmentIndex}
		j := i + 1
		for j < len(cues) && manifest.Cues[j].GlobalSentence == key.sentence && manifest.Cues[j].SubSegmentIndex == key.subSeg {
			j++
		}
		grpCues := cues[i:j]
		grpMeta := manifest.Cues[i:j]

		cueIndexes := make([]int, len(grpCues))
		origTexts := make([]string, 0, len(grpCues))
		cleanTexts := make([]string, 0, len(grpCues))
		srcTexts := make([]string, 0, len(grpCues))
		for k, cue := range grpCues {
			cueIndexes[k] = cue.Index
			origTexts = append(origTexts, strings.TrimSpace(cue.Text))
			clean := CleanTextForSpeech(cue.Text)
			if clean != "" {
				cleanTexts = append(cleanTexts, clean)
			}
			if sTxt := strings.TrimSpace(grpMeta[k].SourceText); sTxt != "" {
				srcTexts = append(srcTexts, sTxt)
			}
		}

		origJoined := joinLanguageSegments(origTexts, language)
		cleanJoined := joinLanguageSegments(cleanTexts, language)
		if cleanJoined == "" {
			cleanJoined = origJoined
		}
		sourceJoined := strings.TrimSpace(strings.Join(srcTexts, " "))

		estimate, confidence, err := p.estimator.Estimate(cleanJoined, language)
		if err != nil {
			return nil, err
		}
		unitID := fmt.Sprintf("S%d_%d", key.sentence, key.subSeg)
		if key.sentence <= 0 {
			unitID = fmt.Sprintf("C%d_0", grpCues[0].Index)
		}
		plan = append(plan, PlanItem{
			Index:              nextUnitIdx,
			UnitID:             unitID,
			SentenceID:         key.sentence,
			SubSegmentIndex:    key.subSeg,
			CueIndexes:         cueIndexes,
			OriginalStart:      grpCues[0].Start,
			OriginalEnd:        grpCues[len(grpCues)-1].End,
			ProtectedBefore:    grpMeta[0].ProtectedBefore,
			ProtectedAfter:     grpMeta[len(grpMeta)-1].ProtectedAfter,
			TimingConfidence:   manifest.TimingConfidence,
			OriginalText:       origJoined,
			SourceText:         sourceJoined,
			CleanText:          cleanJoined,
			SpokenText:         cleanJoined,
			EstimatedDuration:  estimate,
			EstimateConfidence: confidence,
		})
		nextUnitIdx++
		i = j
	}
	return plan, nil
}

func joinLanguageSegments(parts []string, lang types.StandardLanguageCode) string {
	nonEmpty := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			nonEmpty = append(nonEmpty, trimmed)
		}
	}
	if len(nonEmpty) == 0 {
		return ""
	}
	if !types.LanguageUsesWordSpaces(lang) {
		return strings.Join(nonEmpty, "")
	}
	return strings.Join(nonEmpty, " ")
}
