//go:build js && wasm

package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"krillin-ai/internal/dubbingcore"
	"krillin-ai/internal/subtitlecore"
	"krillin-ai/internal/types"
	"strings"
	"syscall/js"
)

type request struct {
	Brief                                      subtitlecore.TranslationBrief
	Transcript                                 types.TranscriptionData
	Origin, Target                             types.StandardLanguageCode
	Duration                                   float64
	MaxOutputTokens                            int
	Parallelism                                int
	MaxSourceCharacters, MaxTargetCharacters   int
	HardSourceCharacters, HardTargetCharacters int
}

func portraitDefaults(language types.StandardLanguageCode, soft, hard *int) {
	limit, ceiling := 42, 48
	code := string(language)
	if strings.HasPrefix(code, "zh") || strings.HasPrefix(code, "ja") || strings.HasPrefix(code, "ko") {
		limit, ceiling = 16, 18
	}
	if *soft <= 0 {
		*soft = limit
	}
	if *hard <= 0 {
		*hard = max(*soft, ceiling)
	}
}

type chat struct {
	ctx       context.Context
	start     js.Value
	maxTokens int
}

var _ types.ChatCompleter = chat{}
var _ subtitlecore.BudgetedChatCompleter = chat{}

func (c chat) ChatCompletion(prompt string) (string, error) {
	return c.ChatCompletionContext(c.ctx, prompt)
}
func (c chat) ChatCompletionContext(ctx context.Context, prompt string) (string, error) {
	return c.ChatCompletionContextWithMaxTokens(ctx, prompt, c.maxTokens)
}
func (c chat) ChatCompletionContextWithMaxTokens(ctx context.Context, prompt string, tokens int) (string, error) {
	type reply struct {
		text string
		err  error
	}
	if err := ctx.Err(); err != nil {
		return "", err
	}
	done := make(chan reply, 1)
	deliver := js.FuncOf(func(_ js.Value, args []js.Value) any {
		result := reply{text: args[0].String()}
		if message := args[1].String(); message != "" {
			result.err = errors.New(message)
		}
		select {
		case done <- result:
		default:
		}
		return nil
	})
	defer deliver.Release()
	// Unregister before releasing the callback, including on context timeout.
	unregister := c.start.Invoke(prompt, tokens, deliver)
	defer unregister.Invoke()
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case r := <-done:
		return r.text, r.err
	}
}

func execute(method string, args []js.Value) (any, error) {
	if method == "supportedLanguages" {
		return types.LanguageCatalog, nil
	}
	if method != "alignTranscript" && method != "runSubtitlePipeline" {
		var request dubbingcore.Request
		if err := json.Unmarshal([]byte(args[0].String()), &request); err != nil {
			return nil, err
		}
		return request.Execute(method)
	}
	var input request
	if err := json.Unmarshal([]byte(args[0].String()), &input); err != nil {
		return nil, err
	}
	signal := args[1]
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	listener := js.FuncOf(func(js.Value, []js.Value) any { cancel(); return nil })
	defer listener.Release()
	signal.Call("addEventListener", "abort", listener)
	defer signal.Call("removeEventListener", "abort", listener)
	if signal.Get("aborted").Bool() {
		return nil, context.Canceled
	}
	if method == "alignTranscript" {
		return subtitlecore.AlignedVttWordsFromTranscription(&input.Transcript, 0, input.Duration), nil
	}
	if input.MaxOutputTokens <= 0 || input.MaxOutputTokens > 4096 {
		input.MaxOutputTokens = 4096
	}
	if input.Parallelism <= 0 || input.Parallelism > 3 {
		input.Parallelism = 3
	}
	portraitDefaults(input.Origin, &input.MaxSourceCharacters, &input.HardSourceCharacters)
	portraitDefaults(input.Target, &input.MaxTargetCharacters, &input.HardTargetCharacters)
	cfg := subtitlecore.Config{
		HostControlsTimeout: true,
		Parallelism:         input.Parallelism, RequestBytes: 32000,
		DeduplicateBatchContext: true, BatchLengthRepair: true,
		Brief: func(context.Context, []string, types.StandardLanguageCode, types.StandardLanguageCode) (subtitlecore.TranslationBrief, error) {
			return input.Brief, nil
		},
		MaxOutputTokens: input.MaxOutputTokens, MaxSourceCharacters: input.MaxSourceCharacters, MaxTargetCharacters: input.MaxTargetCharacters,
		HardSourceCharacters: input.HardSourceCharacters, HardTargetCharacters: input.HardTargetCharacters,
		// The host owns retry and billing policy. Never retry rejected requests here.
		IsFatal: func(err error) bool { return err != nil },
	}
	engine := subtitlecore.New(chat{ctx, args[2], input.MaxOutputTokens}, cfg)
	return engine.Run(ctx, &input.Transcript, input.Origin, input.Target, input.Duration, func(stage string, n, total int) {
		if args[3].Type() == js.TypeFunction {
			args[3].Invoke(stage, n, total)
		}
	})
}

func export(method string) js.Func {
	return js.FuncOf(func(_ js.Value, args []js.Value) any {
		executor := js.FuncOf(func(_ js.Value, callbacks []js.Value) any {
			resolve, reject := callbacks[0], callbacks[1]
			go func() {
				defer func() {
					if failure := recover(); failure != nil {
						reject.Invoke(js.Global().Get("Error").New(fmt.Sprint(failure)))
					}
				}()
				result, err := execute(method, args)
				if err != nil {
					reject.Invoke(js.Global().Get("Error").New(err.Error()))
					return
				}
				payload, err := json.Marshal(result)
				if err != nil {
					reject.Invoke(js.Global().Get("Error").New(err.Error()))
					return
				}
				resolve.Invoke(string(payload))
			}()
			return nil
		})
		defer executor.Release()
		return js.Global().Get("Promise").New(executor)
	})
}

func main() {
	for _, method := range []string{"alignTranscript", "runSubtitlePipeline", "supportedLanguages",
		"planDubbingUnits", "allocateDubbingBorrowing", "buildBatchRewritePrompts", "validateBatchRewrite", "planStubbornMerges", "fitDubbingTimeline"} {
		fn := export(method)
		defer fn.Release()
		js.Global().Set(method, fn)
	}
	select {}
}
