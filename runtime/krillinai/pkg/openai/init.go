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

const (
	defaultRequestTimeout   = 2 * time.Minute
	defaultChunkIdleTimeout = 60 * time.Second
)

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
	client           *openai.Client
	httpClient       *http.Client
	baseURL          string
	apiKey           string
	requestTimeout   time.Duration
	chunkIdleTimeout time.Duration
}

func NewClient(baseUrl, apiKey, proxyAddr string) *Client {
	return newClientWithTimeouts(baseUrl, apiKey, proxyAddr, defaultRequestTimeout, defaultChunkIdleTimeout)
}

func newClient(baseUrl, apiKey, proxyAddr string, requestTimeout time.Duration) *Client {
	return newClientWithTimeouts(baseUrl, apiKey, proxyAddr, requestTimeout, defaultChunkIdleTimeout)
}

func newClientWithTimeouts(baseUrl, apiKey, proxyAddr string, requestTimeout, chunkIdleTimeout time.Duration) *Client {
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
	// 由请求 context 限制总耗时，流式读取由 chunkIdleTimeout 限制单块空闲超时。
	transport.ResponseHeaderTimeout = 0
	if config.ProxyForBaseURL(baseUrl, proxyAddr) != "" {
		if proxyURL, err := url.Parse(proxyAddr); err == nil {
			transport.Proxy = http.ProxyURL(proxyURL)
		}
	}
	httpClient := &http.Client{Transport: requestIDRoundTripper{next: transport}}
	cfg.HTTPClient = httpClient

	client := openai.NewClientWithConfig(cfg)
	return &Client{
		client:           client,
		httpClient:       httpClient,
		baseURL:          cfg.BaseURL,
		apiKey:           apiKey,
		requestTimeout:   requestTimeout,
		chunkIdleTimeout: chunkIdleTimeout,
	}
}
