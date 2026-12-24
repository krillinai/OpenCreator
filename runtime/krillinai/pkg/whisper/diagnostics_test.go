package whisper

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"go.uber.org/zap"
	"go.uber.org/zap/zaptest/observer"
	"krillin-ai/internal/storage"
	"krillin-ai/log"
)

func TestInvalidTranscriptionResponseLogsSafeReason(t *testing.T) {
	core, recorded := observer.New(zap.WarnLevel)
	previous := log.Logger
	log.Logger = zap.New(core)
	t.Cleanup(func() { log.Logger = previous })
	requestID := "ocreq_" + strings.Repeat("a", 48)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Request-ID", requestID)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		_, _ = w.Write([]byte(`{"requestId":"pending","state":"outcome_unknown"}`))
	}))
	defer server.Close()
	audio := filepath.Join(t.TempDir(), "audio.wav")
	if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err := NewOfficialClient(server.URL, "test", "", "chosen-asr").Transcription(audio, "en", t.TempDir())
	var classified *TranscriptionError
	if !errors.As(err, &classified) || classified.Code != "audio_transcription_invalid_response" {
		t.Fatalf("unexpected error: %v", err)
	}
	entries := recorded.FilterMessage("Transcription response rejected").All()
	if len(entries) != 1 {
		t.Fatalf("expected one rejection log, got %d", len(entries))
	}
	fields := entries[0].ContextMap()
	if fields["http_status"] != int64(202) || fields["reason"] != "the required text field was missing" || fields["request_id"] != requestID {
		t.Fatalf("unexpected safe diagnostics: %#v", fields)
	}
}

func TestTranscriptionServiceFailureLogsRequestStatus(t *testing.T) {
	core, recorded := observer.New(zap.WarnLevel)
	previous := log.Logger
	log.Logger = zap.New(core)
	t.Cleanup(func() { log.Logger = previous })
	requestID := "ocreq_" + strings.Repeat("b", 48)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-Request-ID", requestID)
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":{"message":"private detail","code":"request_outcome_unknown"}}`))
	}))
	defer server.Close()
	audio := filepath.Join(t.TempDir(), "audio.wav")
	if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
		t.Fatal(err)
	}
	_, err := NewOfficialClient(server.URL, "test", "", "chosen-asr").Transcription(audio, "en", t.TempDir())
	var classified *TranscriptionError
	if !errors.As(err, &classified) || classified.Code != "audio_transcription_pending" {
		t.Fatalf("unexpected error: %v", err)
	}
	entries := recorded.FilterMessage("openai create transcription failed").All()
	if len(entries) != 1 {
		t.Fatalf("expected one service failure log, got %d", len(entries))
	}
	fields := entries[0].ContextMap()
	if fields["code"] != "audio_transcription_pending" || fields["http_status"] != int64(503) || fields["request_id"] != requestID || fields["retryable"] != false {
		t.Fatalf("unexpected safe diagnostics: %#v", fields)
	}
}

func TestTranscriptionResponseClassification(t *testing.T) {
	log.InitLogger()
	previousFFmpeg := storage.FfmpegPath
	storage.FfmpegPath = ""
	t.Cleanup(func() { storage.FfmpegPath = previousFFmpeg })
	for _, test := range []struct {
		name      string
		status    int
		payload   string
		code      string
		retryable bool
	}{
		{"empty", 200, `{"text":"","segments":[],"usage":{"seconds":270}}`, "audio_transcription_empty", false},
		{"blank_segment", 200, `{"text":" ","segments":[{"start":0,"end":16,"text":" "}]}`, "audio_transcription_empty", false},
		{"missing_timestamps", 200, `{"text":"Hello"}`, "audio_transcription_timestamps_missing", false},
		{"invalid_timestamps", 200, `{"text":"","segments":[{"start":2,"end":1,"text":"Hello"}]}`, "audio_transcription_timestamps_missing", false},
		{"error_envelope", 200, `{"text":"","error":{"message":"upstream unavailable"}}`, "audio_transcription_invalid_response", false},
		{"missing_text", 200, `{}`, "audio_transcription_invalid_response", false},
		{"null_text", 200, `{"text":null}`, "audio_transcription_invalid_response", false},
		{"wrong_text_type", 200, `{"text":12}`, "audio_transcription_invalid_response", false},
		{"wrong_segments_type", 200, `{"text":"Hello","segments":"bad"}`, "audio_transcription_invalid_response", false},
		{"malformed_json", 200, `<html>upstream error</html>`, "audio_transcription_invalid_response", false},
		{"http_error", 503, `{"error":{"message":"unavailable","type":"server_error"}}`, "audio_transcription_api_failed", true},
		{"pending_gateway_request", 409, `{"error":{"message":"pending verification","code":"request_outcome_unknown"}}`, "audio_transcription_pending", false},
		{"submission_unconfirmed", 503, `{"error":{"code":"transcription_submission_unconfirmed","message":"transcription_submission_unconfirmed"}}`, "audio_transcription_submission_unconfirmed", false},
		{"stored_result_expired", 410, `{"error":{"code":"transcription_result_expired","message":"transcription_result_expired"}}`, "audio_transcription_result_expired", false},
		{"gateway_rate_limit", 429, `{"error":{"message":"Too many requests","code":"upstream_rejected","upstreamCode":"rate_limit"}}`, "audio_transcription_rate_limited", false},
		{"unknown_gateway_rate_limit", 429, `{"error":{"message":"pending verification","code":"request_outcome_unknown"}}`, "audio_transcription_pending", false},
		{"provider_rate_limit", 429, `{"error":{"message":"Too many requests","code":"rate_limit_exceeded"}}`, "audio_transcription_api_failed", true},
		{"insufficient_credits", 402, `{"error":{"message":"Insufficient credits","code":"credits_insufficient"}}`, "credits_insufficient", false},
		{"test_budget", 402, `{"error":{"message":"Test budget exceeded","code":"model_test_budget_exceeded"}}`, "audio_transcription_api_failed", true},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(test.status)
				_, _ = w.Write([]byte(test.payload))
			}))
			defer server.Close()
			dir := t.TempDir()
			audio := filepath.Join(dir, "audio.wav")
			if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
				t.Fatal(err)
			}
			_, err := NewOfficialClient(server.URL, "test", "", "chosen-asr").Transcription(audio, "en", dir)
			var classified *TranscriptionError
			if !errors.As(err, &classified) || classified.Code != test.code || classified.Retryable() != test.retryable {
				t.Fatalf("error = %v, want %s (retryable %v)", err, test.code, test.retryable)
			}
		})
	}
}

func TestTranscriptionHTTPDiagnostics(t *testing.T) {
	log.InitLogger()
	for _, status := range []int{401, 402, 429, 503} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("X-Request-ID", "ocreq_"+strings.Repeat("a", 48))
			w.WriteHeader(status)
			_, _ = w.Write([]byte(`{"error":{"message":"private detail","code":"rate_limit_exceeded"}}`))
		}))
		dir := t.TempDir()
		audio := filepath.Join(dir, "audio.wav")
		if err := os.WriteFile(audio, []byte("audio"), 0600); err != nil {
			t.Fatal(err)
		}
		_, err := NewOfficialClient(server.URL, "test", "", "chosen-asr").Transcription(audio, "en", dir)
		server.Close()
		var classified *TranscriptionError
		if !errors.As(err, &classified) || classified.HTTPStatus != status || classified.UpstreamCode != "rate_limit_exceeded" || classified.RequestID != "ocreq_"+strings.Repeat("a", 48) {
			t.Fatalf("status %d: diagnostics = %+v, error = %v", status, classified, err)
		}
	}
}

func TestTranscriptionReconstructsEmptyTextFromTimedSegments(t *testing.T) {
	testTranscription(t, true, `{"text":"","language":"en","segments":[{"start":1.25,"end":3.5,"text":"Hello world"}]}`, false)
}

func TestEmptyTranscriptionAudioEvidence(t *testing.T) {
	for _, test := range []struct {
		name   string
		output string
		code   string
	}{
		{"silence", "mean_volume: -91.0 dB\nmax_volume: -91.0 dB", "audio_no_speech"},
		{"near_silence", "mean_volume: -70.0 dB\nmax_volume: -61.0 dB", "audio_no_speech"},
		{"infinite_silence", "mean_volume: -inf dB\nmax_volume: -inf dB", "audio_no_speech"},
		{"sound", "mean_volume: -18.0 dB\nmax_volume: 0.0 dB", "audio_transcription_empty"},
		{"quiet_with_peak", "mean_volume: -70.0 dB\nmax_volume: -20.0 dB", "audio_transcription_empty"},
		{"unavailable", "invalid audio", "audio_transcription_empty"},
	} {
		t.Run(test.name, func(t *testing.T) {
			err := emptyTranscriptionError(parseAudioSignal([]byte(test.output)))
			if err.Code != test.code || err.Retryable() {
				t.Fatalf("error = %+v", err)
			}
			if test.code == "audio_transcription_empty" && !strings.Contains(err.Message, "does not prove") {
				t.Fatal("empty response must preserve uncertainty about speech")
			}
		})
	}
}

func TestEmptyTranscriptionWithRealAudio(t *testing.T) {
	ffmpeg := os.Getenv("KRILLIN_TEST_FFMPEG")
	if ffmpeg == "" {
		t.Skip("set KRILLIN_TEST_FFMPEG to verify real silent and non-silent audio")
	}
	previousFFmpeg := storage.FfmpegPath
	storage.FfmpegPath = ffmpeg
	t.Cleanup(func() { storage.FfmpegPath = previousFFmpeg })
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"text":"","segments":[]}`))
	}))
	defer server.Close()
	for _, test := range []struct {
		name, source, code string
	}{
		{"silence", "anullsrc=r=16000:cl=mono", "audio_no_speech"},
		{"tone", "sine=frequency=440:sample_rate=16000", "audio_transcription_empty"},
	} {
		t.Run(test.name, func(t *testing.T) {
			dir := t.TempDir()
			audio := filepath.Join(dir, "audio.wav")
			output, err := exec.Command(ffmpeg, "-hide_banner", "-nostdin", "-f", "lavfi", "-i", test.source, "-t", "0.5", audio).CombinedOutput()
			if err != nil {
				t.Fatalf("generate fixture: %v: %s", err, output)
			}
			_, err = NewOfficialClient(server.URL, "test", "", "chosen-asr").Transcription(audio, "en", dir)
			var classified *TranscriptionError
			if !errors.As(err, &classified) || classified.Code != test.code {
				t.Fatalf("error = %v, want %s", err, test.code)
			}
		})
	}
}
