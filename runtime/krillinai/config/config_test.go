package config

import (
	"errors"
	"testing"

	"github.com/BurntSushi/toml"
)

func TestLlmReasoningEffortConfigBackwardCompatibility(t *testing.T) {
	var legacy Config
	if _, err := toml.Decode("[llm]\nmodel = \"deepseek-v4.1-flash\"\n", &legacy); err != nil {
		t.Fatalf("Decode legacy config failed: %v", err)
	}
	if legacy.Llm.ReasoningEffort != "" {
		t.Fatalf("legacy ReasoningEffort = %q, want empty string", legacy.Llm.ReasoningEffort)
	}

	for _, value := range []string{"none", "low", "medium", "high", "off", "default"} {
		var parsed Config
		raw := "[llm]\nmodel = \"deepseek-v4.1-flash\"\nreasoning_effort = \"" + value + "\"\n"
		if _, err := toml.Decode(raw, &parsed); err != nil {
			t.Fatalf("Decode reasoning_effort=%q failed: %v", value, err)
		}
		if parsed.Llm.ReasoningEffort != value {
			t.Fatalf("parsed ReasoningEffort = %q, want %q", parsed.Llm.ReasoningEffort, value)
		}
	}
}

func TestDefaultImageConfig(t *testing.T) {
	if Conf.Image.Provider != "openai-compatible" {
		t.Fatalf("Image.Provider = %q, want openai-compatible", Conf.Image.Provider)
	}
	if Conf.Image.Openai.Model == "" {
		t.Fatalf("Image.Openai.Model is empty")
	}
}

func TestDefaultDubbingConfig(t *testing.T) {
	if Conf.Dubbing.MinSubtitleDuration != 3.0 {
		t.Fatalf("MinSubtitleDuration = %v, want 3.0", Conf.Dubbing.MinSubtitleDuration)
	}
	if Conf.Dubbing.MaxChunkSize != 5 {
		t.Fatalf("MaxChunkSize = %d, want 5", Conf.Dubbing.MaxChunkSize)
	}
	if Conf.Dubbing.MaxSubtitleChars != 70 {
		t.Fatalf("MaxSubtitleChars = %d, want 70", Conf.Dubbing.MaxSubtitleChars)
	}
	if Conf.Dubbing.GapTolerance != 1.5 {
		t.Fatalf("GapTolerance = %v, want 1.5", Conf.Dubbing.GapTolerance)
	}
	if Conf.Dubbing.SpeedMin != 0.90 || Conf.Dubbing.SpeedAccept != 1.05 || Conf.Dubbing.SpeedMax != 1.10 || Conf.Dubbing.MaxTimingOverrunRatio != 0.10 {
		t.Fatalf("speed config = %+v", Conf.Dubbing)
	}
	if !Conf.Dubbing.EnableTextRewrite {
		t.Fatalf("EnableTextRewrite = false, want true")
	}
	if Conf.Dubbing.RewriteMaxAttempts != 2 {
		t.Fatalf("RewriteMaxAttempts = %d, want 2", Conf.Dubbing.RewriteMaxAttempts)
	}
	if Conf.Dubbing.Estimator != "statistical" {
		t.Fatalf("Estimator = %q, want statistical", Conf.Dubbing.Estimator)
	}
}

func TestValidateConfigTypedErrors(t *testing.T) {
	prevTranscribe := Conf.Transcribe
	prevTTS := Conf.Tts
	t.Cleanup(func() {
		Conf.Transcribe = prevTranscribe
		Conf.Tts = prevTTS
	})

	Conf.Transcribe.Provider = "openai"
	Conf.Transcribe.Openai.ApiKey = ""
	err := ValidateTranscriptionConfig()
	var transcriptionErr *TranscriptionConfigError
	if !errors.As(err, &transcriptionErr) {
		t.Fatalf("ValidateTranscriptionConfig() error = %T (%v), want *TranscriptionConfigError", err, err)
	}

	Conf.Tts.Provider = "openai"
	Conf.Tts.Openai.ApiKey = ""
	err = ValidateTTSConfig()
	var ttsErr *TTSConfigError
	if !errors.As(err, &ttsErr) {
		t.Fatalf("ValidateTTSConfig() error = %T (%v), want *TTSConfigError", err, err)
	}
}
