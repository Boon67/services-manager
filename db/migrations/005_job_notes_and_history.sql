-- 005: Job notes (text; photo support added in a later phase) and status history.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS job_notes (
    note_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(user_id),
    note_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_job_notes_job ON job_notes(job_id, created_at);
CREATE INDEX IF NOT EXISTS idx_job_notes_tenant ON job_notes(tenant_id);

CREATE TABLE IF NOT EXISTS job_status_history (
    history_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    old_status TEXT,
    new_status TEXT NOT NULL,
    changed_by UUID REFERENCES users(user_id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_job_history_job ON job_status_history(job_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_job_history_tenant ON job_status_history(tenant_id);
