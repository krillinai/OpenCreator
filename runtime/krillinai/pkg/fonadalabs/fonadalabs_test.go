package fonadalabs

import (
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func testAudio(t *testing.T) string {
	t.Helper()
	f, err := os.CreateTemp(t.TempDir(), "audio-*.mp3")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.WriteString("audio"); err != nil {
		t.Fatal(err)
	}
	if err = f.Close(); err != nil {
		t.Fatal(err)
	}
	return f.Name()
}

func TestTranscriptionSendsFonadaContractAndPreservesTimings(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v3/asr/transcribe" || r.Method != http.MethodPost {
			t.Errorf("request: %s %s", r.Method, r.URL.Path)
		}
		if r.Header.Get("Authorization") != "Bearer secret" {
			t.Error("missing bearer credential")
		}
		if err := r.ParseMultipartForm(1024); err != nil {
			t.Fatal(err)
		}
		if r.FormValue("language_id") != "hi" {
			t.Errorf("language=%s", r.FormValue("language_id"))
		}
		if _, _, err := r.FormFile("file"); err != nil {
			t.Errorf("file: %v", err)
		}
		_, _ = w.Write([]byte(`{"text":"नमस्ते दुनिया","transcript_chunks":[{"text":"नमस्ते","start_s":0.25,"end_s":1.5},{"text":"दुनिया","start_s":1.7,"end_s":2.8}]}`))
	}))
	defer s.Close()
	out, err := NewClient(s.URL, "secret", 1000, "").Transcription(testAudio(t), "hi", "")
	if err != nil {
		t.Fatal(err)
	}
	if out.Text != "नमस्ते दुनिया" || len(out.Words) != 2 || out.Words[0].Start != 0.25 || out.Words[1].End != 2.8 || !out.SegmentTimestamps {
		t.Fatalf("timed transcript: %+v", out)
	}
}

func TestTranscriptionRejectsUnsupportedLanguageBeforeRequest(t *testing.T) {
	_, err := NewClient("https://api.fonada.ai", "secret", 1000, "").Transcription(testAudio(t), "zh_cn", "")
	if err == nil || !strings.Contains(err.Error(), "does not support language") {
		t.Fatalf("error: %v", err)
	}
}

func TestTranscriptionRejectsMissingOrInvalidTimings(t *testing.T) {
	for _, answer := range []string{
		`{"text":"hello"}`,
		`{"text":"hello","transcript_chunks":[{"text":"hello","start_s":2,"end_s":1}]}`,
	} {
		t.Run(answer, func(t *testing.T) {
			s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(answer)) }))
			defer s.Close()
			_, err := NewClient(s.URL, "secret", 1000, "").Transcription(testAudio(t), "en", "")
			if err == nil {
				t.Fatal("expected invalid timed transcript to fail")
			}
		})
	}
}
