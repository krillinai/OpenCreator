package service

import (
	"context"
	"errors"
	openaitts "krillin-ai/pkg/openai"
	"net"
	"net/http"

	openaiapi "github.com/sashabaranov/go-openai"
)

func translationRequestStatus(err error) int {
	var chatError *openaitts.ChatCompletionError
	if errors.As(err, &chatError) && chatError.HTTPStatus > 0 {
		return chatError.HTTPStatus
	}
	var apiError *openaiapi.APIError
	var requestError *openaiapi.RequestError
	if errors.As(err, &apiError) {
		return apiError.HTTPStatusCode
	}
	if errors.As(err, &requestError) {
		return requestError.HTTPStatusCode
	}
	return 0
}

func isFatalTranslationError(err error) bool {
	return openaitts.IsFatalBillingError(err)
}

func isTransientTranslationRequestError(err error) bool {
	if isFatalTranslationError(err) {
		return false
	}
	status := translationRequestStatus(err)
	var networkError net.Error
	return status == http.StatusTooManyRequests || status >= 500 && status < 600 ||
		errors.Is(err, context.DeadlineExceeded) || errors.As(err, &networkError)
}
