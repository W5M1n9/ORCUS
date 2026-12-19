package server

import (
	"encoding/base64"
	"errors"
	"io"
	"log"
	"net/http"

	"github.com/Autumn-27/artex/db"
)

// The profile of the signed-in user: display name and avatar. The routes are
// PATCH /api/me/profile, POST /api/me/avatar and DELETE /api/me/avatar; GET
// /api/me (principal.go) returns the same profile.

const (
	// maxAvatarUpload caps the image bytes of one avatar upload. The console
	// shrinks the picture to 256×256 before uploading, so this only bounds
	// what a client that skips that step can store (users_avatar_len).
	maxAvatarUpload = 512 << 10 // 512 KiB
	// avatarMultipartOverhead is room for the multipart envelope around the
	// image.
	avatarMultipartOverhead = 64 << 10
	// avatarMultipartMemory keeps the upload in memory: no temporary file.
	avatarMultipartMemory = 1 << 20
	avatarTooLarge        = "avatar exceeds the 512 KiB limit"
)

// avatarTypes are the image types an avatar may have, as
// http.DetectContentType names them. SVG is not among them: it can carry
// scripts, and an avatar is rendered inline from a data URL.
var avatarTypes = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/gif":  true,
	"image/webp": true,
}

// profileResponse is the profile of the signed-in user, as the profile and
// avatar routes answer. GET /api/me returns these fields with the session.
type profileResponse struct {
	DisplayName string `json:"display_name"`
	Avatar      string `json:"avatar"`
}

func profileOf(u *db.User) profileResponse {
	return profileResponse{DisplayName: u.DisplayName, Avatar: u.Avatar}
}

// profileUser returns the row of the signed-in user for a profile route, or
// answers the request and returns nil. The session check that let the request
// in may be up to sessionRecheck old (sessionCache), so the row is read again:
// a user removed or disabled since gets 401, and nothing is written.
func (s *Server) profileUser(w http.ResponseWriter, r *http.Request) *db.User {
	p, ok := requestPrincipal(r)
	if !ok {
		writeErr(w, 401, "Unauthorized")
		return nil
	}
	store := s.sessionStore()
	if store == nil {
		writeErr(w, 503, errDataSourceUnavailable)
		return nil
	}
	u, err := store.GetUserByID(p.UserID)
	if err != nil {
		logSessionStoreError("profile lookup", err)
		writeErr(w, 503, errDataSourceUnavailable)
		return nil
	}
	if u == nil || u.DisabledAt != nil {
		writeErr(w, 401, "Unauthorized")
		return nil
	}
	return u
}

// writeProfileSaveError answers a failed profile write: 400 for a value the
// store refused (db.ErrUserInvalid), 500 otherwise.
func writeProfileSaveError(w http.ResponseWriter, err error) {
	if errors.Is(err, db.ErrUserInvalid) {
		writeErr(w, 400, err.Error())
		return
	}
	log.Printf("[profile] saving the profile failed: %v", err)
	writeErr(w, 500, "Save failed")
}

// PATCH /api/me/profile — sets the display name of the signed-in user, the
// nickname the console shows instead of the username. Body
// {"display_name": "..."}; "" shows the username again. At most
// db.DisplayNameMaxChars characters, without control characters. Only the
// bearer token picks the user: an id in the body changes nothing. Answers
// with the profile.
func (s *Server) updateProfile(w http.ResponseWriter, r *http.Request) {
	u := s.profileUser(w, r)
	if u == nil {
		return
	}
	var req struct {
		DisplayName *string `json:"display_name"`
	}
	if err := decode(w, r, &req); err != nil {
		writeErr(w, 400, "Invalid request format")
		return
	}
	if req.DisplayName == nil {
		writeErr(w, 400, "display_name is required")
		return
	}
	name, err := db.ValidDisplayName(*req.DisplayName)
	if err != nil {
		writeErr(w, 400, err.Error())
		return
	}
	// profileUser read the row through the store, so it is not nil here.
	ok, err := s.sessionStore().SetUserDisplayName(u.ID, name)
	if err != nil {
		writeProfileSaveError(w, err)
		return
	}
	if !ok { // removed since the read above
		writeErr(w, 401, "Unauthorized")
		return
	}
	u.DisplayName = name
	writeJSON(w, 200, profileOf(u))
}

// POST /api/me/avatar — replaces the avatar of the signed-in user with the
// image in multipart field "file": PNG, JPEG, GIF or WebP, at most 512 KiB.
// The type comes from the bytes, not from the request. The image is stored as
// a data URL, so the console renders it without an authenticated request for
// the file. Answers with the profile.
func (s *Server) uploadAvatar(w http.ResponseWriter, r *http.Request) {
	u := s.profileUser(w, r)
	if u == nil {
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxAvatarUpload+avatarMultipartOverhead)
	if err := r.ParseMultipartForm(avatarMultipartMemory); err != nil {
		var sizeErr *http.MaxBytesError
		if errors.As(err, &sizeErr) {
			writeErr(w, http.StatusRequestEntityTooLarge, avatarTooLarge)
			return
		}
		writeErr(w, 400, "failed to parse the upload: "+err.Error())
		return
	}
	defer r.MultipartForm.RemoveAll()
	files := r.MultipartForm.File["file"]
	if len(files) != 1 {
		writeErr(w, 400, "exactly one file is required (form field file)")
		return
	}
	src, err := files[0].Open()
	if err != nil {
		writeErr(w, 400, "failed to read the upload: "+err.Error())
		return
	}
	defer src.Close()
	// One byte more than the limit tells an oversized image from one at it.
	data, err := io.ReadAll(io.LimitReader(src, maxAvatarUpload+1))
	if err != nil {
		writeErr(w, 400, "failed to read the upload: "+err.Error())
		return
	}
	if len(data) > maxAvatarUpload {
		writeErr(w, http.StatusRequestEntityTooLarge, avatarTooLarge)
		return
	}
	kind := http.DetectContentType(data)
	if !avatarTypes[kind] {
		writeErr(w, 400, "avatar must be a PNG, JPEG, GIF or WebP image")
		return
	}
	avatar := "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data)
	ok, err := s.sessionStore().SetUserAvatar(u.ID, avatar)
	if err != nil {
		writeProfileSaveError(w, err)
		return
	}
	if !ok { // removed since the read above
		writeErr(w, 401, "Unauthorized")
		return
	}
	u.Avatar = avatar
	writeJSON(w, 200, profileOf(u))
}

// DELETE /api/me/avatar — removes the avatar of the signed-in user. Answers
// with the profile.
func (s *Server) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	u := s.profileUser(w, r)
	if u == nil {
		return
	}
	ok, err := s.sessionStore().SetUserAvatar(u.ID, "")
	if err != nil {
		writeProfileSaveError(w, err)
		return
	}
	if !ok { // removed since the read above
		writeErr(w, 401, "Unauthorized")
		return
	}
	u.Avatar = ""
	writeJSON(w, 200, profileOf(u))
}
