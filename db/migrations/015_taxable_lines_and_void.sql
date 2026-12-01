-- Migration 015: per-line taxability and voiding invoices.
--
-- Taxability: price_book_items.taxable existed but pricing taxed the whole
-- subtotal. Each line now records whether it was taxed when it was priced
-- (a snapshot, like list_price), so changing an item later doesn't rewrite
-- history. Existing lines were all taxed, so they default to true.
--
-- Void: an invoice issued in error can be voided (with a reason) as long as it
-- has no live payments. The job goes back to COMPLETED so it can be
-- re-invoiced; the partial unique index from 013 already ignores VOID invoices.

ALTER TABLE work_order_line_items ADD COLUMN IF NOT EXISTS taxable BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE invoice_line_items ADD COLUMN IF NOT EXISTS taxable BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS voided_by UUID REFERENCES users(user_id);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS void_reason TEXT;

-- Job status history: the table existed (005) but only the demo seed wrote it.
-- A trigger records every status change from any code path. Routes may set
-- `sm.user_id` for the transaction (set_config(..., true)) to record who.
CREATE OR REPLACE FUNCTION record_job_status_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO job_status_history (tenant_id, job_id, old_status, new_status, changed_by)
    VALUES (NEW.tenant_id, NEW.job_id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status,
            NULLIF(current_setting('sm.user_id', true), '')::uuid);
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_job_status_history ON jobs;
CREATE TRIGGER trg_job_status_history AFTER INSERT OR UPDATE OF status ON jobs
  FOR EACH ROW EXECUTE FUNCTION record_job_status_change();

-- Backfill: completed/invoiced jobs with no COMPLETED entry get one at their
-- last update time (the best available estimate) so reports can count them.
INSERT INTO job_status_history (tenant_id, job_id, old_status, new_status, changed_at)
SELECT j.tenant_id, j.job_id, NULL, 'COMPLETED', j.updated_at
  FROM jobs j
 WHERE j.status IN ('COMPLETED', 'INVOICED')
   AND NOT EXISTS (SELECT 1 FROM job_status_history h WHERE h.job_id = j.job_id AND h.new_status = 'COMPLETED');
