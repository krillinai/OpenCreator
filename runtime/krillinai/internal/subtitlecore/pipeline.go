// Package subtitlecore implements subtitle alignment and translation without
// requiring a filesystem, an HTTP client or application configuration.
package subtitlecore

import (
	"context"
	"errors"
	"fmt"
	"krillin-ai/internal/subtitledata"
	"krillin-ai/internal/types"
	"strings"
	"time"
)

type Logger func(level, message string, fields ...any)

func (l Logger) write(level, message string, fields ...any) {
	if l != nil {
		l(level, message, fields...)
	}
}

type TimingFallback func([]*subtitledata.SrtBlock, []types.Word, types.StandardLanguageCode, float64) ([]*subtitledata.SrtBlock, error)

type Checkpoint struct {
	Sentences map[string]PairedSentence
	Save      func(PairedSentence) error
}

type Config struct {
	HostControlsTimeout                        bool
	MaxOutputTokens                            int
	RequestBytes                               int
	DeduplicateBatchContext, BatchLengthRepair bool
	MaxSourceCharacters, MaxTargetCharacters   int
	HardSourceCharacters, HardTargetCharacters int
	Limit, Parallelism, MaxAttempts            int
	FilterNonSemanticFillers                   bool
	RecoveryDelay                              time.Duration
	Logger                                     Logger
	Status                                     func(error) int
	IsFatal, IsTransient, IsStructured         func(error) bool
	OnRecovery                                 func(string)
	OnRateLimit                                func()
	OnRequestError                             func(error)
	OnTranslationOutcome                       func(int, int, error)
	Brief                                      func(context.Context, []string, types.StandardLanguageCode, types.StandardLanguageCode) (TranslationBrief, error)
	Open                                       func([]string, types.StandardLanguageCode, types.StandardLanguageCode, *TranslationGuide, ...TranslationTerm) (Checkpoint, error)
	Finalize                                   func(context.Context, []PairedSentence, types.StandardLanguageCode, types.StandardLanguageCode, int, func(PairedSentence) error, *TranslationGuide, ...TranslationTerm) ([]PairedSentence, error)
}

func (t *Translator) requestContext(ctx context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	if t.HostControlsTimeout {
		return context.WithCancel(ctx)
	}
	return context.WithTimeout(ctx, timeout)
}

type Translator struct {
	Config
	chatCompleter types.ChatCompleter
}

func New(chat types.ChatCompleter, config Config) *Translator {
	if config.Limit <= 0 {
		config.Limit = firstPositive(config.MaxSourceCharacters, 60)
	}
	return &Translator{Config: config, chatCompleter: chat}
}

func firstPositive(value, fallback int) int {
	if value > 0 {
		return value
	}
	return fallback
}

func (t *Translator) status(err error) int {
	if t.Status != nil {
		return t.Status(err)
	}
	return 0
}
func (t *Translator) transient(err error) bool  { return t.IsTransient != nil && t.IsTransient(err) }
func (t *Translator) fatal(err error) bool      { return t.IsFatal != nil && t.IsFatal(err) }
func (t *Translator) structured(err error) bool { return t.IsStructured != nil && t.IsStructured(err) }
func (t *Translator) tokens(n int) int          { return min(n, firstPositive(t.MaxOutputTokens, n)) }
func (c Config) outputBudget() int {
	return min(8192, firstPositive(c.MaxOutputTokens, 8192)) * TranslationOutputBudget / 8192
}

type Cue struct {
	Source          string `json:"source"`
	Target          string `json:"target"`
	StartMS         int64  `json:"startMs"`
	EndMS           int64  `json:"endMs"`
	SentenceID      int    `json:"sentenceId"`
	SubSegmentIndex int    `json:"subSegmentIndex"`
	ProtectedBefore bool   `json:"protectedBefore"`
	ProtectedAfter  bool   `json:"protectedAfter"`
}

type Progress func(stage string, completed, total int)

// Run requires complete paired translations. Unlike desktop draft recovery,
// a missing translation or a broken timeline cannot be published as a result.
func (t *Translator) Run(ctx context.Context, data *types.TranscriptionData, origin, target types.StandardLanguageCode, duration float64, progress Progress) ([]Cue, error) {
	if data == nil || t.chatCompleter == nil || len(data.Words) == 0 || !HasSubtitleContent(data.Text) {
		return nil, errors.New("invalid_transcript")
	}
	report := func(stage string, n, total int) {
		if progress != nil {
			progress(stage, n, total)
		}
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	report("align", 0, 1)
	words := AlignedVttWordsFromTranscription(data, 0, duration)
	spans, err := WhisperSentenceTimingSpans(words, data.Text)
	if err != nil {
		return nil, err
	}
	if len(spans) == 0 {
		return nil, errors.New("missing_timing")
	}
	report("group", 0, 1)
	comparison := t.GroupSourceSentences(ctx, data.Text, spans, false, origin, UnreliableTranscriptionPauseOffsets(data))
	if comparison.FatalErr != nil {
		return nil, comparison.FatalErr
	}
	texts := SourceSentenceTexts(comparison.After)
	report("translate", 0, len(texts))
	paired, err := t.TranslatePairedSentencesWithTimings(ctx, texts, spans, false, origin, target, t.Limit, 12, nil, func(n, total int) { report("translate", n, total) })
	if err != nil {
		return nil, err
	}

	for _, sentence := range paired {
		if sentence.Untranslated || len(sentence.Source) != len(sentence.Target) {
			return nil, errors.New("incomplete_translation")
		}
	}
	blocks, err := t.TimedBlocks(paired, spans, false)
	if err != nil {
		return nil, err
	}
	cues := make([]Cue, 0, len(blocks))
	var coverage strings.Builder
	for i, block := range blocks {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		start, end, err := ParseSRTTimeline(block.Timestamp)
		if err != nil || end <= start || i > 0 && start < cues[i-1].EndMS {
			return nil, fmt.Errorf("invalid_timing: %d", i)
		}
		source, target := block.OriginLanguageSentence, block.TargetLanguageSentence
		if !t.fitsPair(source, target, t.Limit) {
			return nil, fmt.Errorf("subtitle_limit: %d", i)
		}
		coverage.WriteString(CompactSubtitleText(source))
		cue := Cue{Source: source, Target: target, StartMS: start, EndMS: end, SentenceID: 1}
		if i > 0 {
			prev := &cues[i-1]
			cue.SentenceID = prev.SentenceID + 1
			cue.ProtectedBefore = start-prev.EndMS >= types.ProtectedPauseGapMS
			prev.ProtectedAfter = cue.ProtectedBefore
			if block.SentenceKey != "" && block.SentenceKey == blocks[i-1].SentenceKey {
				cue.SentenceID = prev.SentenceID
				cue.SubSegmentIndex = prev.SubSegmentIndex
				if cue.ProtectedBefore {
					cue.SubSegmentIndex++
				}
			}
		}
		cues = append(cues, cue)
	}
	if coverage.String() != CompactSubtitleText(data.Text) {
		return nil, errors.New("missing_source_text")
	}
	return cues, nil
}
