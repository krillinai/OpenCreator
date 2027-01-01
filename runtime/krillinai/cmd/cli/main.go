package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"krillin-ai/config"
	"krillin-ai/internal/cli"
	"krillin-ai/internal/deps"
	"krillin-ai/internal/pipeline"
	"krillin-ai/internal/service"
	"krillin-ai/internal/service/dubbing"
	"krillin-ai/internal/types"
	"krillin-ai/log"
	"os"
	"strings"
	"sync"
)

func main() {
	log.InitLogger()
	defer log.GetLogger().Sync()
	output := &jsonLineWriter{output: os.Stdout}
	if len(os.Args) == 4 && os.Args[1] == "workbench-audio" {
		if err := deps.CheckCoreDependencies(); err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
		}
		data, err := os.ReadFile(os.Args[2])
		var request dubbing.WorkbenchTrackRequest
		if err == nil {
			err = json.Unmarshal(data, &request)
		}
		if err == nil {
			err = dubbing.AssembleWorkbenchTrack(request, os.Args[3], nil)
		}
		if err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindInternal))
		}
		writeAndExit(output, pipeline.Response{OK: true})
		return
	}

	cmd, err := cli.Parse(os.Args[1:])
	if err != nil {
		writeAndExit(output, errorResponse(err, pipeline.ErrorKindUsage))
	}
	if cmd.Help {
		fmt.Print(cli.Help(cmd))
		return
	}
	if cmd.Name == "voices" {
		_ = config.LoadConfig()
		_ = config.CheckBaseConfig()
		writeAndExit(output, cli.Execute(context.Background(), nil, cmd))
		return
	}
	if cmd.Name == "speech" && cmd.Speech.CheckDeps {
		_ = config.LoadConfig()
		_ = config.CheckBaseConfig()
		writeAndExit(output, runSpeechCheckDeps(cmd))
		return
	}
	if cmd.Name == "compile-subtitles" {
		writeAndExit(output, cli.Execute(context.Background(), nil, cmd))
		return
	}
	if cmd.DryRun {
		writeAndExit(output, cli.Execute(context.Background(), nil, cmd))
		return
	}
	configureOpenCreatorProgress(&cmd, output)

	if !config.LoadConfig() {
		writeAndExit(output, pipeline.Response{
			OK: false,
			Error: &pipeline.Error{
				Kind:    pipeline.ErrorKindUsage,
				Code:    "config_not_found",
				Message: "未找到配置文件",
			},
		})
	}
	if err := config.CheckBaseConfig(); err != nil {
		writeAndExit(output, errorResponse(err, pipeline.ErrorKindUsage))
	}
	if cmd.Name == "speech" {
		resolvedProvider := strings.TrimSpace(cmd.Speech.Provider)
		if resolvedProvider == "" {
			resolvedProvider = strings.TrimSpace(config.Conf.Tts.Provider)
		}
		if resolvedProvider != "edge-tts" {
			if err := config.ValidateTTSConfig(); err != nil {
				writeAndExit(output, errorResponse(err, pipeline.ErrorKindUsage))
			}
		}
		if resolvedProvider == "edge-tts" {
			if err := deps.CheckFFmpegDependency(); err != nil {
				writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
			}
			if err := deps.CheckEdgeTTSDependency(); err != nil {
				writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
			}
		}
		writeAndExit(output, cli.Execute(context.Background(), nil, cmd))
		return
	}
	if requiresTranscriptionAtStart(cmd) {
		if err := config.ValidateTranscriptionConfig(); err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindUsage))
		}
	}
	if err := deps.CheckCoreDependencies(); err != nil {
		writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
	}
	if requiresTranscriptionAtStart(cmd) {
		if err := deps.CheckTranscriptionDependency(); err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
		}
	}
	if cmd.Name == "tts" {
		if err := config.ValidateTTSConfig(); err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindUsage))
		}
		if err := deps.CheckTTSDependency(); err != nil {
			writeAndExit(output, errorResponse(err, pipeline.ErrorKindDependency))
		}
	}
	svc := service.NewServiceWithOptions(service.ServiceOptions{
		InitTranscriber: cmd.Name == "subtitle" || cmd.Name == "clip",
	})
	adapter := pipeline.NewServiceAdapter(svc)
	writeAndExit(output, cli.Execute(context.Background(), adapter, cmd))
}

type progressFrame struct {
	Type      string `json:"type"`
	Phase     string `json:"phase"`
	Percent   int    `json:"percent"`
	Message   string `json:"message,omitempty"`
	Completed *int   `json:"completed,omitempty"`
	Total     *int   `json:"total,omitempty"`
}

type jsonLineWriter struct {
	mu     sync.Mutex
	output io.Writer
}

func (w *jsonLineWriter) Write(value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	_, err = fmt.Fprintln(w.output, string(data))
	return err
}

func configureOpenCreatorProgress(cmd *cli.Command, output *jsonLineWriter) {
	if os.Getenv("OPENCREATOR_KRILLINAI_CLI") != "1" {
		return
	}
	writeProgress := func(previous pipeline.ProgressReporter) pipeline.ProgressReporter {
		return func(phase string, percent int, message string, counts ...pipeline.ProgressCounts) {
			if previous != nil {
				previous(phase, percent, message, counts...)
			}
			frame := progressFrame{Type: "progress", Phase: phase, Percent: percent, Message: message}
			if len(counts) > 0 {
				frame.Completed, frame.Total = &counts[0].Completed, &counts[0].Total
			}
			_ = output.Write(frame)
		}
	}

	switch cmd.Name {
	case "subtitle":
		cmd.Subtitle.ReportProgress = writeProgress(cmd.Subtitle.ReportProgress)
	case "clip":
		cmd.Clip.ReportProgress = writeProgress(cmd.Clip.ReportProgress)
	case "tts":
		cmd.TTS.ReportProgress = writeProgress(cmd.TTS.ReportProgress)
	case "render-horizontal", "render-vertical":
		cmd.Render.ReportProgress = writeProgress(cmd.Render.ReportProgress)
	}
}

func runSpeechCheckDeps(cmd cli.Command) pipeline.Response {
	resolvedProvider := strings.TrimSpace(cmd.Speech.Provider)
	if resolvedProvider == "" {
		resolvedProvider = strings.TrimSpace(config.Conf.Tts.Provider)
	}
	if resolvedProvider == "" {
		return errorResponse(errors.New("speech --check-deps requires --provider or configured tts.provider"), pipeline.ErrorKindUsage)
	}
	if resolvedProvider != "edge-tts" {
		if err := config.ValidateTTSConfig(); err != nil {
			return errorResponse(err, pipeline.ErrorKindUsage)
		}
		if err := deps.CheckFFmpegDependency(); err != nil {
			return errorResponse(err, pipeline.ErrorKindDependency)
		}
		if err := deps.CheckTTSDependency(); err != nil {
			return errorResponse(err, pipeline.ErrorKindDependency)
		}
	} else {
		if err := deps.CheckFFmpegDependency(); err != nil {
			return errorResponse(err, pipeline.ErrorKindDependency)
		}
		if err := deps.CheckEdgeTTSDependency(); err != nil {
			return errorResponse(err, pipeline.ErrorKindDependency)
		}
	}
	return pipeline.Response{
		OK:    true,
		Stage: pipeline.StageSpeech,
		Inputs: map[string]string{
			"provider": resolvedProvider,
			"mode":     "check-deps",
		},
	}
}

func requiresTranscriptionAtStart(cmd cli.Command) bool {
	if cmd.Name == "clip" {
		return cmd.Clip.InputSRT == "" && (cmd.Clip.CaptionSource == pipeline.CaptionSourceWhisper || !pipeline.IsYouTubeInput(cmd.Clip.Input))
	}
	if cmd.Name != "subtitle" || cmd.Subtitle.InputSRT != "" {
		return false
	}
	if cmd.Subtitle.CaptionSource == pipeline.CaptionSourceWhisper {
		return true
	}
	return !pipeline.IsYouTubeInput(cmd.Subtitle.Input)
}

func errorResponse(err error, kind pipeline.ErrorKind) pipeline.Response {
	code := string(kind)
	var transcriptionConfigErr *config.TranscriptionConfigError
	var ttsConfigErr *config.TTSConfigError
	if errors.As(err, &transcriptionConfigErr) {
		code = "transcription_config_missing"
	} else if errors.As(err, &ttsConfigErr) {
		code = "tts_config_missing"
	}
	pipelineErr := &pipeline.Error{
		Kind:      kind,
		Code:      code,
		Message:   err.Error(),
		Retryable: kind == pipeline.ErrorKindRetryable,
	}
	var diag types.TTSDiagnosticError
	if errors.As(err, &diag) {
		pipelineErr.Provider = diag.TTSProvider()
		pipelineErr.HTTPStatus = diag.TTSHTTPStatus()
		pipelineErr.UpstreamCode = types.SafeDiagnosticCode(diag.TTSUpstreamCode())
		pipelineErr.RequestID = types.SafeGatewayRequestID(diag.TTSRequestID())
		pipelineErr.Retryable = diag.TTSRetryable()
	}
	return pipeline.Response{
		OK:    false,
		Error: pipelineErr,
	}
}

func writeAndExit(output *jsonLineWriter, resp pipeline.Response) {
	if err := output.Write(resp); err != nil {
		_, _ = fmt.Fprintf(os.Stderr, `{"ok":false,"error":{"kind":"internal","code":"json_marshal_failed","message":%q}}`+"\n", err.Error())
		os.Exit(1)
	}
	if !resp.OK {
		os.Exit(pipeline.ExitCodeForError(resp.Error))
	}
}
