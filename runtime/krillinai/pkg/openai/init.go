package openai

import (
	"net"
	"net/http"
	"net/url"
	"time"

	"github.com/sashabaranov/go-openai"
	"krillin-ai/config"
	"krillin-ai/internal/types"
)

const defaultRequestTimeout = 2 * time.Minute

type responseRequestIDKey struct{}
type responseRequestID struct{ value string }

type requestIDRoundTripper struct {
	next http.RoundTripper
}

func (rt requestIDRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	response, err := rt.next.RoundTrip(req)
	if response != nil {
		if id, ok := req.Context().Value(responseRequestIDKey{}).(*responseRequestID); ok && id != nil {
			if requestID := types.SafeGatewayRequestID(response.Header.Get("X-Request-ID")); requestID != "" {
				id.value = requestID
			}
		}
	}
	return response, err
}

type Client struct {
	client         *openai.Client
	requestTimeout time.Duration
}

func NewClient(baseUrl, apiKey, proxyAddr string) *Client {
	return newClient(baseUrl, apiKey, proxyAddr, defaultRequestTimeout)
}

func newClient(baseUrl, apiKey, proxyAddr string, requestTimeout time.Duration) *Client {
	cfg := openai.DefaultConfig(apiKey)
	if baseUrl != "" {
		cfg.BaseURL = baseUrl
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.DialContext = (&net.Dialer{
		Timeout:   10 * time.Second,
		KeepAlive: 30 * time.Second,
	}).DialContext
	transport.TLSHandshakeTimeout = 10 * time.Second
	// 非流式响应可能在生成完成后才发送响应头，由请求 context 统一限制总耗时。
	transport.ResponseHeaderTimeout = 0
	if config.ProxyForBaseURL(baseUrl, proxyAddr) != "" {
		if proxyURL, err := url.Parse(proxyAddr); err == nil {
			transport.Proxy = http.ProxyURL(proxyURL)
		}
	}
	cfg.HTTPClient = &http.Client{Transport: requestIDRoundTripper{next: transport}}

	client := openai.NewClientWithConfig(cfg)
	return &Client{client: client, requestTimeout: requestTimeout}
}
