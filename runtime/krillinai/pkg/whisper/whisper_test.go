package whisper

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func TestTranscriptionMapsProductLanguageAndPreservesHyphens(t *testing.T) {
	for _, test := range []struct{ input, want string }{{"auto", ""}, {"zh_tw", "zh"}, {"fil", "tl"}, {"jv", "jw"}, {"iw", "he"}} {
		t.Run(test.input, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if err := r.ParseMultipartForm(1 << 20); err != nil {
					t.Error(err)
				}
				if r.FormValue("language") != test.want {
					t.Errorf("language=%s", r.FormValue("language"))
				}
				w.Header().Set("Content-Type", "application/json")
				w.Write([]byte(`{"text":"well-known—word","words":[{"word":"well-known—word","start":0,"end":1}]}`))
			}))
			defer server.Close()
			audio := filepath.Join(t.TempDir(), "audio.wav")
			os.WriteFile(audio, []byte("audio"), 0600)
			result, err := NewClient(server.URL, "test", "").Transcription(audio, test.input, t.TempDir())
			if err != nil {
				t.Fatal(err)
			}
			if result.Text != "well-known—word" || len(result.Words) != 1 || result.Words[0].Text != result.Text {
				t.Fatalf("inconsistent source text: %+v", result)
			}
		})
	}
}

func TestOfficialSelectedModelUsesReturnedSegmentTimestamps(t *testing.T) {
	testTranscription(t, true, `{"text":"Hello world","language":"en","segments":[{"start":1.25,"end":3.5,"text":"Hello world"}]}`, false)
}

func TestCustomWhisperKeepsWordTimestampsAndLegacyModel(t *testing.T) {
	testTranscription(t, false, `{"text":"Hello world","language":"en","words":[{"start":1.25,"end":3.5,"word":"Hello world"}]}`, false)
}

func TestOfficialTranscriptionRejectsMissingTimestamps(t *testing.T) {
	testTranscription(t, true, `{"text":"Hello world","language":"en"}`, true)
}

func TestOfficialTranscriptionRequestsWordAndSegmentTimestamps(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Fatal(err)
		}
		if r.FormValue("model") != "whisper-1" || r.FormValue("response_format") != "verbose_json" {
			t.Fatalf("unexpected form fields: %v", r.MultipartForm.Value)
		}
		if !slices.Equal(r.MultipartForm.Value["timestamp_granularities[]"], []string{"word", "segment"}) {
			t.Fatalf("expected [word segment], got %v", r.MultipartForm.Value["timestamp_granularities[]"])
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"text":"你好世界","language":"chinese","words":[{"word":"你","start":0.12,"end":0.31},{"word":"好","start":0.31,"end":0.52}],"segments":[{"start":0,"end":1,"text":"你好世界"}]}`))
	}))
	defer server.Close()
	dir := t.TempDir()
	audio := filepath.Join(dir, "audio.wav")
	if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
		t.Fatal(err)
	}
	client := NewOfficialClient(server.URL, "test", "http://127.0.0.1:1", "whisper-1")
	result, err := client.Transcription(audio, "zh_cn", dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Words) != 2 || result.Words[0].Start != 0.12 || result.Words[0].End != 0.31 || result.Words[1].Text != "好" {
		t.Fatalf("expected millisecond word timings, got %+v", result)
	}
}

func TestOfficialTranscriptionFallsBackToSegmentWhenGatewayRejectsWord(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Fatal(err)
		}
		granularities := r.MultipartForm.Value["timestamp_granularities[]"]
		if calls == 1 {
			if !slices.Equal(granularities, []string{"word", "segment"}) {
				t.Fatalf("first call expected [word segment], got %v", granularities)
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusBadRequest)
			w.Write([]byte(`{"error":{"code":"invalid_parameters","message":"Unsupported model parameters"}}`))
			return
		}
		if !slices.Equal(granularities, []string{"segment"}) {
			t.Fatalf("fallback call expected [segment], got %v", granularities)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(`{"text":"Hello world","language":"en","segments":[{"start":1.25,"end":3.5,"text":"Hello world"}]}`))
	}))
	defer server.Close()
	dir := t.TempDir()
	audio := filepath.Join(dir, "audio.wav")
	if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
		t.Fatal(err)
	}
	client := NewOfficialClient(server.URL, "test", "http://127.0.0.1:1", "whisper-1")
	result, err := client.Transcription(audio, "en", dir)
	if err != nil {
		t.Fatal(err)
	}
	if calls != 2 {
		t.Fatalf("expected 2 requests (fallback to segment), got %d", calls)
	}
	if len(result.Words) != 1 || result.Words[0].Start != 1.25 || result.Words[0].End != 3.5 || result.Words[0].Text != "Hello world" {
		t.Fatalf("unexpected fallback result: %+v", result)
	}
}

func testTranscription(t *testing.T, official bool, payload string, wantError bool) {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			t.Error(err)
		}
		model, wantGranularities := "whisper-1", []string{"word"}
		if official {
			model, wantGranularities = "vendor/chosen-asr", []string{"word", "segment"}
		}
		if r.FormValue("model") != model || !slices.Equal(r.MultipartForm.Value["timestamp_granularities[]"], wantGranularities) || r.FormValue("response_format") != "verbose_json" {
			t.Errorf("unexpected transcription parameters: %v", r.MultipartForm.Value)
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write([]byte(payload))
	}))
	defer server.Close()
	dir := t.TempDir()
	audio := filepath.Join(dir, "audio.wav")
	if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
		t.Fatal(err)
	}
	client := NewClient(server.URL, "test", "")
	if official {
		client = NewOfficialClient(server.URL, "test", "http://127.0.0.1:1", "vendor/chosen-asr")
	}
	result, err := client.Transcription(audio, "en", dir)
	if wantError {
		if err == nil {
			t.Fatal("missing timestamps were accepted")
		}
		return
	}
	if err != nil {
		t.Fatal(err)
	}
	if len(result.Words) != 1 || result.Words[0].Start != 1.25 || result.Words[0].End != 3.5 || result.Words[0].Text != "Hello world" {
		t.Fatal(result)
	}
}
