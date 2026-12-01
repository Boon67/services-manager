-- 003: Service agreements — maintenance programs sold to customers.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS service_agreements (
    agreement_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    tier_id UUID NOT NULL REFERENCES agreement_tiers(tier_id),
    agreement_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN
        ('ACTIVE', 'EXPIRED', 'CANCELLED', 'PENDING_RENEWAL')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    auto_renew BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES users(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, agreement_number),
    CHECK (end_date > start_date)
);
CREATE INDEX IF NOT EXISTS idx_agreements_tenant ON service_agreements(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agreements_customer ON service_agreements(tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_agreements_status ON service_agreements(tenant_id, status);
