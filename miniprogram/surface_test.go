package miniprogram

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseWXAPKGSurface(t *testing.T) {
	entries := map[string][]byte{
		"/app-config.json":     []byte(`{"pages":["pages/home/index"],"subPackages":[{"root":"pkg","pages":["detail/index"]}]}`),
		"/pages/home/index.js": []byte(`wx.request({url:"https://api.example.test/v1?access_token=private"}); wx.login(); const api_key="never-print-this-value";`),
	}
	file := filepath.Join(t.TempDir(), "app.wxapkg")
	if err := os.WriteFile(file, buildWXAPKG(entries), 0o600); err != nil {
		t.Fatal(err)
	}
	surface, err := Parse(file)
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if surface.Schema != SchemaVersion || len(surface.Pages) != 2 || surface.Pages[0] != "pages/home/index" || surface.Pages[1] != "pkg/detail/index" {
		t.Fatalf("pages = %#v", surface.Pages)
	}
	if len(surface.APIs) != 2 || surface.APIs[0] != "login" || surface.APIs[1] != "request" {
		t.Fatalf("apis = %#v", surface.APIs)
	}
	if len(surface.Endpoints) != 1 || surface.Endpoints[0].Host != "api.example.test" || surface.Endpoints[0].URLs[0] != "https://api.example.test/v1" {
		t.Fatalf("endpoints = %#v", surface.Endpoints)
	}
	if len(surface.Secrets) != 1 || surface.Secrets[0].Preview != "[redacted]" || strings.Contains(surface.Secrets[0].Preview, "never-print") {
		t.Fatalf("secrets = %#v", surface.Secrets)
	}
}

func TestParseWXAPKGRejectsUnsafeAndOutOfBoundsEntries(t *testing.T) {
	for name, raw := range map[string][]byte{
		"bad header":    {0, 0, 0, 0},
		"unsafe path":   buildWXAPKG(map[string][]byte{"/../escape.js": []byte("wx.login()")}),
		"out of bounds": buildWXAPKGWithEntry("app.json", 0xfffffff0, 32, []byte(`{}`)),
	} {
		t.Run(name, func(t *testing.T) {
			file := filepath.Join(t.TempDir(), "app.wxapkg")
			if err := os.WriteFile(file, raw, 0o600); err != nil {
				t.Fatal(err)
			}
			if _, err := Parse(file); err == nil {
				t.Fatal("Parse unexpectedly accepted malformed package")
			}
		})
	}
}

func TestNormalizeAppID(t *testing.T) {
	appID := "wx" + strings.Repeat("0", 16)
	for _, value := range []string{appID, "touristappid"} {
		if got, err := NormalizeAppID(value); err != nil || got != value {
			t.Errorf("NormalizeAppID(%q) = %q, %v", value, got, err)
		}
	}
	for _, value := range []string{"wx" + strings.Repeat("0", 15) + "g", "com.example.app"} {
		if _, err := NormalizeAppID(value); err == nil {
			t.Errorf("NormalizeAppID(%q) unexpectedly succeeded", value)
		}
	}
}

func buildWXAPKG(files map[string][]byte) []byte {
	var index bytes.Buffer
	writeU32(&index, uint32(len(files)))
	for name, body := range files {
		writeU32(&index, uint32(len(name)))
		index.WriteString(name)
		writeU32(&index, uint32(0))
		writeU32(&index, uint32(len(body)))
	}
	bodyStart := uint32(14 + index.Len())
	body := make([]byte, 0)
	for name, data := range files {
		entryPos := findIndexEntry(index.Bytes(), name)
		binary.BigEndian.PutUint32(index.Bytes()[entryPos:], uint32(len(body)))
		body = append(body, data...)
	}
	_ = bodyStart
	var raw bytes.Buffer
	raw.Write([]byte{0xbe, 0xed})
	writeU32(&raw, 0)
	writeU32(&raw, uint32(index.Len()))
	writeU32(&raw, uint32(len(body)))
	writeU32(&raw, uint32(len(files)))
	raw.Write(index.Bytes()[4:])
	raw.Write(body)
	return raw.Bytes()
}

func buildWXAPKGWithEntry(name string, offset, size uint32, body []byte) []byte {
	var index bytes.Buffer
	writeU32(&index, uint32(4+len(name)+8))
	writeU32(&index, 1)
	writeU32(&index, uint32(len(name)))
	index.WriteString(name)
	writeU32(&index, offset)
	writeU32(&index, size)
	var raw bytes.Buffer
	raw.Write([]byte{0xbe, 0xed})
	writeU32(&raw, 0)
	writeU32(&raw, uint32(index.Len()))
	writeU32(&raw, uint32(len(body)))
	writeU32(&raw, 1)
	raw.Write(index.Bytes()[4:])
	raw.Write(body)
	return raw.Bytes()
}

func findIndexEntry(index []byte, name string) int {
	pos := 4
	for pos < len(index) {
		length := int(binary.BigEndian.Uint32(index[pos:]))
		pos += 4
		if string(index[pos:pos+length]) == name {
			return pos + length
		}
		pos += length + 8
	}
	panic("fixture entry not found")
}

func writeU32(dst *bytes.Buffer, v uint32) {
	var raw [4]byte
	binary.BigEndian.PutUint32(raw[:], v)
	dst.Write(raw[:])
}
