-- 006: Add pricing snapshot columns to line-item tables for member-discount tracking.
-- Idempotent: safe to re-run.

ALTER TABLE work_order_line_items ADD COLUMN IF NOT EXISTS list_price NUMERIC(10, 2);
ALTER TABLE work_order_line_items ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(5, 2) DEFAULT 0;
ALTER TABLE work_order_line_items ADD COLUMN IF NOT EXISTS agreement_id UUID REFERENCES service_agreements(agreement_id);

ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS list_price NUMERIC(10, 2);
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS discount_pct NUMERIC(5, 2) DEFAULT 0;
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS agreement_id UUID REFERENCES service_agreements(agreement_id);
