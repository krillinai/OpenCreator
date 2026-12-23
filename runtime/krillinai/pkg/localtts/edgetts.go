package localtts

import (
	"context"
	"errors"
	"fmt"
	"krillin-ai/config"
	"krillin-ai/internal/storage"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"go.uber.org/zap"
)

const (
	defaultEdgeTTSVoice   = "zh-CN-XiaoxiaoNeural"
	defaultEdgeTTSTimeout = 60 * time.Second
	maxEdgeTTSOutputBytes = 400
)

var (
	edgeTTSHTTPStatusPattern  = regexp.MustCompile(`(?i)(?:status(?:\s+code)?|http(?:\s+error)?)\s*[:=]?\s*([1-5]\d\d)\b`)
	edgeTTSInvalidVoiceRegexp = regexp.MustCompile(`(?i)(?:invalid voice|voice\s+[^\s]+\s+not\s+found|no voice found)`)
)

type EdgeTtsClient struct {
	wssURL    string
	now       func() time.Time
	transcode func(ctx context.Context, mp3Data []byte, outputFile string) error
}

func NewEdgeTtsClient() *EdgeTtsClient {
	return &EdgeTtsClient{}
}

func (c *EdgeTtsClient) Text2Speech(text, voice, outputFile string) error {
	return c.Synthesize(context.Background(), types.TTSSpeechOptions{
		Text:       text,
		Voice:      voice,
		OutputFile: outputFile,
	})
}

func (c *EdgeTtsClient) ListVoices(context.Context) ([]types.TTSVoice, error) {
	return []types.TTSVoice{}, nil
}

func (c *EdgeTtsClient) Synthesize(ctx context.Context, options types.TTSSpeechOptions) error {
	if ctx == nil {
		ctx = context.Background()
	}
	if err := ctx.Err(); err != nil {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_canceled",
			Message:      fmt.Sprintf("edge-tts canceled: %v", err),
			Retryable:    false,
			Cause:        err,
		}
	}
	voice := strings.TrimSpace(options.Voice)
	if voice == "" {
		voice = defaultEdgeTTSVoice
	}

	outputDir := filepath.Dir(options.OutputFile)
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		log.GetLogger().Error("创建输出目录失败", zap.String("dir", outputDir), zap.Error(err))
		return fmt.Errorf("创建输出目录失败: %w", err)
	}

	absOutputFile, err := filepath.Abs(options.OutputFile)
	if err != nil {
		log.GetLogger().Error("获取输出文件绝对路径失败", zap.Error(err))
		return fmt.Errorf("获取输出文件绝对路径失败: %w", err)
	}

	binaryPath := strings.TrimSpace(storage.EdgeTtsPath)
	if binaryPath == "" {
		return c.synthesizeNative(ctx, options, voice, absOutputFile)
	}
	absOutputDir := filepath.Dir(absOutputFile)

	tempFile, err := os.CreateTemp(absOutputDir, "edge_tts_text_*.txt")
	if err != nil {
		log.GetLogger().Error("创建临时文件失败", zap.Error(err))
		return fmt.Errorf("创建临时文件失败: %w", err)
	}
	tempFileName := tempFile.Name()
	defer func() {
		_ = tempFile.Close()
		if removeErr := os.Remove(tempFileName); removeErr != nil && !os.IsNotExist(removeErr) {
			log.GetLogger().Warn("清理临时文件失败", zap.String("file", tempFileName), zap.Error(removeErr))
		}
	}()

	if _, err := tempFile.WriteString(options.Text); err != nil {
		log.GetLogger().Error("写入临时文件失败", zap.Error(err))
		return fmt.Errorf("写入临时文件失败: %w", err)
	}
	if err := tempFile.Close(); err != nil {
		return fmt.Errorf("关闭临时文件失败: %w", err)
	}

	cmdArgs := []string{
		"--text-file", tempFileName,
		"--voice", voice,
		"--output", absOutputFile,
		"--format", "wav",
		"--sample_rate", "44100",
	}

	attemptCtx, cancel := context.WithTimeout(ctx, defaultEdgeTTSTimeout)
	defer cancel()

	cmd := exec.CommandContext(attemptCtx, binaryPath, cmdArgs...)
	if proxy := strings.TrimSpace(config.Conf.App.Proxy); proxy != "" {
		cmd.Env = append(os.Environ(),
			"HTTP_PROXY="+proxy,
			"HTTPS_PROXY="+proxy,
			"ALL_PROXY="+proxy,
			"http_proxy="+proxy,
			"https_proxy="+proxy,
			"all_proxy="+proxy,
		)
	}
	log.GetLogger().Info("edge-tts转录开始",
		zap.String("cmd", cmd.String()),
		zap.String("temp_file", tempFileName),
		zap.String("output_file", absOutputFile))

	output, err := cmd.CombinedOutput()
	if err != nil {
		classified := classifyEdgeTTSError(ctx, attemptCtx, err, string(output))
		log.GetLogger().Error("edge-tts cmd 执行失败",
			zap.String("upstream_code", classified.UpstreamCode),
			zap.Int("http_status", classified.HTTPStatus),
			zap.Bool("retryable", classified.Retryable),
			zap.String("output", boundedEdgeTTSOutput(string(output))),
			zap.Error(err))
		return classified
	}

	info, err := os.Stat(absOutputFile)
	if err != nil || info.Size() == 0 {
		log.GetLogger().Error("edge-tts 输出文件为空或不存在", zap.String("output_file", absOutputFile), zap.Error(err))
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_empty_audio",
			Message:      fmt.Sprintf("edge-tts produced an empty audio file: %s", absOutputFile),
			Retryable:    true,
			Cause:        err,
		}
	}

	log.GetLogger().Info("edge-tts转录完成", zap.String("output file", absOutputFile))
	return nil
}

func boundedEdgeTTSOutput(output string) string {
	trimmed := strings.TrimSpace(output)
	if len(trimmed) <= maxEdgeTTSOutputBytes {
		return trimmed
	}
	return trimmed[:maxEdgeTTSOutputBytes]
}

func classifyEdgeTTSError(parentCtx, attemptCtx context.Context, err error, rawOutput string) *types.SpeechError {
	snippet := boundedEdgeTTSOutput(rawOutput)
	msg := fmt.Sprintf("edge-tts failed: %v", err)
	if snippet != "" {
		msg = fmt.Sprintf("edge-tts failed: %v: %s", err, snippet)
	}
	if errors.Is(parentCtx.Err(), context.Canceled) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_canceled",
			Message:      msg,
			Retryable:    false,
			Cause:        err,
		}
	}
	if errors.Is(attemptCtx.Err(), context.DeadlineExceeded) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_timeout",
			Message:      fmt.Sprintf("edge-tts timed out: %s", snippet),
			Retryable:    true,
			Cause:        attemptCtx.Err(),
		}
	}
	if errors.Is(err, exec.ErrNotFound) || errors.Is(err, os.ErrNotExist) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_binary_missing",
			Message:      msg,
			Retryable:    false,
			Cause:        err,
		}
	}

	lower := strings.ToLower(rawOutput + " " + err.Error())
	if match := edgeTTSHTTPStatusPattern.FindStringSubmatch(rawOutput); len(match) == 2 {
		if status, parseErr := strconv.Atoi(match[1]); parseErr == nil && status >= 400 {
			code := fmt.Sprintf("edge_tts_http_%d", status)
			if status == 429 {
				code = "edge_tts_rate_limited"
			}
			return &types.SpeechError{
				Provider:     "edge-tts",
				HTTPStatus:   status,
				UpstreamCode: code,
				Message:      msg,
				Retryable:    types.IsRetryableHTTPStatus(status),
				Cause:        err,
			}
		}
	}
	if strings.Contains(lower, "noaudioreceived") || strings.Contains(lower, "no audio was received") {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_no_audio",
			Message:      msg,
			Retryable:    true,
			Cause:        err,
		}
	}
	if edgeTTSInvalidVoiceRegexp.MatchString(rawOutput) {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_voice_invalid",
			Message:      msg,
			Retryable:    false,
			Cause:        err,
		}
	}
	if reason, retryable := types.ClassifyNetworkReason(errors.New(lower)); reason != "" {
		return &types.SpeechError{
			Provider:     "edge-tts",
			UpstreamCode: "edge_tts_" + reason,
			Message:      msg,
			Retryable:    retryable,
			Cause:        err,
		}
	}
	return &types.SpeechError{
		Provider:     "edge-tts",
		UpstreamCode: "edge_tts_exec_failed",
		Message:      msg,
		Retryable:    true,
		Cause:        err,
	}
}
