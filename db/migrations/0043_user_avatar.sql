-- Profile avatar and display name limits.
--
-- The avatar is stored as a data URL ("data:image/png;base64,…") so the
-- console can put it straight into an <img> src: the API takes the session
-- from the Authorization header only, so a plain image URL served from disk
-- could not be fetched by an <img> tag. Uploads are capped at 512 KiB of raw
-- image data, which base64 expands to at most 699052 characters plus the
-- short "data:…;base64," prefix; the CHECK keeps a stray writer from bloating
-- every GET /api/me answer.
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar TEXT NOT NULL DEFAULT ''
    CONSTRAINT users_avatar_len CHECK (char_length(avatar) <= 700000);

-- The display name is the optional nickname shown instead of the username.
-- No API wrote it before this migration, so every existing row is '' or the
-- seeded 'ARTEX' and passes. db.DisplayNameMaxChars applies the same bound in
-- Go first, so a caller gets ErrUserInvalid instead of this constraint.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_display_name_len;
ALTER TABLE users ADD CONSTRAINT users_display_name_len
    CHECK (char_length(display_name) <= 64 AND display_name !~ '[[:cntrl:]]');
