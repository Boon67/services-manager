-- Migration 017: health alerts. The 15-minute backup timer checks the
-- system (backups, offsite copy, email, disk) and emails the owner when
-- something needs attention, at most once a day per problem. An optional
-- heartbeat URL (e.g. healthchecks.io) is pinged on every check, so you also
-- hear about it if the Pi itself goes dark.

CREATE TABLE IF NOT EXISTS alert_settings (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),     -- single row
    enabled BOOLEAN NOT NULL DEFAULT true,
    alert_email TEXT,                                   -- defaults to the owner's / company email when empty
    heartbeat_url TEXT,
    last_check_at TIMESTAMPTZ,
    last_heartbeat_at TIMESTAMPTZ,
    last_heartbeat_error TEXT,
    sent JSONB NOT NULL DEFAULT '{}'::jsonb,            -- problem key -> last alert time (ISO)
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO alert_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
