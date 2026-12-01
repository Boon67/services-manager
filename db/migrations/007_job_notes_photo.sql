-- 007: Add photo support to job notes.
-- Idempotent: safe to re-run.

ALTER TABLE job_notes ADD COLUMN IF NOT EXISTS photo_url TEXT;
