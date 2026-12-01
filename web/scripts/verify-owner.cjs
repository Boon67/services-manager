// Owner-side checks of the remediation fixes. Run against a local dev server whose
// caller identity resolves to an OWNER (DEPLOY_USER), pointed at the live Postgres.
// Usage: node scripts/verify-owner.cjs <baseUrl> <completedJobIdWithApprovedWorkOrder>
const base = process.argv[2]
const woJobId = process.argv[3]
const headers = { "content-type": "application/json" }

async function call(method, path, body) {
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined })
  let data = null
  try {
    data = await res.json()
  } catch {}
  return { status: res.status, data }
}

const results = []
const check = (name, ok, detail) => results.push({ check: name, result: ok ? "PASS" : "FAIL", detail })

;(async () => {
  // Invoice from approved work order
  const wo = (await call("GET", `/api/work-orders?jobId=${woJobId}`)).data[0]
  let r = await call("POST", "/api/invoices", {
    jobId: woJobId,
    // A tampered client line must be ignored when an approved work order exists.
    lineItems: [{ description: "tampered", quantity: 1, unitPrice: 1 }],
  })
  check(
    "invoice built from approved WO (client lines ignored)",
    r.status === 200 && r.data.fromWorkOrder && Number(r.data.total) === Number(wo.total),
    `${r.status} invoice total=${r.data?.total} WO total=${wo.total}`,
  )
  const invoiceId = r.data?.invoiceId
  r = await call("POST", "/api/invoices", { jobId: woJobId })
  check("same job cannot be invoiced twice", r.status === 409, `${r.status} ${r.data?.error}`)

  // Payments
  const total = Number(wo.total)
  r = await call("POST", "/api/payments", { invoiceId, amount: 100, paymentMethod: "CHECK" })
  check("partial payment -> PARTIALLY_PAID", r.data?.invoiceStatus === "PARTIALLY_PAID", `${r.status} balance=${r.data?.balanceDue}`)
  const dash = (await call("GET", "/api/dashboard")).data
  const inv = (await call("GET", "/api/invoices")).data.find((i) => i.invoice_id === invoiceId)
  check("balance_due reflects partial payment", Math.abs(Number(inv.balance_due) - (total - 100)) < 0.01, `balance_due=${inv.balance_due}`)
  check("dashboard open AR nets out payments", dash.openAR <= total - 100 + 0.01, `openAR=${dash.openAR}`)
  r = await call("POST", "/api/payments", { invoiceId, amount: 100000 })
  check("overpayment rejected", r.status === 400, `${r.status} ${r.data?.error}`)
  r = await call("POST", "/api/payments", { invoiceId, amount: 0 })
  check("zero payment rejected", r.status === 400, `${r.status}`)
  r = await call("POST", "/api/payments", { invoiceId, amount: Math.round((total - 100) * 100) / 100, paymentMethod: "CASH" })
  check("final payment -> PAID", r.data?.invoiceStatus === "PAID", `${r.status} balance=${r.data?.balanceDue}`)
  r = await call("POST", "/api/payments", { invoiceId, amount: 1 })
  check("payment on PAID invoice rejected", r.status === 409, `${r.status}`)
  r = await call("POST", "/api/payments", { invoiceId: "00000000-0000-0000-0000-000000000000", amount: 1 })
  check("payment on unknown/other-tenant invoice -> 404", r.status === 404, `${r.status}`)

  // Intake: customer -> job -> schedule -> reschedule -> cancel
  const techs = (await call("GET", "/api/technicians")).data
  r = await call("POST", "/api/customers", {
    name: "Verify Script Customer",
    customerType: "RESIDENTIAL",
    primaryPhone: "555-0199",
    address: "1 Test Way",
  })
  check("create customer + location", r.status === 201 && r.data.locationId, `${r.status}`)
  const customerId = r.data?.customerId
  r = await call("POST", "/api/customers", { name: "", address: "" })
  check("customer requires name + address", r.status === 400, `${r.status}`)

  r = await call("POST", "/api/jobs", { action: "create", customerId, jobType: "Diagnostic", priority: "URGENT", description: "verify" })
  check("create UNSCHEDULED job", r.status === 201, `${r.status}`)
  const newJobId = r.data?.jobId

  r = await call("POST", "/api/invoices", { jobId: newJobId, lineItems: [{ description: "x", quantity: 1, unitPrice: 1 }] })
  check("cannot invoice an unscheduled job", r.status === 409, `${r.status} ${r.data?.error}`)

  // Far-future slot so it can't collide with seed appointments.
  const start = new Date(Date.UTC(2030, 0, 15, 15, 0))
  const end = new Date(Date.UTC(2030, 0, 15, 17, 0))
  r = await call("POST", "/api/jobs", { jobId: newJobId, technicianId: techs[0].technician_id, startTime: start, endTime: end })
  check("schedule job", r.status === 200, `${r.status} ${r.data?.error ?? ""}`)
  r = await call("POST", "/api/jobs", { jobId: newJobId, technicianId: techs[0].technician_id, startTime: end, endTime: start })
  check("end before start rejected", r.status === 400, `${r.status}`)
  // Overlaps the slot it already holds: only works if the old appointment is released.
  const later = new Date(Date.UTC(2030, 0, 15, 16, 0))
  const laterEnd = new Date(Date.UTC(2030, 0, 15, 18, 0))
  r = await call("POST", "/api/jobs", { jobId: newJobId, technicianId: techs[0].technician_id, startTime: later, endTime: laterEnd })
  check("reschedule into overlapping slot releases old one", r.status === 200, `${r.status} ${r.data?.error ?? ""}`)
  const rows = (await call("GET", "/api/jobs")).data.filter((j) => j.job_id === newJobId)
  check("rescheduled job listed once", rows.length === 1, `${rows.length} row(s)`)

  r = await call("PATCH", "/api/jobs", { jobId: newJobId, status: "CANCELLED" })
  check("owner can cancel", r.status === 200, `${r.status}`)
  r = await call("PATCH", "/api/jobs", { jobId: newJobId, status: "SCHEDULED" })
  check("cancelled job cannot be reopened", r.status === 409, `${r.status}`)

  console.table(results)
  process.exit(results.some((x) => x.result === "FAIL") ? 1 : 0)
})().catch((e) => {
  console.error("verify failed:", e.message)
  process.exit(1)
})
