package service

import (
	"context"
	"krillin-ai/config"
	"krillin-ai/internal/subtitlecore"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	openaitts "krillin-ai/pkg/openai"
	"krillin-ai/pkg/util"
)

func coreLogger(level, message string, fields ...any) {
	logger := log.GetLogger().Sugar()
	if level == "info" {
		logger.Infow(message, fields...)
	} else {
		logger.Warnw(message, fields...)
	}
}

func fallbackTiming(blocks []*util.SrtBlock, words []types.Word, language types.StandardLanguageCode, offset float64) ([]*util.SrtBlock, error) {
	generated, err := NewTimestampGenerator().GenerateTimestamps(blocks, words, language, offset)
	if err != nil {
		return nil, err
	}
	return generated, normalizeSrtBlocks(generated, false)
}

func (t *Translator) subtitleCore() *subtitlecore.Translator {
	if t == nil {
		return nil
	}
	return subtitlecore.New(t.chatCompleter, subtitlecore.Config{
		Limit: subtitleTargetLimit(), MaxAttempts: config.Conf.App.TranslateMaxAttempts, Parallelism: translationParallelism(),
		FilterNonSemanticFillers: t.filterNonSemanticFillers, RecoveryDelay: t.recoveryDelay,
		Logger: coreLogger, Status: translationRequestStatus, IsFatal: isFatalTranslationError, IsTransient: isTransientTranslationRequestError,
		IsStructured: func(err error) bool { _, ok := openaitts.ExtractChatCompletionError(err); return ok },
		OnRecovery:   t.onRecovery, OnRateLimit: t.onRateLimit, OnRequestError: t.onRequestError, OnTranslationOutcome: t.onTranslationOutcome,
		Brief: t.translationBrief,
		Open: func(texts []string, origin, target types.StandardLanguageCode, guide *translationGuide, terms ...translationTerm) (subtitlecore.Checkpoint, error) {
			checkpoint, err := t.openTranslationCheckpointWithGuide(texts, origin, target, guide, terms...)
			if err != nil {
				return subtitlecore.Checkpoint{}, err
			}
			return subtitlecore.Checkpoint{Sentences: checkpoint.sentences, Save: checkpoint.save}, nil
		},
		Finalize: func(ctx context.Context, rows []pairedSentence, origin, target types.StandardLanguageCode, limit int, save func(pairedSentence) error, guide *translationGuide, terms ...translationTerm) ([]pairedSentence, error) {
			rows, err := t.naturalizePairedSentences(ctx, rows, origin, target, limit, save, terms...)
			if err != nil {
				return nil, err
			}
			return t.reviewPairedSemanticRisksWithGuide(ctx, rows, origin, target, limit, save, guide, terms...)
		},
	})
}
