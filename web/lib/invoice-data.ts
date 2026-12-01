/** Full invoice for viewing, printing, PDF and email: lines, customer, service address, payments, deliveries. */

import { queryPg } from "@/lib/db"

export interface InvoiceDetail {
  invoice_id: string
  invoice_number: string
  status: string
  subtotal: string
  tax_amount: string
  total: string
  created_at: string
  sent_at: string | null
  sent_via: string | null
  voided_at: string | null
  void_reason: string | null
  voided_by_name: string | null
  work_order_number: string | null
  job_type: string
  job_description: string | null
  customer_name: string
  customer_email: string | null
  customer_phone: string | null
  service_address: string
  amount_paid: string
  lines: { description: string; quantity: string; unit_price: string; line_total: string; taxable: boolean }[]
  payments: { amount: string; payment_method: string; reference: string | null; received_on: string }[]
  deliveries: { channel: string; recipient: string | null; status: string; error: string | null; created_at: string; sent_by_name: string | null }[]
}

export async function getInvoiceDetail(tenantId: string, invoiceId: string): Promise<InvoiceDetail | null> {
  const rows = await queryPg(
    `SELECT i.invoice_id, i.invoice_number, i.status, i.subtotal, i.tax_amount, i.total, i.created_at,
            i.sent_at, i.sent_via, i.voided_at, i.void_reason, vu.full_name AS voided_by_name,
            w.work_order_number, j.job_type, j.description AS job_description,
            c.name AS customer_name, c.email AS customer_email, c.primary_phone AS customer_phone,
            l.address AS service_address,
            COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.invoice_id AND p.voided_at IS NULL), 0) AS amount_paid
       FROM invoices i
       JOIN customers c ON c.customer_id = i.customer_id
       JOIN jobs j ON j.job_id = i.job_id
       JOIN service_locations l ON l.location_id = j.location_id
       LEFT JOIN work_orders w ON w.work_order_id = i.work_order_id
       LEFT JOIN users vu ON vu.user_id = i.voided_by
      WHERE i.invoice_id = $1 AND i.tenant_id = $2`,
    [invoiceId, tenantId],
  )
  if (!rows[0]) return null

  const [lines, payments, deliveries] = await Promise.all([
    queryPg(
      `SELECT description, quantity, unit_price, line_total, taxable FROM invoice_line_items
        WHERE invoice_id = $1 AND tenant_id = $2 ORDER BY line_item_id`,
      [invoiceId, tenantId],
    ),
    queryPg(
      `SELECT amount, payment_method, reference, received_on FROM payments
        WHERE invoice_id = $1 AND tenant_id = $2 AND voided_at IS NULL ORDER BY captured_at`,
      [invoiceId, tenantId],
    ),
    queryPg(
      `SELECT d.channel, d.recipient, d.status, d.error, d.created_at, u.full_name AS sent_by_name
         FROM invoice_deliveries d LEFT JOIN users u ON u.user_id = d.sent_by
        WHERE d.invoice_id = $1 AND d.tenant_id = $2 ORDER BY d.created_at DESC`,
      [invoiceId, tenantId],
    ),
  ])
  return { ...(rows[0] as object), lines, payments, deliveries } as InvoiceDetail
}
