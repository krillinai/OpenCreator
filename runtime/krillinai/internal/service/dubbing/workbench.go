package dubbing

import (
	"encoding/json"
	"fmt"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

const WorkbenchRequestFile = "dubbing_workbench_request.json"
const WorkbenchResultFile = "workbench.json"

type WorkbenchOptions struct {
	Duration   float64 `json:"duration"`
	Source     string  `json:"source"`
	SpeedLimit float64 `json:"speedLimit"`
}

type WorkbenchTrackSegment struct {
	Start  float64 `json:"start"`
	End    float64 `json:"end"`
	File   string  `json:"file"`
	Speed  float64 `json:"speed,omitempty"`
	Fitted string  `json:"fitted,omitempty"`
}

type WorkbenchTrackRequest struct {
	WorkbenchOptions
	Segments []WorkbenchTrackSegment `json:"segments"`
}

type workbenchGroup struct {
	Index         int     `json:"index"`
	Ready         bool    `json:"ready"`
	PlayedSeconds float64 `json:"playedSeconds,omitempty"`
}

func ReadWorkbenchOptions(dir string) (*WorkbenchOptions, error) {
	data, err := os.ReadFile(filepath.Join(dir, WorkbenchRequestFile))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var options WorkbenchOptions
	if err := json.Unmarshal(data, &options); err != nil {
		return nil, err
	}
	if !(options.Duration > 0) || !(options.SpeedLimit > 1 && options.SpeedLimit <= 2) {
		return nil, fmt.Errorf("invalid workbench duration or speed limit")
	}
	return &options, nil
}

func setWorkbenchWindows(cues []Cue, duration float64) error {
	sort.SliceStable(cues, func(i, j int) bool { return cues[i].Start < cues[j].Start })
	for i := range cues {
		cue := &cues[i]
		cue.Start = math.Max(0, cue.Start)
		cue.End = math.Min(cue.End, duration)
		if i+1 < len(cues) {
			cue.End = math.Min(cue.End, cues[i+1].Start)
		}
		if cue.End <= cue.Start {
			return fmt.Errorf("subtitle %d has no available dubbing window", cue.Index)
		}
	}
	return nil
}

func (r *Runner) assembleWorkbench(plan []PlanItem, segmentsDir string, options WorkbenchOptions) error {
	for _, item := range plan {
		if item.IssueState == IssueStateOverrun {
			return fmt.Errorf("workbench segment %d has unresolved overrun (needs_action_overrun)", item.Index)
		}
	}
	request := WorkbenchTrackRequest{WorkbenchOptions: options}
	groups := make([]workbenchGroup, 0, len(plan))
	if err := assembleAudioWithBounds(plan, segmentsDir, filepath.Join(segmentsDir, "accepted.wav"), r.deps.FFmpeg, r.deps.SpeechBounds); err != nil {
		return err
	}
	for _, item := range plan {
		file := fittedSegmentPath(segmentsDir, item.Index)
		seconds, err := util.GetAudioDuration(file)
		if err != nil {
			return err
		}
		groups = append(groups, workbenchGroup{Index: item.Index, Ready: true, PlayedSeconds: math.Min(seconds, item.NewEnd-item.NewStart)})
		request.Segments = append(request.Segments, WorkbenchTrackSegment{Start: item.NewStart, End: item.NewEnd, File: file})
	}
	if err := AssembleWorkbenchTrack(request, r.deps.OutputAudio, r.deps.FFmpeg); err != nil {
		return err
	}
	return writeJSON(filepath.Join(r.deps.Workdir, DubbingDirName, WorkbenchResultFile), groups)
}

// AssembleWorkbenchTrack keeps every fragment at its assigned video time.
// Fitted is set only when upgrading saved raw candidates from older results.
func AssembleWorkbenchTrack(request WorkbenchTrackRequest, output string, run CommandRunner) error {
	if !(request.Duration > 0) {
		return fmt.Errorf("invalid workbench audio duration")
	}
	if run == nil {
		run = defaultFFmpegRunner
	}
	dir, err := os.MkdirTemp(filepath.Dir(output), "workbench-track-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	var lines []string
	appendAudio := func(input []string, duration float64) error {
		if duration < 0.0001 {
			return nil
		}
		name := fmt.Sprintf("%d.wav", len(lines))
		args := append([]string{"-y"}, input...)
		args = append(args, "-vn", "-af", "apad", "-t", fmt.Sprintf("%.6f", duration), "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", filepath.Join(dir, name))
		if err := run(args); err != nil {
			return err
		}
		lines = append(lines, fmt.Sprintf("file '%s'", name))
		return nil
	}
	silence := []string{"-f", "lavfi", "-i", "anullsrc=channel_layout=mono:sample_rate=44100"}
	lastEnd := 0.0
	for _, segment := range request.Segments {
		if segment.Start < lastEnd-timelineComparisonEpsilon || segment.End <= segment.Start || segment.End > request.Duration+timelineComparisonEpsilon {
			return fmt.Errorf("invalid workbench audio window %.3f–%.3f", segment.Start, segment.End)
		}
		if err := appendAudio(silence, segment.Start-lastEnd); err != nil {
			return err
		}
		input := silence
		if segment.Fitted != "" {
			filter, err := buildAtempoFilter(segment.Speed)
			if err != nil {
				return err
			}
			if err := fitAudioSegment(segment.File, segment.Fitted, filter, run, util.GetSpeechBounds); err != nil {
				return err
			}
			segment.File = segment.Fitted
		}
		if segment.File != "" {
			input = []string{"-i", segment.File}
		} else if request.Source != "" {
			input = []string{"-ss", fmt.Sprintf("%.6f", segment.Start), "-i", request.Source}
		}
		if err := appendAudio(input, segment.End-segment.Start); err != nil {
			return err
		}
		lastEnd = segment.End
	}
	if err := appendAudio(silence, request.Duration-lastEnd); err != nil {
		return err
	}
	concat := filepath.Join(dir, "concat.txt")
	if err := os.WriteFile(concat, []byte(strings.Join(lines, "\n")+"\n"), 0600); err != nil {
		return err
	}
	return run([]string{"-y", "-f", "concat", "-safe", "1", "-i", concat, "-c:a", "copy", output})
}
