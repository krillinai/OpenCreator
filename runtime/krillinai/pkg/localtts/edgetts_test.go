package localtts

import (
	"bufio"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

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

func TestOfflineCheckTTSDependencyUsesNativeClientWithoutBinary(t *testing.T) {
	log.InitLogger()
	prevProvider := config.Conf.Tts.Provider
	prevPath := storage.EdgeTtsPath
	t.Cleanup(func() {
		config.Conf.Tts.Provider = prevProvider
		storage.EdgeTtsPath = prevPath
	})
	config.Conf.Tts.Provider = "edge-tts"
	storage.EdgeTtsPath = "/stale/edge-tts"
	t.Setenv("KRILLINAI_OFFLINE_DEPENDENCIES", "1")
	t.Setenv("KRILLINAI_RESOURCE_ROOT", t.TempDir())
	t.Setenv("OPENCREATOR_EDGE_TTS_COMMAND", "")
	t.Setenv("PATH", t.TempDir())

	if err := deps.CheckTTSDependency(); err != nil {
		t.Fatalf("CheckTTSDependency() error = %v, want nil (native Edge-TTS fallback)", err)
	}
	if storage.EdgeTtsPath != "" {
		t.Fatalf("storage.EdgeTtsPath = %q, want empty string for native client", storage.EdgeTtsPath)
	}
}

func TestExplicitInvalidEdgeTTSCommandReturnsStructuredMissingError(t *testing.T) {
	log.InitLogger()
	prevProvider := config.Conf.Tts.Provider
	t.Cleanup(func() { config.Conf.Tts.Provider = prevProvider })
	config.Conf.Tts.Provider = "edge-tts"
	t.Setenv("OPENCREATOR_EDGE_TTS_COMMAND", filepath.Join(t.TempDir(), "does-not-exist-edge-tts"))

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

func TestGenerateSecMsGecDeterministic(t *testing.T) {
	cases := []struct {
		name string
		at   time.Time
		want string
	}{
		{
			name: "window_start",
			at:   time.Date(2026, 1, 15, 12, 3, 45, 0, time.UTC),
			want: "DE5B0D56FA5408ED-9EEBBA3CDCF6E59787B0236485CCEBBA476CD41E962A8C649A390C403494CE5A",
		},
		{
			name: "same_5min_window",
			at:   time.Date(2026, 1, 15, 12, 4, 59, 0, time.UTC),
			want: "DE5B0D56FA5408ED-9EEBBA3CDCF6E59787B0236485CCEBBA476CD41E962A8C649A390C403494CE5A",
		},
		{
			name: "next_5min_window",
			at:   time.Date(2026, 1, 15, 12, 5, 0, 0, time.UTC),
			want: "0FE5D6FA1CC453FD-E62E63E8D8C8E691EC25DC61FD0B3D6CC046BE733F4B577F0A95949D525C22C0",
		},
		{
			name: "feb_2026_1000",
			at:   time.Date(2026, 2, 1, 10, 0, 0, 0, time.UTC),
			want: "AD2F1B3CD82C2309-EE4D55CEB46733751538D304BB2F9494F2ABA66B8B56A48A4572542791A0D352",
		},
		{
			name: "feb_2026_1020",
			at:   time.Date(2026, 2, 1, 10, 20, 0, 0, time.UTC),
			want: "5651B48C16D55863-9A5F73703F38BD35EA6C99FF56945387C19617B8A24A04F5B088319351ADD495",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := generateSecMsGec(tc.at)
			if len(got) != 81 || got[16] != '-' || got != strings.ToUpper(got) {
				t.Fatalf("token format = %q, want <16 hex>-<64 hex> uppercase", got)
			}
			if got != tc.want {
				t.Fatalf("generateSecMsGec(%s) = %q, want %q", tc.at.Format(time.RFC3339), got, tc.want)
			}
		})
	}
	if generateSecMsGec(cases[0].at) == generateSecMsGec(cases[2].at) {
		t.Fatal("tokens across 5-minute windows should differ")
	}
}

func writeServerWSFrame(w io.Writer, opcode byte, payload []byte) error {
	var header [10]byte
	header[0] = 0x80 | (opcode & 0x0F)
	n := 2
	length := len(payload)
	switch {
	case length <= 125:
		header[1] = byte(length)
	case length <= 65535:
		header[1] = 126
		binary.BigEndian.PutUint16(header[2:4], uint16(length))
		n = 4
	default:
		header[1] = 127
		binary.BigEndian.PutUint64(header[2:10], uint64(length))
		n = 10
	}
	if _, err := w.Write(header[:n]); err != nil {
		return err
	}
	_, err := w.Write(payload)
	return err
}

func buildAudioBinaryPayload(chunk []byte) []byte {
	hdr := []byte("X-RequestId:abc\r\nContent-Type:audio/mpeg\r\nPath:audio\r\n")
	buf := make([]byte, 2+len(hdr)+len(chunk))
	binary.BigEndian.PutUint16(buf[:2], uint16(len(hdr)))
	copy(buf[2:], hdr)
	copy(buf[2+len(hdr):], chunk)
	return buf
}

func newMockEdgeWSServer(t *testing.T, handler func(w http.ResponseWriter, r *http.Request, conn net.Conn, br *bufio.Reader)) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if handler == nil {
			http.Error(w, "no handler", http.StatusInternalServerError)
			return
		}
		hj, ok := w.(http.Hijacker)
		if !ok {
			http.Error(w, "hijack unsupported", http.StatusInternalServerError)
			return
		}
		if r.Header.Get("Upgrade") != "websocket" {
			http.Error(w, "bad upgrade", http.StatusBadRequest)
			return
		}
		accept := computeWebSocketAccept(r.Header.Get("Sec-WebSocket-Key"))
		conn, rw, err := hj.Hijack()
		if err != nil {
			return
		}
		defer conn.Close()
		_, _ = fmt.Fprintf(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", accept)
		_ = rw.Flush()
		handler(w, r, conn, rw.Reader)
	}))
	t.Cleanup(server.Close)
	return server
}

func wsURLFromHTTP(raw string) string {
	return "ws" + strings.TrimPrefix(raw, "http")
}

func TestNativeEdgeTTSSynthesizesMP3AndWAV(t *testing.T) {
	log.InitLogger()
	prevPath := storage.EdgeTtsPath
	prevProxy := config.Conf.App.Proxy
	t.Cleanup(func() {
		storage.EdgeTtsPath = prevPath
		config.Conf.App.Proxy = prevProxy
	})
	storage.EdgeTtsPath = ""
	config.Conf.App.Proxy = ""

	fixedTime := time.Date(2026, 2, 1, 10, 0, 0, 0, time.UTC)
	var gotQuery url.Values
	var gotOrigin, gotCookie, gotAcceptEncoding, gotUserAgent string
	var gotConfig, gotSSML string

	server := newMockEdgeWSServer(t, func(_ http.ResponseWriter, r *http.Request, conn net.Conn, br *bufio.Reader) {
		gotQuery = r.URL.Query()
		gotOrigin = r.Header.Get("Origin")
		gotCookie = r.Header.Get("Cookie")
		gotAcceptEncoding = r.Header.Get("Accept-Encoding")
		gotUserAgent = r.Header.Get("User-Agent")
		_, _, cfgPayload, err := readWSFrame(br)
		if err != nil {
			return
		}
		gotConfig = string(cfgPayload)
		_, _, ssmlPayload, err := readWSFrame(br)
		if err != nil {
			return
		}
		gotSSML = string(ssmlPayload)
		_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("ID3")))
		_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("AUDIO")))
		_ = writeServerWSFrame(conn, wsOpText, []byte("X-RequestId:abc\r\nPath:turn.end\r\n\r\n{}"))
	})

	var transcodedInput []byte
	client := &EdgeTtsClient{
		wssURL: wsURLFromHTTP(server.URL),
		now:    func() time.Time { return fixedTime },
		transcode: func(_ context.Context, mp3Data []byte, outputFile string) error {
			transcodedInput = append([]byte(nil), mp3Data...)
			return os.WriteFile(outputFile, append([]byte("RIFF"), mp3Data...), 0644)
		},
	}

	mp3Path := filepath.Join(t.TempDir(), "vietnamese.mp3")
	if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
		Text:       "Xin chào <bạn> & thế giới",
		Voice:      "vi-VN-HoaiMyNeural",
		OutputFile: mp3Path,
		Speed:      1.2,
	}); err != nil {
		t.Fatalf("Synthesize(.mp3) error = %v", err)
	}
	mp3Bytes, err := os.ReadFile(mp3Path)
	if err != nil || string(mp3Bytes) != "ID3AUDIO" {
		t.Fatalf("mp3 = %q, err = %v", string(mp3Bytes), err)
	}
	if gotQuery.Get("TrustedClientToken") != edgeTrustedClientToken {
		t.Fatalf("TrustedClientToken = %q", gotQuery.Get("TrustedClientToken"))
	}
	if gotQuery.Get("Sec-MS-GEC") != generateSecMsGec(fixedTime) {
		t.Fatalf("Sec-MS-GEC = %q, want %q", gotQuery.Get("Sec-MS-GEC"), generateSecMsGec(fixedTime))
	}
	if gotQuery.Get("Sec-MS-GEC-Version") != "2-143.0.3650.75" {
		t.Fatalf("Sec-MS-GEC-Version = %q, want 2-143.0.3650.75", gotQuery.Get("Sec-MS-GEC-Version"))
	}
	if gotAcceptEncoding != "gzip, deflate, br, zstd" {
		t.Fatalf("Accept-Encoding = %q, want gzip, deflate, br, zstd", gotAcceptEncoding)
	}
	if gotUserAgent != edgeUserAgent {
		t.Fatalf("User-Agent = %q, want %q", gotUserAgent, edgeUserAgent)
	}
	if gotQuery.Get("ConnectionId") == "" || gotOrigin != edgeOrigin || !strings.HasPrefix(gotCookie, "muid=") {
		t.Fatalf("missing handshake metadata: connID=%q origin=%q cookie=%q", gotQuery.Get("ConnectionId"), gotOrigin, gotCookie)
	}
	if !strings.Contains(gotConfig, "Path:speech.config") {
		t.Fatalf("missing speech.config frame: %q", gotConfig)
	}
	if !strings.Contains(gotSSML, "xml:lang='vi-VN'") || !strings.Contains(gotSSML, "name='vi-VN-HoaiMyNeural'") ||
		!strings.Contains(gotSSML, "rate='+20%'") || !strings.Contains(gotSSML, "Xin chào &lt;bạn&gt; &amp; thế giới") {
		t.Fatalf("unexpected SSML frame: %q", gotSSML)
	}

	wavPath := filepath.Join(t.TempDir(), "vietnamese.wav")
	if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
		Text:       "Xin chào",
		Voice:      "vi-VN-HoaiMyNeural",
		OutputFile: wavPath,
	}); err != nil {
		t.Fatalf("Synthesize(.wav) error = %v", err)
	}
	wavBytes, err := os.ReadFile(wavPath)
	if err != nil || string(wavBytes) != "RIFFID3AUDIO" || string(transcodedInput) != "ID3AUDIO" {
		t.Fatalf("wav = %q, transcodedInput = %q, err = %v", string(wavBytes), string(transcodedInput), err)
	}
}

func TestNativeEdgeTTSClockSkewRetryAndErrors(t *testing.T) {
	log.InitLogger()
	prevPath := storage.EdgeTtsPath
	prevProxy := config.Conf.App.Proxy
	t.Cleanup(func() {
		storage.EdgeTtsPath = prevPath
		config.Conf.App.Proxy = prevProxy
	})
	storage.EdgeTtsPath = ""
	config.Conf.App.Proxy = ""

	t.Run("retries_once_on_403_with_date_header", func(t *testing.T) {
		var attempts atomic.Int32
		serverTime := time.Date(2026, 2, 1, 10, 20, 0, 0, time.UTC)
		localTime := time.Date(2026, 2, 1, 10, 0, 0, 0, time.UTC)
		wantRetryToken := generateSecMsGec(serverTime)
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if attempts.Add(1) == 1 {
				w.Header().Set("Date", serverTime.Format(http.TimeFormat))
				http.Error(w, "clock skew", http.StatusForbidden)
				return
			}
			if r.URL.Query().Get("Sec-MS-GEC") != wantRetryToken {
				http.Error(w, "wrong adjusted token", http.StatusForbidden)
				return
			}
			hj := w.(http.Hijacker)
			conn, rw, err := hj.Hijack()
			if err != nil {
				return
			}
			defer conn.Close()
			_, _ = fmt.Fprintf(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", computeWebSocketAccept(r.Header.Get("Sec-WebSocket-Key")))
			_ = rw.Flush()
			_, _, _, _ = readWSFrame(rw.Reader)
			_, _, _, _ = readWSFrame(rw.Reader)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("OK")))
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		}))
		t.Cleanup(server.Close)

		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL), now: func() time.Time { return localTime }}
		out := filepath.Join(t.TempDir(), "skew.mp3")
		if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hello", Voice: "en-US-AriaNeural", OutputFile: out}); err != nil {
			t.Fatalf("Synthesize() error = %v", err)
		}
		if attempts.Load() != 2 {
			t.Fatalf("attempts = %d, want 2", attempts.Load())
		}
	})

	t.Run("persistent_403_returns_non_retryable_speech_error", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Date", time.Now().UTC().Format(http.TimeFormat))
			http.Error(w, "forbidden", http.StatusForbidden)
		}))
		t.Cleanup(server.Close)
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: filepath.Join(t.TempDir(), "a.mp3")})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSHTTPStatus() != 403 || diag.TTSUpstreamCode() != "edge_tts_http_403" || diag.TTSRetryable() {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("http_429_returns_rate_limited_retryable", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "too many", http.StatusTooManyRequests)
		}))
		t.Cleanup(server.Close)
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: filepath.Join(t.TempDir(), "a.mp3")})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSHTTPStatus() != 429 || diag.TTSUpstreamCode() != "edge_tts_rate_limited" || !diag.TTSRetryable() {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("turn_end_without_audio_returns_no_audio", func(t *testing.T) {
		server := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		})
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: filepath.Join(t.TempDir(), "a.mp3")})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSUpstreamCode() != "edge_tts_no_audio" || !diag.TTSRetryable() {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("connects_through_http_proxy_tunnel", func(t *testing.T) {
		target := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("PROXY")))
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		})
		var proxyCalled atomic.Bool
		proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodConnect {
				http.Error(w, "connect required", http.StatusMethodNotAllowed)
				return
			}
			proxyCalled.Store(true)
			backend, err := net.Dial("tcp", r.Host)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadGateway)
				return
			}
			defer backend.Close()
			clientConn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				return
			}
			defer clientConn.Close()
			_, _ = io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n")
			go func() { _, _ = io.Copy(backend, clientConn) }()
			_, _ = io.Copy(clientConn, backend)
		}))
		t.Cleanup(proxy.Close)
		config.Conf.App.Proxy = proxy.URL
		t.Cleanup(func() { config.Conf.App.Proxy = "" })
		out := filepath.Join(t.TempDir(), "proxy.mp3")
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(target.URL)}
		if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: out}); err != nil {
			t.Fatalf("Synthesize via proxy error = %v", err)
		}
		if !proxyCalled.Load() {
			t.Fatal("expected HTTP CONNECT proxy to be used")
		}
		data, err := os.ReadFile(out)
		if err != nil || string(data) != "PROXY" {
			t.Fatalf("proxy audio = %q, err = %v", string(data), err)
		}
	})

	t.Run("eof_before_turn_end_returns_error_without_writing_truncated_file", func(t *testing.T) {
		server := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("PARTIAL")))
			// Close TCP without sending Path:turn.end.
		})
		out := filepath.Join(t.TempDir(), "truncated.mp3")
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: out})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSUpstreamCode() != "edge_tts_incomplete_stream" || !diag.TTSRetryable() {
			t.Fatalf("unexpected error: %v", err)
		}
		if _, statErr := os.Stat(out); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("expected truncated file not to be written, statErr=%v", statErr)
		}
	})

	t.Run("close_frame_1007_before_turn_end_parses_code_and_reason_non_retryable", func(t *testing.T) {
		payload := make([]byte, 2+len("Invalid voice name"))
		binary.BigEndian.PutUint16(payload[:2], 1007)
		copy(payload[2:], "Invalid voice name")
		server := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("PARTIAL")))
			_ = writeServerWSFrame(conn, wsOpClose, payload)
		})
		out := filepath.Join(t.TempDir(), "closed-invalid-voice.mp3")
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "bad-voice", OutputFile: out})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_voice_invalid" || !strings.Contains(err.Error(), "1007") || !strings.Contains(err.Error(), "Invalid voice name") {
			t.Fatalf("unexpected error: %v", err)
		}
		if _, statErr := os.Stat(out); !errors.Is(statErr, os.ErrNotExist) {
			t.Fatalf("expected truncated file not to be written, statErr=%v", statErr)
		}
	})

	t.Run("close_frame_1007_generic_reason_is_non_retryable", func(t *testing.T) {
		payload := make([]byte, 2+len("bad payload"))
		binary.BigEndian.PutUint16(payload[:2], 1007)
		copy(payload[2:], "bad payload")
		server := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpClose, payload)
		})
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(server.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: filepath.Join(t.TempDir(), "closed.mp3")})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_ws_close_1007" {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("fragmented_message_exceeding_max_payload_returns_non_retryable_error", func(t *testing.T) {
		clientConn, serverConn := net.Pipe()
		t.Cleanup(func() {
			_ = clientConn.Close()
			_ = serverConn.Close()
		})
		go func() {
			chunk := make([]byte, (edgeMaxWebSocketPayload/2)+1)
			writeRaw := func(firstByte byte, data []byte) {
				var hdr [10]byte
				hdr[0] = firstByte
				hdr[1] = 127
				binary.BigEndian.PutUint64(hdr[2:], uint64(len(data)))
				_, _ = serverConn.Write(hdr[:])
				_, _ = serverConn.Write(data)
			}
			// Initial text frame (FIN=0, opcode=text)
			writeRaw(wsOpText, chunk)
			// Continuation frame (FIN=1, opcode=continuation) pushing total over edgeMaxWebSocketPayload
			writeRaw(0x80|wsOpContinuation, chunk)
		}()
		_, err := readEdgeTTSAudioStream(clientConn, bufio.NewReader(clientConn))
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_frame_too_large" {
			t.Fatalf("unexpected error: %v", err)
		}
	})

	t.Run("rejects_socks5_https_proxy_from_env_non_retryable", func(t *testing.T) {
		config.Conf.App.Proxy = ""
		target, _ := url.Parse(edgeWssBaseURL)
		if _, err := resolveEdgeProxyURL(target, "socks5://127.0.0.1:1080"); err == nil {
			t.Fatal("expected error for configured socks5 proxy")
		} else {
			var diag types.TTSDiagnosticError
			if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_proxy_unsupported" {
				t.Fatalf("resolveEdgeProxyURL(configured) unexpected error: %v", err)
			}
		}

		// net/http.ProxyFromEnvironment caches env vars with sync.Once, so verify HTTPS_PROXY in a fresh subprocess.
		if os.Getenv("EDGE_TTS_SOCKS5_SUBPROCESS") == "1" {
			target, _ := url.Parse(edgeWssBaseURL)
			_, err := resolveEdgeProxyURL(target, "")
			var diag types.TTSDiagnosticError
			if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_proxy_unsupported" {
				t.Fatalf("resolveEdgeProxyURL(env) unexpected error: %v", err)
			}
			client := &EdgeTtsClient{wssURL: edgeWssBaseURL}
			err = client.Synthesize(context.Background(), types.TTSSpeechOptions{Text: "hi", Voice: "en-US-AriaNeural", OutputFile: filepath.Join(t.TempDir(), "socks.mp3")})
			if !errors.As(err, &diag) || diag.TTSRetryable() || diag.TTSUpstreamCode() != "edge_tts_proxy_unsupported" {
				t.Fatalf("Synthesize(env) unexpected error: %v", err)
			}
			return
		}
		cmd := exec.Command(os.Args[0], "-test.run=^TestNativeEdgeTTSClockSkewRetryAndErrors/rejects_socks5_https_proxy_from_env_non_retryable$")
		cmd.Env = append(os.Environ(),
			"EDGE_TTS_SOCKS5_SUBPROCESS=1",
			"HTTPS_PROXY=socks5://127.0.0.1:1080",
			"https_proxy=socks5://127.0.0.1:1080",
			"NO_PROXY=",
			"no_proxy=",
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("subprocess failed: %v\n%s", err, string(out))
		}
	})

	t.Run("closed_loopback_proxy_falls_back_to_direct_dial", func(t *testing.T) {
		target := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("DIRECT_AFTER_DEAD_LOOPBACK")))
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		})
		closedLn, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		closedAddr := closedLn.Addr().String()
		_ = closedLn.Close()

		config.Conf.App.Proxy = "http://" + closedAddr
		t.Cleanup(func() { config.Conf.App.Proxy = "" })

		out := filepath.Join(t.TempDir(), "fallback-closed.mp3")
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(target.URL)}
		if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: out,
		}); err != nil {
			t.Fatalf("Synthesize() with dead loopback proxy error = %v, want fallback success", err)
		}
		data, err := os.ReadFile(out)
		if err != nil || string(data) != "DIRECT_AFTER_DEAD_LOOPBACK" {
			t.Fatalf("fallback audio = %q, err = %v", string(data), err)
		}
	})

	t.Run("malformed_proxy_url_with_credentials_does_not_leak_credentials", func(t *testing.T) {
		target, _ := url.Parse(edgeWssBaseURL)
		rawBadProxy := "http://alice:super-secret-pass@127.0.0.1:badport"
		_, err := resolveEdgeProxyURL(target, rawBadProxy)
		if err == nil {
			t.Fatal("resolveEdgeProxyURL() error = nil, want edge_tts_proxy_invalid")
		}
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSUpstreamCode() != "edge_tts_proxy_invalid" || diag.TTSRetryable() {
			t.Fatalf("unexpected error: %v", err)
		}
		if strings.Contains(err.Error(), "alice") || strings.Contains(err.Error(), "super-secret-pass") {
			t.Fatalf("error message leaked credentials: %q", err.Error())
		}
		if errors.Unwrap(err) != nil {
			t.Fatalf("expected nil cause to prevent credential leakage, got %v", errors.Unwrap(err))
		}
	})

	t.Run("is_loopback_unauthenticated_proxy_classification", func(t *testing.T) {
		cases := []struct {
			raw  string
			want bool
		}{
			{"http://127.0.0.1:7897", true},
			{"http://127.0.0.2:7897", true},
			{"http://[::1]:7897", true},
			{"http://localhost:7897", true},
			{"http://LOCALHOST:7897", true},
			{"http://user:pass@127.0.0.1:7897", false},
			{"http://user:pass@localhost:7897", false},
			{"http://user@127.0.0.1:7897", false},
			{"http://10.0.0.1:8080", false},
			{"http://192.168.1.10:8080", false},
			{"http://proxy.corp.example:8080", false},
			{"http://localhost.corp.example:8080", false},
		}
		if isLoopbackUnauthenticatedProxy(nil) {
			t.Fatal("isLoopbackUnauthenticatedProxy(nil) = true, want false")
		}
		for _, tc := range cases {
			parsed, err := url.Parse(tc.raw)
			if err != nil {
				t.Fatalf("parse %q: %v", tc.raw, err)
			}
			if got := isLoopbackUnauthenticatedProxy(parsed); got != tc.want {
				t.Fatalf("isLoopbackUnauthenticatedProxy(%q) = %v, want %v", tc.raw, got, tc.want)
			}
		}
	})

	t.Run("loopback_proxy_connect_200_then_tls_reset_falls_back_to_direct_dial", func(t *testing.T) {
		tlsTarget := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			hj, ok := w.(http.Hijacker)
			if !ok {
				http.Error(w, "hijack unsupported", http.StatusInternalServerError)
				return
			}
			conn, rw, err := hj.Hijack()
			if err != nil {
				return
			}
			defer conn.Close()
			_, _ = fmt.Fprintf(rw, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", computeWebSocketAccept(r.Header.Get("Sec-WebSocket-Key")))
			_ = rw.Flush()
			_, _, _, _ = readWSFrame(rw.Reader)
			_, _, _, _ = readWSFrame(rw.Reader)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("DIRECT_TLS_OK")))
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		}))
		t.Cleanup(tlsTarget.Close)

		prevRootCAs := edgeTLSRootCAs
		edgeTLSRootCAs = tlsTarget.Client().Transport.(*http.Transport).TLSClientConfig.RootCAs
		t.Cleanup(func() { edgeTLSRootCAs = prevRootCAs })

		var proxyHit atomic.Bool
		resetProxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.Method != http.MethodConnect {
				http.Error(w, "connect required", http.StatusMethodNotAllowed)
				return
			}
			proxyHit.Store(true)
			clientConn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				return
			}
			_, _ = io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n")
			if tcpConn, ok := clientConn.(*net.TCPConn); ok {
				_ = tcpConn.SetLinger(0)
			}
			_ = clientConn.Close()
		}))
		t.Cleanup(resetProxy.Close)

		config.Conf.App.Proxy = resetProxy.URL
		t.Cleanup(func() { config.Conf.App.Proxy = "" })

		wssURL := "wss" + strings.TrimPrefix(tlsTarget.URL, "https")
		out := filepath.Join(t.TempDir(), "tls-reset-fallback.mp3")
		client := &EdgeTtsClient{wssURL: wssURL}
		if err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: out,
		}); err != nil {
			t.Fatalf("Synthesize() after proxy TLS reset error = %v, want direct fallback success", err)
		}
		if !proxyHit.Load() {
			t.Fatal("expected mock proxy to be contacted before fallback")
		}
		data, err := os.ReadFile(out)
		if err != nil || string(data) != "DIRECT_TLS_OK" {
			t.Fatalf("audio = %q, err = %v", string(data), err)
		}
	})

	t.Run("authenticated_loopback_proxy_is_never_bypassed", func(t *testing.T) {
		var targetCalled atomic.Bool
		target := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			targetCalled.Store(true)
			_, _, _, _ = readWSFrame(br)
			_, _, _, _ = readWSFrame(br)
			_ = writeServerWSFrame(conn, wsOpBinary, buildAudioBinaryPayload([]byte("SHOULD_NOT_REACH")))
			_ = writeServerWSFrame(conn, wsOpText, []byte("Path:turn.end\r\n\r\n{}"))
		})
		closedLn, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		closedAddr := closedLn.Addr().String()
		_ = closedLn.Close()

		config.Conf.App.Proxy = "http://user:topsecret@" + closedAddr
		t.Cleanup(func() { config.Conf.App.Proxy = "" })

		out := filepath.Join(t.TempDir(), "auth-no-bypass.mp3")
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(target.URL)}
		err = client.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: out,
		})
		if err == nil {
			t.Fatal("Synthesize() with dead authenticated loopback proxy succeeded; must NEVER bypass")
		}
		if targetCalled.Load() {
			t.Fatal("direct target was reached; authenticated proxy must NEVER be bypassed")
		}
		if strings.Contains(err.Error(), "topsecret") {
			t.Fatalf("error leaked proxy password: %q", err.Error())
		}
	})

	t.Run("non_loopback_proxy_is_never_bypassed", func(t *testing.T) {
		var targetCalled atomic.Bool
		target := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			targetCalled.Store(true)
		})

		prevDial := edgeDialContext
		t.Cleanup(func() { edgeDialContext = prevDial })
		var (
			mu     sync.Mutex
			dialed []string
		)
		edgeDialContext = func(_ context.Context, _, addr string) (net.Conn, error) {
			mu.Lock()
			dialed = append(dialed, addr)
			mu.Unlock()
			return nil, &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ECONNREFUSED}
		}

		for _, proxyAddr := range []string{"http://10.20.30.40:8080", "http://proxy.corp.example:8080"} {
			mu.Lock()
			dialed = nil
			mu.Unlock()
			config.Conf.App.Proxy = proxyAddr
			client := &EdgeTtsClient{wssURL: wsURLFromHTTP(target.URL)}
			err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
				Text:       "hello",
				Voice:      "en-US-AriaNeural",
				OutputFile: filepath.Join(t.TempDir(), "corp-no-bypass.mp3"),
			})
			if err == nil {
				t.Fatalf("proxy %s: expected error, must NEVER bypass non-loopback proxy", proxyAddr)
			}
			if targetCalled.Load() {
				t.Fatalf("proxy %s: direct target was reached; non-loopback proxy must NEVER be bypassed", proxyAddr)
			}
			mu.Lock()
			gotDialed := append([]string(nil), dialed...)
			mu.Unlock()
			if len(gotDialed) != 1 {
				t.Fatalf("proxy %s: dialed addresses = %v, want exactly 1 (proxy only, no direct fallback)", proxyAddr, gotDialed)
			}
		}
		config.Conf.App.Proxy = ""
	})

	t.Run("loopback_proxy_http_407_and_tls_cert_failure_are_never_bypassed", func(t *testing.T) {
		var targetCalled atomic.Bool
		target := newMockEdgeWSServer(t, func(_ http.ResponseWriter, _ *http.Request, conn net.Conn, br *bufio.Reader) {
			targetCalled.Store(true)
		})

		// HTTP 407 from loopback proxy must not fall back.
		proxy407 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Error(w, "proxy auth required", http.StatusProxyAuthRequired)
		}))
		t.Cleanup(proxy407.Close)
		config.Conf.App.Proxy = proxy407.URL
		t.Cleanup(func() { config.Conf.App.Proxy = "" })
		client := &EdgeTtsClient{wssURL: wsURLFromHTTP(target.URL)}
		err := client.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: filepath.Join(t.TempDir(), "proxy-407.mp3"),
		})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSHTTPStatus() != http.StatusProxyAuthRequired || targetCalled.Load() {
			t.Fatalf("407 proxy err = %v, targetCalled = %v; must not bypass", err, targetCalled.Load())
		}

		// TLS cert verification failure through loopback proxy must not fall back.
		untrustedTarget := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
		t.Cleanup(untrustedTarget.Close)
		tunnelProxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			backend, err := net.Dial("tcp", r.Host)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadGateway)
				return
			}
			defer backend.Close()
			clientConn, _, err := w.(http.Hijacker).Hijack()
			if err != nil {
				return
			}
			defer clientConn.Close()
			_, _ = io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n")
			go func() { _, _ = io.Copy(backend, clientConn) }()
			_, _ = io.Copy(clientConn, backend)
		}))
		t.Cleanup(tunnelProxy.Close)
		config.Conf.App.Proxy = tunnelProxy.URL

		var directDialed atomic.Bool
		prevDial := edgeDialContext
		edgeDialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
			if addr == strings.TrimPrefix(untrustedTarget.URL, "https://") {
				directDialed.Store(true)
			}
			return prevDial(ctx, network, addr)
		}
		t.Cleanup(func() { edgeDialContext = prevDial })

		wssUntrusted := "wss" + strings.TrimPrefix(untrustedTarget.URL, "https")
		tlsClient := &EdgeTtsClient{wssURL: wssUntrusted}
		err = tlsClient.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: filepath.Join(t.TempDir(), "tls-cert-fail.mp3"),
		})
		if !errors.As(err, &diag) || diag.TTSUpstreamCode() != "edge_tts_tls_failed" || diag.TTSRetryable() {
			t.Fatalf("TLS cert failure err = %v, want non-retryable edge_tts_tls_failed", err)
		}
		if directDialed.Load() {
			t.Fatal("direct dial was attempted after TLS cert verification failure; must NEVER bypass")
		}
	})

	t.Run("loopback_proxy_and_direct_both_fail_preserves_classified_error_and_causes", func(t *testing.T) {
		closedProxyLn, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		closedProxyAddr := closedProxyLn.Addr().String()
		_ = closedProxyLn.Close()

		closedTargetLn, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		closedTargetAddr := closedTargetLn.Addr().String()
		_ = closedTargetLn.Close()

		config.Conf.App.Proxy = "http://" + closedProxyAddr
		t.Cleanup(func() { config.Conf.App.Proxy = "" })

		client := &EdgeTtsClient{wssURL: "ws://" + closedTargetAddr}
		err = client.Synthesize(context.Background(), types.TTSSpeechOptions{
			Text:       "hello",
			Voice:      "en-US-AriaNeural",
			OutputFile: filepath.Join(t.TempDir(), "both-fail.mp3"),
		})
		var diag types.TTSDiagnosticError
		if !errors.As(err, &diag) || diag.TTSUpstreamCode() != "edge_tts_connection_refused" || !diag.TTSRetryable() {
			t.Fatalf("both-fail err = %v (code=%q retry=%v), want edge_tts_connection_refused", err, diag.TTSUpstreamCode(), diag.TTSRetryable())
		}
		if !strings.Contains(err.Error(), "loopback proxy failed") || !strings.Contains(err.Error(), "direct fallback failed") {
			t.Fatalf("both-fail message = %q, want both proxy and direct failure details", err.Error())
		}
	})
}
