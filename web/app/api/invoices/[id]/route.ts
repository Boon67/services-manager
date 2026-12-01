/** GET /api/invoices/:id — full invoice for viewing/printing: lines, customer, service address, payments. */

import { queryPg } from "@/lib/db"
import { requireAppUser, assertRole } from "@/lib/auth"
import { handleRouteError } from "@/lib/errors"

export const dynamic = "force-dynamic"

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await requireAppUser()
    assertRole(user, ["DISPATCHER", "OFFICE_MANAGER", "OWNER"])
    const { id } = await params

    const rows = await queryPg(
      `SELECT i.invoice_id, i.invoice_number, i.status, i.subtotal, i.tax_amount, i.total, i.created_at,
              w.work_order_number, j.job_type, j.description AS job_description,
              c.name AS customer_name, c.email AS customer_email, c.primary_phone AS customer_phone,
              l.address AS service_address,
              COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.invoice_id AND p.voided_at IS NULL), 0) AS amount_paid
         FROM invoices i
         JOIN customers c ON c.customer_id = i.customer_id
         JOIN jobs j ON j.job_id = i.job_id
         JOIN service_locations l ON l.location_id = j.location_id
         LEFT JOIN work_orders w ON w.work_order_id = i.work_order_id
        WHERE i.invoice_id = $1 AND i.tenant_id = $2`,
      [id, user.tenantId],
    )
    if (!rows[0]) return Response.json({ error: "Invoice not found" }, { status: 404 })

    const [lines, payments] = await Promise.all([
      queryPg(
        `SELECT description, quantity, unit_price, line_total FROM invoice_line_items
          WHERE invoice_id = $1 AND tenant_id = $2 ORDER BY line_item_id`,
        [id, user.tenantId],
      ),
      queryPg(
        `SELECT amount, payment_method, reference, received_on FROM payments
          WHERE invoice_id = $1 AND tenant_id = $2 AND voided_at IS NULL ORDER BY captured_at`,
        [id, user.tenantId],
      ),
    ])
    return Response.json({ ...rows[0], lines, payments })
  } catch (e) {
    return handleRouteError(e, "GET /api/invoices/[id]", "Failed to load invoice")
  }
}
