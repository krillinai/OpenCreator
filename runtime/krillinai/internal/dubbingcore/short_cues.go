package dubbingcore

import (
	"fmt"
	"krillin-ai/internal/types"
	"math"
	"strings"

	"github.com/clipperhouse/uax29/v2/graphemes"
)

const (
	MaxShortCueGraphemesLatin = 60
	MaxShortCueGraphemesCJK   = 24
)

func MaxShortCueGraphemes(lang types.StandardLanguageCode) int {
	if lang != "" && !types.LanguageUsesWordSpaces(lang) {
		return MaxShortCueGraphemesCJK
	}
	return MaxShortCueGraphemesLatin
}

func graphemeSlice(text string) []string {
	var clusters []string
	iter := graphemes.FromString(text)
	for iter.Next() {
		clusters = append(clusters, iter.Value())
	}
	return clusters
}

// SplitShortCuesStrict splits text cleanly along punctuation or word boundaries,
// ensuring every returned piece satisfies 1 <= SubtitleLength(piece) <= maxGraphemes
// and joining preserves the original wording without drops or duplicates.
func SplitShortCuesStrict(text string, lang types.StandardLanguageCode, maxGraphemes int) []string {
	norm := strings.Join(strings.Fields(strings.TrimSpace(text)), " ")
	if norm == "" {
		return nil
	}
	if maxGraphemes <= 0 {
		maxGraphemes = MaxShortCueGraphemes(lang)
	}
	if SubtitleLength(norm) <= maxGraphemes {
		return []string{norm}
	}

	usesSpaces := lang == "" || types.LanguageUsesWordSpaces(lang)
	seps := []string{", ", "，", ". ", "。", "? ", "？", "! ", "！", "; ", "；", ": ", "："}
	if !usesSpaces {
		seps = []string{"，", "。", "？", "！", "；", "：", "、"}
	}

	chunks := make([]string, 0, 4)
	remaining := norm
	minTail := 12
	if !usesSpaces {
		minTail = 5
	}
	for SubtitleLength(remaining) > maxGraphemes {
		clusters := graphemeSlice(remaining)
		remLen := len(clusters)
		remBins := int(math.Ceil(float64(remLen) / float64(maxGraphemes)))
		softTarget := min(maxGraphemes, int(math.Ceil(float64(remLen)/float64(remBins)))+4)
		limit := maxGraphemes + 1
		if limit > remLen {
			limit = remLen
		}
		prefix := strings.Join(clusters[:limit], "")
		minLeftLen := MaxInt(3, int(math.Floor(float64(softTarget)*0.40)))
		cutByte := -1

		// 1. Prefer clause punctuation nearest to balanced softTarget without stranding a short tail.
		bestPunctScore := 1 << 30
		for _, sep := range seps {
			offset := 0
			for offset < len(prefix) {
				rel := strings.Index(prefix[offset:], sep)
				if rel < 0 {
					break
				}
				pos := offset + rel
				cand := pos + len(strings.TrimRight(sep, " "))
				leftCandidate := strings.TrimSpace(remaining[:cand])
				rightCandidate := strings.TrimSpace(remaining[cand:])
				leftLen := SubtitleLength(leftCandidate)
				rightLen := SubtitleLength(rightCandidate)
				if leftLen >= minLeftLen && leftLen <= maxGraphemes && (remBins > 2 || rightLen >= minTail || rightLen == 0) {
					diff := int(math.Abs(float64(leftLen - softTarget)))
					if diff < bestPunctScore {
						bestPunctScore = diff
						cutByte = cand
					}
				}
				offset = pos + len(sep)
			}
			if cutByte >= 0 {
				break
			}
		}

		// 2. For spaced scripts, pick the word boundary closest to softTarget avoiding short orphan tails.
		if cutByte < 0 && usesSpaces {
			pickSpace := func(requireTail bool) int {
				bestCut := -1
				bestDiff := 1 << 30
				for idx := 0; idx < len(prefix); idx++ {
					if prefix[idx] != ' ' {
						continue
					}
					leftCandidate := strings.TrimSpace(remaining[:idx])
					rightCandidate := strings.TrimSpace(remaining[idx:])
					leftLen := SubtitleLength(leftCandidate)
					rightLen := SubtitleLength(rightCandidate)
					if leftLen < minLeftLen || leftLen > maxGraphemes {
						continue
					}
					if requireTail && remBins == 2 && rightLen < minTail {
						continue
					}
					diff := int(math.Abs(float64(leftLen - softTarget)))
					if diff < bestDiff {
						bestDiff = diff
						bestCut = idx
					}
				}
				return bestCut
			}
			cutByte = pickSpace(true)
			if cutByte < 0 {
				cutByte = pickSpace(false)
			}
		}

		// 3. Hard grapheme split balanced toward softTarget (never exceeding maxGraphemes).
		if cutByte < 0 {
			cutClusters := min(maxGraphemes, softTarget)
			hardCut := len(strings.Join(clusters[:cutClusters], ""))
			cutByte = hardCut
			if usesSpaces {
				if sp2 := strings.LastIndex(remaining[:hardCut], " "); sp2 >= 4 {
					cutByte = sp2
				}
			}
		}

		left := strings.TrimSpace(remaining[:cutByte])
		right := strings.TrimSpace(remaining[cutByte:])
		if left == "" {
			hardCut := len(strings.Join(clusters[:min(maxGraphemes, softTarget)], ""))
			left = strings.TrimSpace(remaining[:hardCut])
			right = strings.TrimSpace(remaining[hardCut:])
		}
		chunks = append(chunks, left)
		remaining = right
	}
	if remaining != "" {
		chunks = append(chunks, remaining)
	}
	return chunks
}

func BuildItemShortCues(item PlanItem, lang types.StandardLanguageCode, origCuesByIndex map[int]Cue, sourceByCue map[int]string) ([]DubbingShortCue, error) {
	maxGraphemes := MaxShortCueGraphemes(lang)
	spoken := strings.Join(strings.Fields(strings.TrimSpace(item.SpokenText)), " ")
	if spoken == "" {
		return nil, nil
	}

	usesSpaces := lang == "" || types.LanguageUsesWordSpaces(lang)
	pieces := make([]string, 0, len(item.CueIndexes))
	pieceSources := make([]string, 0, len(item.CueIndexes))
	preservedOrig := false

	if len(item.CueIndexes) > 0 && origCuesByIndex != nil {
		allValid := true
		var joinedCheck []string
		for _, cid := range item.CueIndexes {
			origCue, ok := origCuesByIndex[cid]
			if !ok {
				allValid = false
				break
			}
			t := strings.Join(strings.Fields(strings.TrimSpace(origCue.Text)), " ")
			if t == "" || SubtitleLength(t) > maxGraphemes {
				allValid = false
				break
			}
			joinedCheck = append(joinedCheck, t)
			pieces = append(pieces, t)
			src := ""
			if sourceByCue != nil {
				src = strings.TrimSpace(sourceByCue[cid])
			}
			pieceSources = append(pieceSources, src)
		}
		if allValid {
			rejoined := joinLanguageSegments(joinedCheck, lang)
			if CompactSameText(rejoined) == CompactSameText(spoken) {
				preservedOrig = true
			}
		}
	}

	if !preservedOrig {
		pieces = SplitShortCuesStrict(spoken, lang, maxGraphemes)
		pieceSources = make([]string, len(pieces))
	}

	for _, piece := range pieces {
		if gl := SubtitleLength(piece); gl < 1 || gl > maxGraphemes {
			return nil, fmt.Errorf("short cue grapheme limit violated (%d > %d): %q", gl, maxGraphemes, piece)
		}
	}

	rejoined := joinLanguageSegments(pieces, lang)
	if CompactSameText(rejoined) != CompactSameText(spoken) {
		return nil, fmt.Errorf("short cue rejoin mismatch for unit %q", item.UnitID)
	}

	start := item.NewStart
	end := item.NewEnd
	if end <= start {
		start = item.OriginalStart
		end = item.OriginalEnd
	}
	totalDur := math.Max(float64(len(pieces))*0.050, end-start)
	weights := make([]float64, len(pieces))
	weightSum := 0.0
	for i, piece := range pieces {
		w := float64(MaxInt(1, EstimateSpokenUnits(piece, lang)))
		weights[i] = w
		weightSum += w
	}

	if !preservedOrig {
		mappedFromOrig := false
		if len(pieces) > 1 && len(pieces) == len(item.CueIndexes) && sourceByCue != nil {
			cand := make([]string, len(item.CueIndexes))
			allPresent := true
			for i, cid := range item.CueIndexes {
				s := strings.TrimSpace(sourceByCue[cid])
				if s == "" {
					allPresent = false
					break
				}
				cand[i] = s
			}
			if allPresent {
				pieceSources = cand
				mappedFromOrig = true
			}
		}
		if !mappedFromOrig {
			trimmedSource := strings.TrimSpace(item.SourceText)
			if len(pieces) <= 1 || trimmedSource == "" {
				for i := range pieceSources {
					pieceSources[i] = trimmedSource
				}
			} else {
				pieceSources = splitSourceProportionally(trimmedSource, weights)
			}
		}
	}

	shortCues := make([]DubbingShortCue, len(pieces))
	cursor := start
	for i, piece := range pieces {
		segEnd := end
		if i < len(pieces)-1 {
			dur := math.Max(0.080, totalDur*weights[i]/weightSum)
			maxEnd := end - float64(len(pieces)-1-i)*0.050
			segEnd = math.Min(maxEnd, cursor+dur)
			if segEnd <= cursor+0.020 {
				segEnd = math.Min(maxEnd, cursor+0.050)
			}
		}
		if !usesSpaces {
			piece = strings.TrimSpace(piece)
		}
		shortCues[i] = DubbingShortCue{
			Start:      RoundMillis(cursor),
			End:        RoundMillis(segEnd),
			Text:       piece,
			SourceText: pieceSources[i],
			TimingMode: "estimated_proportional",
		}
		cursor = shortCues[i].End
	}
	return shortCues, nil
}

func RoundMillis(sec float64) float64 {
	return math.Round(sec*1000.0) / 1000.0
}

func CompactSameText(s string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(s)), "")
}

func isSourceBreakGrapheme(g string) bool {
	switch g {
	case " ", "\t", "，", "。", "？", "！", "；", "：", "、", ",", ".", "?", "!", ";", ":":
		return true
	default:
		return false
	}
}

func splitSourceProportionally(sourceText string, weights []float64) []string {
	n := len(weights)
	if n <= 1 {
		return []string{strings.TrimSpace(sourceText)}
	}
	clusters := graphemeSlice(strings.TrimSpace(sourceText))
	m := len(clusters)
	out := make([]string, n)
	if m == 0 {
		return out
	}
	if m <= n {
		for i := 0; i < m; i++ {
			out[i] = clusters[i]
		}
		return out
	}
	totalW := 0.0
	for _, w := range weights {
		if w > 0 {
			totalW += w
		} else {
			totalW += 1
		}
	}
	prevCut := 0
	cumW := 0.0
	for i := 0; i < n-1; i++ {
		w := weights[i]
		if w <= 0 {
			w = 1
		}
		cumW += w
		minCut := prevCut + 1
		maxCut := m - (n - 1 - i)
		ideal := int(math.Round(float64(m) * cumW / totalW))
		if ideal < minCut {
			ideal = minCut
		} else if ideal > maxCut {
			ideal = maxCut
		}
		chosen := ideal
		bestDist := 100
		for d := -3; d <= 3; d++ {
			cand := ideal + d
			if cand < minCut || cand > maxCut {
				continue
			}
			// Prefer cutting right after space or punctuation so we don't cleave words/clauses awkwardly.
			if isSourceBreakGrapheme(clusters[cand-1]) {
				ad := d
				if ad < 0 {
					ad = -ad
				}
				if ad < bestDist {
					bestDist = ad
					chosen = cand
				}
			}
		}
		out[i] = strings.TrimSpace(strings.Join(clusters[prevCut:chosen], ""))
		prevCut = chosen
	}
	out[n-1] = strings.TrimSpace(strings.Join(clusters[prevCut:], ""))
	return out
}
