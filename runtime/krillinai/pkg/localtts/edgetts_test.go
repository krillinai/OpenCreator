package localtts

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"krillin-ai/config"
	"krillin-ai/internal/deps"
	"krillin-ai/internal/storage"
	"krillin-ai/internal/types"
	"krillin-ai/log"
)

func writeFakeEdgeTTS(t *testing.T, script string) string {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("shell script fixture is POSIX-only")
	}
	path := filepath.Join(t.TempDir(), "edge-tts")
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script+"\n"), 0755); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestEdgeTTSPreservesStderrClassifiesErrorsAndRunsSingleAttempt(t *testing.T) {
	log.InitLogger()
	prevPath := storage.EdgeTtsPath
	prevProxy := config.Conf.App.Proxy
	t.Cleanup(func() {
		storage.EdgeTtsPath = prevPath
		config.Conf.App.Proxy = prevProxy
	})

	cases := []struct {
		name       string
		script     string
		wantCode   string
		wantStatus int
		wantRetry  bool
		wantSubstr string
	}{
		{
			name:       "http_403",
			script:     `echo "WSServerHandshakeError: 403, message='Invalid response status', status=403" >&2; exit 1`,
			wantCode:   "edge_tts_http_403",
			wantStatus: 403,
			wantRetry:  false,
			wantSubstr: "403",
		},
		{
			name:       "no_audio",
			script:     `echo "NoAudioReceived: No audio was received." >&2; exit 1`,
			wantCode:   "edge_tts_no_audio",
			wantRetry:  true,
			wantSubstr: "NoAudioReceived",
		},
		{
			name:       "dns_failed",
			script:     `echo "ClientConnectorDNSError: failed to resolve host" >&2; exit 1`,
			wantCode:   "edge_tts_dns_failed",
			wantRetry:  true,
			wantSubstr: "failed to resolve",
		},
		{
			name:       "tls_failed",
			script:     `echo "SSL error: certificate verify failed" >&2; exit 1`,
			wantCode:   "edge_tts_tls_failed",
			wantRetry:  false,
			wantSubstr: "certificate verify",
		},
		{
			name:       "proxy_failed",
			script:     `echo "ProxyError: proxy connection refused" >&2; exit 1`,
			wantCode:   "edge_tts_proxy_failed",
			wantRetry:  true,
			wantSubstr: "ProxyError",
		},
		{
			name:       "empty_audio",
			script:     `while [ "$#" -gt 0 ]; do if [ "$1" = "--output" ]; then out="$2"; shift 2; else shift; fi; done; : > "$out"`,
			wantCode:   "edge_tts_empty_audio",
			wantRetry:  true,
			wantSubstr: "empty audio",
		},
	}

	client := NewEdgeTtsClient()
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			countFile := filepath.Join(t.TempDir(), "count")
			storage.EdgeTtsPath = writeFakeEdgeTTS(t, "echo x >> \""+countFile+"\"\n"+tc.script)
			err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
				Text:       "hello",
				Voice:      "en-US-AriaNeural",
				OutputFile: filepath.Join(t.TempDir(), "out.wav"),
			})
			var diag types.TTSDiagnosticError
			if !errors.As(err, &diag) {
				t.Fatalf("expected TTSDiagnosticError, got %T: %v", err, err)
			}
			if diag.TTSProvider() != "edge-tts" || diag.TTSUpstreamCode() != tc.wantCode || diag.TTSHTTPStatus() != tc.wantStatus || diag.TTSRetryable() != tc.wantRetry {
				t.Fatalf("diagnostics = (provider=%q code=%q status=%d retry=%v), want (edge-tts %q %d %v)",
					diag.TTSProvider(), diag.TTSUpstreamCode(), diag.TTSHTTPStatus(), diag.TTSRetryable(),
					tc.wantCode, tc.wantStatus, tc.wantRetry)
			}
			if !strings.Contains(err.Error(), tc.wantSubstr) {
				t.Fatalf("err = %q, want substring %q", err.Error(), tc.wantSubstr)
			}
			rawCount, _ := os.ReadFile(countFile)
			if lines := len(strings.Fields(string(rawCount))); lines != 1 {
				t.Fatalf("attempts = %d, want 1 (no redundant inner retry)", lines)
			}
		})
	}
}

func TestEdgeTTSInjectsConfiguredProxyEnv(t *testing.T) {
	log.InitLogger()
	prevPath := storage.EdgeTtsPath
	prevProxy := config.Conf.App.Proxy
	t.Cleanup(func() {
		storage.EdgeTtsPath = prevPath
		config.Conf.App.Proxy = prevProxy
	})

	envFile := filepath.Join(t.TempDir(), "env")
	storage.EdgeTtsPath = writeFakeEdgeTTS(t, `while [ "$#" -gt 0 ]; do if [ "$1" = "--output" ]; then out="$2"; shift 2; else shift; fi; done; printf "HTTP_PROXY=%s\nHTTPS_PROXY=%s\n" "$HTTP_PROXY" "$HTTPS_PROXY" > "`+envFile+`"; printf "RIFF" > "$out"`)
	config.Conf.App.Proxy = "http://127.0.0.1:7890"

	err := NewEdgeTtsClient().Synthesize(context.Background(), types.TTSSpeechOptions{
		Text:       "proxy test",
		Voice:      "",
		OutputFile: filepath.Join(t.TempDir(), "out.wav"),
	})
	if err != nil {
		t.Fatalf("Synthesize() error = %v", err)
	}
	envData, err := os.ReadFile(envFile)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(envData), "HTTP_PROXY=http://127.0.0.1:7890") ||
		!strings.Contains(string(envData), "HTTPS_PROXY=http://127.0.0.1:7890") {
		t.Fatalf("proxy env not injected: %q", string(envData))
	}
}

func TestOfflineCheckTTSDependencyReturnsStructuredMissingError(t *testing.T) {
	log.InitLogger()
	prevProvider := config.Conf.Tts.Provider
	t.Cleanup(func() { config.Conf.Tts.Provider = prevProvider })
	config.Conf.Tts.Provider = "edge-tts"
	t.Setenv("KRILLINAI_OFFLINE_DEPENDENCIES", "1")
	t.Setenv("KRILLINAI_RESOURCE_ROOT", t.TempDir())
	t.Setenv("OPENCREATOR_EDGE_TTS_COMMAND", "")
	t.Setenv("PATH", t.TempDir())

	err := deps.CheckTTSDependency()
	var diag types.TTSDiagnosticError
	if !errors.As(err, &diag) {
		t.Fatalf("expected TTSDiagnosticError, got %T: %v", err, err)
	}
	if diag.TTSProvider() != "edge-tts" || diag.TTSUpstreamCode() != "edge_tts_binary_missing" || diag.TTSRetryable() {
		t.Fatalf("unexpected diagnostics: provider=%q code=%q retry=%v",
			diag.TTSProvider(), diag.TTSUpstreamCode(), diag.TTSRetryable())
	}
}
