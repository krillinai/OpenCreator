package deps

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"krillin-ai/config"
	"krillin-ai/internal/resourcepath"
	"krillin-ai/internal/storage"
)

func TestCheckEdgeTTSIgnoresRelativeBinWithoutResourceRoot(t *testing.T) {
	tmpDir := t.TempDir()
	binDir := filepath.Join(tmpDir, "bin")
	if err := os.MkdirAll(binDir, 0755); err != nil {
		t.Fatalf("MkdirAll error = %v", err)
	}
	name := "edge-tts"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	stalePath := filepath.Join(binDir, name)
	if err := os.WriteFile(stalePath, []byte("#!/bin/sh\n"), 0755); err != nil {
		t.Fatalf("WriteFile error = %v", err)
	}

	origWD, err := os.Getwd()
	if err != nil {
		t.Fatalf("Getwd error = %v", err)
	}
	if err := os.Chdir(tmpDir); err != nil {
		t.Fatalf("Chdir error = %v", err)
	}
	t.Cleanup(func() { _ = os.Chdir(origWD) })

	prevProvider := config.Conf.Tts.Provider
	prevEdgePath := storage.EdgeTtsPath
	t.Cleanup(func() {
		config.Conf.Tts.Provider = prevProvider
		storage.EdgeTtsPath = prevEdgePath
	})

	t.Setenv(resourcepath.RootEnv, "")
	t.Setenv("OPENCREATOR_EDGE_TTS_COMMAND", "")
	config.Conf.Tts.Provider = "edge-tts"
	storage.EdgeTtsPath = stalePath

	if err := CheckTTSDependency(); err != nil {
		t.Fatalf("CheckTTSDependency() error = %v", err)
	}
	if storage.EdgeTtsPath != "" {
		t.Fatalf("storage.EdgeTtsPath = %q, want empty (ignore stale ./bin/edge-tts without resource root)", storage.EdgeTtsPath)
	}
}
