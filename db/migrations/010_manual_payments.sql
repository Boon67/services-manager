-- Migration 010: real (manually recorded) payments. No card processor; staff
-- record payments taken in person or on an external terminal. Payments are
-- voided, never deleted.

ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_payment_method_check;
UPDATE payments SET payment_method = 'CARD' WHERE payment_method = 'MOCK';
ALTER TABLE payments ALTER COLUMN payment_method DROP DEFAULT;
ALTER TABLE payments ADD CONSTRAINT payments_payment_method_check
    CHECK (payment_method IN ('CARD', 'CHECK', 'CASH', 'ACH', 'OTHER'));

ALTER TABLE payments ADD COLUMN IF NOT EXISTS reference TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note TEXT;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS received_on DATE;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS recorded_by UUID REFERENCES users(user_id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES users(user_id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS void_reason TEXT;
UPDATE payments SET received_on = captured_at::date WHERE received_on IS NULL;

CREATE INDEX IF NOT EXISTS idx_payments_invoice_live ON payments (invoice_id) WHERE voided_at IS NULL;
