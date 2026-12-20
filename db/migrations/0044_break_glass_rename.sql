-- The product was renamed from ARTEX to ORCUS, and so is the break-glass
-- account that 0029_users.sql seeds under the old name. Login looks the
-- account up by name, so a row left as 'ARTEX' could no longer sign in.
--
-- The row is found by the seeded name, not by is_break_glass alone: an
-- operator who already renamed their account keeps that name. The unique
-- index is on lower(username), so 'artex' in any spelling is matched and
-- 'ORCUS' in any spelling collides; the DO block leaves the row alone then.
-- The display name follows only while it is still the seeded one, so a
-- nickname set from the profile page survives.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM users WHERE lower(username) = 'orcus') THEN
        UPDATE users
        SET username    = 'ORCUS',
            display_name = CASE WHEN display_name = 'ARTEX' THEN 'ORCUS' ELSE display_name END,
            updated_at   = now()
        WHERE lower(username) = 'artex';
    END IF;
END $$;
