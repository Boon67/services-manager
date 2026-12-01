/**
 * Integration tests against a real PostgreSQL database (schema + migrations
 * applied). Skipped unless TEST_DATABASE_URL is set:
 *
 *   TEST_DATABASE_URL=postgres://... npx vitest run __tests__/integration
 *
 * Each run creates its own throwaway tenant (not the primary one) and deletes
 * everything belonging to it afterwards, so it is safe against a dev database.
 * CI runs it against an empty Postgres service container.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest"

const url = process.env.TEST_DATABASE_URL
if (url) process.env.DATABASE_URL = url // the pool is created lazily, on first query

import { closePool, queryPg, withTransaction } from "@/lib/db"
import { buildInvoiceForJob } from "@/lib/invoice-build"
import { voidInvoice } from "@/lib/invoice-void"
import { computeKpis } from "@/lib/reports"
import { invoiceStatusFor } from "@/lib/payments"

const run = url ? describe : describe.skip
const TZ = "America/Chicago"

let tenantId = ""
let actor = { userId: "", tenantId: "", fullName: "ZZ Integration" }
let customerId = ""
let locationId = ""
let taxable = ""
let nonTaxable = ""

async function completedJob(label: string): Promise<string> {
  const rows = await queryPg<{ job_id: string }>(
    `INSERT INTO jobs (tenant_id, customer_id, location_id, job_type, status) VALUES ($1, $2, $3, $4, 'COMPLETED') RETURNING job_id`,
    [tenantId, customerId, locationId, `ZZ ${label}`],
  )
  return rows[0].job_id
}

const lines = () => [
  { priceBookItemId: taxable, description: "Part", quantity: 1, unitPrice: 0 },
  { priceBookItemId: nonTaxable, description: "Labor", quantity: 2, unitPrice: 0 },
]

run("billing (integration)", () => {
  beforeAll(async () => {
    tenantId = (await queryPg<{ tenant_id: string }>(
      "INSERT INTO tenants (company_name, is_primary) VALUES ('ZZ Integration Test', false) RETURNING tenant_id",
    ))[0].tenant_id
    const userId = (await queryPg<{ user_id: string }>(
      `INSERT INTO users (tenant_id, role, full_name, email, username) VALUES ($1, 'OWNER', 'ZZ Integration', $2, $3) RETURNING user_id`,
      [tenantId, `zz-int-${tenantId}@example.test`, `zz_int_${tenantId.slice(0, 8)}`],
    ))[0].user_id
    actor = { userId, tenantId, fullName: "ZZ Integration" }
    customerId = (await queryPg<{ customer_id: string }>("INSERT INTO customers (tenant_id, name) VALUES ($1, 'ZZ Customer') RETURNING customer_id", [tenantId]))[0].customer_id
    locationId = (await queryPg<{ location_id: string }>(
      "INSERT INTO service_locations (tenant_id, customer_id, address) VALUES ($1, $2, '1 Test St') RETURNING location_id", [tenantId, customerId],
    ))[0].location_id
    const item = async (name: string, type: string, price: number, tax: boolean) =>
      (await queryPg<{ price_book_item_id: string }>(
        "INSERT INTO price_book_items (tenant_id, name, item_type, unit_price, taxable) VALUES ($1, $2, $3, $4, $5) RETURNING price_book_item_id",
        [tenantId, name, type, price, tax],
      ))[0].price_book_item_id
    taxable = await item("ZZ Part", "PART", 100, true)
    nonTaxable = await item("ZZ Labor", "LABOR", 50, false)
  })

  afterAll(async () => {
    if (tenantId) {
      // Children first; every table here is scoped by tenant_id.
      for (const t of [
        "payments", "invoice_deliveries", "invoice_line_items", "invoices", "work_order_line_items", "work_orders",
        "job_status_history", "appointments", "job_notes", "jobs", "service_locations", "customers", "price_book_items",
        "audit_log", "sessions",
      ]) {
        await queryPg(`DELETE FROM ${t} WHERE tenant_id = $1`, [tenantId]).catch(() => {})
      }
      await queryPg("DELETE FROM users WHERE tenant_id = $1", [tenantId])
      await queryPg("DELETE FROM tenants WHERE tenant_id = $1", [tenantId])
    }
    await closePool()
  })

  it("taxes only taxable lines and keeps the pricing snapshot", async () => {
    const job = await completedJob("tax")
    const r = await withTransaction((q) => buildInvoiceForJob(q, actor, job, { lineItems: lines(), taxRate: 0.08 }))
    expect("error" in r).toBe(false)
    if ("error" in r) return
    expect(r.subtotal).toBe(200)
    expect(r.taxAmount).toBe(8) // 8% of the $100 part only
    expect(r.total).toBe(208)
    const stored = await queryPg<{ description: string; taxable: boolean; list_price: string }>(
      "SELECT description, taxable, list_price FROM invoice_line_items WHERE invoice_id = $1 ORDER BY description", [r.invoiceId],
    )
    expect(stored.map((l) => [l.description, l.taxable, Number(l.list_price)])).toEqual([["Labor", false, 50], ["Part", true, 100]])
  })

  it("gives concurrent invoices distinct numbers", async () => {
    const jobs = await Promise.all(Array.from({ length: 6 }, (_, i) => completedJob(`race${i}`)))
    const results = await Promise.all(
      jobs.map((j) => withTransaction((q) => buildInvoiceForJob(q, actor, j, { lineItems: lines(), taxRate: 0 }))),
    )
    const numbers = results.map((r) => ("error" in r ? r.error : r.invoiceNumber))
    expect(numbers.every((n) => /^INV-\d{4,}$/.test(n))).toBe(true)
    expect(new Set(numbers).size).toBe(6)
  })

  it("refuses a second invoice for the same job", async () => {
    const job = await completedJob("twice")
    await withTransaction((q) => buildInvoiceForJob(q, actor, job, { lineItems: lines(), taxRate: 0 }))
    const again = await withTransaction((q) => buildInvoiceForJob(q, actor, job, { lineItems: lines(), taxRate: 0 }))
    expect(again).toMatchObject({ status: 409 })
  })

  it("voids only without payments, then allows re-invoicing", async () => {
    const job = await completedJob("void")
    const inv = await withTransaction((q) => buildInvoiceForJob(q, actor, job, { lineItems: lines(), taxRate: 0 }))
    if ("error" in inv) throw new Error(inv.error)
    const pay = (await queryPg<{ payment_id: string }>(
      "INSERT INTO payments (tenant_id, invoice_id, amount, payment_method, received_on) VALUES ($1, $2, 10, 'CASH', current_date) RETURNING payment_id",
      [tenantId, inv.invoiceId],
    ))[0].payment_id
    expect(await withTransaction((q) => voidInvoice(q, actor, inv.invoiceId, "wrong"))).toMatchObject({ status: 409 })

    await queryPg("UPDATE payments SET voided_at = now() WHERE payment_id = $1", [pay])
    expect(await withTransaction((q) => voidInvoice(q, actor, inv.invoiceId, "wrong lines"))).toEqual({ ok: true })
    const job2 = await queryPg<{ status: string }>("SELECT status FROM jobs WHERE job_id = $1", [job])
    expect(job2[0].status).toBe("COMPLETED")
    expect(await withTransaction((q) => voidInvoice(q, actor, inv.invoiceId, "again"))).toMatchObject({ status: 409 })

    const redo = await withTransaction((q) => buildInvoiceForJob(q, actor, job, { lineItems: lines(), taxRate: 0 }))
    expect("error" in redo).toBe(false)
  })

  it("records job status history with the actor", async () => {
    const job = await completedJob("hist")
    await withTransaction(async (q) => {
      await q("SELECT set_config('sm.user_id', $1, true)", [actor.userId])
      await q("UPDATE jobs SET status = 'INVOICED' WHERE job_id = $1", [job])
    })
    const h = await queryPg<{ old_status: string | null; new_status: string; changed_by: string | null }>(
      "SELECT old_status, new_status, changed_by FROM job_status_history WHERE job_id = $1 ORDER BY changed_at, new_status DESC", [job],
    )
    expect(h.map((r) => `${r.old_status ?? "-"}>${r.new_status}`)).toEqual(["->COMPLETED", "COMPLETED>INVOICED"])
    expect(h[1].changed_by).toBe(actor.userId)
  })

  it("KPI revenue equals the sum of payments (no join multiplication)", async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date())
    const range = { from: today, to: today }
    const before = await computeKpis(queryPg, tenantId, range, range, TZ)
    const inv = (await queryPg<{ invoice_id: string }>("SELECT invoice_id FROM invoices WHERE tenant_id = $1 AND status <> 'VOID' LIMIT 2", [tenantId]))
    for (const i of inv) {
      await queryPg("INSERT INTO payments (tenant_id, invoice_id, amount, payment_method, received_on) VALUES ($1, $2, 25, 'CASH', $3)", [tenantId, i.invoice_id, today])
    }
    const after = await computeKpis(queryPg, tenantId, range, range, TZ)
    // There are many jobs in this tenant; the old FULL OUTER JOIN multiplied by their count.
    expect(after.revenue - before.revenue).toBe(25 * inv.length)
    expect(after.jobCount).toBeGreaterThan(5)
  })

  it("an unsent invoice goes back to DRAFT when its payment is voided", () => {
    expect(invoiceStatusFor(100, 0, false)).toBe("DRAFT")
  })
})
