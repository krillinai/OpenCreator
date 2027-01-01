package util

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDownloadFileRejectsNon200(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "<html>not found</html>", http.StatusNotFound)
	}))
	defer srv.Close()

	dst := filepath.Join(t.TempDir(), "ggml-base.bin")
	if err := DownloadFile(srv.URL, dst, ""); err == nil {
		t.Fatal("expected an error for a 404 response, got nil")
	}
	if _, err := os.Stat(dst); !os.IsNotExist(err) {
		t.Fatalf("expected no file left behind after a failed download, stat err = %v", err)
	}
}

func TestDownloadFileRemovesPartialOnCopyError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "1000")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("partial"))
	}))
	defer srv.Close()

	for _, cli := range []string{"", "1"} {
		t.Run("cli="+cli, func(t *testing.T) {
			t.Setenv("OPENCREATOR_KRILLINAI_CLI", cli)
			dst := filepath.Join(t.TempDir(), "model.zip")
			if err := DownloadFile(srv.URL, dst, ""); err == nil {
				t.Fatal("expected an error for a truncated body, got nil")
			}
			if _, err := os.Stat(dst); !os.IsNotExist(err) {
				t.Fatalf("expected the partial file to be removed, stat err = %v", err)
			}
		})
	}
}

func TestDownloadFileOK(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("hello"))
	}))
	defer srv.Close()

	dst := filepath.Join(t.TempDir(), "ok.bin")
	if err := DownloadFile(srv.URL, dst, ""); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	b, err := os.ReadFile(dst)
	if err != nil || string(b) != "hello" {
		t.Fatalf("got %q, %v", b, err)
	}
}


func TestDownloadFileDoesNotExposePartialAtDestination(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "10")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("12345"))
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		close(started)
		<-release
		_, _ = w.Write([]byte("67890"))
	}))
	defer srv.Close()

	dst := filepath.Join(t.TempDir(), "model.bin")
	done := make(chan error, 1)
	go func() { done <- DownloadFile(srv.URL, dst, "") }()

	<-started
	// Give the client time to create the destination file if it is going to.
	time.Sleep(300 * time.Millisecond)
	_, statErr := os.Stat(dst)
	close(release)
	if !os.IsNotExist(statErr) {
		<-done
		t.Fatalf("destination exists while the download is still in progress, stat err = %v", statErr)
	}
	if err := <-done; err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	b, err := os.ReadFile(dst)
	if err != nil || string(b) != "1234567890" {
		t.Fatalf("got %q, %v", b, err)
	}
}
