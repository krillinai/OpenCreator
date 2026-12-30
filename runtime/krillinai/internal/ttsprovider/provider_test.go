package ttsprovider

import (
	"context"
	"testing"
)

func TestNewEdgeTTSProvider(t *testing.T) {
	provider, err := New("edge-tts")
	if err != nil {
		t.Fatalf("New(edge-tts) error = %v", err)
	}
	voices, err := provider.ListVoices(context.Background())
	if err != nil {
		t.Fatalf("ListVoices() error = %v", err)
	}
	if len(voices) != 0 {
		t.Fatalf("len(voices) = %d, want 0", len(voices))
	}
}
