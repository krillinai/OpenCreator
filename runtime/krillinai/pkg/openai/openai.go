package openai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	openai "github.com/sashabaranov/go-openai"
	"go.uber.org/zap"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"net"
	"net/http"
	"regexp"
	"strings"
)

// ChatCompletionError carries HTTP status, upstream code, and gateway request ID for LLM errors.
type ChatCompletionError struct {
	Code         string
	Message      string
	Cause        error
	HTTPStatus   int
	UpstreamCode string
	RequestID    string
}

func (e *ChatCompletionError) Error() string {
	if e == nil {
		return ""
	}
	if e.Message != "" {
		return e.Message
	}
	if e.Cause != nil {
		return e.Cause.Error()
	}
	return e.Code
}

func (e *ChatCompletionError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

func (e *ChatCompletionError) Retryable() bool {
	if e == nil {
		return false
	}
	return types.IsRetryableHTTPStatus(e.HTTPStatus) || e.UpstreamCode == "timeout" || e.UpstreamCode == "network_timeout"
}

func isTimeoutHTTPStatus(status int) bool {
	return status == http.StatusRequestTimeout || status == http.StatusGatewayTimeout || status == 524
}

func buildAPIErrorCompletion(err error, apiErr *openai.APIError, requestID string) *ChatCompletionError {
	upstream := apiErrorCode(apiErr)
	code := "llm_api_error"
	message := err.Error()
	if apiErr.HTTPStatusCode == http.StatusPaymentRequired &&
		isCreditsInsufficientOrDefault402(upstream, apiErr.Message) {
		code = "credits_insufficient"
		message = "Insufficient credits"
		if upstream == "" {
			upstream = "credits_insufficient"
		}
	} else if isTimeoutHTTPStatus(apiErr.HTTPStatusCode) {
		code = "llm_translation_timeout"
		if upstream == "" {
			upstream = "timeout"
		}
	}
	return &ChatCompletionError{
		Code:         code,
		Message:      message,
		Cause:        err,
		HTTPStatus:   apiErr.HTTPStatusCode,
		UpstreamCode: upstream,
		RequestID:    types.SafeGatewayRequestID(requestID),
	}
}

func buildRequestErrorCompletion(err error, reqErr *openai.RequestError, requestID string) *ChatCompletionError {
	code := "llm_api_error"
	upstream := ""
	if isTimeoutHTTPStatus(reqErr.HTTPStatusCode) {
		code = "llm_translation_timeout"
		upstream = "timeout"
	}
	return &ChatCompletionError{
		Code:         code,
		Message:      err.Error(),
		Cause:        err,
		HTTPStatus:   reqErr.HTTPStatusCode,
		UpstreamCode: upstream,
		RequestID:    types.SafeGatewayRequestID(requestID),
	}
}

func apiErrorCode(apiErr *openai.APIError) string {
	if apiErr == nil {
		return ""
	}
	if code, ok := apiErr.Code.(string); ok {
		if safe := types.SafeDiagnosticCode(code); safe != "" {
			return safe
		}
	}
	return types.SafeDiagnosticCode(apiErr.Type)
}

func isCreditsInsufficientCode(code string) bool {
	switch strings.ToLower(strings.TrimSpace(code)) {
	case "credits_insufficient", "insufficient_credits", "audio_credits_insufficient":
		return true
	default:
		return false
	}
}

func isCreditsInsufficientOrDefault402(code, message string) bool {
	if isCreditsInsufficientCode(code) {
		return true
	}
	return strings.TrimSpace(code) == "" && !strings.Contains(strings.ToLower(message), "model_test_budget_exceeded")
}

// IsCreditsInsufficient reports whether err represents an insufficient-credits HTTP 402 failure.
func IsCreditsInsufficient(err error) bool {
	if err == nil {
		return false
	}
	var ce *ChatCompletionError
	if errors.As(err, &ce) {
		if ce.Code == "credits_insufficient" {
			return true
		}
		if ce.HTTPStatus == http.StatusPaymentRequired && isCreditsInsufficientCode(ce.UpstreamCode) {
			return true
		}
	}
	var speechErr *SpeechHTTPError
	if errors.As(err, &speechErr) {
		if speechErr.StatusCode == http.StatusPaymentRequired &&
			isCreditsInsufficientOrDefault402(speechErr.UpstreamCode, speechErr.Message) {
			return true
		}
	}
	var apiErr *openai.APIError
	if errors.As(err, &apiErr) {
		if apiErr.HTTPStatusCode == http.StatusPaymentRequired &&
			isCreditsInsufficientOrDefault402(apiErrorCode(apiErr), apiErr.Message) {
			return true
		}
	}
	return false
}

// IsFatalBillingError reports whether err is a non-retryable HTTP 402 billing failure.
func IsFatalBillingError(err error) bool {
	if err == nil {
		return false
	}
	if IsCreditsInsufficient(err) {
		return true
	}
	var ce *ChatCompletionError
	if errors.As(err, &ce) && ce.HTTPStatus == http.StatusPaymentRequired {
		return true
	}
	var speechErr *SpeechHTTPError
	if errors.As(err, &speechErr) && speechErr.StatusCode == http.StatusPaymentRequired {
		return true
	}
	var apiErr *openai.APIError
	if errors.As(err, &apiErr) && apiErr.HTTPStatusCode == http.StatusPaymentRequired {
		return true
	}
	return false
}

// ExtractChatCompletionError unwraps a ChatCompletionError or synthesizes one from *openai.APIError, *openai.RequestError, or timeout errors.
func ExtractChatCompletionError(err error) (*ChatCompletionError, bool) {
	if err == nil {
		return nil, false
	}
	var ce *ChatCompletionError
	if errors.As(err, &ce) {
		return ce, true
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return &ChatCompletionError{
			Code:         "llm_translation_timeout",
			Message:      err.Error(),
			Cause:        err,
			UpstreamCode: "timeout",
		}, true
	}
	var apiErr *openai.APIError
	if errors.As(err, &apiErr) {
		return buildAPIErrorCompletion(err, apiErr, ""), true
	}
	var reqErr *openai.RequestError
	if errors.As(err, &reqErr) {
		return buildRequestErrorCompletion(err, reqErr, ""), true
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return &ChatCompletionError{
			Code:         "llm_translation_timeout",
			Message:      err.Error(),
			Cause:        err,
			UpstreamCode: "network_timeout",
		}, true
	}
	return nil, false
}

var deepSeekV41FlashModelPattern = regexp.MustCompile(`^(?:[^/]+/)?deepseek-v4(?:[.-]1)-flash(?:-[0-9]+)?$`)
var deepSeekV4ProModelPattern = regexp.MustCompile(`^(?:[^/]+/)?deepseek-v4-pro$`)

func (c *Client) ChatCompletion(query string) (string, error) {
	return c.ChatCompletionContext(context.Background(), query)
}

func (c *Client) ChatCompletionContext(ctx context.Context, query string) (string, error) {
	return c.ChatCompletionContextWithMaxTokens(ctx, query, 8192)
}

func (c *Client) ChatCompletionContextWithMaxTokens(ctx context.Context, query string, maxTokens int) (string, error) {
	return c.chatCompletionContextWithSystemAndMaxTokens(ctx, "You are an assistant that helps with subtitle translation.", query, maxTokens)
}

func (c *Client) ChatCompletionContextWithSystem(ctx context.Context, systemPrompt, query string) (string, error) {
	return c.chatCompletionContextWithSystemAndMaxTokens(ctx, systemPrompt, query, 8192)
}

func (c *Client) chatCompletionContextWithSystemAndMaxTokens(ctx context.Context, systemPrompt, query string, maxTokens int) (string, error) {
	if maxTokens < 1 || maxTokens > 8192 {
		return "", fmt.Errorf("llm_translation_invalid_budget: output token budget must be between 1 and 8192")
	}
	if c.requestTimeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, c.requestTimeout)
		defer cancel()
	}
	reqID := &responseRequestID{}
	ctx = context.WithValue(ctx, responseRequestIDKey{}, reqID)
	var responseFormat *openai.ChatCompletionResponseFormat

	req := openai.ChatCompletionRequest{
		Model: config.Conf.Llm.Model,
		Messages: []openai.ChatCompletionMessage{
			{
				Role:    openai.ChatMessageRoleSystem,
				Content: systemPrompt,
			},
			{
				Role:    openai.ChatMessageRoleUser,
				Content: query,
			},
		},
		ResponseFormat: responseFormat,
	}
	// OpenAI 推理模型（o1/o3/o4/gpt-5）拒绝 max_tokens，必须使用 max_completion_tokens；
	// 其他兼容供应商（DeepSeek、Qwen、本地模型等）仍使用 max_tokens。
	if usesMaxCompletionTokens(req.Model) {
		req.MaxCompletionTokens = maxTokens
	} else {
		req.MaxTokens = maxTokens
	}
	// DeepSeek V4 的推理可能耗尽字幕 JSON 的输出预算。
	modelNames := []string{req.Model, config.Conf.Llm.ModelName}
	if disablesReasoning(modelNames...) {
		req.ReasoningEffort = "none"
		req.Temperature = 0.2
	}

	response, err := c.client.CreateChatCompletion(ctx, req)
	if err != nil {
		log.GetLogger().Error("openai chat completion failed", zap.Error(err), zap.String("request_id", reqID.value))
		return "", normalizeChatCompletionError(err, reqID.value)
	}
	log.GetLogger().Info("openai chat completion received", zap.String("id", response.ID), zap.String("model", response.Model), zap.Any("usage", response.Usage))
	if len(response.Choices) > 0 && response.Choices[0].FinishReason == openai.FinishReasonLength {
		return "", fmt.Errorf("llm_translation_truncated: response %s exceeded its output token budget", response.ID)
	}
	if len(response.Choices) == 0 || strings.TrimSpace(response.Choices[0].Message.Content) == "" {
		return "", fmt.Errorf("llm_translation_empty_response: response %s has no content", response.ID)
	}
	return response.Choices[0].Message.Content, nil
}

func usesMaxCompletionTokens(model string) bool {
	normalized := strings.ToLower(strings.TrimSpace(model))
	for _, prefix := range []string{"o1", "o3", "o4", "gpt-5"} {
		if strings.HasPrefix(normalized, prefix) {
			return true
		}
	}
	return false
}

func disablesReasoning(modelNames ...string) bool {
	for _, modelName := range modelNames {
		normalized := strings.ToLower(strings.TrimSpace(modelName))
		if deepSeekV41FlashModelPattern.MatchString(normalized) || deepSeekV4ProModelPattern.MatchString(normalized) {
			return true
		}
	}
	return false
}

func normalizeChatCompletionError(err error, requestID string) error {
	if errors.Is(err, context.DeadlineExceeded) {
		return &ChatCompletionError{
			Code:         "llm_translation_timeout",
			Message:      fmt.Sprintf("llm_translation_timeout: %v", err),
			Cause:        err,
			UpstreamCode: "timeout",
			RequestID:    types.SafeGatewayRequestID(requestID),
		}
	}
	if errors.Is(err, context.Canceled) {
		return fmt.Errorf("llm_translation_canceled: %w", err)
	}
	var apiErr *openai.APIError
	if errors.As(err, &apiErr) {
		return buildAPIErrorCompletion(err, apiErr, requestID)
	}
	var reqErr *openai.RequestError
	if errors.As(err, &reqErr) {
		return buildRequestErrorCompletion(err, reqErr, requestID)
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return &ChatCompletionError{
			Code:         "llm_translation_timeout",
			Message:      fmt.Sprintf("llm_translation_timeout: %v", err),
			Cause:        err,
			UpstreamCode: "network_timeout",
			RequestID:    types.SafeGatewayRequestID(requestID),
		}
	}
	return err
}

func (c *Client) Text2Speech(text, voice string, outputFile string) error {
	return NewTtsClient(
		config.Conf.Tts.Openai.BaseUrl,
		config.Conf.Tts.Openai.ApiKey,
		config.Conf.Tts.Openai.Model,
		config.Conf.App.Proxy,
	).Text2Speech(text, voice, outputFile)
}

func parseJSONResponse(jsonStr string) (string, error) {
	var response struct {
		Translations []struct {
			Original   string `json:"original_sentence"`
			Translated string `json:"translated_sentence"`
		} `json:"translations"`
	}

	err := json.Unmarshal([]byte(jsonStr), &response)
	if err != nil {
		return "", fmt.Errorf("failed to parse JSON: %v", err)
	}

	var result strings.Builder
	for i, item := range response.Translations {
		result.WriteString(fmt.Sprintf("%d\n%s\n%s\n\n",
			i+1,
			item.Translated,
			item.Original))
	}

	return result.String(), nil
}
