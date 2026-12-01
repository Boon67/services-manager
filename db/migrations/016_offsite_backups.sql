-- Migration 016: offsite backups. A copy of the latest backup (database dump +
-- photos) goes to an S3-compatible bucket (Backblaze B2, AWS S3, Wasabi,
-- Cloudflare R2, ...) or a folder on a USB drive, encrypted with a passphrase
-- the owner keeps. Configured on the Backups page; run by the same 15-minute
-- backup timer. Secrets are stored encrypted (lib/secrets.ts).

CREATE TABLE IF NOT EXISTS offsite_settings (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),     -- single row
    enabled BOOLEAN NOT NULL DEFAULT false,
    destination TEXT NOT NULL DEFAULT 'S3' CHECK (destination IN ('S3', 'FOLDER')),
    s3_endpoint TEXT,                                   -- e.g. https://s3.us-west-004.backblazeb2.com
    s3_region TEXT,
    s3_bucket TEXT,
    s3_prefix TEXT NOT NULL DEFAULT 'services-manager',
    s3_access_key_id TEXT,
    s3_secret_access_key TEXT,                          -- encrypted
    folder_path TEXT,                                   -- under /media or /mnt
    passphrase TEXT,                                    -- encrypted; the owner must also keep a copy
    frequency TEXT NOT NULL DEFAULT 'EVERY_BACKUP' CHECK (frequency IN ('EVERY_BACKUP', 'DAILY', 'WEEKLY')),
    keep_count INT NOT NULL DEFAULT 30 CHECK (keep_count BETWEEN 1 AND 365),
    running_since TIMESTAMPTZ,
    last_run_at TIMESTAMPTZ,
    last_status TEXT CHECK (last_status IN ('OK', 'FAILED')),
    last_error TEXT,
    last_success_at TIMESTAMPTZ,
    last_backup_filename TEXT,
    last_bytes_uploaded BIGINT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO offsite_settings (id) VALUES (true) ON CONFLICT DO NOTHING;

ALTER TABLE backups ADD COLUMN IF NOT EXISTS offsite_at TIMESTAMPTZ;
