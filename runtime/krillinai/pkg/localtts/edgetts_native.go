package localtts

import (
	"bufio"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"krillin-ai/config"
	"krillin-ai/internal/storage"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"math"
	"math/bits"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
	"syscall"
	"time"

	"go.uber.org/zap"
)

const (
	edgeTrustedClientToken  = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
	edgeSecMsGecVersion     = "2-143.0.3650.75"
	edgeWssBaseURL          = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1"
	edgeOrigin              = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"
	edgeUserAgent           = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0"
	edgeWinEpochOffset      = int64(11644473600)
	edgeWebSocketGUID       = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
	edgeMaxWebSocketPayload = 16 << 20
	edgeMaxAudioBytes       = 100 << 20
	edgeMaxOutputBytes      = 400
)

var edgeVoiceLocalePattern = regexp.MustCompile(`^([A-Za-z]{2,3}-[A-Za-z]{2,4})(?:-|$)`)

const (
	wsOpContinuation = 0x0
	wsOpText         = 0x1
	wsOpBinary       = 0x2
	wsOpClose        = 0x8
	wsOpPing         = 0x9
	wsOpPong         = 0xA
)

var (
	edgeSHA256Initial = [8]uint32{
		0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
		0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
	}
	edgeSHA256State = [8]uint32{
		0xFD9FBEA2, 0x91243CE7, 0xBE499094, 0xCD2E1E0A,
		0x6C006F49, 0x04BD35AB, 0xFEB0A7E4, 0x03EFFBD2,
	}
	edgeSHA256Schedule = [14]uint32{
		0xEB24BF9E, 0x1558691F, 0xA0C09EE2, 0x0CFA32BA,
		0xA622EE8C, 0xD1DD9491, 0xC0DD25A0, 0xF9E70AB6,
		0xF0C31573, 0x7058CE4E, 0x7188E606, 0x00E5AB33,
		0xD258B060, 0x72766564,
	}
	edgeSHA256RoundConstants = [64]uint32{
		0x428A2F98, 0x71374491, 0xB5C0FBCF, 0xE9B5DBA5,
		0x3956C25B, 0x59F111F1, 0x923F82A4, 0xAB1C5ED5,
		0xD807AA98, 0x12835B01, 0x243185BE, 0x550C7DC3,
		0x72BE5D74, 0x80DEB1FE, 0x9BDC06A7, 0xC19BF174,
		0xE49B69C1, 0xEFBE4786, 0x0FC19DC6, 0x240CA1CC,
		0x2DE92C6F, 0x4A7484AA, 0x5CB0A9DC, 0x76F988DA,
		0x983E5152, 0xA831C66D, 0xB00327C8, 0xBF597FC7,
		0xC6E00BF3, 0xD5A79147, 0x06CA6351, 0x14292967,
		0x27B70A85, 0x2E1B2138, 0x4D2C6DFC, 0x53380D13,
		0x650A7354, 0x766A0ABB, 0x81C2C92E, 0x92722C85,
		0xA2BFE8A1, 0xA81A664B, 0xC24B8B70, 0xC76C51A3,
		0xD192E819, 0xD6990624, 0xF40E3585, 0x106AA070,
		0x19A4C116, 0x1E376C08, 0x2748774C, 0x34B0BCB5,
		0x391C0CB3, 0x4ED8AA4A, 0x5B9CCA4F, 0x682E6FF3,
		0x748F82EE, 0x78A5636F, 0x84C87814, 0x8CC70208,
		0x90BEFFFA, 0xA4506CEB, 0xBEF9A3F7, 0xC67178F2,
	}
	edgeSHA256BlockConstants = func() [64]uint32 {
		c := edgeSHA256RoundConstants
		c[14] = edgeSHA256Adjustment
		return c
	}()
	edgeCS64Coefficients = [14][2]uint32{
		{0xE82E91B1, 0xB32700D0}, {0x44DE24C6, 0x88DFF51D},
		{0x3BEB65BC, 0x29514038}, {0xC89C5933, 0xB328CBDF},
		{0x8D1EC211, 0xD405B4D5}, {0x314EF5D5, 0x26E55F3C},
		{0xE92491B1, 0x607801C6}, {0xF0A5B9D5, 0x82B2C1FB},
		{0x06064CF3, 0xFA51A3DA}, {0xDA79FA60, 0x207CC464},
		{0xBED20560, 0x3C3C74F3}, {0x89F9C9F8, 0xD2D14B61},
		{0x35FA38C6, 0xBB04A2C1}, {0xCB49E3C6, 0xC5626167},
	}
)

const (
	edgeSHA256Adjustment       = uint32(0xC9DC06A7)
	edgeSHA256Sigma0Adjustment = uint32(0x059C0B80)
	edgeSHA256Sigma1Adjustment = uint32(0x000B92C0)
	edgeCS64Factor             = uint32(0x82893933)
	edgeCS64Adjustment0        = uint32(0xF2F90B1A)
	edgeCS64Adjustment1        = uint32(0x0B1A0000)
)

func edgeSigma0(x uint32) uint32 {
	return bits.RotateLeft32(x, -7) ^ bits.RotateLeft32(x, -18) ^ (x >> 3)
}

func edgeSigma1(x uint32) uint32 {
	return bits.RotateLeft32(x, -17) ^ bits.RotateLeft32(x, -19) ^ (x >> 10)
}

func edgeExpandSHA256Schedule(words *[64]uint32, firstWord int) {
	for i := firstWord; i < 64; i++ {
		words[i] = edgeSigma1(words[i-2]) + words[i-7] + edgeSigma0(words[i-15]) + words[i-16]
	}
}

func edgeSHA256Rounds(state [8]uint32, words *[64]uint32, firstRound int) [8]uint32 {
	a, b, c, d, e, f, g, h := state[0], state[1], state[2], state[3], state[4], state[5], state[6], state[7]
	constants := &edgeSHA256RoundConstants
	if firstRound == 14 {
		constants = &edgeSHA256BlockConstants
	}
	for i := firstRound; i < 64; i++ {
		s1 := bits.RotateLeft32(e, -6) ^ bits.RotateLeft32(e, -11) ^ bits.RotateLeft32(e, -25)
		ch := g ^ (e & (f ^ g))
		t1 := h + s1 + ch + constants[i] + words[i]
		s0 := bits.RotateLeft32(a, -2) ^ bits.RotateLeft32(a, -13) ^ bits.RotateLeft32(a, -22)
		maj := (a & b) | (c & (a | b))
		t2 := s0 + maj
		h = g
		g = f
		f = e
		e = d + t1
		d = c
		c = b
		b = a
		a = t1 + t2
	}
	return [8]uint32{a, b, c, d, e, f, g, h}
}

func edgeSHA256Init(prefix []byte) [8]uint32 {
	var words [64]uint32
	words[14] = uint32(prefix[0])<<16 | uint32(prefix[1])<<8 | uint32(prefix[2])
	words[15] = binary.BigEndian.Uint32(prefix[3:7])
	for i := 16; i < 30; i++ {
		value := edgeSHA256Schedule[i-16]
		if i-2 >= 14 {
			s1 := edgeSigma1(words[i-2])
			if i == 16 {
				s1 ^= edgeSHA256Sigma1Adjustment
			}
			value += s1
		}
		if i-7 >= 14 {
			value += words[i-7]
		}
		if i-15 >= 14 {
			s0 := edgeSigma0(words[i-15])
			if i == 29 {
				s0 ^= edgeSHA256Sigma0Adjustment
			}
			value += s0
		}
		words[i] = value
	}
	words[30] = edgeSigma1(words[28]) + words[23] + edgeSigma0(words[15]) + words[14] + edgeSHA256Adjustment - edgeSHA256RoundConstants[14]
	edgeExpandSHA256Schedule(&words, 31)
	working := edgeSHA256Rounds(edgeSHA256State, &words, 14)
	var out [8]uint32
	for i := range out {
		out[i] = edgeSHA256Initial[i] + working[i]
	}
	return out
}

func edgeSHA256Digest(data []byte) [32]byte {
	length := 57 + len(data)
	padZeros := ((55-length)%64 + 64) % 64
	padded := make([]byte, 0, len(data)-7+1+padZeros+8)
	padded = append(padded, data[7:]...)
	padded = append(padded, 0x80)
	padded = append(padded, make([]byte, padZeros)...)
	var lenBuf [8]byte
	binary.BigEndian.PutUint64(lenBuf[:], uint64(length)*8)
	padded = append(padded, lenBuf[:]...)

	state := edgeSHA256Init(data[:7])
	var words [64]uint32
	for offset := 0; offset < len(padded); offset += 64 {
		for i := 0; i < 16; i++ {
			words[i] = binary.BigEndian.Uint32(padded[offset+i*4 : offset+i*4+4])
		}
		edgeExpandSHA256Schedule(&words, 16)
		working := edgeSHA256Rounds(state, &words, 0)
		for i := range state {
			state[i] += working[i]
		}
	}
	var out [32]byte
	for i, word := range state {
		binary.BigEndian.PutUint32(out[i*4:i*4+4], word)
	}
	return out
}

func edgeCS64WordsLE4Even(data []byte) []uint32 {
	rem := (4 - (len(data) % 4)) % 4
	padded := make([]byte, len(data)+rem)
	copy(padded, data)
	wordCount := len(padded) / 4
	capCount := wordCount
	if capCount%2 != 0 {
		capCount++
	}
	words := make([]uint32, capCount)
	for i := 0; i < wordCount; i++ {
		words[i] = binary.LittleEndian.Uint32(padded[i*4 : i*4+4])
	}
	return words
}

func edgeCS64Digest(data []byte, digest [32]byte) (uint32, uint32) {
	keyA := binary.LittleEndian.Uint32(digest[0:4]) | 1
	keyB := binary.LittleEndian.Uint32(digest[4:8]) | 1
	factors := [2]uint32{
		keyA * edgeCS64Factor,
		keyB * edgeCS64Factor,
	}

	prefixed := make([]byte, 1+len(data))
	copy(prefixed[1:], data)
	words := edgeCS64WordsLE4Even(prefixed)

	totalTerms := len(edgeCS64Coefficients) + len(words)
	terms := make([]uint32, totalTerms)
	offsets := make([]uint32, totalTerms)
	for i, coeff := range edgeCS64Coefficients {
		terms[i] = coeff[0] * factors[i%2]
		offsets[i] = coeff[1]
	}
	base := len(edgeCS64Coefficients)
	for i, word := range words {
		var term, offset uint32
		if i%2 == 0 {
			term = word * keyA
			offset = bits.RotateLeft32(word, 16) * 0xEF0569FB
		} else {
			term = word * keyB
			offset = bits.RotateLeft32(word, 16) * 0xC31713DB
		}
		if i == 0 {
			term += edgeCS64Adjustment0 * factors[0]
			offset += edgeCS64Adjustment1
		}
		terms[base+i] = term
		offsets[base+i] = offset
	}

	var swapAcc, swapLast, state, acc uint32
	for i := 0; i < len(terms); i += 2 {
		x, y := terms[i], terms[i+1]
		t := bits.RotateLeft32(offsets[i]+x, 16)
		q := t * 0x76F50F34
		swapAcc += bits.RotateLeft32(q, 16)*0xC3EFEA97 + q

		t = bits.RotateLeft32(offsets[i+1]+y, 16)
		q = t * 0x1881CE3C
		swapLast = bits.RotateLeft32(q, 16)*0x35BD1EC9 + q
		swapAcc += swapLast

		state = state*keyA + x
		state = bits.RotateLeft32(state, 16) * 0xCF98B111
		state = bits.RotateLeft32(state, 16) * 0x87085B9F
		state = bits.RotateLeft32(state, 16) * 0x12CEB96D
		state = bits.RotateLeft32(state, 16) * 0x257E1D83
		acc += state

		t = state*keyB + y
		t = bits.RotateLeft32(t, 16) * 0xA27416F5
		t = bits.RotateLeft32(t, 16) * 0xD38396FF
		state = bits.RotateLeft32(bits.RotateLeft32(t, 16)*0x7C932B89, 16) * 0xBFA49F69
		acc += state
	}
	return swapLast ^ state, swapAcc ^ acc
}

func generateSecMsGec(now time.Time) string {
	secs := now.UTC().Unix() + edgeWinEpochOffset
	rem := secs % 300
	if rem < 0 {
		rem += 300
	}
	secs -= rem
	ticks := secs * 10_000_000
	strToHash := []byte(fmt.Sprintf("%d%s", ticks, edgeTrustedClientToken))
	digest := edgeSHA256Digest(strToHash)
	lo, hi := edgeCS64Digest(strToHash, digest)
	var cs64Buf [8]byte
	binary.LittleEndian.PutUint32(cs64Buf[0:4], lo)
	binary.LittleEndian.PutUint32(cs64Buf[4:8], hi)
	return strings.ToUpper(hex.EncodeToString(cs64Buf[:])) + "-" + strings.ToUpper(hex.EncodeToString(digest[:]))
}

func buildEdgeTTSWebSocketURL(baseURL string, now time.Time, connID string) (string, error) {
	parsed, err := url.Parse(strings.TrimSpace(baseURL))
	if err != nil {
		return "", fmt.Errorf("invalid edge-tts websocket URL: %w", err)
	}
	if parsed.Scheme != "wss" && parsed.Scheme != "ws" {
		return "", fmt.Errorf("unsupported edge-tts websocket scheme: %s", parsed.Scheme)
	}
	query := parsed.Query()
	query.Set("TrustedClientToken", edgeTrustedClientToken)
	query.Set("ConnectionId", connID)
	query.Set("Sec-MS-GEC", generateSecMsGec(now))
	query.Set("Sec-MS-GEC-Version", edgeSecMsGecVersion)
	parsed.RawQuery = query.Encode()
	return parsed.String(), nil
}

func randomHexUpper(numBytes int) (string, error) {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return strings.ToUpper(hex.EncodeToString(buf)), nil
}

func edgeVoiceLocale(voice string) string {
	if match := edgeVoiceLocalePattern.FindStringSubmatch(strings.TrimSpace(voice)); len(match) == 2 {
		return match[1]
	}
	return "en-US"
}

func edgeProsodyRate(speed float64) string {
	if speed <= 0 || speed == 1 || math.IsNaN(speed) || math.IsInf(speed, 0) {
		return "+0%"
	}
	pct := int(math.Round((speed - 1.0) * 100))
	if pct > 100 {
		pct = 100
	}
	if pct < -50 {
		pct = -50
	}
	return fmt.Sprintf("%+d%%", pct)
}

func sanitizeEdgeTTSText(input string) string {
	var b strings.Builder
	b.Grow(len(input))
	for _, r := range input {
		if r < 0x20 && r != '\t' && r != '\n' && r != '\r' {
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}

func buildEdgeTTSSpeechConfigFrame(ts string) string {
	return fmt.Sprintf(
		"X-Timestamp:%s\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}",
		ts,
	)
}

func buildEdgeTTSSSMLFrame(requestID, ts, voice, text string, speed float64) (string, error) {
	var escaped bytes.Buffer
	if err := xml.EscapeText(&escaped, []byte(sanitizeEdgeTTSText(text))); err != nil {
		return "", err
	}
	var escapedVoice bytes.Buffer
	if err := xml.EscapeText(&escapedVoice, []byte(voice)); err != nil {
		return "", err
	}
	locale := edgeVoiceLocale(voice)
	rate := edgeProsodyRate(speed)
	ssml := fmt.Sprintf(
		"<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='%s'><voice name='%s'><prosody pitch='+0Hz' rate='%s' volume='+0%%'>%s</prosody></voice></speak>",
		locale,
		escapedVoice.String(),
		rate,
		escaped.String(),
	)
	return fmt.Sprintf(
		"X-RequestId:%s\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:%s\r\nPath:ssml\r\n\r\n%s",
		requestID,
		ts,
		ssml,
	), nil
}

func edgeJSUTCTimestamp(now time.Time) string {
	return now.UTC().Format("Mon Jan 02 2006 15:04:05 GMT+0000 (Coordinated Universal Time)")
}

func (c *EdgeTtsClient) synthesizeNative(ctx context.Context, options types.TTSSpeechOptions, voice, absOutputFile string) error {
	attemptCtx, cancel := context.WithTimeout(ctx, defaultEdgeTTSTimeout)
	defer cancel()

	baseURL := strings.TrimSpace(c.wssURL)
	if baseURL == "" {
		baseURL = edgeWssBaseURL
	}
	nowFn := c.now
	if nowFn == nil {
		nowFn = time.Now
	}

	var (
		conn      net.Conn
		br        *bufio.Reader
		clockSkew time.Duration
		err       error
	)
	for attempt := 0; attempt < 2; attempt++ {
		reqTime := nowFn().Add(clockSkew)
		connID, idErr := randomHexUpper(16)
		if idErr != nil {
			return idErr
		}
		muid, muidErr := randomHexUpper(16)
		if muidErr != nil {
			return muidErr
		}
		targetURL, urlErr := buildEdgeTTSWebSocketURL(baseURL, reqTime, connID)
		if urlErr != nil {
			return &types.SpeechError{
				Provider:     "edge-tts",
				UpstreamCode: "edge_tts_invalid_url",
				Message:      urlErr.Error(),
				Retryable:    false,
				Cause:        urlErr,
			}
		}
		var respDate string
		var statusCode int
		conn, br, statusCode, respDate, err = dialEdgeWebSocket(attemptCtx, targetURL, muid, config.Conf.App.Proxy)
		if err == nil {
			break
		}
		if statusCode == http.StatusForbidden && attempt == 0 && respDate != "" {
			if serverTime, parseErr := http.ParseTime(respDate); parseErr == nil {
				clockSkew = serverTime.Sub(reqTime)
				continue
			}
		}
		return classifyNativeEdgeError(ctx, attemptCtx, err, statusCode)
	}
	defer conn.Close()

	// Ensure cancellation interrupts blocking socket reads/writes.
	done := make(chan struct{})
	defer close(done)
	go func() {
		select {
		case <-attemptCtx.Done():
			_ = conn.SetDeadline(time.Now())
		case <-done:
		}
	}()

	if deadline, ok := attemptCtx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}

	ts := edgeJSUTCTimestamp(nowFn().Add(clockSkew))
	if err := writeWSFrame(conn, wsOpText, []byte(buildEdgeTTSSpeechConfigFrame(ts))); err != nil {
		return classifyNativeEdgeError(ctx, attemptCtx, err, 0)
	}

	reqID, err := randomHexUpper(16)
	if err != nil {
		return err
	}
	ssmlFrame, err := buildEdgeTTSSSMLFrame(reqID, ts, voice, options.Text, options.Speed)
	if err != nil {
		return err
	}
	if err := writeWSFrame(conn, wsOpText, []byte(ssmlFrame)); err != nil {
		return classifyNativeEdgeError(ctx, attemptCtx, err, 0)
	}

	audioBytes, err := readEdgeTTSAudioStream(conn, br)
	if err != nil {
		return classifyNativeEdgeError(ctx, attemptCtx, err, 0)
	}
	if len(audioBytes) == 0 {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_no_audio",
			Message:      "edge-tts: no audio was received",
			Retryable:    true,
		}
	}

	if strings.EqualFold(filepath.Ext(absOutputFile), ".mp3") {
		if err := os.WriteFile(absOutputFile, audioBytes, 0644); err != nil {
			return err
		}
	} else {
		transcode := c.transcode
		if transcode == nil {
			transcode = transcodeEdgeMP3ToWAV
		}
		if err := transcode(attemptCtx, audioBytes, absOutputFile); err != nil {
			if errors.Is(ctx.Err(), context.Canceled) || errors.Is(attemptCtx.Err(), context.DeadlineExceeded) {
				return classifyNativeEdgeError(ctx, attemptCtx, err, 0)
			}
			return &types.SpeechError{
				Provider:     "edge-tts",
				UpstreamCode: "edge_tts_transcode_failed",
				Message:      fmt.Sprintf("edge-tts audio transcode failed: %v", err),
				Retryable:    false,
				Cause:        err,
			}
		}
	}

	info, err := os.Stat(absOutputFile)
	if err != nil || info.Size() == 0 {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_empty_audio",
			Message:      fmt.Sprintf("edge-tts produced an empty audio file: %s", absOutputFile),
			Retryable:    true,
			Cause:        err,
		}
	}
	return nil
}

var (
	edgeDialContext = func(ctx context.Context, network, addr string) (net.Conn, error) {
		return (&net.Dialer{Timeout: 15 * time.Second}).DialContext(ctx, network, addr)
	}
	edgeTLSRootCAs *x509.CertPool
)

func isLoopbackUnauthenticatedProxy(proxyURL *url.URL) bool {
	if proxyURL == nil || proxyURL.User != nil {
		return false
	}
	host := strings.ToLower(strings.TrimSpace(proxyURL.Hostname()))
	if host == "" {
		return false
	}
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func isTLSOrCertError(err error) bool {
	if err == nil {
		return false
	}
	var (
		certVerifyErr  *tls.CertificateVerificationError
		unknownAuthErr x509.UnknownAuthorityError
		certInvalidErr x509.CertificateInvalidError
		hostnameErr    x509.HostnameError
		sysRootsErr    x509.SystemRootsError
		recordHdrErr   tls.RecordHeaderError
	)
	if errors.As(err, &certVerifyErr) ||
		errors.As(err, &unknownAuthErr) ||
		errors.As(err, &certInvalidErr) ||
		errors.As(err, &hostnameErr) ||
		errors.As(err, &sysRootsErr) ||
		errors.As(err, &recordHdrErr) {
		return true
	}
	lower := strings.ToLower(err.Error())
	return strings.Contains(lower, "x509:") ||
		strings.Contains(lower, "certificate") ||
		strings.Contains(lower, "tls:") ||
		strings.Contains(lower, "ssl:") ||
		strings.Contains(lower, "ssl error")
}

func isLoopbackProxyTransportFailure(ctx context.Context, err error, statusCode int) bool {
	if err == nil || statusCode != 0 {
		return false
	}
	if ctx != nil && ctx.Err() != nil {
		return false
	}
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return false
	}
	if isTLSOrCertError(err) {
		return false
	}
	if errors.Is(err, io.EOF) ||
		errors.Is(err, io.ErrUnexpectedEOF) ||
		errors.Is(err, syscall.ECONNREFUSED) ||
		errors.Is(err, syscall.ECONNRESET) ||
		errors.Is(err, syscall.EPIPE) ||
		errors.Is(err, syscall.ECONNABORTED) {
		return true
	}
	lower := strings.ToLower(err.Error())
	return strings.Contains(lower, "connection refused") ||
		strings.Contains(lower, "econnrefused") ||
		strings.Contains(lower, "connection reset") ||
		strings.Contains(lower, "econnreset") ||
		strings.Contains(lower, "broken pipe") ||
		strings.Contains(lower, "unexpected eof") ||
		strings.HasSuffix(lower, ": eof") ||
		lower == "eof" ||
		strings.Contains(lower, "proxyconnect")
}

func dialEdgeTransportDirect(ctx context.Context, addr, host string, useTLS bool) (net.Conn, *bufio.Reader, error) {
	rawConn, err := edgeDialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, nil, err
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = rawConn.SetDeadline(deadline)
	}
	if !useTLS {
		return rawConn, bufio.NewReader(rawConn), nil
	}
	tlsConn := tls.Client(rawConn, &tls.Config{
		ServerName: host,
		MinVersion: tls.VersionTLS12,
		RootCAs:    edgeTLSRootCAs,
	})
	if err := tlsConn.HandshakeContext(ctx); err != nil {
		_ = rawConn.Close()
		return nil, nil, err
	}
	return tlsConn, bufio.NewReader(tlsConn), nil
}

func dialEdgeTransportViaProxy(ctx context.Context, proxyURL *url.URL, addr, host string, useTLS bool) (net.Conn, *bufio.Reader, int, string, error) {
	proxyAddr := proxyURL.Host
	if proxyURL.Port() == "" {
		if proxyURL.Scheme == "https" {
			proxyAddr = net.JoinHostPort(proxyURL.Hostname(), "443")
		} else {
			proxyAddr = net.JoinHostPort(proxyURL.Hostname(), "80")
		}
	}
	rawConn, err := edgeDialContext(ctx, "tcp", proxyAddr)
	if err != nil {
		return nil, nil, 0, "", fmt.Errorf("proxyconnect tcp: %w", err)
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = rawConn.SetDeadline(deadline)
	}
	if proxyURL.Scheme == "https" {
		tlsProxyConn := tls.Client(rawConn, &tls.Config{
			ServerName: proxyURL.Hostname(),
			MinVersion: tls.VersionTLS12,
			RootCAs:    edgeTLSRootCAs,
		})
		if err := tlsProxyConn.HandshakeContext(ctx); err != nil {
			_ = rawConn.Close()
			return nil, nil, 0, "", fmt.Errorf("proxyconnect tls: %w", err)
		}
		rawConn = tlsProxyConn
	}

	var connectReq strings.Builder
	fmt.Fprintf(&connectReq, "CONNECT %s HTTP/1.1\r\nHost: %s\r\n", addr, addr)
	if proxyURL.User != nil {
		password, _ := proxyURL.User.Password()
		token := base64.StdEncoding.EncodeToString([]byte(proxyURL.User.Username() + ":" + password))
		fmt.Fprintf(&connectReq, "Proxy-Authorization: Basic %s\r\n", token)
	}
	connectReq.WriteString("\r\n")
	if _, err := io.WriteString(rawConn, connectReq.String()); err != nil {
		_ = rawConn.Close()
		return nil, nil, 0, "", fmt.Errorf("proxyconnect write: %w", err)
	}
	proxyReader := bufio.NewReader(rawConn)
	resp, err := http.ReadResponse(proxyReader, &http.Request{Method: http.MethodConnect})
	if err != nil {
		_ = rawConn.Close()
		return nil, nil, 0, "", fmt.Errorf("proxyconnect read: %w", err)
	}
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		_ = rawConn.Close()
		return nil, nil, resp.StatusCode, resp.Header.Get("Date"), fmt.Errorf("proxyconnect status %d %s", resp.StatusCode, resp.Status)
	}

	if !useTLS {
		return rawConn, proxyReader, 0, "", nil
	}

	conn := rawConn
	if proxyReader.Buffered() > 0 {
		// Retain any bytes buffered by the proxy reader before TLS handshake.
		conn = &bufferedConn{Conn: rawConn, br: proxyReader}
	}
	tlsConn := tls.Client(conn, &tls.Config{
		ServerName: host,
		MinVersion: tls.VersionTLS12,
		RootCAs:    edgeTLSRootCAs,
	})
	if err := tlsConn.HandshakeContext(ctx); err != nil {
		_ = conn.Close()
		return nil, nil, 0, "", err
	}
	return tlsConn, bufio.NewReader(tlsConn), 0, "", nil
}

func dialEdgeWebSocket(ctx context.Context, targetURL, muid, configuredProxy string) (net.Conn, *bufio.Reader, int, string, error) {
	parsed, err := url.Parse(targetURL)
	if err != nil {
		return nil, nil, 0, "", err
	}
	useTLS := parsed.Scheme == "wss"
	host := parsed.Hostname()
	port := parsed.Port()
	if port == "" {
		if useTLS {
			port = "443"
		} else {
			port = "80"
		}
	}
	addr := net.JoinHostPort(host, port)

	proxyURL, err := resolveEdgeProxyURL(parsed, configuredProxy)
	if err != nil {
		return nil, nil, 0, "", fmt.Errorf("proxyerror: %w", err)
	}

	var (
		conn net.Conn
		br   *bufio.Reader
	)
	if proxyURL != nil {
		var (
			proxyStatus int
			proxyDate   string
			proxyErr    error
		)
		conn, br, proxyStatus, proxyDate, proxyErr = dialEdgeTransportViaProxy(ctx, proxyURL, addr, host, useTLS)
		if proxyErr != nil {
			if isLoopbackUnauthenticatedProxy(proxyURL) && isLoopbackProxyTransportFailure(ctx, proxyErr, proxyStatus) {
				log.GetLogger().Warn("loopback proxy transport failed; falling back to direct edge-tts dial",
					zap.String("proxy_host", proxyURL.Hostname()),
					zap.Error(proxyErr))
				var directErr error
				conn, br, directErr = dialEdgeTransportDirect(ctx, addr, host, useTLS)
				if directErr != nil {
					if ctx.Err() != nil {
						return nil, nil, 0, "", directErr
					}
					reason, retryable := types.ClassifyNetworkReason(directErr)
					upstreamCode := "edge_tts_direct_fallback_failed"
					if reason != "" {
						upstreamCode = "edge_tts_" + reason
					} else {
						retryable = true
					}
					return nil, nil, 0, "", &types.SpeechError{
						Provider:     "edge-tts",
						UpstreamCode: upstreamCode,
						Message:      boundedEdgeTTSOutput(fmt.Sprintf("loopback proxy failed (%v); direct fallback failed: %v", proxyErr, directErr)),
						Retryable:    retryable,
						Cause:        fmt.Errorf("loopback proxy failed (%w); direct fallback failed: %w", proxyErr, directErr),
					}
				}
			} else {
				return nil, nil, proxyStatus, proxyDate, proxyErr
			}
		}
	} else {
		conn, br, err = dialEdgeTransportDirect(ctx, addr, host, useTLS)
		if err != nil {
			return nil, nil, 0, "", err
		}
	}

	if deadline, ok := ctx.Deadline(); ok {
		_ = conn.SetDeadline(deadline)
	}

	keyBytes := make([]byte, 16)
	if _, err := rand.Read(keyBytes); err != nil {
		_ = conn.Close()
		return nil, nil, 0, "", err
	}
	wsKey := base64.StdEncoding.EncodeToString(keyBytes)

	requestURI := parsed.RequestURI()
	if requestURI == "" {
		requestURI = "/"
	}
	var req strings.Builder
	fmt.Fprintf(&req, "GET %s HTTP/1.1\r\n", requestURI)
	fmt.Fprintf(&req, "Host: %s\r\n", parsed.Host)
	req.WriteString("Upgrade: websocket\r\n")
	req.WriteString("Connection: Upgrade\r\n")
	fmt.Fprintf(&req, "Sec-WebSocket-Key: %s\r\n", wsKey)
	req.WriteString("Sec-WebSocket-Version: 13\r\n")
	req.WriteString("Pragma: no-cache\r\n")
	req.WriteString("Cache-Control: no-cache\r\n")
	fmt.Fprintf(&req, "Origin: %s\r\n", edgeOrigin)
	fmt.Fprintf(&req, "User-Agent: %s\r\n", edgeUserAgent)
	req.WriteString("Accept-Encoding: gzip, deflate, br, zstd\r\n")
	req.WriteString("Accept-Language: en-US,en;q=0.9\r\n")
	fmt.Fprintf(&req, "Cookie: muid=%s;\r\n", muid)
	req.WriteString("\r\n")

	if _, err := io.WriteString(conn, req.String()); err != nil {
		_ = conn.Close()
		return nil, nil, 0, "", err
	}

	httpReq := &http.Request{Method: http.MethodGet, URL: parsed}
	resp, err := http.ReadResponse(br, httpReq)
	if err != nil {
		_ = conn.Close()
		return nil, nil, 0, "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusSwitchingProtocols {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, edgeMaxOutputBytes))
		snippet := strings.TrimSpace(string(body))
		msg := fmt.Sprintf("edge-tts handshake failed with status %d", resp.StatusCode)
		if snippet != "" {
			msg = fmt.Sprintf("%s: %s", msg, snippet)
		}
		_ = conn.Close()
		return nil, nil, resp.StatusCode, resp.Header.Get("Date"), errors.New(msg)
	}

	expectedAccept := computeWebSocketAccept(wsKey)
	if resp.Header.Get("Sec-WebSocket-Accept") != expectedAccept {
		_ = conn.Close()
		return nil, nil, 0, "", errors.New("edge-tts invalid Sec-WebSocket-Accept header")
	}

	return conn, br, resp.StatusCode, resp.Header.Get("Date"), nil
}

type bufferedConn struct {
	net.Conn
	br *bufio.Reader
}

func (c *bufferedConn) Read(p []byte) (int, error) {
	return c.br.Read(p)
}

func resolveEdgeProxyURL(target *url.URL, configuredProxy string) (*url.URL, error) {
	var parsed *url.URL
	var err error
	if trimmed := strings.TrimSpace(configuredProxy); trimmed != "" {
		parsed, err = url.Parse(trimmed)
	} else {
		httpEquivalent := *target
		if httpEquivalent.Scheme == "wss" {
			httpEquivalent.Scheme = "https"
		} else {
			httpEquivalent.Scheme = "http"
		}
		parsed, err = http.ProxyFromEnvironment(&http.Request{URL: &httpEquivalent})
	}
	if err != nil {
		return nil, &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_proxy_invalid",
			Message:      "invalid edge-tts proxy URL",
			Retryable:    false,
		}
	}
	if parsed == nil {
		return nil, nil
	}
	scheme := strings.ToLower(strings.TrimSpace(parsed.Scheme))
	if scheme != "http" && scheme != "https" {
		return nil, &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_proxy_unsupported",
			Message:      fmt.Sprintf("unsupported edge-tts proxy scheme %q (only http and https proxies are supported)", parsed.Scheme),
			Retryable:    false,
		}
	}
	return parsed, nil
}

func computeWebSocketAccept(key string) string {
	h := sha1.New()
	_, _ = io.WriteString(h, key+edgeWebSocketGUID)
	return base64.StdEncoding.EncodeToString(h.Sum(nil))
}

func writeWSFrame(w io.Writer, opcode byte, payload []byte) error {
	var header bytes.Buffer
	header.WriteByte(0x80 | (opcode & 0x0F))
	length := len(payload)
	switch {
	case length <= 125:
		header.WriteByte(0x80 | byte(length))
	case length <= 65535:
		header.WriteByte(0x80 | 126)
		var ext [2]byte
		binary.BigEndian.PutUint16(ext[:], uint16(length))
		header.Write(ext[:])
	default:
		header.WriteByte(0x80 | 127)
		var ext [8]byte
		binary.BigEndian.PutUint64(ext[:], uint64(length))
		header.Write(ext[:])
	}
	var mask [4]byte
	if _, err := rand.Read(mask[:]); err != nil {
		return err
	}
	header.Write(mask[:])
	masked := make([]byte, length)
	for i := range payload {
		masked[i] = payload[i] ^ mask[i%4]
	}
	header.Write(masked)
	_, err := w.Write(header.Bytes())
	return err
}

func readWSFrame(br *bufio.Reader) (fin bool, opcode byte, payload []byte, err error) {
	var hdr [2]byte
	if _, err = io.ReadFull(br, hdr[:]); err != nil {
		return false, 0, nil, err
	}
	fin = hdr[0]&0x80 != 0
	opcode = hdr[0] & 0x0F
	masked := hdr[1]&0x80 != 0
	length := uint64(hdr[1] & 0x7F)
	switch length {
	case 126:
		var ext [2]byte
		if _, err = io.ReadFull(br, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = uint64(binary.BigEndian.Uint16(ext[:]))
	case 127:
		var ext [8]byte
		if _, err = io.ReadFull(br, ext[:]); err != nil {
			return false, 0, nil, err
		}
		length = binary.BigEndian.Uint64(ext[:])
	}
	if length > edgeMaxWebSocketPayload {
		return false, 0, nil, fmt.Errorf("websocket frame too large: %d bytes", length)
	}
	var mask [4]byte
	if masked {
		if _, err = io.ReadFull(br, mask[:]); err != nil {
			return false, 0, nil, err
		}
	}
	payload = make([]byte, length)
	if length > 0 {
		if _, err = io.ReadFull(br, payload); err != nil {
			return false, 0, nil, err
		}
		if masked {
			for i := range payload {
				payload[i] ^= mask[i%4]
			}
		}
	}
	return fin, opcode, payload, nil
}

func isNonRetryableWSCloseCode(code uint16) bool {
	switch code {
	case 1002, 1003, 1007, 1008, 1009, 1010:
		return true
	default:
		return false
	}
}

func readEdgeTTSAudioStream(conn net.Conn, br *bufio.Reader) ([]byte, error) {
	var (
		audioBuf     bytes.Buffer
		fragBuf      bytes.Buffer
		fragOpcode   byte
		inFragmented bool
	)
	for {
		fin, opcode, payload, err := readWSFrame(br)
		if err != nil {
			if errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
				return nil, &types.SpeechError{
					Provider:     "edge-tts",
					UpstreamCode: "edge_tts_incomplete_stream",
					Message:      fmt.Sprintf("edge-tts stream ended before turn.end (%d bytes received): %v", audioBuf.Len(), err),
					Retryable:    true,
					Cause:        err,
				}
			}
			return nil, err
		}
		switch opcode {
		case wsOpPing:
			_ = writeWSFrame(conn, wsOpPong, payload)
			continue
		case wsOpPong:
			continue
		case wsOpClose:
			_ = writeWSFrame(conn, wsOpClose, nil)
			var closeCode uint16
			var reason string
			if len(payload) >= 2 {
				closeCode = binary.BigEndian.Uint16(payload[:2])
				reason = strings.TrimSpace(string(payload[2:]))
			}
			invalidVoice := edgeTTSInvalidVoiceRegexp.MatchString(reason)
			upstreamCode := "edge_tts_stream_closed"
			if invalidVoice {
				upstreamCode = "edge_tts_voice_invalid"
			} else if closeCode != 0 {
				upstreamCode = fmt.Sprintf("edge_tts_ws_close_%d", closeCode)
			}
			msg := fmt.Sprintf("edge-tts websocket closed before turn.end (code=%d, %d bytes received)", closeCode, audioBuf.Len())
			if reason != "" {
				msg = fmt.Sprintf("edge-tts websocket closed before turn.end (code=%d, reason=%q, %d bytes received)", closeCode, boundedEdgeTTSOutput(reason), audioBuf.Len())
			}
			return nil, &types.SpeechError{
				Provider:     "edge-tts",
				UpstreamCode: upstreamCode,
				Message:      msg,
				Retryable:    !invalidVoice && !isNonRetryableWSCloseCode(closeCode),
			}
		case wsOpContinuation:
			if !inFragmented {
				continue
			}
			if fragBuf.Len()+len(payload) > edgeMaxWebSocketPayload {
				return nil, &types.SpeechError{
					Provider:     "edge-tts",
					UpstreamCode: "edge_tts_frame_too_large",
					Message:      fmt.Sprintf("edge-tts fragmented websocket message exceeded %d bytes", edgeMaxWebSocketPayload),
					Retryable:    false,
				}
			}
			fragBuf.Write(payload)
			if !fin {
				continue
			}
			opcode = fragOpcode
			payload = fragBuf.Bytes()
			fragBuf.Reset()
			inFragmented = false
		default:
			if !fin {
				fragOpcode = opcode
				fragBuf.Reset()
				fragBuf.Write(payload)
				inFragmented = true
				continue
			}
		}

		if opcode == wsOpText {
			if strings.Contains(string(payload), "Path:turn.end") {
				_ = writeWSFrame(conn, wsOpClose, nil)
				return audioBuf.Bytes(), nil
			}
			continue
		}
		if opcode == wsOpBinary {
			if len(payload) < 2 {
				continue
			}
			headerLen := int(binary.BigEndian.Uint16(payload[:2]))
			if 2+headerLen > len(payload) {
				continue
			}
			header := string(payload[2 : 2+headerLen])
			if strings.Contains(header, "Path:audio") {
				chunk := payload[2+headerLen:]
				if audioBuf.Len()+len(chunk) > edgeMaxAudioBytes {
					return nil, errors.New("edge-tts audio exceeded maximum size")
				}
				audioBuf.Write(chunk)
			}
		}
	}
}

func transcodeEdgeMP3ToWAV(ctx context.Context, mp3Data []byte, absOutputFile string) error {
	ffmpeg := strings.TrimSpace(storage.FfmpegPath)
	if ffmpeg == "" {
		resolved, err := exec.LookPath("ffmpeg")
		if err != nil {
			return errors.New("ffmpeg is unavailable for WAV conversion")
		}
		ffmpeg = resolved
	}
	cmd := exec.CommandContext(ctx, ffmpeg,
		"-y",
		"-hide_banner",
		"-loglevel", "error",
		"-f", "mp3",
		"-i", "pipe:0",
		"-ar", "44100",
		"-ac", "1",
		"-c:a", "pcm_s16le",
		absOutputFile,
	)
	cmd.Stdin = bytes.NewReader(mp3Data)
	output, err := cmd.CombinedOutput()
	if err != nil {
		snippet := boundedEdgeTTSOutput(string(output))
		if snippet != "" {
			return fmt.Errorf("%w: %s", err, snippet)
		}
		return err
	}
	return nil
}

func classifyNativeEdgeError(parentCtx, attemptCtx context.Context, err error, statusCode int) *types.SpeechError {
	msg := boundedEdgeTTSOutput(err.Error())
	if errors.Is(parentCtx.Err(), context.Canceled) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_canceled",
			Message:      fmt.Sprintf("edge-tts canceled: %s", msg),
			Retryable:    false,
			Cause:        err,
		}
	}
	if errors.Is(attemptCtx.Err(), context.DeadlineExceeded) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_timeout",
			Message:      fmt.Sprintf("edge-tts timed out: %s", msg),
			Retryable:    true,
			Cause:        attemptCtx.Err(),
		}
	}
	var speechErr *types.SpeechError
	if errors.As(err, &speechErr) {
		return speechErr
	}
	if statusCode >= 400 {
		code := fmt.Sprintf("edge_tts_http_%d", statusCode)
		if statusCode == http.StatusTooManyRequests {
			code = "edge_tts_rate_limited"
		}
		return &types.SpeechError{
			Provider:     "edge-tts",
			HTTPStatus:   statusCode,
			UpstreamCode: code,
			Message:      msg,
			Retryable:    types.IsRetryableHTTPStatus(statusCode),
			Cause:        err,
		}
	}
	if reason, retryable := types.ClassifyNetworkReason(err); reason != "" {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_" + reason,
			Message:      msg,
			Retryable:    retryable,
			Cause:        err,
		}
	}
	return &types.SpeechError{
		Provider:     "edge-tts",
		UpstreamCode: "edge_tts_native_failed",
		Message:      msg,
		Retryable:    true,
		Cause:        err,
	}
}
