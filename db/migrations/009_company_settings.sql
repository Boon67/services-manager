-- Migration 009: single-tenant company settings.
-- The app runs one company per install. tenant_id columns stay as a scoping
-- safety net; exactly one tenants row may be marked primary.

ALTER TABLE tenants ALTER COLUMN subdomain DROP NOT NULL;
ALTER TABLE tenants ALTER COLUMN plan_tier DROP NOT NULL;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS address_line1 TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS address_line2 TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS state TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS postal_code TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS tax_rate_pct NUMERIC(6, 3) NOT NULL DEFAULT 0
    CHECK (tax_rate_pct >= 0 AND tax_rate_pct <= 30);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS payment_terms_days INT NOT NULL DEFAULT 30
    CHECK (payment_terms_days >= 0 AND payment_terms_days <= 365);
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS invoice_footer TEXT;
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'America/Chicago';
ALTER TABLE tenants ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Existing installs: the oldest tenant becomes the company. The demo kept its
-- 8% rate; new installs start at 0% until the owner sets one.
UPDATE tenants SET is_primary = true, tax_rate_pct = 8
 WHERE tenant_id = (SELECT tenant_id FROM tenants ORDER BY created_at LIMIT 1)
   AND NOT EXISTS (SELECT 1 FROM tenants WHERE is_primary);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_single_primary ON tenants (is_primary) WHERE is_primary;
