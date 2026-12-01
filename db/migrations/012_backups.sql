-- Migration 012: app-managed backups. The app (not root) runs pg_dump into an
-- app-owned folder so the owner can download backups and change the schedule
-- from the web console. A systemd timer calls `npm run backup -- --scheduled`
-- every 15 minutes; it only runs a backup when this schedule says one is due.

CREATE TABLE IF NOT EXISTS backup_schedule (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),     -- single row
    enabled BOOLEAN NOT NULL DEFAULT true,
    frequency TEXT NOT NULL DEFAULT 'DAILY'
        CHECK (frequency IN ('EVERY_6_HOURS', 'EVERY_12_HOURS', 'DAILY', 'WEEKLY')),
    time_of_day TIME NOT NULL DEFAULT '02:30',          -- in the company time zone
    day_of_week INT NOT NULL DEFAULT 0 CHECK (day_of_week BETWEEN 0 AND 6), -- 0 = Sunday (WEEKLY only)
    keep_count INT NOT NULL DEFAULT 14 CHECK (keep_count BETWEEN 1 AND 365),
    last_run_at TIMESTAMPTZ,
    last_status TEXT CHECK (last_status IN ('OK', 'FAILED')),
    last_error TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO backup_schedule (id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS backups (
    backup_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    filename TEXT NOT NULL UNIQUE,                      -- basename only, inside SM_BACKUP_DIR
    size_bytes BIGINT,
    kind TEXT NOT NULL CHECK (kind IN ('SCHEDULED', 'MANUAL', 'PRE_UPDATE', 'PRE_RESTORE', 'IMPORTED')),
    status TEXT NOT NULL DEFAULT 'OK' CHECK (status IN ('OK', 'FAILED')),
    error TEXT,
    created_by UUID REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_backups_created ON backups (created_at DESC);
