package main

import (
	"bytes"
	"encoding/json"
	"io"
	"krillin-ai/config"
	"krillin-ai/internal/cli"
	"krillin-ai/internal/pipeline"
	"krillin-ai/internal/resourcepath"
	"krillin-ai/internal/service"
	"krillin-ai/internal/storage"
	"krillin-ai/log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestRequiresTranscriptionAtStart(t *testing.T) {
	tests := []struct {
		name string
		cmd  cli.Command
		want bool
	}{
		{
			name: "imported captions do not require ASR even when platform captions are disabled",
			cmd: cli.Command{Name: "subtitle", Subtitle: pipeline.SubtitleRequest{
				Input: "video.mp4", InputSRT: "local.srt", CaptionSource: pipeline.CaptionSourceWhisper,
			}},
			want: false,
		},
		{
			name: "youtube platform captions can start without ASR",
			cmd: cli.Command{Name: "subtitle", Subtitle: pipeline.SubtitleRequest{
				Input: "https://www.youtube.com/watch?v=demo", CaptionSource: pipeline.CaptionSourceAny,
			}},
			want: false,
		},
		{
			name: "short youtube URLs can start without ASR",
			cmd: cli.Command{Name: "subtitle", Subtitle: pipeline.SubtitleRequest{
				Input: "https://youtu.be/demo", CaptionSource: pipeline.CaptionSourcePlatform,
			}},
			want: false,
		},
		{
			name: "forced speech recognition requires ASR",
			cmd: cli.Command{Name: "subtitle", Subtitle: pipeline.SubtitleRequest{
				Input: "https://www.youtube.com/watch?v=demo", CaptionSource: pipeline.CaptionSourceWhisper,
			}},
			want: true,
		},
		{
			name: "local media requires ASR",
			cmd: cli.Command{Name: "subtitle", Subtitle: pipeline.SubtitleRequest{
				Input: "video.mp4", CaptionSource: pipeline.CaptionSourceAny,
			}},
			want: true,
		},
		{
			name: "render does not require ASR",
			cmd:  cli.Command{Name: "render-horizontal"},
			want: false,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := requiresTranscriptionAtStart(test.cmd); got != test.want {
				t.Fatalf("requiresTranscriptionAtStart() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestConfigureOpenCreatorProgressWritesJSONLines(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")
	var buffer bytes.Buffer
	output := &jsonLineWriter{output: &buffer}
	cmd := cli.Command{Name: "subtitle"}

	configureOpenCreatorProgress(&cmd, output)
	if cmd.Subtitle.ReportProgress == nil {
		t.Fatal("ReportProgress is nil")
	}
	cmd.Subtitle.ReportProgress("transcribing_audio", 42, "working")

	line := strings.TrimSpace(buffer.String())
	var frame progressFrame
	if err := json.Unmarshal([]byte(line), &frame); err != nil {
		t.Fatalf("invalid progress JSON %q: %v", line, err)
	}
	if frame.Type != "progress" || frame.Phase != "transcribing_audio" || frame.Percent != 42 || frame.Message != "working" {
		t.Fatalf("unexpected progress frame: %+v", frame)
	}
}

func TestConfigureOpenCreatorProgressIncludesZeroCompletedSentences(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")
	for _, name := range []string{"subtitle", "tts", "render-horizontal", "render-vertical"} {
		t.Run(name, func(t *testing.T) {
			var buffer bytes.Buffer
			cmd := cli.Command{Name: name}
			configureOpenCreatorProgress(&cmd, &jsonLineWriter{output: &buffer})
			report := cmd.Subtitle.ReportProgress
			if name == "tts" {
				report = cmd.TTS.ReportProgress
			}
			if strings.HasPrefix(name, "render-") {
				report = cmd.Render.ReportProgress
			}
			report("working", 5, "details", pipeline.ProgressCounts{Completed: 0, Total: 52})
			var frame progressFrame
			if err := json.Unmarshal(buffer.Bytes(), &frame); err != nil {
				t.Fatal(err)
			}
			if frame.Completed == nil || *frame.Completed != 0 || frame.Total == nil || *frame.Total != 52 {
				t.Fatalf("missing work counts: %s", buffer.String())
			}
		})
	}
}

func TestConfigureOpenCreatorTTSProgressWritesJSONLines(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")
	var buffer bytes.Buffer
	output := &jsonLineWriter{output: &buffer}
	cmd := cli.Command{Name: "tts"}

	configureOpenCreatorProgress(&cmd, output)
	if cmd.TTS.ReportProgress == nil {
		t.Fatal("TTS ReportProgress is nil")
	}
	cmd.TTS.ReportProgress("generating_voice", 64, "working")

	line := strings.TrimSpace(buffer.String())
	var frame progressFrame
	if err := json.Unmarshal([]byte(line), &frame); err != nil {
		t.Fatalf("invalid progress JSON %q: %v", line, err)
	}
	if frame.Type != "progress" || frame.Phase != "generating_voice" || frame.Percent != 64 || frame.Message != "working" {
		t.Fatalf("unexpected progress frame: %+v", frame)
	}
}

func TestConfigureOpenCreatorProgressStaysDisabledByDefault(t *testing.T) {
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "")
	cmd := cli.Command{Name: "subtitle"}
	configureOpenCreatorProgress(&cmd, &jsonLineWriter{output: &bytes.Buffer{}})
	if cmd.Subtitle.ReportProgress != nil {
		t.Fatal("ReportProgress should remain nil")
	}
}

func TestRunSpeechCheckDepsOffline(t *testing.T) {
	prevProvider := config.Conf.Tts.Provider
	prevFfmpegPath := storage.FfmpegPath
	prevEdgePath := storage.EdgeTtsPath
	t.Cleanup(func() {
		config.Conf.Tts.Provider = prevProvider
		storage.FfmpegPath = prevFfmpegPath
		storage.EdgeTtsPath = prevEdgePath
	})

	t.Setenv("KRILLINAI_OFFLINE_DEPENDENCIES", "1")
	t.Setenv("OPENCREATOR_EDGE_TTS_COMMAND", "")
	config.Conf.Tts.Provider = ""
	storage.FfmpegPath = ""
	storage.EdgeTtsPath = ""

	t.Run("passes_with_only_ffmpeg", func(t *testing.T) {
		root := t.TempDir()
		binDir := filepath.Join(root, "bin")
		if err := os.MkdirAll(binDir, 0755); err != nil {
			t.Fatalf("MkdirAll() error = %v", err)
		}
		ffmpegName := "ffmpeg"
		if runtime.GOOS == "windows" {
			ffmpegName += ".exe"
		}
		if err := os.WriteFile(filepath.Join(binDir, ffmpegName), []byte("#!/bin/sh\n"), 0755); err != nil {
			t.Fatalf("WriteFile() error = %v", err)
		}
		t.Setenv(resourcepath.RootEnv, root)
		storage.FfmpegPath = ""
		storage.EdgeTtsPath = ""

		resp := runSpeechCheckDeps(cli.Command{
			Name:   "speech",
			Speech: cli.SpeechRequest{Provider: "edge-tts", CheckDeps: true},
		})
		if !resp.OK || resp.Stage != pipeline.StageSpeech {
			t.Fatalf("unexpected response: %+v", resp)
		}
		if resp.Inputs["provider"] != "edge-tts" || resp.Inputs["mode"] != "check-deps" {
			t.Fatalf("unexpected inputs: %+v", resp.Inputs)
		}
	})

	t.Run("fails_when_ffmpeg_missing", func(t *testing.T) {
		t.Setenv(resourcepath.RootEnv, t.TempDir())
		storage.FfmpegPath = ""
		storage.EdgeTtsPath = ""

		resp := runSpeechCheckDeps(cli.Command{
			Name:   "speech",
			Speech: cli.SpeechRequest{Provider: "edge-tts", CheckDeps: true},
		})
		if resp.OK || resp.Error == nil {
			t.Fatalf("expected dependency failure, got %+v", resp)
		}
		if resp.Error.Kind != pipeline.ErrorKindDependency || pipeline.ExitCodeForError(resp.Error) != 3 {
			t.Fatalf("unexpected error: %+v (exit=%d)", resp.Error, pipeline.ExitCodeForError(resp.Error))
		}
	})

	t.Run("fails_when_provider_empty", func(t *testing.T) {
		config.Conf.Tts.Provider = ""
		resp := runSpeechCheckDeps(cli.Command{
			Name:   "speech",
			Speech: cli.SpeechRequest{CheckDeps: true},
		})
		if resp.OK || resp.Error == nil || resp.Error.Kind != pipeline.ErrorKindUsage {
			t.Fatalf("expected usage error, got %+v", resp)
		}
	})
}

func TestStructuredConfigErrorResponsesAndNoTranscriberLog(t *testing.T) {
	prevTranscribe := config.Conf.Transcribe
	prevTTS := config.Conf.Tts
	prevLogger := log.Logger
	t.Cleanup(func() {
		config.Conf.Transcribe = prevTranscribe
		config.Conf.Tts = prevTTS
		log.Logger = prevLogger
	})

	config.Conf.Transcribe.Provider = "openai"
	config.Conf.Transcribe.Openai.ApiKey = ""
	transcriptionResp := errorResponse(config.ValidateTranscriptionConfig(), pipeline.ErrorKindUsage)
	if transcriptionResp.Error == nil || transcriptionResp.Error.Code != "transcription_config_missing" || transcriptionResp.Error.Kind != pipeline.ErrorKindUsage || pipeline.ExitCodeForError(transcriptionResp.Error) != 1 {
		t.Fatalf("unexpected transcription errorResponse: %+v", transcriptionResp.Error)
	}

	config.Conf.Tts.Provider = "openai"
	config.Conf.Tts.Openai.ApiKey = ""
	ttsResp := errorResponse(config.ValidateTTSConfig(), pipeline.ErrorKindUsage)
	if ttsResp.Error == nil || ttsResp.Error.Code != "tts_config_missing" || ttsResp.Error.Kind != pipeline.ErrorKindUsage || pipeline.ExitCodeForError(ttsResp.Error) != 1 {
		t.Fatalf("unexpected tts errorResponse: %+v", ttsResp.Error)
	}

	origStderr := os.Stderr
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	tempDir := t.TempDir()
	if err := os.Chdir(tempDir); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chdir(origWD) })
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	os.Stderr = w
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")
	log.InitLogger()
	svc := service.NewServiceWithOptions(service.ServiceOptions{InitTranscriber: false})
	_ = log.GetLogger().Sync()
	_ = w.Close()
	os.Stderr = origStderr
	stderrBytes, readErr := io.ReadAll(r)
	_ = r.Close()
	if readErr != nil {
		t.Fatal(readErr)
	}
	if svc.Transcriber != nil {
		t.Fatalf("expected nil Transcriber when InitTranscriber=false, got %T", svc.Transcriber)
	}
	if svc.ChatCompleter == nil {
		t.Fatal("expected ChatCompleter to be initialized")
	}
	stderrText := string(stderrBytes)
	if strings.Contains(stderrText, "当前选择的转录源") || strings.Contains(stderrText, "transcriber") {
		t.Fatalf("unexpected transcriber log in stderr: %q", stderrText)
	}
}
