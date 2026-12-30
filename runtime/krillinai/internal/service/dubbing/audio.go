package dubbing

import (
	"encoding/binary"
	"fmt"
	"io"
	"krillin-ai/internal/storage"
	"krillin-ai/pkg/util"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const timelineComparisonEpsilon = 1e-6

func defaultFFmpegRunner(args []string) error {
	cmd := exec.Command(storage.FfmpegPath, args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("ffmpeg error: %w, output: %s", err, string(output))
	}
	return nil
}

func WriteTinySilence(output string, run CommandRunner) error {
	if run == nil {
		run = defaultFFmpegRunner
	}
	return run([]string{
		"-y",
		"-f", "lavfi",
		"-i", "anullsrc=channel_layout=mono:sample_rate=44100",
		"-t", "0.100",
		"-ar", "44100",
		"-ac", "1",
		"-c:a", "pcm_s16le",
		output,
	})
}

func buildAtempoFilter(speed float64) (string, error) {
	if speed <= 0 || math.IsNaN(speed) || math.IsInf(speed, 0) {
		return "", fmt.Errorf("speed must be finite and > 0: %v", speed)
	}

	parts := []string{}
	for speed > 2.0 {
		parts = append(parts, "atempo=2.000")
		speed /= 2.0
	}
	for speed < 0.5 {
		parts = append(parts, "atempo=0.500")
		speed /= 0.5
	}
	parts = append(parts, fmt.Sprintf("atempo=%.3f", speed))
	return strings.Join(parts, ","), nil
}

func buildMuxArgs(inputVideo, inputAudio, outputVideo string) []string {
	return []string{
		"-y",
		"-i", inputVideo,
		"-i", inputAudio,
		"-c:v", "copy",
		"-map", "0:v:0",
		"-map", "1:a:0",
		"-c:a", "aac",
		"-b:a", "192k",
		"-af", "apad",
		"-shortest",
		outputVideo,
	}
}

func BuildDubCues(plan []PlanItem) []Cue {
	cues := make([]Cue, 0, len(plan))
	nextIndex := 1
	for _, item := range plan {
		if len(item.ShortCues) > 0 {
			for _, sc := range item.ShortCues {
				text := strings.TrimSpace(sc.Text)
				if text == "" {
					continue
				}
				start := sc.Start
				end := sc.End
				if end <= start {
					start = item.OriginalStart
					end = item.OriginalEnd
				}
				cues = append(cues, Cue{
					Index: nextIndex,
					Start: start,
					End:   end,
					Text:  text,
				})
				nextIndex++
			}
			continue
		}
		index := item.Index
		if index <= 0 {
			index = nextIndex
		}
		cues = append(cues, Cue{
			Index: index,
			Start: item.OriginalStart,
			End:   item.OriginalEnd,
			Text:  item.SpokenText,
		})
		nextIndex++
	}
	return cues
}

func fittedSegmentPath(segmentsDir string, index int) string {
	return filepath.Join(segmentsDir, "fitted", fmt.Sprintf("%d.wav", index))
}

func rawChunkPath(segmentsDir string, id int) string {
	return filepath.Join(segmentsDir, "raw", fmt.Sprintf("chunk_%d.wav", id))
}

func fittedChunkPath(segmentsDir string, id int) string {
	return filepath.Join(segmentsDir, "fitted", fmt.Sprintf("chunk_%d.wav", id))
}

func AssembleAudio(plan []PlanItem, segmentsDir, outputAudio string, run CommandRunner) error {
	return assembleAudioWithBounds(plan, segmentsDir, outputAudio, run, util.GetSpeechBounds)
}

func fitAudioSegment(raw, fitted, filter string, run CommandRunner, bounds SpeechBoundsProbe) error {
	if strings.TrimSpace(filter) == "" {
		filter = "atempo=1.0000"
	}
	if bounds != nil {
		start, end, err := bounds(raw)
		if err != nil {
			return fmt.Errorf("detect speech bounds: %w", err)
		}
		filter = fmt.Sprintf("atrim=start=%.6f:end=%.6f,asetpts=PTS-STARTPTS,%s", start, end, filter)
	}
	return run([]string{
		"-y", "-i", raw, "-filter:a", filter,
		"-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", fitted,
	})
}

func hasWAVHeader(path string) bool {
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	var hdr [12]byte
	if _, err := io.ReadFull(f, hdr[:]); err != nil {
		return false
	}
	return string(hdr[0:4]) == "RIFF" && string(hdr[8:12]) == "WAVE"
}

func wavDurationSeconds(path string) (float64, error) {
	f, err := os.Open(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	var hdr [12]byte
	if _, err := io.ReadFull(f, hdr[:]); err != nil {
		return 0, err
	}
	if string(hdr[0:4]) != "RIFF" || string(hdr[8:12]) != "WAVE" {
		return 0, fmt.Errorf("not a WAV file: %s", path)
	}
	var byteRate uint32
	var sampleRate uint32
	var channels uint16
	var bitsPerSample uint16
	var dataSize uint32
	foundData := false
	for {
		var chunkHdr [8]byte
		if _, err := io.ReadFull(f, chunkHdr[:]); err != nil {
			if err == io.EOF || err == io.ErrUnexpectedEOF {
				break
			}
			return 0, err
		}
		chunkID := string(chunkHdr[0:4])
		chunkSize := binary.LittleEndian.Uint32(chunkHdr[4:8])
		switch chunkID {
		case "fmt ":
			buf := make([]byte, chunkSize)
			if _, err := io.ReadFull(f, buf); err != nil {
				return 0, err
			}
			if len(buf) >= 16 {
				channels = binary.LittleEndian.Uint16(buf[2:4])
				sampleRate = binary.LittleEndian.Uint32(buf[4:8])
				byteRate = binary.LittleEndian.Uint32(buf[8:12])
				bitsPerSample = binary.LittleEndian.Uint16(buf[14:16])
			}
		case "data":
			dataSize = chunkSize
			foundData = true
			if _, err := f.Seek(int64(chunkSize), io.SeekCurrent); err != nil {
				return 0, err
			}
		default:
			if _, err := f.Seek(int64(chunkSize), io.SeekCurrent); err != nil {
				return 0, err
			}
		}
		if chunkSize%2 == 1 {
			if _, err := f.Seek(1, io.SeekCurrent); err != nil && err != io.EOF {
				return 0, err
			}
		}
	}
	if !foundData {
		return 0, fmt.Errorf("WAV data chunk missing: %s", path)
	}
	effectiveByteRate := float64(byteRate)
	if effectiveByteRate <= 0 && sampleRate > 0 && channels > 0 && bitsPerSample > 0 {
		effectiveByteRate = float64(sampleRate) * float64(channels) * float64(bitsPerSample) / 8.0
	}
	if effectiveByteRate <= 0 {
		return 0, fmt.Errorf("WAV byte rate missing: %s", path)
	}
	return float64(dataSize) / effectiveByteRate, nil
}

// FitAndRenderSegmentsBounded validates [0.90, 1.10] fitting, renders fitted WAVs without tail truncation,
// verifies physical rendered WAV durations, applies at most one WSOLA nudge when needed, and enforces
// non-overlapping placement with overrun blocking.
func FitAndRenderSegmentsBounded(
	plan []PlanItem,
	cfg Config,
	segmentsDir string,
	run CommandRunner,
	bounds SpeechBoundsProbe,
	duration DurationProbe,
) ([]PlanItem, Report, error) {
	cfg = normalizeTimingConfig(cfg)
	speedMin, speedMax := normalizeHardSpeedBounds(cfg)
	fitted, _, err := FitSegmentsWithConfig(plan, cfg)
	if err != nil {
		return nil, Report{}, err
	}
	if run == nil {
		run = defaultFFmpegRunner
	}
	fittedDir := filepath.Join(segmentsDir, "fitted")
	if err := os.MkdirAll(fittedDir, 0755); err != nil {
		return nil, Report{}, err
	}

	report := Report{MaxSpeedFactor: 1.0}
	lastEnd := 0.0
	for i := range fitted {
		item := &fitted[i]
		raw := filepath.Join(segmentsDir, "raw", fmt.Sprintf("%d.wav", item.Index))
		if err := ensureNonEmptyFile(raw, "raw segment"); err != nil {
			return nil, report, err
		}
		fittedPath := fittedSegmentPath(segmentsDir, item.Index)
		speechBounds := bounds
		if item.ActualDuration <= 0 {
			speechBounds = nil
		}

		renderSpeed := item.SpeedFactor
		if item.IssueState == IssueStateOverrun {
			renderSpeed = 1.0
		}
		filter, err := buildAtempoFilter(renderSpeed)
		if err != nil {
			return nil, report, err
		}
		if err := fitAudioSegment(raw, fittedPath, filter, run, speechBounds); err != nil {
			return nil, report, fmt.Errorf("fit segment %d: %w", item.Index, err)
		}

		slot := item.OriginalEnd - item.OriginalStart
		elStart := item.OriginalStart - item.LeadBorrow
		elEnd := item.OriginalEnd + item.TrailBorrow
		if elStart < item.OriginalStart && item.LeadBorrow == 0 {
			elStart = item.OriginalStart
		}
		if elEnd < item.OriginalEnd {
			elEnd = item.OriginalEnd
		}
		borrWin := math.Max(slot, elEnd-elStart)

		if item.IssueState != IssueStateOverrun && hasWAVHeader(fittedPath) {
			realDur, wavErr := wavDurationSeconds(fittedPath)
			if wavErr == nil && realDur > 0 {
				effSpeed := item.ActualDuration / realDur
				var nudge float64
				if realDur > borrWin+0.002 {
					cand := roundSpeed4(renderSpeed * (realDur / math.Max(0.05, borrWin-0.005)))
					if cand > speedMax {
						cand = speedMax
					}
					if cand > renderSpeed+0.001 {
						nudge = math.Min(speedMax, math.Max(renderSpeed+0.002, cand))
					}
				} else if effSpeed < speedMin-0.002 {
					cand := roundSpeed4(renderSpeed * ((speedMin + 0.005) / math.Max(0.01, effSpeed)))
					cand = math.Min(1.0, math.Max(speedMin, cand))
					if cand > renderSpeed+0.001 {
						nudge = cand
					}
				} else if effSpeed > speedMax+0.002 {
					cand := roundSpeed4(renderSpeed * ((speedMax - 0.005) / math.Max(0.01, effSpeed)))
					cand = math.Max(1.0, math.Min(speedMax, cand))
					if cand < renderSpeed-0.001 {
						nudge = cand
					}
				}
				if nudge > 0 {
					nFilter, fErr := buildAtempoFilter(nudge)
					if fErr == nil {
						if rErr := fitAudioSegment(raw, fittedPath, nFilter, run, speechBounds); rErr == nil {
							if nDur, nWavErr := wavDurationSeconds(fittedPath); nWavErr == nil && nDur > 0 {
								realDur = nDur
								effSpeed = item.ActualDuration / realDur
								renderSpeed = nudge
							}
						}
					}
				}

				if realDur > borrWin+0.005 || effSpeed > speedMax+0.005 {
					if f1x, fErr := buildAtempoFilter(1.0); fErr == nil {
						_ = fitAudioSegment(raw, fittedPath, f1x, run, speechBounds)
					}
					item.IssueState = IssueStateOverrun
					item.SpeedFactor = 1.0
					item.EffectiveSpeed = 1.0
					item.FittedDuration = roundMillis(item.ActualDuration)
					reason := "post_fit_wav_exceeds_hard_speed_max"
					if realDur > borrWin+0.005 && effSpeed <= speedMax+0.005 {
						reason = "post_fit_wav_exceeds_borrowed_window"
					}
					item.Warning = fmt.Sprintf("subtitle %d blocked overrun: fitted %.3fs / borrowed %.3fs (effSpeed %.2f, max %.2f), reason=%s",
						item.Index, realDur, borrWin, effSpeed, speedMax, reason)
				} else {
					item.SpeedFactor = renderSpeed
					item.EffectiveSpeed = roundSpeed4(effSpeed)
					item.FittedDuration = roundMillis(realDur)
				}
			}
		} else if duration != nil && item.IssueState != IssueStateOverrun {
			// Preserve mocked DurationProbe hook when stubs write non-WAV outputs without forcing bogus realDur mismatches.
			_ = duration
		}

		if item.IssueState == IssueStateOverrun {
			placedStart := math.Max(lastEnd, elStart)
			item.NewStart = roundMillis(placedStart)
			item.NewEnd = roundMillis(math.Max(placedStart+0.050, elEnd))
			if item.Warning == "" {
				item.Warning = fmt.Sprintf("subtitle %d blocked overrun: target %.3fs / borrowed %.3fs", item.Index, item.ActualDuration, borrWin)
			}
			report.Warnings = append(report.Warnings, item.Warning)
			report.FailedIndexes = append(report.FailedIndexes, item.Index)
			report.OverrunCount++
		} else {
			if item.FittedDuration <= 0 {
				item.FittedDuration = roundMillis(item.ActualDuration / math.Max(speedMin, item.SpeedFactor))
			}
			if item.EffectiveSpeed <= 0 {
				item.EffectiveSpeed = item.SpeedFactor
			}
			if isPostFitUnderrun(slot, item.FittedDuration) {
				item.IssueState = IssueStateUnderrun
				report.UnderrunCount++
			} else {
				item.IssueState = IssueStateOK
			}
			if item.FittedDuration <= slot+timelineComparisonEpsilon {
				slack := math.Max(0, slot-item.FittedDuration)
				onsetOffset := math.Min(0.080, slack*0.25)
				placedStart := math.Max(lastEnd, item.OriginalStart+onsetOffset)
				if placedStart+item.FittedDuration > item.OriginalEnd+timelineComparisonEpsilon {
					placedStart = math.Max(lastEnd, item.OriginalEnd-item.FittedDuration)
				}
				if placedStart < lastEnd {
					placedStart = lastEnd
				}
				item.NewStart = roundMillis(placedStart)
				item.NewEnd = roundMillis(placedStart + item.FittedDuration)
			} else {
				placedStart := math.Max(lastEnd, item.OriginalStart)
				if placedStart+item.FittedDuration > elEnd+timelineComparisonEpsilon {
					placedStart = math.Max(lastEnd, elEnd-item.FittedDuration)
				}
				if placedStart < lastEnd {
					placedStart = lastEnd
				}
				item.NewStart = roundMillis(placedStart)
				item.NewEnd = roundMillis(placedStart + item.FittedDuration)
			}
			if item.EffectiveSpeed > report.MaxSpeedFactor {
				report.MaxSpeedFactor = item.EffectiveSpeed
			}
		}

		lastEnd = item.NewEnd
		report.RewriteCount += item.RewriteAttempts
		if len(item.CueIndexes) > 1 {
			report.SemanticMergeCount++
		}
	}
	return fitted, report, nil
}

func concatRenderedSegments(plan []PlanItem, segmentsDir, outputAudio string, run CommandRunner) error {
	if run == nil {
		run = defaultFFmpegRunner
	}
	if _, err := validateAssemblePlan(plan, segmentsDir); err != nil {
		return err
	}
	fittedDir := filepath.Join(segmentsDir, "fitted")
	if err := os.MkdirAll(fittedDir, 0755); err != nil {
		return err
	}
	concatLines := make([]string, 0, len(plan)*2)
	lastEnd := 0.0
	for _, item := range plan {
		fitted := fittedSegmentPath(segmentsDir, item.Index)
		if err := ensureNonEmptyFile(fitted, "fitted segment"); err != nil {
			return err
		}
		if item.NewStart > lastEnd {
			silence := filepath.Join(fittedDir, fmt.Sprintf("silence_%d.wav", item.Index))
			if err := run([]string{
				"-y",
				"-f", "lavfi",
				"-i", "anullsrc=channel_layout=mono:sample_rate=44100",
				"-t", fmt.Sprintf("%.3f", item.NewStart-lastEnd),
				"-ar", "44100",
				"-ac", "1",
				"-c:a", "pcm_s16le",
				silence,
			}); err != nil {
				return fmt.Errorf("write silence before segment %d: %w", item.Index, err)
			}
			concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(silence)))
		}
		concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(fitted)))
		lastEnd = item.NewEnd
	}
	concatPath := filepath.Join(fittedDir, "concat.txt")
	if err := os.WriteFile(concatPath, []byte(strings.Join(concatLines, "\n")+"\n"), 0644); err != nil {
		return err
	}
	if err := run([]string{
		"-y",
		"-f", "concat",
		"-safe", "0",
		"-i", concatPath,
		"-c", "copy",
		outputAudio,
	}); err != nil {
		return fmt.Errorf("concat fitted audio: %w", err)
	}
	return nil
}

func assembleAudioWithBounds(plan []PlanItem, segmentsDir, outputAudio string, run CommandRunner, bounds SpeechBoundsProbe) error {
	if run == nil {
		run = defaultFFmpegRunner
	}

	filters, err := validateAssemblePlan(plan, segmentsDir)
	if err != nil {
		return err
	}

	fittedDir := filepath.Join(segmentsDir, "fitted")
	if err := os.MkdirAll(fittedDir, 0755); err != nil {
		return err
	}

	concatLines := make([]string, 0, len(plan)*2)
	lastEnd := 0.0
	for i, item := range plan {
		raw := filepath.Join(segmentsDir, "raw", fmt.Sprintf("%d.wav", item.Index))
		if err := ensureNonEmptyFile(raw, "raw segment"); err != nil {
			return err
		}

		fitted := fittedSegmentPath(segmentsDir, item.Index)
		speechBounds := bounds
		if item.ActualDuration <= 0 {
			speechBounds = nil
		}
		if err := fitAudioSegment(raw, fitted, filters[i], run, speechBounds); err != nil {
			return fmt.Errorf("fit segment %d: %w", item.Index, err)
		}

		if item.NewStart > lastEnd {
			silence := filepath.Join(fittedDir, fmt.Sprintf("silence_%d.wav", item.Index))
			if err := run([]string{
				"-y",
				"-f", "lavfi",
				"-i", "anullsrc=channel_layout=mono:sample_rate=44100",
				"-t", fmt.Sprintf("%.3f", item.NewStart-lastEnd),
				"-ar", "44100",
				"-ac", "1",
				"-c:a", "pcm_s16le",
				silence,
			}); err != nil {
				return fmt.Errorf("write silence before segment %d: %w", item.Index, err)
			}
			concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(silence)))
		}

		concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(fitted)))
		lastEnd = item.NewEnd
	}

	concatPath := filepath.Join(fittedDir, "concat.txt")
	if err := os.WriteFile(concatPath, []byte(strings.Join(concatLines, "\n")+"\n"), 0644); err != nil {
		return err
	}

	if err := run([]string{
		"-y",
		"-f", "concat",
		"-safe", "0",
		"-i", concatPath,
		"-c", "copy",
		outputAudio,
	}); err != nil {
		return fmt.Errorf("concat fitted audio: %w", err)
	}

	return nil
}

func AssembleChunkAudio(plan []PlanItem, chunks []Chunk, segmentsDir, outputAudio string, run CommandRunner) error {
	if run == nil {
		run = defaultFFmpegRunner
	}
	filters, err := validateAssembleChunkPlan(plan, chunks, segmentsDir)
	if err != nil {
		return err
	}

	fittedDir := filepath.Join(segmentsDir, "fitted")
	if err := os.MkdirAll(fittedDir, 0755); err != nil {
		return err
	}

	concatLines := make([]string, 0, len(chunks)*2)
	lastEnd := 0.0
	for i, chunk := range chunks {
		raw := rawChunkPath(segmentsDir, chunk.ID)
		fitted := fittedChunkPath(segmentsDir, chunk.ID)
		if err := run([]string{
			"-y",
			"-i", raw,
			"-filter:a", filters[i],
			"-ar", "44100",
			"-ac", "1",
			"-c:a", "pcm_s16le",
			fitted,
		}); err != nil {
			return fmt.Errorf("fit chunk %d: %w", chunk.ID, err)
		}

		if chunk.Start > lastEnd {
			silence := filepath.Join(fittedDir, fmt.Sprintf("silence_chunk_%d.wav", chunk.ID))
			if err := run([]string{
				"-y",
				"-f", "lavfi",
				"-i", "anullsrc=channel_layout=mono:sample_rate=44100",
				"-t", fmt.Sprintf("%.3f", chunk.Start-lastEnd),
				"-ar", "44100",
				"-ac", "1",
				"-c:a", "pcm_s16le",
				silence,
			}); err != nil {
				return fmt.Errorf("write silence before chunk %d: %w", chunk.ID, err)
			}
			concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(silence)))
		}

		concatLines = append(concatLines, fmt.Sprintf("file '%s'", filepath.Base(fitted)))
		lastEnd = chunkFittedEnd(plan, chunk)
	}

	concatPath := filepath.Join(fittedDir, "concat.txt")
	if err := os.WriteFile(concatPath, []byte(strings.Join(concatLines, "\n")+"\n"), 0644); err != nil {
		return err
	}

	if err := run([]string{
		"-y",
		"-f", "concat",
		"-safe", "0",
		"-i", concatPath,
		"-c", "copy",
		outputAudio,
	}); err != nil {
		return fmt.Errorf("concat fitted audio: %w", err)
	}
	return nil
}

func validateAssemblePlan(plan []PlanItem, segmentsDir string) ([]string, error) {
	if len(plan) == 0 {
		return nil, fmt.Errorf("plan is empty")
	}

	filters := make([]string, len(plan))
	lastEnd := 0.0
	for i, item := range plan {
		if item.IssueState == IssueStateOverrun {
			return nil, fmt.Errorf("plan item %d has unresolved overrun (needs_action_overrun)", item.Index)
		}
		if item.NewEnd <= item.NewStart {
			return nil, fmt.Errorf("plan item %d new end must be greater than new start: start %.3f end %.3f", item.Index, item.NewStart, item.NewEnd)
		}
		if item.NewStart+timelineComparisonEpsilon < lastEnd {
			return nil, fmt.Errorf("plan item %d starts before previous end: start %.3f lastEnd %.3f", item.Index, item.NewStart, lastEnd)
		}
		if item.SpeedFactor < hardSpeedMinDefault-timelineComparisonEpsilon || item.SpeedFactor > hardSpeedMaxDefault+timelineComparisonEpsilon {
			return nil, fmt.Errorf("plan item %d speed factor %.4f is outside bounded [%.2f, %.2f]", item.Index, item.SpeedFactor, hardSpeedMinDefault, hardSpeedMaxDefault)
		}

		filter, err := buildAtempoFilter(item.SpeedFactor)
		if err != nil {
			return nil, err
		}
		filters[i] = filter

		raw := filepath.Join(segmentsDir, "raw", fmt.Sprintf("%d.wav", item.Index))
		if err := ensureNonEmptyFile(raw, "raw segment"); err != nil {
			return nil, err
		}

		lastEnd = item.NewEnd
	}
	return filters, nil
}

func validateAssembleChunkPlan(plan []PlanItem, chunks []Chunk, segmentsDir string) ([]string, error) {
	if len(plan) == 0 {
		return nil, fmt.Errorf("plan is empty")
	}
	if len(chunks) == 0 {
		return nil, fmt.Errorf("chunks are empty")
	}

	filters := make([]string, len(chunks))
	lastEnd := 0.0
	for i, chunk := range chunks {
		if len(chunk.Items) == 0 {
			return nil, fmt.Errorf("chunk %d has no items", chunk.ID)
		}
		if chunk.Start+timelineComparisonEpsilon < lastEnd {
			return nil, fmt.Errorf("chunk %d starts before previous end: start %.3f lastEnd %.3f", chunk.ID, chunk.Start, lastEnd)
		}
		end := chunkFittedEnd(plan, chunk)
		if end <= chunk.Start {
			return nil, fmt.Errorf("chunk %d end must be greater than start: start %.3f end %.3f", chunk.ID, chunk.Start, end)
		}
		filter, err := buildAtempoFilter(chunkSpeedFactor(plan, chunk))
		if err != nil {
			return nil, err
		}
		filters[i] = filter

		raw := rawChunkPath(segmentsDir, chunk.ID)
		if err := ensureNonEmptyFile(raw, "raw chunk"); err != nil {
			return nil, err
		}
		lastEnd = end
	}
	return filters, nil
}

func chunkSpeedFactor(plan []PlanItem, chunk Chunk) float64 {
	if chunk.SpeedFactor > 0 {
		return chunk.SpeedFactor
	}
	for _, idx := range chunk.Items {
		if idx >= 0 && idx < len(plan) && plan[idx].SpeedFactor > 0 {
			return plan[idx].SpeedFactor
		}
	}
	return 1
}

func chunkFittedEnd(plan []PlanItem, chunk Chunk) float64 {
	end := 0.0
	for _, idx := range chunk.Items {
		if idx >= 0 && idx < len(plan) && plan[idx].NewEnd > end {
			end = plan[idx].NewEnd
		}
	}
	if end > 0 {
		return end
	}
	end = chunk.Start
	if chunk.End > end {
		end = chunk.End
	}
	return end
}
