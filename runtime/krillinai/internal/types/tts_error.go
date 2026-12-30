package types

import (
	"context"
	"errors"
	"net"
	"net/url"
	"regexp"
	"strings"
)

// TTSDiagnosticError exposes structured diagnostic facts for speech/dubbing failures.
type TTSDiagnosticError interface {
	error
	TTSProvider() string
	TTSHTTPStatus() int
	TTSUpstreamCode() string
	TTSRequestID() string
	TTSRetryable() bool
}

// SpeechError is a structured TTS/dubbing error carrying telemetry-safe metadata.
type SpeechError struct {
	Provider     string
	HTTPStatus   int
	UpstreamCode string
	RequestID    string
	Message      string
	Retryable    bool
	Cause        error
}

func (e *SpeechError) Error() string {
	if e == nil {
		return ""
	}
	if e.Message != "" {
		return e.Message
	}
	if e.Cause != nil {
		return e.Cause.Error()
	}
	return e.UpstreamCode
}

func (e *SpeechError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

func (e *SpeechError) TTSProvider() string {
	if e == nil {
		return ""
	}
	return e.Provider
}

func (e *SpeechError) TTSHTTPStatus() int {
	if e == nil {
		return 0
	}
	return e.HTTPStatus
}

func (e *SpeechError) TTSUpstreamCode() string {
	if e == nil {
		return ""
	}
	return e.UpstreamCode
}

func (e *SpeechError) TTSRequestID() string {
	if e == nil {
		return ""
	}
	return e.RequestID
}

func (e *SpeechError) TTSRetryable() bool {
	if e == nil {
		return false
	}
	return e.Retryable
}

var (
	diagnosticCodePattern   = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$`)
	gatewayRequestIDPattern = regexp.MustCompile(`^ocreq_[0-9a-f]{48}$`)
)

// SafeDiagnosticCode keeps identifiers compliant with claw-admin telemetry validation.
func SafeDiagnosticCode(value string) string {
	value = strings.TrimSpace(value)
	if !diagnosticCodePattern.MatchString(value) {
		return ""
	}
	for _, part := range strings.FieldsFunc(value, func(r rune) bool {
		return r == '.' || r == '_' || r == ':' || r == '-'
	}) {
		if len(part) >= 32 {
			return ""
		}
	}
	return value
}

// SafeGatewayRequestID validates gateway request IDs before attaching them to errors.
func SafeGatewayRequestID(value string) string {
	value = strings.TrimSpace(value)
	if gatewayRequestIDPattern.MatchString(value) {
		return value
	}
	return ""
}

// IsRetryableHTTPStatus reports whether an HTTP status represents a transient failure.
func IsRetryableHTTPStatus(status int) bool {
	return status == 408 || status == 429 || (status >= 500 && status < 600)
}

// ClassifyNetworkReason extracts a stable diagnostic reason code and retryability
// for context, DNS, TLS, proxy, and socket errors.
func ClassifyNetworkReason(err error) (code string, retryable bool) {
	if err == nil {
		return "", false
	}
	if errors.Is(err, context.Canceled) {
		return "tts_canceled", false
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "network_timeout", true
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "network_timeout", true
	}
	lower := strings.ToLower(err.Error())
	switch {
	case strings.Contains(lower, "proxyconnect") ||
		strings.Contains(lower, "proxy error") ||
		strings.Contains(lower, "proxyerror") ||
		strings.Contains(lower, "proxy connection"):
		return "proxy_failed", true
	case strings.Contains(lower, "no such host") ||
		strings.Contains(lower, "name or service not known") ||
		strings.Contains(lower, "failed to resolve") ||
		strings.Contains(lower, "enotfound") ||
		strings.Contains(lower, "eai_again"):
		return "dns_failed", true
	case strings.Contains(lower, "x509:") ||
		strings.Contains(lower, "tls:") ||
		strings.Contains(lower, "tls handshake") ||
		strings.Contains(lower, "certificate verify") ||
		strings.Contains(lower, "ssl error") ||
		strings.Contains(lower, "ssl:"):
		return "tls_failed", false
	case strings.Contains(lower, "connection refused") ||
		strings.Contains(lower, "econnrefused"):
		return "connection_refused", true
	case strings.Contains(lower, "connection reset") ||
		strings.Contains(lower, "econnreset") ||
		strings.Contains(lower, "broken pipe") ||
		strings.Contains(lower, "unexpected eof"):
		return "connection_reset", true
	case strings.Contains(lower, "network is unreachable") ||
		strings.Contains(lower, "enetunreach"):
		return "network_unreachable", true
	case strings.Contains(lower, "i/o timeout") ||
		strings.Contains(lower, "timed out") ||
		strings.Contains(lower, "timeout"):
		return "network_timeout", true
	}
	var urlErr *url.Error
	if errors.As(err, &netErr) || errors.As(err, &urlErr) {
		return "network_error", true
	}
	return "", false
}
