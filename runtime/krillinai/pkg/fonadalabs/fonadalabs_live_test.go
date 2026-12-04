package fonadalabs

import (
	"os"
	"testing"
)

// Opt-in check against the real Kapture V3 API. Billed: run only with
// FONADA_API_KEY and FONADA_LIVE_AUDIO set, e.g. a short spoken clip.
func TestLiveKaptureV3Transcription(t *testing.T) {
	key, audio := os.Getenv("FONADA_API_KEY"), os.Getenv("FONADA_LIVE_AUDIO")
	if key == "" || audio == "" {
		t.Skip("set FONADA_API_KEY and FONADA_LIVE_AUDIO to call the live API")
	}
	language := os.Getenv("FONADA_LIVE_LANGUAGE")
	if language == "" {
		language = "en"
	}
	baseURL := os.Getenv("FONADA_BASE_URL")
	if baseURL == "" {
		baseURL = "https://api.fonada.ai"
	}
	out, err := NewClient(baseURL, key, 120000, "").Transcription(audio, language, "")
	if err != nil {
		t.Fatal(err)
	}
	if out.Text == "" || len(out.Words) == 0 {
		t.Fatalf("empty timed transcript: %+v", out)
	}
	for _, word := range out.Words {
		t.Logf("[%7.2f → %7.2f] %s", word.Start, word.End, word.Text)
	}
}
