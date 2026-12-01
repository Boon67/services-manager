-- 002: Configurable agreement tiers (Gold / Silver / Bronze or custom).
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS agreement_tiers (
    tier_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    name TEXT NOT NULL,
    visits_per_year INT NOT NULL DEFAULT 2,
    discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
    annual_price NUMERIC(10, 2) NOT NULL,
    includes_diagnostic BOOLEAN NOT NULL DEFAULT false,
    includes_no_overtime BOOLEAN NOT NULL DEFAULT false,
    priority_scheduling BOOLEAN NOT NULL DEFAULT true,
    display_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agreement_tiers_tenant ON agreement_tiers(tenant_id);
