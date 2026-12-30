package log

import (
	"bytes"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func captureStdIO(t *testing.T, fn func()) (stdoutText, stderrText string) {
	t.Helper()
	origStdout := os.Stdout
	origStderr := os.Stderr
	origLogger := Logger

	outR, outW, err := os.Pipe()
	if err != nil {
		t.Fatalf("create stdout pipe: %v", err)
	}
	errR, errW, err := os.Pipe()
	if err != nil {
		_ = outR.Close()
		_ = outW.Close()
		t.Fatalf("create stderr pipe: %v", err)
	}

	os.Stdout = outW
	os.Stderr = errW
	t.Cleanup(func() {
		os.Stdout = origStdout
		os.Stderr = origStderr
		Logger = origLogger
	})

	outDone := make(chan string, 1)
	errDone := make(chan string, 1)
	go func() {
		var buf bytes.Buffer
		_, _ = io.Copy(&buf, outR)
		outDone <- buf.String()
	}()
	go func() {
		var buf bytes.Buffer
		_, _ = io.Copy(&buf, errR)
		errDone <- buf.String()
	}()

	func() {
		defer func() {
			_ = outW.Close()
			_ = errW.Close()
			os.Stdout = origStdout
			os.Stderr = origStderr
		}()
		fn()
	}()

	stdoutText = <-outDone
	stderrText = <-errDone
	_ = outR.Close()
	_ = errR.Close()
	return stdoutText, stderrText
}

func chdirTemp(t *testing.T, dir string) {
	t.Helper()
	origWD, err := os.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatalf("chdir %s: %v", dir, err)
	}
	t.Cleanup(func() {
		_ = os.Chdir(origWD)
	})
}

func TestInitLoggerRoutesConsoleToStderrInCLIMode(t *testing.T) {
	chdirTemp(t, t.TempDir())
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")

	stdoutText, stderrText := captureStdIO(t, func() {
		InitLogger()
		GetLogger().Info("cli-stderr-probe")
		_ = GetLogger().Sync()
	})

	if stdoutText != "" {
		t.Fatalf("stdout in CLI mode = %q, want empty", stdoutText)
	}
	if !strings.Contains(stderrText, "cli-stderr-probe") {
		t.Fatalf("stderr in CLI mode = %q, want log message", stderrText)
	}
}

func TestInitLoggerKeepsConsoleOnStdoutInServerMode(t *testing.T) {
	chdirTemp(t, t.TempDir())
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "")

	stdoutText, stderrText := captureStdIO(t, func() {
		InitLogger()
		GetLogger().Info("server-stdout-probe")
		_ = GetLogger().Sync()
	})

	if !strings.Contains(stdoutText, "server-stdout-probe") {
		t.Fatalf("stdout in server mode = %q, want log message", stdoutText)
	}
	if stderrText != "" {
		t.Fatalf("stderr in server mode = %q, want empty", stderrText)
	}
}

func TestInitLoggerDegradesGracefullyWhenAppLogCannotOpen(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignores read-only directory permissions")
	}
	roDir := filepath.Join(t.TempDir(), "readonly")
	if err := os.MkdirAll(roDir, 0755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.Chmod(roDir, 0555); err != nil {
		t.Fatalf("chmod 0555: %v", err)
	}
	t.Cleanup(func() {
		_ = os.Chmod(roDir, 0755)
	})

	chdirTemp(t, roDir)
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "1")

	var panicked any
	stdoutText, stderrText := captureStdIO(t, func() {
		defer func() {
			panicked = recover()
		}()
		InitLogger()
		GetLogger().Info("degraded-cli-probe")
		_ = GetLogger().Sync()
	})

	if panicked != nil {
		t.Fatalf("InitLogger panicked in read-only directory: %v", panicked)
	}
	if stdoutText != "" {
		t.Fatalf("stdout in degraded CLI mode = %q, want empty", stdoutText)
	}
	if !strings.Contains(stderrText, "app.log") {
		t.Fatalf("stderr = %q, want degradation warning mentioning app.log", stderrText)
	}
	if !strings.Contains(stderrText, "degraded-cli-probe") {
		t.Fatalf("stderr = %q, want subsequent console log", stderrText)
	}
}

func TestInitLoggerDegradesGracefullyInReadOnlyDirServerMode(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root ignores read-only directory permissions")
	}
	roDir := filepath.Join(t.TempDir(), "readonly-server")
	if err := os.MkdirAll(roDir, 0755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.Chmod(roDir, 0555); err != nil {
		t.Fatalf("chmod 0555: %v", err)
	}
	t.Cleanup(func() {
		_ = os.Chmod(roDir, 0755)
	})

	chdirTemp(t, roDir)
	t.Setenv("OPENCREATOR_KRILLINAI_CLI", "")

	var panicked any
	stdoutText, stderrText := captureStdIO(t, func() {
		defer func() {
			panicked = recover()
		}()
		InitLogger()
		GetLogger().Info("degraded-server-probe")
		_ = GetLogger().Sync()
	})

	if panicked != nil {
		t.Fatalf("InitLogger panicked in read-only directory (server mode): %v", panicked)
	}
	if !strings.Contains(stdoutText, "degraded-server-probe") {
		t.Fatalf("stdout = %q, want subsequent console log", stdoutText)
	}
	if stderrText != "" {
		t.Fatalf("stderr in server mode = %q, want empty", stderrText)
	}
}
