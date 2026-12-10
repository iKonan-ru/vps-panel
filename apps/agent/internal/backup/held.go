package backup

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"time"
)

// heldDir - архивы, которые ждут, пока панель заберёт их по каналу.
var heldDir = "/var/tmp"

// heldTTL - архив, который панель так и не забрала (обрыв, перезапуск), живёт столько.
const heldTTL = time.Hour

// MaxRead - предел одного куска backup.read: сообщение агента панели не больше нескольких МБ.
const MaxRead = 1 << 20

var holdID = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

func heldPath(id string) string {
	return filepath.Join(heldDir, "vps-backup-held-"+id+".tar.gz")
}

// sweepHeld удаляет брошенные архивы старше heldTTL.
func sweepHeld() {
	list, _ := filepath.Glob(filepath.Join(heldDir, "vps-backup-held-*.tar.gz"))
	for _, f := range list {
		if st, err := os.Stat(f); err == nil && time.Since(st.ModTime()) > heldTTL {
			_ = os.Remove(f)
		}
	}
}

// Read - кусок удержанного архива с offset, не больше size (и MaxRead); eof - это последний.
func Read(id string, offset int64, size int) ([]byte, bool, error) {
	if !holdID.MatchString(id) {
		return nil, false, errors.New("неверное имя архива")
	}
	if offset < 0 {
		return nil, false, errors.New("неверное смещение")
	}
	if size <= 0 || size > MaxRead {
		size = MaxRead
	}
	fh, err := os.Open(heldPath(id))
	if err != nil {
		return nil, false, errors.New("архива нет: он уже забран или удалён")
	}
	defer fh.Close()
	st, err := fh.Stat()
	if err != nil {
		return nil, false, err
	}
	buf := make([]byte, size)
	n, err := fh.ReadAt(buf, offset)
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, false, err
	}
	return buf[:n], offset+int64(n) >= st.Size(), nil
}

// Drop удаляет удержанный архив; его нет - не ошибка.
func Drop(id string) error {
	if !holdID.MatchString(id) {
		return errors.New("неверное имя архива")
	}
	if err := os.Remove(heldPath(id)); err != nil && !os.IsNotExist(err) {
		return err
	}
	return nil
}
