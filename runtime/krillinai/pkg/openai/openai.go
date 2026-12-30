package openai

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	openai "github.com/sashabaranov/go-openai"
	"go.uber.org/zap"
	"io"
	"krillin-ai/config"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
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

const (
	maxChatResponseBytes = 16 * 1024 * 1024
	maxErrorBodyBytes    = 1 * 1024 * 1024
)

var (
	deepSeekV4ModelPattern = regexp.MustCompile(`^deepseek-(?:v4(?:[.-]1)?-flash|flash|v4-pro)(?:$|[-._][a-z0-9._-]+$)`)
	hybridReasoningPatterns = []*regexp.Regexp{
		regexp.MustCompile(`^glm-(?:4[.-]5|5)(?:$|[-._a-z])`),
		regexp.MustCompile(`^(?:qwen-?3|qwq)(?:$|[-._])`),
		regexp.MustCompile(`^gemini-(?:2[.-]5|3)(?:$|[-._])`),
		regexp.MustCompile(`^gpt-5(?:$|[-._])`),
	}
	unsupportedParamPattern = regexp.MustCompile(`unknown|invalid|unsupported|unrecognized|not\s+support|not\s+allowed|not\s+permitted|does\s+not\s+support|unexpected|extra\s+input|disallowed|cannot\s+be\s+used|not\s+valid|rejected`)
)

type chatCompletionResult struct {
	id           string
	model        string
	content      string
	finishReason openai.FinishReason
	usage        *openai.Usage
}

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
		Stream:         true,
		ResponseFormat: responseFormat,
	}
	// OpenAI 推理模型（o1/o3/o4/gpt-5）拒绝 max_tokens，必须使用 max_completion_tokens；
	// 其他兼容供应商（DeepSeek、Qwen、本地模型等）仍使用 max_tokens。
	if usesMaxCompletionTokens(req.Model) {
		req.MaxCompletionTokens = maxTokens
	} else {
		req.MaxTokens = maxTokens
	}
	modelNames := []string{req.Model, config.Conf.Llm.ModelName}
	// DeepSeek V4 保持较低温度减少结构与分段抖动。
	if isDeepSeekV4Model(modelNames...) {
		req.Temperature = 0.2
	}
	if effort := resolveReasoningEffort(config.Conf.Llm.ReasoningEffort, modelNames...); effort != "" {
		req.ReasoningEffort = effort
	}

	result, err := c.executeChatCompletion(ctx, req, reqID)
	if err != nil && req.ReasoningEffort != "" && isUnsupportedReasoningParamError(err) {
		log.GetLogger().Warn(
			"openai chat completion rejected reasoning_effort, retrying once without it",
			zap.String("model", req.Model),
			zap.String("reasoning_effort", req.ReasoningEffort),
			zap.Error(err),
		)
		req.ReasoningEffort = ""
		result, err = c.executeChatCompletion(ctx, req, reqID)
	}
	if err != nil {
		log.GetLogger().Error("openai chat completion failed", zap.Error(err), zap.String("request_id", reqID.value))
		return "", normalizeChatCompletionError(err, reqID.value)
	}
	log.GetLogger().Info("openai chat completion received", zap.String("id", result.id), zap.String("model", result.model), zap.Any("usage", result.usage))
	if result.finishReason == openai.FinishReasonLength {
		return "", fmt.Errorf("llm_translation_truncated: response %s exceeded its output token budget", result.id)
	}
	if strings.TrimSpace(result.content) == "" {
		return "", fmt.Errorf("llm_translation_empty_response: response %s has no content", result.id)
	}
	return result.content, nil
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

func (c *Client) executeChatCompletion(ctx context.Context, req openai.ChatCompletionRequest, reqID *responseRequestID) (chatCompletionResult, error) {
	payload, err := json.Marshal(req)
	if err != nil {
		return chatCompletionResult{}, err
	}
	endpoint := strings.TrimRight(c.baseURL, "/") + "/chat/completions"
	streamCtx, cancelStream := context.WithCancel(ctx)
	defer cancelStream()

	httpReq, err := http.NewRequestWithContext(streamCtx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return chatCompletionResult{}, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream, application/json")
	httpReq.Header.Set("Cache-Control", "no-cache")
	if c.apiKey != "" {
		httpReq.Header.Set("Authorization", fmt.Sprintf("Bearer %s", c.apiKey))
	}

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return chatCompletionResult{}, err
	}
	var closeOnce sync.Once
	closeBody := func() {
		closeOnce.Do(func() {
			_ = resp.Body.Close()
		})
	}
	defer closeBody()

	if reqID != nil && reqID.value == "" {
		if id := types.SafeGatewayRequestID(resp.Header.Get("X-Request-ID")); id != "" {
			reqID.value = id
		}
	}

	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusBadRequest {
		return chatCompletionResult{}, parseHTTPErrorResponse(resp)
	}

	contentType := strings.ToLower(strings.TrimSpace(resp.Header.Get("Content-Type")))
	if strings.Contains(contentType, "text/event-stream") {
		return readSSEChatCompletion(ctx, cancelStream, closeBody, resp.Body, c.chunkIdleTimeout, reqID)
	}
	if strings.Contains(contentType, "application/json") || strings.Contains(contentType, "+json") {
		return readJSONChatCompletion(resp.Body, reqID)
	}

	reader := bufio.NewReader(resp.Body)
	firstByte, peekErr := peekFirstNonSpaceByte(reader)
	if peekErr != nil && !errors.Is(peekErr, io.EOF) {
		return chatCompletionResult{}, peekErr
	}
	if firstByte == '{' {
		return readJSONChatCompletion(reader, reqID)
	}
	return readSSEChatCompletion(ctx, cancelStream, closeBody, reader, c.chunkIdleTimeout, reqID)
}

func peekFirstNonSpaceByte(reader *bufio.Reader) (byte, error) {
	for {
		b, err := reader.ReadByte()
		if err != nil {
			return 0, err
		}
		switch b {
		case ' ', '\t', '\r', '\n':
			continue
		default:
			if unreadErr := reader.UnreadByte(); unreadErr != nil {
				return 0, unreadErr
			}
			return b, nil
		}
	}
}

func readJSONChatCompletion(body io.Reader, reqID *responseRequestID) (chatCompletionResult, error) {
	raw, err := io.ReadAll(io.LimitReader(body, maxChatResponseBytes+1))
	if err != nil {
		return chatCompletionResult{}, err
	}
	if len(raw) > maxChatResponseBytes {
		return chatCompletionResult{}, fmt.Errorf("openai chat completion response exceeded maximum size")
	}
	if apiErr := parseStreamErrorPayload(raw, reqID); apiErr != nil {
		return chatCompletionResult{}, apiErr
	}
	var response openai.ChatCompletionResponse
	if err := json.Unmarshal(raw, &response); err != nil {
		return chatCompletionResult{}, err
	}
	usage := response.Usage
	result := chatCompletionResult{
		id:    response.ID,
		model: response.Model,
		usage: &usage,
	}
	if len(response.Choices) > 0 {
		result.content = response.Choices[0].Message.Content
		result.finishReason = response.Choices[0].FinishReason
	}
	return result, nil
}

func readSSEChatCompletion(
	parentCtx context.Context,
	cancelStream context.CancelFunc,
	closeBody func(),
	body io.Reader,
	idleTimeout time.Duration,
	reqID *responseRequestID,
) (chatCompletionResult, error) {
	var idleTimedOut atomic.Bool
	var idleTimer *time.Timer
	if idleTimeout > 0 {
		idleTimer = time.AfterFunc(idleTimeout, func() {
			idleTimedOut.Store(true)
			cancelStream()
			closeBody()
		})
		defer idleTimer.Stop()
	}

	reader, ok := body.(*bufio.Reader)
	if !ok {
		reader = bufio.NewReader(body)
	}

	var (
		result         chatCompletionResult
		contentBuilder strings.Builder
		totalBytes     int
	)

	for {
		line, readErr := reader.ReadBytes('\n')
		if len(line) > 0 {
			if idleTimer != nil {
				idleTimer.Reset(idleTimeout)
			}
			totalBytes += len(line)
			if totalBytes > maxChatResponseBytes {
				return chatCompletionResult{}, fmt.Errorf("openai chat completion stream exceeded maximum size")
			}

			trimmed := bytes.TrimSpace(line)
			if len(trimmed) > 0 && trimmed[0] != ':' {
				if bytes.HasPrefix(trimmed, []byte("data:")) {
					data := bytes.TrimSpace(trimmed[len("data:"):])
					if len(data) > 0 {
						if bytes.Equal(data, []byte("[DONE]")) {
							break
						}
						if apiErr := parseStreamErrorPayload(data, reqID); apiErr != nil {
							return chatCompletionResult{}, apiErr
						}
						var chunk openai.ChatCompletionStreamResponse
						if err := json.Unmarshal(data, &chunk); err != nil {
							return chatCompletionResult{}, fmt.Errorf("failed to decode SSE chat completion chunk: %w", err)
						}
						if chunk.ID != "" {
							result.id = chunk.ID
						}
						if chunk.Model != "" {
							result.model = chunk.Model
						}
						if chunk.Usage != nil {
							usageCopy := *chunk.Usage
							result.usage = &usageCopy
						}
						if len(chunk.Choices) > 0 {
							choice := chunk.Choices[0]
							if choice.Delta.Content != "" {
								contentBuilder.WriteString(choice.Delta.Content)
							}
							if choice.FinishReason != "" {
								result.finishReason = choice.FinishReason
							}
						}
					}
				}
			}
		}

		if readErr != nil {
			if errors.Is(readErr, io.EOF) {
				break
			}
			if idleTimedOut.Load() {
				reqIDVal := ""
				if reqID != nil {
					reqIDVal = types.SafeGatewayRequestID(reqID.value)
				}
				return chatCompletionResult{}, &ChatCompletionError{
					Code:         "llm_translation_timeout",
					Message:      "llm_translation_timeout: stream chunk idle timeout",
					Cause:        context.DeadlineExceeded,
					UpstreamCode: "timeout",
					RequestID:    reqIDVal,
				}
			}
			if parentCtx.Err() != nil {
				return chatCompletionResult{}, parentCtx.Err()
			}
			return chatCompletionResult{}, readErr
		}
	}

	result.content = contentBuilder.String()
	return result, nil
}

func parseHTTPErrorResponse(resp *http.Response) error {
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxErrorBodyBytes))
	if err != nil {
		return fmt.Errorf("error, reading response body: %w", err)
	}
	var errRes openai.ErrorResponse
	unmarshalErr := json.Unmarshal(body, &errRes)
	if unmarshalErr != nil || errRes.Error == nil {
		reqErr := &openai.RequestError{
			HTTPStatus:     resp.Status,
			HTTPStatusCode: resp.StatusCode,
			Err:            unmarshalErr,
			Body:           body,
		}
		if errRes.Error != nil {
			reqErr.Err = errRes.Error
		}
		return reqErr
	}
	errRes.Error.HTTPStatus = resp.Status
	errRes.Error.HTTPStatusCode = resp.StatusCode
	return errRes.Error
}

func parseStreamErrorPayload(data []byte, reqID *responseRequestID) *openai.APIError {
	var envelope struct {
		Error *struct {
			Code       any     `json:"code"`
			Type       string  `json:"type"`
			Message    string  `json:"message"`
			Param      *string `json:"param"`
			Status     int     `json:"status"`
			HTTPStatus int     `json:"http_status"`
			RequestID  string  `json:"request_id"`
		} `json:"error"`
	}
	if err := json.Unmarshal(data, &envelope); err != nil || envelope.Error == nil {
		return nil
	}
	if envelope.Error.RequestID != "" && reqID != nil && reqID.value == "" {
		reqID.value = types.SafeGatewayRequestID(envelope.Error.RequestID)
	}
	status := envelope.Error.Status
	if status == 0 {
		status = envelope.Error.HTTPStatus
	}
	codeStr := ""
	if s, ok := envelope.Error.Code.(string); ok {
		codeStr = s
	}
	if status == 0 {
		switch {
		case isCreditsInsufficientCode(codeStr):
			status = http.StatusPaymentRequired
		case codeStr == "official_service_unavailable" || codeStr == "gateway_unavailable":
			status = http.StatusServiceUnavailable
		}
	}
	return &openai.APIError{
		Code:           envelope.Error.Code,
		Message:        envelope.Error.Message,
		Param:          envelope.Error.Param,
		Type:           envelope.Error.Type,
		HTTPStatusCode: status,
		HTTPStatus:     http.StatusText(status),
	}
}

func isUnsupportedReasoningParamError(err error) bool {
	if err == nil {
		return false
	}
	var apiErr *openai.APIError
	if errors.As(err, &apiErr) {
		if apiErr.HTTPStatusCode != http.StatusBadRequest {
			return false
		}
		if apiErr.Param != nil {
			param := strings.ToLower(strings.TrimSpace(*apiErr.Param))
			if strings.Contains(param, "reasoning") || strings.Contains(param, "thinking") {
				return true
			}
		}
		codeStr := ""
		if s, ok := apiErr.Code.(string); ok {
			codeStr = s
		}
		return matchesUnsupportedReasoningText(codeStr + " " + apiErr.Message)
	}
	var reqErr *openai.RequestError
	if errors.As(err, &reqErr) {
		if reqErr.HTTPStatusCode != http.StatusBadRequest {
			return false
		}
		return matchesUnsupportedReasoningText(string(reqErr.Body))
	}
	return false
}

func matchesUnsupportedReasoningText(text string) bool {
	lower := strings.ToLower(text)
	mentionsReasoning := strings.Contains(lower, "reasoning_effort") ||
		strings.Contains(lower, "reasoning") ||
		strings.Contains(lower, "thinking")
	if !mentionsReasoning {
		return false
	}
	return unsupportedParamPattern.MatchString(lower)
}

func normalizeModelBaseName(modelName string) string {
	normalized := strings.ToLower(strings.TrimSpace(modelName))
	if idx := strings.LastIndex(normalized, "/"); idx >= 0 {
		normalized = normalized[idx+1:]
	}
	return normalized
}

func isDeepSeekV4Model(modelNames ...string) bool {
	for _, modelName := range modelNames {
		if base := normalizeModelBaseName(modelName); base != "" && deepSeekV4ModelPattern.MatchString(base) {
			return true
		}
	}
	return false
}

func disablesReasoning(modelNames ...string) bool {
	if isDeepSeekV4Model(modelNames...) {
		return true
	}
	for _, modelName := range modelNames {
		base := normalizeModelBaseName(modelName)
		if base == "" {
			continue
		}
		for _, pattern := range hybridReasoningPatterns {
			if pattern.MatchString(base) {
				return true
			}
		}
	}
	return false
}

func resolveReasoningEffort(configured string, modelNames ...string) string {
	switch value := strings.ToLower(strings.TrimSpace(configured)); value {
	case "":
		if disablesReasoning(modelNames...) {
			return "none"
		}
		return ""
	case "off", "default":
		return ""
	case "none", "low", "medium", "high":
		return value
	default:
		log.GetLogger().Warn("ignoring unrecognized llm.reasoning_effort value", zap.String("reasoning_effort", configured))
		return ""
	}
}

func normalizeChatCompletionError(err error, requestID string) error {
	var existing *ChatCompletionError
	if errors.As(err, &existing) {
		return existing
	}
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
