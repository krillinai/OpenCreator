package dubbing

import (
	core "krillin-ai/internal/dubbingcore"

	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"

	"krillin-ai/internal/types"
	"os"
	"strings"
)

type Planner struct{ *core.Planner }

func NewPlanner(cfg Config, estimator DurationEstimator) *Planner {
	return &Planner{core.NewPlanner(cfg, estimator)}
}
func loadValidatedAlignmentManifest(alignmentPath, targetSRTPath string, cues []Cue) (*alignmentManifestRecord, bool) {
	if strings.TrimSpace(alignmentPath) == "" || strings.TrimSpace(targetSRTPath) == "" {
		return nil, false
	}
	rawAlign, err := os.ReadFile(alignmentPath)
	if err != nil {
		return nil, false
	}
	var manifest alignmentManifestRecord
	if err := json.Unmarshal(rawAlign, &manifest); err != nil {
		return nil, false
	}
	if manifest.Version != 1 || len(manifest.Cues) == 0 || len(manifest.Cues) != len(cues) {
		return nil, false
	}
	rawSRT, err := os.ReadFile(targetSRTPath)
	if err != nil {
		return nil, false
	}
	sum := sha256.Sum256(rawSRT)
	if hex.EncodeToString(sum[:]) != manifest.TargetSRTSha256 {
		return nil, false
	}
	for i, c := range cues {
		mc := manifest.Cues[i]
		if mc.CueIndex != c.Index || strings.Join(strings.Fields(mc.TargetText), " ") != strings.Join(strings.Fields(c.Text), " ") {
			return nil, false
		}
	}
	return &manifest, true
}

// PlanWithAlignment builds sentence-level synthesis units when dubbing_alignment.json
// matches the exact target SRT SHA-256 and cues, and safely falls back per cue otherwise.
func (p *Planner) PlanWithAlignment(ctx context.Context, cues []Cue, alignmentPath, targetSRTPath string, language types.StandardLanguageCode) ([]PlanItem, error) {

	manifest, _ := loadValidatedAlignmentManifest(alignmentPath, targetSRTPath, cues)
	return p.PlanAligned(ctx, cues, manifest, language)
}
