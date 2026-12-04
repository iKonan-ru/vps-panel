package baseline

import (
	"slices"
	"testing"
)

func TestDisableLooseSSH(t *testing.T) {
	in := "PermitRootLogin yes\n# PasswordAuthentication yes (отключено VPS Panel)\n  passwordauthentication YES\nPermitRootLogin prohibit-password\n"
	out, off := disableLooseSSH(in)
	want := "# PermitRootLogin yes (отключено VPS Panel)\n# PasswordAuthentication yes (отключено VPS Panel)\n# passwordauthentication YES (отключено VPS Panel)\nPermitRootLogin prohibit-password\n"
	if out != want {
		t.Fatalf("получено:\n%s\nожидалось:\n%s", out, want)
	}
	if !slices.Equal(off, []string{"PermitRootLogin", "PasswordAuthentication"}) {
		t.Fatalf("off = %v", off)
	}
	again, off2 := disableLooseSSH(out)
	if again != out || len(off2) != 0 {
		t.Fatalf("повторный вызов изменил файл: %q, %v", again, off2)
	}
}
