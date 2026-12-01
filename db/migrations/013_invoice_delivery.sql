-- Migration 013: invoice delivery.
-- New invoices start as DRAFT (auto-created when a job with an approved work
-- order is completed) and move to SENT when the office emails them or marks
-- them delivered by hand. Every attempt is logged in invoice_deliveries.

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sent_via TEXT;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS auto_created BOOLEAN NOT NULL DEFAULT false;

-- Invoices issued before this migration were "sent" when created.
UPDATE invoices SET sent_at = created_at, sent_via = 'MANUAL'
 WHERE sent_at IS NULL AND status <> 'DRAFT';

-- One invoice per job: the job row lock already serialises this, the index
-- makes it impossible.
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_one_per_job ON invoices (job_id) WHERE status <> 'VOID';

CREATE TABLE IF NOT EXISTS invoice_deliveries (
    delivery_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    invoice_id UUID NOT NULL REFERENCES invoices(invoice_id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('EMAIL', 'MANUAL')),
    recipient TEXT,
    status TEXT NOT NULL CHECK (status IN ('SENT', 'FAILED')),
    error TEXT,
    sent_by UUID REFERENCES users(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invoice_deliveries_invoice ON invoice_deliveries (invoice_id, created_at DESC);

-- Outgoing mail server. Single row; the password is write-only from the UI.
CREATE TABLE IF NOT EXISTS email_settings (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
    enabled BOOLEAN NOT NULL DEFAULT false,
    host TEXT,
    port INT NOT NULL DEFAULT 587 CHECK (port BETWEEN 1 AND 65535),
    security TEXT NOT NULL DEFAULT 'STARTTLS' CHECK (security IN ('STARTTLS', 'TLS', 'NONE')),
    username TEXT,
    password TEXT,
    from_address TEXT,
    from_name TEXT,
    reply_to TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO email_settings (id) VALUES (true) ON CONFLICT DO NOTHING;
