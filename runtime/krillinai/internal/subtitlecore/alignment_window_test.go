package subtitlecore

import (
	"krillin-ai/internal/types"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestWindowedAlignmentTenThousandRunes(t *testing.T) {
	var text strings.Builder
	var words []types.Word
	for i := 0; i < 10000; i++ {
		token := string(rune(0x4e00 + i))
		text.WriteString(token)
		word := types.Word{Text: token, Start: float64(i) / 10, End: float64(i+1) / 10}
		// Include consecutive omissions spanning window edges and both ends.
		if i%1000 < 60 || i%1000 >= 940 {
			word.End = word.Start
		}
		if word.End > word.Start {
			words = append(words, word)
		}
	}
	if len(words) != 8800 {
		t.Fatal(len(words))
	}
	data := &types.TranscriptionData{Text: text.String(), Words: words}
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	now := time.Now()
	aligned := AlignedVttWordsFromTranscription(data, 0, 1000)
	elapsed := time.Since(now)
	runtime.ReadMemStats(&after)
	allocated := after.TotalAlloc - before.TotalAlloc
	t.Logf("input=10000 anchors=%d output=%d elapsed=%v allocated=%d", len(words), len(aligned), elapsed, allocated)
	if len(aligned) != 10000 || allocated > 32<<20 {
		t.Fatal("unexpected coverage or allocation")
	}
	var actual strings.Builder
	var previous int64
	for i, word := range aligned {
		actual.WriteString(word.Text)
		start, end, err := ParseSRTTimeline(word.Start + " --> " + word.End)
		if err != nil || start < previous || end <= start || end > 1000000 {
			t.Fatalf("invalid timing at %d: %+v", i, word)
		}
		previous = end
	}
	if actual.String() != data.Text {
		t.Fatal("window overlap or missing text")
	}
}
