-- 004: Agreement visits — scheduled recurring service visits.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS agreement_visits (
    visit_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    agreement_id UUID NOT NULL REFERENCES service_agreements(agreement_id) ON DELETE CASCADE,
    job_id UUID REFERENCES jobs(job_id) ON DELETE SET NULL,
    scheduled_month DATE NOT NULL,
    visit_type TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (visit_type IN ('SPRING_AC', 'FALL_HEAT', 'ANNUAL')),
    status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING', 'SCHEDULED', 'COMPLETED', 'SKIPPED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (agreement_id, scheduled_month)
);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_tenant ON agreement_visits(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_agreement ON agreement_visits(agreement_id);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_month ON agreement_visits(tenant_id, scheduled_month);
