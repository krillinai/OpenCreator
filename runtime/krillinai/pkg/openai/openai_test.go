package openai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"krillin-ai/config"
	"krillin-ai/log"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestChatCompletionReceivesCompleteJSON(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Stream bool `json:"stream"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil || request.Stream {
			t.Errorf("请求应使用非流式JSON: stream=%v error=%v", request.Stream, err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"complete-json","choices":[{"message":{"role":"assistant","content":"完整译文"}}]}`))
	}))
	defer server.Close()
	text, err := newClient(server.URL, "test-key", "http://127.0.0.1:1", time.Second).ChatCompletion("translate")
	if err != nil || text != "完整译文" {
		t.Fatalf("text=%q error=%v", text, err)
	}
}

func TestChatCompletionUsesClipSpecificSystemPrompt(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			Messages []struct {
				Role    string `json:"role"`
				Content string `json:"content"`
			} `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
		}
		if len(request.Messages) != 2 || request.Messages[0].Role != "system" || request.Messages[0].Content != "clip editor" || request.Messages[1].Content != "find clips" {
			t.Errorf("unexpected clip messages: %+v", request.Messages)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"role":"assistant","content":"{\"clips\":[]}"}}]}`))
	}))
	defer server.Close()
	client := newClient(server.URL, "test-key", "", time.Second)
	if _, err := client.ChatCompletionContextWithSystem(context.Background(), "clip editor", "find clips"); err != nil {
		t.Fatal(err)
	}
}

func TestChatCompletionSendsRequestedOutputBudget(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request struct {
			MaxTokens int `json:"max_tokens"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil || request.MaxTokens != 2048 {
			t.Errorf("输出预算未传给供应商: %d %v", request.MaxTokens, err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"你好。"}}]}`))
	}))
	defer server.Close()
	client := newClient(server.URL, "test-key", "", time.Second)
	if text, err := client.ChatCompletionContextWithMaxTokens(context.Background(), "translate", 2048); err != nil || text != "你好。" {
		t.Fatalf("text=%q err=%v", text, err)
	}
	for _, budget := range []int{0, -1, 8193} {
		if _, err := client.ChatCompletionContextWithMaxTokens(context.Background(), "translate", budget); err == nil {
			t.Fatalf("无效预算被接受: %d", budget)
		}
	}
}

func TestChatCompletionRejectsEmptyResponse(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"empty","choices":[]}`))
	}))
	defer server.Close()
	_, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
	if err == nil || !strings.Contains(err.Error(), "llm_translation_empty_response") {
		t.Fatalf("未明确拒绝空响应: %v", err)
	}
}

func TestChatCompletionDisablesDeepSeekV4Thinking(t *testing.T) {
	for _, testCase := range []struct {
		model     string
		modelName string
		want      string
	}{
		{model: "deepseek-v4.1-flash", want: "none"},
		{model: "deepseek-v4-1-flash-261017", want: "none"},
		{model: "88api/deepseek-v4.1-flash", want: "none"},
		{model: "deepseek-v4-pro", want: "none"},
		{model: "88api/deepseek-v4-pro", want: "none"},
		{model: "another-provider/deepseek-v4-pro", want: "none"},
		{model: "oc_708ac39a01ac1a51", modelName: "deepseek-v4.1-flash", want: "none"},
		{model: "deepseek-v4-flash"},
		{model: "deepseek-flash"},
		{model: "deepseek-chat"},
		{model: "88api/gpt-5.5"},
		{model: "88api/kimi-k3"},
		{model: "grok-4.7"},
		{model: "gpt-6-luna"},
		{model: "test-model"},
	} {
		t.Run(testCase.model+"/"+testCase.modelName, func(t *testing.T) {
			setTestModel(t)
			config.Conf.Llm.Model = testCase.model
			config.Conf.Llm.ModelName = testCase.modelName
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					Model           string   `json:"model"`
					ReasoningEffort string   `json:"reasoning_effort"`
					Temperature     *float32 `json:"temperature"`
				}
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Error(err)
				}
				if request.Model != testCase.model || request.ReasoningEffort != testCase.want {
					t.Errorf("model=%q reasoning_effort=%q, want %q %q", request.Model, request.ReasoningEffort, testCase.model, testCase.want)
				}
				if testCase.want == "none" && (request.Temperature == nil || *request.Temperature != 0.2) {
					t.Errorf("DeepSeek V4 temperature = %v, want 0.2", request.Temperature)
				}
				if testCase.want == "" && request.Temperature != nil {
					t.Errorf("model %q should use default sampling", testCase.model)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"id":"translated","choices":[{"finish_reason":"stop","message":{"role":"assistant","content":"完整译文"}}]}`))
			}))
			defer server.Close()
			if _, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate"); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestChatCompletionRejectsTruncatedResponse(t *testing.T) {
	for _, content := range []string{"", `{"sentences":[`} {
		t.Run(content, func(t *testing.T) {
			setTestModel(t)
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Content-Type", "application/json")
				_, _ = fmt.Fprintf(w, `{"id":"truncated","choices":[{"finish_reason":"length","message":{"role":"assistant","content":%q}}]}`, content)
			}))
			defer server.Close()
			text, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
			if text != "" || err == nil || !strings.Contains(err.Error(), "llm_translation_truncated") {
				t.Fatalf("截断响应不应作为译文或普通空响应返回: text=%q error=%v", text, err)
			}
		})
	}
}

func TestChatCompletionTimesOut(t *testing.T) {
	setTestModel(t)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	t.Cleanup(func() {
		close(release)
		server.Close()
	})

	client := newClient(server.URL, "test-key", "", 40*time.Millisecond)
	_, err := client.ChatCompletion("translate")
	if err == nil || !strings.Contains(err.Error(), "llm_translation_timeout") {
		t.Fatalf("ChatCompletion() error = %v, want llm_translation_timeout", err)
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("ChatCompletion() error = %v, want context deadline", err)
	}
}

func TestChatCompletionUsesDefaultSampling(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var request map[string]json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			t.Error(err)
		}
		if _, exists := request["temperature"]; exists {
			t.Error("default model should not send temperature")
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"id":"default-sampling","choices":[{"message":{"role":"assistant","content":"完整译文"}}]}`))
	}))
	defer server.Close()
	if _, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate"); err != nil {
		t.Fatal(err)
	}
}

func TestChatCompletionReportsAPIError(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = w.Write([]byte(`{"error":{"type":"upstream_error","code":"official_service_unavailable","message":"Official service request could not be completed"}}`))
	}))
	defer server.Close()

	client := newClient(server.URL, "test-key", "", time.Second)
	_, err := client.ChatCompletion("translate")
	if err == nil || !strings.Contains(err.Error(), "Official service request could not be completed") {
		t.Fatalf("ChatCompletion() error = %v, want the API error", err)
	}
}

func TestChatCompletionHonorsParentCancellation(t *testing.T) {
	setTestModel(t)
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	t.Cleanup(func() {
		close(release)
		server.Close()
	})

	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	client := newClient(server.URL, "test-key", "", time.Second)
	_, err := client.ChatCompletionContext(ctx, "translate")
	if err == nil || !strings.Contains(err.Error(), "llm_translation_canceled") {
		t.Fatalf("ChatCompletionContext() error = %v, want llm_translation_canceled", err)
	}
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("ChatCompletionContext() error = %v, want context canceled", err)
	}
}

func TestNewClientUsesConfiguredProxy(t *testing.T) {
	setTestModel(t)
	var requests atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests.Add(1)
		http.Error(w, "proxy reached", http.StatusBadGateway)
	}))
	defer proxy.Close()

	client := newClient("http://upstream.invalid/v1", "test-key", proxy.URL, time.Second)
	_, _ = client.ChatCompletion("translate")
	if requests.Load() != 1 {
		t.Fatalf("proxy requests = %d, want 1", requests.Load())
	}
}

func TestChatCompletionUsesMaxCompletionTokensForReasoningModels(t *testing.T) {
	log.InitLogger()
	previous := config.Conf.Llm.Model
	previousModelName := config.Conf.Llm.ModelName
	t.Cleanup(func() {
		config.Conf.Llm.Model = previous
		config.Conf.Llm.ModelName = previousModelName
	})
	cases := []struct {
		model      string
		completion bool
	}{
		{"gpt-5", true}, {"gpt-5-mini", true}, {"o3-mini", true}, {"o4-mini", true}, {"o1", true},
		{"GPT-5", true}, {" gpt-5", true},
		{"gpt-4o", false}, {"deepseek-chat", false}, {"qwen-max", false},
	}
	for _, tc := range cases {
		t.Run(tc.model, func(t *testing.T) {
			config.Conf.Llm.Model = tc.model
			config.Conf.Llm.ModelName = ""
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				var request struct {
					MaxTokens           int `json:"max_tokens"`
					MaxCompletionTokens int `json:"max_completion_tokens"`
				}
				if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
					t.Errorf("decode: %v", err)
				}
				if tc.completion && (request.MaxCompletionTokens != 2048 || request.MaxTokens != 0) {
					t.Errorf("expected max_completion_tokens only: %+v", request)
				}
				if !tc.completion && (request.MaxTokens != 2048 || request.MaxCompletionTokens != 0) {
					t.Errorf("expected max_tokens only: %+v", request)
				}
				w.Header().Set("Content-Type", "application/json")
				_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"ok"}}]}`))
			}))
			defer server.Close()
			text, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletionContextWithMaxTokens(context.Background(), "translate", 2048)
			if err != nil || text != "ok" {
				t.Fatalf("text=%q err=%v", text, err)
			}
		})
	}
}

func setTestModel(t *testing.T) {
	t.Helper()
	log.InitLogger()
	previous := config.Conf.Llm.Model
	previousModelName := config.Conf.Llm.ModelName
	config.Conf.Llm.Model = "test-model"
	config.Conf.Llm.ModelName = ""
	t.Cleanup(func() {
		config.Conf.Llm.Model = previous
		config.Conf.Llm.ModelName = previousModelName
	})
}

func TestChatCompletionClassifiesCreditsInsufficientAndRequestID(t *testing.T) {
	setTestModel(t)
	requestID := "ocreq_" + strings.Repeat("a", 48)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Request-ID", requestID)
		w.WriteHeader(http.StatusPaymentRequired)
		_, _ = w.Write([]byte(`{"error":{"code":"credits_insufficient","type":"billing_error","message":"balance exhausted"}}`))
	}))
	defer server.Close()

	_, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
	var ce *ChatCompletionError
	if !errors.As(err, &ce) {
		t.Fatalf("expected ChatCompletionError, got %T: %v", err, err)
	}
	if ce.Code != "credits_insufficient" || ce.HTTPStatus != http.StatusPaymentRequired || ce.UpstreamCode != "credits_insufficient" || ce.RequestID != requestID {
		t.Fatalf("unexpected ChatCompletionError: %+v", ce)
	}
	if !IsCreditsInsufficient(err) || !IsFatalBillingError(err) || ce.Retryable() {
		t.Fatalf("expected non-retryable fatal credits_insufficient error: %+v", ce)
	}
}

func TestChatCompletion402ModelTestBudgetIsFatalButNotCreditsInsufficient(t *testing.T) {
	setTestModel(t)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusPaymentRequired)
		_, _ = w.Write([]byte(`{"error":{"message":"model_test_budget_exceeded"}}`))
	}))
	defer server.Close()

	_, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
	if IsCreditsInsufficient(err) {
		t.Fatalf("model_test_budget_exceeded should not be credits_insufficient: %v", err)
	}
	if !IsFatalBillingError(err) {
		t.Fatalf("HTTP 402 should still be fatal billing error: %v", err)
	}
}

func TestChatCompletionClassifies524AndTimeoutForDiagnostics(t *testing.T) {
	setTestModel(t)
	requestID := "ocreq_" + strings.Repeat("d", 48)

	t.Run("json_524_request_outcome_unknown", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("X-Request-ID", requestID)
			w.WriteHeader(524)
			_, _ = w.Write([]byte(`{"error":{"code":"request_outcome_unknown","message":"upstream origin timed out"}}`))
		}))
		defer server.Close()

		_, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
		ce, ok := ExtractChatCompletionError(err)
		if !ok {
			t.Fatalf("ExtractChatCompletionError(%v) = false, want true", err)
		}
		if ce.Code != "llm_translation_timeout" || ce.HTTPStatus != 524 || ce.UpstreamCode != "request_outcome_unknown" || ce.RequestID != requestID || !ce.Retryable() {
			t.Fatalf("unexpected ChatCompletionError: %+v", ce)
		}
	})

	t.Run("html_524_cloudflare_timeout", func(t *testing.T) {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			w.Header().Set("X-Request-ID", requestID)
			w.WriteHeader(524)
			_, _ = w.Write([]byte(`<html><title>524: A timeout occurred</title></html>`))
		}))
		defer server.Close()

		_, err := newClient(server.URL, "test-key", "", time.Second).ChatCompletion("translate")
		ce, ok := ExtractChatCompletionError(err)
		if !ok {
			t.Fatalf("ExtractChatCompletionError(%v) = false, want true", err)
		}
		if ce.Code != "llm_translation_timeout" || ce.HTTPStatus != 524 || ce.UpstreamCode != "timeout" || ce.RequestID != requestID || !ce.Retryable() {
			t.Fatalf("unexpected ChatCompletionError: %+v", ce)
		}
	})

	t.Run("client_deadline_exceeded", func(t *testing.T) {
		release := make(chan struct{})
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			select {
			case <-r.Context().Done():
			case <-release:
			}
		}))
		t.Cleanup(func() {
			close(release)
			server.Close()
		})

		_, err := newClient(server.URL, "test-key", "", 30*time.Millisecond).ChatCompletion("translate")
		ce, ok := ExtractChatCompletionError(err)
		if !ok {
			t.Fatalf("ExtractChatCompletionError(%v) = false, want true", err)
		}
		if ce.Code != "llm_translation_timeout" || ce.UpstreamCode != "timeout" || !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("unexpected ChatCompletionError: %+v", ce)
		}
	})
}
