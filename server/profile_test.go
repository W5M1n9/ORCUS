package server

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/Autumn-27/artex/db"
)

// testPNG returns a small valid PNG.
func testPNG(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// profileRequest builds a request to a profile route. token is "" for no
// session.
func profileRequest(method, path, body, contentType, token string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	if contentType != "" {
		r.Header.Set("Content-Type", contentType)
	}
	return r
}

// uploadBody builds a multipart body with one "file" part per data.
func uploadBody(t *testing.T, data ...[]byte) (body, contentType string) {
	t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	for _, b := range data {
		part, err := mw.CreateFormFile("file", "avatar.png")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(b); err != nil {
			t.Fatal(err)
		}
	}
	if err := mw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.String(), mw.FormDataContentType()
}

// nulByte is the NUL character, for a display name that must be refused. It
// is built here so the source stays plain text.
const nulByte = "\x00"

// The profile routes change the profile of the signed-in user only: display
// name and avatar are stored and come back from GET /api/me, a refused value
// changes nothing, and a store failure is 503, never 401. On the in-memory
// store and on PostgreSQL.
func TestProfileRoutes(t *testing.T) {
	for name, mk := range map[string]func(*testing.T) *principalFixture{"memory": memPrincipalFixture, "postgres": pgPrincipalFixture} {
		t.Run(name, func(t *testing.T) { runProfileRoutes(t, mk(t)) })
	}
}

func runProfileRoutes(t *testing.T, f *principalFixture) {
	s := f.s
	h := s.Handler() // the production chain: requireAuth, requirePerm, the routes
	issue := func(u *db.User) string {
		t.Helper()
		tok, err := s.issueSession(httptest.NewRequest("POST", "/api/auth/login", nil), u, s.pwdVersion.Load())
		if err != nil {
			t.Fatal(err)
		}
		return tok
	}
	aliceTok, artexTok := issue(f.alice), issue(f.artex)

	// call sends a request with alice's session and returns the status and
	// the profile in the answer (zero when the answer is an error).
	call := func(method, path, body, contentType string) (int, profileResponse, string) {
		t.Helper()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, profileRequest(method, path, body, contentType, aliceTok))
		var p profileResponse
		_ = json.Unmarshal(w.Body.Bytes(), &p)
		return w.Code, p, strings.TrimSpace(w.Body.String())
	}
	me := func(tok string) meResponse {
		t.Helper()
		w := httptest.NewRecorder()
		h.ServeHTTP(w, profileRequest("GET", "/api/me", "", "", tok))
		if w.Code != 200 {
			t.Fatalf("GET /api/me status %d body=%s", w.Code, w.Body.String())
		}
		return meBody(t, w)
	}
	setName := func(body string) (int, profileResponse, string) {
		return call("PATCH", "/api/me/profile", body, "application/json")
	}

	artexBefore := me(artexTok)
	if got := me(aliceTok); got.DisplayName != "" || got.Avatar != "" {
		t.Fatalf("a new user's profile = %+v, want no display name and no avatar", got)
	}

	// The display name is trimmed and comes back from /api/me.
	if code, p, raw := setName(`{"display_name":"  Alice A  "}`); code != 200 || p.DisplayName != "Alice A" || p.Avatar != "" {
		t.Fatalf("set display name: status %d profile=%+v body=%s", code, p, raw)
	}
	if got := me(aliceTok); got.DisplayName != "Alice A" || got.Username != f.alice.Username {
		t.Errorf("after the change /api/me = %+v, want display name Alice A", got)
	}

	// Only the bearer token picks the user: an id or a name in the body is no
	// field of the request, so it changes nothing, and ARTEX keeps its profile.
	if code, p, raw := setName(`{"id":1,"user_id":1,"username":"ARTEX","display_name":"Alice B"}`); code != 200 || p.DisplayName != "Alice B" {
		t.Fatalf("set display name with a spoofed user: status %d profile=%+v body=%s", code, p, raw)
	}
	if got := me(artexTok); got.DisplayName != artexBefore.DisplayName || got.Avatar != artexBefore.Avatar {
		t.Errorf("ARTEX after alice's change = %+v, want %+v", got, artexBefore)
	}

	// "" shows the username again.
	if code, p, raw := setName(`{"display_name":""}`); code != 200 || p.DisplayName != "" {
		t.Fatalf("clear display name: status %d profile=%+v body=%s", code, p, raw)
	}

	// DisplayNameMaxChars characters are fine; one more, a control character,
	// a missing field and a body that is not the request are refused and
	// change nothing.
	long := strings.Repeat("é", db.DisplayNameMaxChars)
	if code, p, raw := setName(`{"display_name":"` + long + `"}`); code != 200 || p.DisplayName != long {
		t.Fatalf("set a %d-character display name: status %d profile=%+v body=%s", db.DisplayNameMaxChars, code, p, raw)
	}
	for _, body := range []string{
		`{"display_name":"` + long + `é"}`,
		`{"display_name":"tab\tname"}`,
		`{"display_name":"nul` + nulByte + `name"}`,
		`{}`,
		`{"display_name":null}`,
		`{"display_name":123}`,
		`not json`,
	} {
		if code, _, raw := setName(body); code != 400 {
			t.Errorf("PATCH %q: status %d body=%s, want 400", body, code, raw)
		}
	}
	if got := me(aliceTok); got.DisplayName != long {
		t.Errorf("a refused request changed the display name: %+v", got)
	}
	if code, _, raw := setName(`{"display_name":"Alice"}`); code != 200 {
		t.Fatalf("set display name: status %d body=%s", code, raw)
	}

	// The avatar is stored as a data URL of the uploaded bytes, with the type
	// read from them.
	img := testPNG(t)
	wantAvatar := "data:image/png;base64," + base64.StdEncoding.EncodeToString(img)
	body, contentType := uploadBody(t, img)
	if code, p, raw := call("POST", "/api/me/avatar", body, contentType); code != 200 || p.Avatar != wantAvatar || p.DisplayName != "Alice" {
		t.Fatalf("upload avatar: status %d profile=%+v body=%s", code, p, raw)
	}
	if got := me(aliceTok); got.Avatar != wantAvatar || got.DisplayName != "Alice" {
		t.Errorf("after the upload /api/me = %+v", got)
	}

	// Not an image, an SVG (it can carry scripts), no file and two files are
	// refused, and the avatar stays.
	text, textType := uploadBody(t, []byte("plain text"))
	svg, svgType := uploadBody(t, []byte(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>`))
	two, twoType := uploadBody(t, img, img)
	for _, tc := range []struct{ name, body, contentType string }{
		{"text", text, textType},
		{"svg", svg, svgType},
		{"no file", "", "multipart/form-data; boundary=x"},
		{"two files", two, twoType},
		{"no multipart header", string(img), "image/png"},
	} {
		if code, _, raw := call("POST", "/api/me/avatar", tc.body, tc.contentType); code != 400 {
			t.Errorf("upload avatar (%s): status %d body=%s, want 400", tc.name, code, raw)
		}
	}
	if got := me(aliceTok); got.Avatar != wantAvatar {
		t.Error("a refused upload changed the avatar")
	}

	// 512 KiB is the most that is stored; one byte more is too much, and a
	// body over the request cap is cut while it is read.
	atLimit := append(append([]byte{}, img...), bytes.Repeat([]byte{0}, maxAvatarUpload-len(img))...)
	if len(atLimit) != maxAvatarUpload {
		t.Fatal("test image is longer than the limit")
	}
	body, contentType = uploadBody(t, atLimit)
	if code, _, raw := call("POST", "/api/me/avatar", body, contentType); code != 200 {
		t.Errorf("upload avatar of exactly 512 KiB: status %d body=%s, want 200", code, raw)
	}
	body, contentType = uploadBody(t, append(atLimit, 0))
	if code, _, raw := call("POST", "/api/me/avatar", body, contentType); code != http.StatusRequestEntityTooLarge {
		t.Errorf("upload avatar one byte over 512 KiB: status %d body=%s, want 413", code, raw)
	}
	body, contentType = uploadBody(t, append(append([]byte{}, img...), bytes.Repeat([]byte{0}, 2<<20)...))
	if code, _, raw := call("POST", "/api/me/avatar", body, contentType); code != http.StatusRequestEntityTooLarge {
		t.Errorf("upload avatar far over the limit: status %d body=%s, want 413", code, raw)
	}

	// Removal answers with the profile and clears the avatar.
	if code, p, raw := call("DELETE", "/api/me/avatar", "", ""); code != 200 || p.Avatar != "" || p.DisplayName != "Alice" {
		t.Fatalf("delete avatar: status %d profile=%+v body=%s", code, p, raw)
	}
	if got := me(aliceTok); got.Avatar != "" {
		t.Errorf("after the removal /api/me = %+v, want no avatar", got)
	}

	// No session: every route answers 401 and nothing changes.
	for _, tc := range []struct{ method, path, body, contentType string }{
		{"GET", "/api/me", "", ""},
		{"PATCH", "/api/me/profile", `{"display_name":"Nope"}`, "application/json"},
		{"POST", "/api/me/avatar", text, textType},
		{"DELETE", "/api/me/avatar", "", ""},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, profileRequest(tc.method, tc.path, tc.body, tc.contentType, ""))
		if w.Code != 401 {
			t.Errorf("no session: %s %s status %d, want 401", tc.method, tc.path, w.Code)
		}
	}
	if got := me(aliceTok); got.DisplayName != "Alice" || got.Avatar != "" {
		t.Errorf("a request without a session changed the profile: %+v", got)
	}

	// The store fails: 503, never 401, so the console stays signed in. The
	// request just above left the session trusted in the cache, so the read
	// that fails is the profile route's own.
	restore := f.breakStore(t)
	for _, tc := range []struct{ method, path, body, contentType string }{
		{"GET", "/api/me", "", ""},
		{"PATCH", "/api/me/profile", `{"display_name":"Alice C"}`, "application/json"},
		{"POST", "/api/me/avatar", "", ""},
		{"DELETE", "/api/me/avatar", "", ""},
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, profileRequest(tc.method, tc.path, tc.body, tc.contentType, aliceTok))
		if w.Code != 503 {
			t.Errorf("store error: %s %s status %d body=%s, want 503", tc.method, tc.path, w.Code, w.Body.String())
		}
	}
	restore()
	if got := me(aliceTok); got.DisplayName != "Alice" || got.Avatar != "" {
		t.Errorf("a failed write changed the profile: %+v", got)
	}

	// A user disabled since the session check gets 401 from the route itself,
	// and nothing is written.
	me(aliceTok) // trusted in the cache again
	f.disable(t, f.alice)
	if code, _, raw := setName(`{"display_name":"Nope"}`); code != 401 {
		t.Errorf("disabled user: status %d body=%s, want 401", code, raw)
	}
	u, err := s.sessionStore().GetUserByID(f.alice.ID)
	if err != nil || u == nil || u.DisplayName != "Alice" {
		t.Errorf("profile of the disabled user = %+v, %v; want display name Alice", u, err)
	}
}
