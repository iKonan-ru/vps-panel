package backup

import (
	"bytes"
	"os"
	"testing"
	"time"
)

func TestHeldReadInChunksAndDrop(t *testing.T) {
	heldDir = t.TempDir()
	id := "abcdefghijklmnop0123"
	want := bytes.Repeat([]byte("0123456789"), 1000)
	if err := os.WriteFile(heldPath(id), want, 0o600); err != nil {
		t.Fatal(err)
	}
	var got []byte
	for {
		part, eof, err := Read(id, int64(len(got)), 4096)
		if err != nil {
			t.Fatal(err)
		}
		got = append(got, part...)
		if eof {
			break
		}
		if len(part) == 0 {
			t.Fatal("пустой кусок без eof")
		}
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("собрано %d байт, ждали %d", len(got), len(want))
	}
	if err := Drop(id); err != nil {
		t.Fatal(err)
	}
	if _, _, err := Read(id, 0, 10); err == nil {
		t.Fatal("после drop архив читается")
	}
	if err := Drop(id); err != nil {
		t.Fatalf("повторный drop: %v", err)
	}
}

func TestHeldRejectsBadID(t *testing.T) {
	heldDir = t.TempDir()
	for _, id := range []string{"", "short", "../../etc/passwd-xxxxxxxx", "a/b0123456789abcdef"} {
		if _, _, err := Read(id, 0, 10); err == nil {
			t.Errorf("Read(%q) без ошибки", id)
		}
		if err := Drop(id); err == nil {
			t.Errorf("Drop(%q) без ошибки", id)
		}
	}
}

func TestSweepHeldDropsStale(t *testing.T) {
	heldDir = t.TempDir()
	old, fresh := heldPath("old0123456789abcdef"), heldPath("new0123456789abcdef")
	for _, f := range []string{old, fresh} {
		if err := os.WriteFile(f, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	past := time.Now().Add(-2 * heldTTL)
	_ = os.Chtimes(old, past, past)
	sweepHeld()
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Error("старый архив не удалён")
	}
	if _, err := os.Stat(fresh); err != nil {
		t.Error("свежий архив удалён")
	}
}
