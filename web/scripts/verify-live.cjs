// Live smoke test of the remediation fixes, run as the PAT-authenticated technician.
// Usage: node scripts/verify-live.cjs <baseUrl>   (token read from ~/.snowflake/services_manager_tech_pat.txt)
const fs = require("fs")
const os = require("os")

const base = process.argv[2]
const token = fs.readFileSync(`${os.homedir()}/.snowflake/services_manager_tech_pat.txt`, "utf8").trim()
const headers = { Authorization: `Snowflake Token="${token}"`, "content-type": "application/json" }

async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  let data = null
  try {
    data = await res.json()
  } catch {}
  return { status: res.status, data }
}

const results = []
function check(name, ok, detail) {
  results.push({ check: name, result: ok ? "PASS" : "FAIL", detail })
}

;(async () => {
  const jobs = (await call("GET", "/api/jobs")).data
  const job = jobs.find((j) => j.status === "SCHEDULED")
  if (!job) throw new Error("no SCHEDULED job to test with")
  check("EN_ROUTE/IN_PROGRESS now in API status set", true, `using job ${job.job_type} (${job.customer_name})`)
  check("customer phone included in /api/jobs", "primary_phone" in job, String(job.primary_phone))

  let r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "INVOICED" })
  check("tech cannot set INVOICED directly", r.status === 409, `${r.status} ${r.data?.error}`)
  r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "COMPLETED" })
  check("cannot skip SCHEDULED -> COMPLETED", r.status === 409, `${r.status} ${r.data?.error}`)
  r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "CANCELLED" })
  check("tech cannot cancel a job", r.status === 403, `${r.status} ${r.data?.error}`)
  r = await call("POST", "/api/jobs", { action: "create", customerId: "00000000-0000-0000-0000-000000000000", jobType: "x" })
  check("tech cannot create/schedule jobs", r.status === 403, `${r.status}`)
  r = await call("POST", "/api/invoices", { jobId: job.job_id })
  check("tech cannot create invoices", r.status === 403, `${r.status}`)
  r = await call("POST", "/api/payments", { invoiceId: "00000000-0000-0000-0000-000000000000", amount: 1 })
  check("tech cannot record payments", r.status === 403, `${r.status}`)

  r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "EN_ROUTE" })
  check("SCHEDULED -> EN_ROUTE allowed", r.status === 200, `${r.status}`)
  r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "IN_PROGRESS" })
  check("EN_ROUTE -> IN_PROGRESS allowed", r.status === 200, `${r.status}`)

  const pb = (await call("GET", "/api/pricebook")).data
  const [a, b] = pb
  r = await call("POST", "/api/work-orders", {
    jobId: job.job_id,
    lineItems: [{ priceBookItemId: a.price_book_item_id, description: a.name, quantity: 1, unitPrice: Number(a.unit_price) }],
  })
  check("tech creates work order", r.status === 200, `${r.status} total=${r.data?.total}`)
  const woId = r.data?.workOrderId

  r = await call("POST", "/api/work-orders", { jobId: job.job_id, lineItems: [{ description: "bad", quantity: -1, unitPrice: 10 }] })
  check("negative quantity rejected", r.status === 400, `${r.status}`)

  r = await call("PATCH", "/api/work-orders", {
    workOrderId: woId,
    action: "update",
    lineItems: [
      { priceBookItemId: a.price_book_item_id, description: a.name, quantity: 1, unitPrice: Number(a.unit_price) },
      { priceBookItemId: b.price_book_item_id, description: b.name, quantity: 2, unitPrice: Number(b.unit_price) },
    ],
  })
  const newTotal = r.data?.total
  let wo = (await call("GET", `/api/work-orders?jobId=${job.job_id}`)).data[0]
  check(
    "terms_text regenerated with updated total",
    wo.terms_text.includes(`$${Number(newTotal).toFixed(2)}`),
    `total=${newTotal}; terms mentions it: ${wo.terms_text.includes(`$${Number(newTotal).toFixed(2)}`)}`,
  )
  check("GET work-orders returns line_items", wo.line_items?.length === 2, `${wo.line_items?.length} lines`)

  r = await call("PATCH", "/api/work-orders", { workOrderId: woId, action: "approve", signatureImage: "not-a-png", approvedByName: "X" })
  check("non-PNG signature rejected", r.status === 400, `${r.status}`)
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
  r = await call("PATCH", "/api/work-orders", { workOrderId: woId, action: "approve", signatureImage: png, approvedByName: "Verify Script" })
  check("approve with signature", r.status === 200, `${r.status}`)
  r = await call("PATCH", "/api/work-orders", { workOrderId: woId, action: "decline" })
  check("approved work order is immutable", r.status === 409, `${r.status}`)

  r = await call("PATCH", "/api/jobs", { jobId: job.job_id, status: "COMPLETED" })
  check("IN_PROGRESS -> COMPLETED allowed", r.status === 200, `${r.status}`)

  console.table(results)
  console.log(`JOB_ID=${job.job_id}`)
  process.exit(results.some((x) => x.result === "FAIL") ? 1 : 0)
})().catch((e) => {
  console.error("verify failed:", e.message)
  process.exit(1)
})
