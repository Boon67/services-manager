/**
 * Deterministic seed generator for the Services Manager HVAC demo.
 * Usage: npm run seed                      # only into an empty database
 *        npm run seed -- --reset --yes      # WIPES ALL DATA, then seeds the demo
 *
 * Demo/evaluation only. Production installs start empty and use the /setup wizard.
 *
 * Generates 55 customers, 90 equipment, 200+ jobs, 15 agreements, etc.
 * Uses a seeded PRNG so the exact same data is produced every run.
 * Anchored to 2026-11-15 so dates don't age out.
 */

import { createRequire } from "module"
import { Client } from "pg"
import { hashPassword, generateTempPassword } from "../lib/password"

const { pgConfig } = createRequire(__filename)("./pg-config.cjs")

// ── Seeded PRNG (mulberry32) ──────────────────────────────────────────
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rng = mulberry32(42)
const pick = <T>(arr: T[]): T => arr[Math.floor(rng() * arr.length)]
const pickN = <T>(arr: T[], n: number): T[] => {
  const copy = [...arr]; const out: T[] = []
  for (let i = 0; i < n && copy.length; i++) { const idx = Math.floor(rng() * copy.length); out.push(copy.splice(idx, 1)[0]) }
  return out
}
const between = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min
const round2 = (n: number) => Math.round(n * 100) / 100

// ── Fixed anchor date ─────────────────────────────────────────────────
const NOW = new Date("2026-11-15T12:00:00Z")
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000)
const daysFromNow = (n: number) => new Date(NOW.getTime() + n * 86400000)
const toDate = (d: Date) => d.toISOString().slice(0, 10)
const toTs = (d: Date) => d.toISOString()

// ── Reference data ────────────────────────────────────────────────────
const FIRST_NAMES = [
  "Maria","James","Linda","Robert","Angela","David","Priya","Marcus","Susan","Tom",
  "Denise","Eric","Karen","Frank","Naomi","Jennifer","William","Patricia","Michael","Elizabeth",
  "Daniel","Laura","Christopher","Sarah","Andrew","Jessica","Matthew","Ashley","Jonathan","Nicole",
  "Ryan","Megan","Brian","Stephanie","Kevin","Rebecca","Nathan","Amanda","Timothy","Rachel",
  "Brandon","Heather","Dylan","Amber","Carlos","Michelle","Jordan","Tiffany","Alexander","Kimberly",
  "Adrian","Monica","Diego","Valentina","Samuel"
]
const LAST_NAMES = [
  "Chen","Patterson","Osei","Kim","Torres","Whitfield","Nair","Reilly","Voss","Halloran",
  "Palmer","Sandoval","Ibarra","Delgado","Whitaker","Morrison","Huang","Petrov","Nakamura","Garcia",
  "Brooks","Mitchell","Rivera","Campbell","Stewart","Ramirez","Cooper","Murphy","Bailey","Rogers",
  "Reed","Cook","Morgan","Bell","Howard","Ward","Cox","Diaz","Richardson","Wood",
  "Watson","Sullivan","Foster","Nguyen","Butler","Barnes","Jenkins","Perry","Russell","Griffin",
  "Hayes","Long","Hill","Price","Bennett"
]
const COMMERCIAL_NAMES = [
  "Springfield Medical Center","Cedar Creek Elementary","Parkview Office Complex",
  "Metro Fitness & Wellness","Riverside Community Church","Oak Hill Dental",
  "Summit Business Park","Valley View Apartments","Heritage Retirement Home","Central Square Mall"
]
const STREETS = [
  "Maple St","Oak Ave","Cedar Ln","Birch Rd","Pine Ct","Elm Dr","Walnut Way","Spruce Pl","Willow Blvd","Chestnut Cir"
]
const MANUFACTURERS = ["Carrier","Trane","Lennox","Rheem","Goodman","Daikin","Bryant","American Standard"]
const AC_MODELS = ["Infinity 24ANB6","XR15","SL28XCV","RA1660AJ","GSXC18","DX20VC","187BNA","Silver 14"]
const FURNACE_MODELS = ["59MN7","XC95m","SLP99V","R96V","GMVC96","DM97MC","315AAV","Gold S9V2"]
const HP_MODELS = ["25VNA0","XL16i","XP17","RP17","GSZC18","FIT","284BNA","AccuComfort"]
const JOB_TYPES_SUMMER = ["AC Repair","AC Repair","Emergency No-Cool","Emergency No-Cool","Refrigerant Recharge / Leak Search","Diagnostic"]
const JOB_TYPES_WINTER = ["Furnace Repair","Furnace Repair","Emergency No-Heat","Emergency No-Heat","Diagnostic","Seasonal Startup"]
const JOB_TYPES_SHOULDER = ["Maintenance Tune-Up","Maintenance Tune-Up","Maintenance Tune-Up","Diagnostic","Thermostat Install","Duct Cleaning"]
const JOB_TYPES_ANY = ["Diagnostic","Thermostat Install","Equipment Changeout","Duct Cleaning","IAQ Install","Seasonal Startup"]
const TECH_NOTES = [
  "Capacitor reading 38uF, rated 40uF - within tolerance. System operating normally.",
  "Cleaned condenser coils, checked refrigerant levels - pressures nominal.",
  "Customer mentioned intermittent noise from outdoor unit - could not reproduce during visit.",
  "Replaced contactor, pitted contacts causing intermittent compressor cycling.",
  "Filter was completely clogged. Replaced with new 16x20x1 pleated filter.",
  "Checked superheat/subcooling: SH 12F, SC 10F - within spec for R-410A.",
  "Blower motor amperage high at 6.2A vs rated 5.0A - recommend monitoring.",
  "Drain line partially blocked. Cleared with wet/dry vac and treated with algae tabs.",
  "Thermostat calibration off by 3 degrees. Recalibrated and tested.",
  "Heat exchanger visual inspection clear. No cracks or discoloration noted.",
  "R-22 system low on charge. Added 2 lbs. Discussed replacement options with customer.",
  "Igniter glowing but not reaching temperature - replaced hot surface igniter.",
  "Temperature split measured at 18F across evaporator - normal for current conditions.",
  "Ductwork inspection: found 2 disconnected joints in attic. Reconnected and sealed with mastic.",
  "Completed seasonal startup. All safety controls tested and verified operational.",
  "Compressor running hot. Checked capacitor and contactor - both within spec. May need compressor soon.",
  "Installed customer-supplied smart thermostat. Configured WiFi and schedule.",
  "Emergency call: no cooling. Found blown fuse on disconnect. Replaced and tested.",
  "Emergency call: no heat. Flame sensor dirty. Cleaned and system fired normally.",
  "Mini-split wall unit not heating. Found fault code F6 - outdoor unit PCB issue. Needs parts order.",
]

const PRICE_BOOK = [
  { name: "Standard Labor (per hour)", desc: "Standard HVAC service labor", type: "LABOR", price: 135.00 },
  { name: "Overtime Labor (per hour)", desc: "After-hours and weekend HVAC service labor", type: "LABOR", price: 202.50 },
  { name: "Diagnostic Fee", desc: "System diagnostic and troubleshooting", type: "FLAT_RATE", price: 89.00 },
  { name: "Trip / Service Charge", desc: "Service call dispatch fee", type: "FLAT_RATE", price: 79.00 },
  { name: "Air Filter 16x20x1", desc: "Standard pleated air filter, 16x20x1", type: "PART", price: 18.50 },
  { name: "Air Filter 20x25x1", desc: "Standard pleated air filter, 20x25x1", type: "PART", price: 22.00 },
  { name: "Smart Thermostat Install", desc: "Smart thermostat installation and configuration", type: "FLAT_RATE", price: 225.00 },
  { name: "Refrigerant R-410A (per lb)", desc: "R-410A refrigerant recharge, per pound", type: "PART", price: 65.00 },
  { name: "Refrigerant R-22 (per lb)", desc: "R-22 refrigerant (legacy systems), per pound", type: "PART", price: 125.00 },
  { name: "Refrigerant R-454B (per lb)", desc: "R-454B refrigerant (new systems), per pound", type: "PART", price: 85.00 },
  { name: "Capacitor (installed)", desc: "Run/start capacitor replacement, installed", type: "PART", price: 175.00 },
  { name: "Contactor (installed)", desc: "Contactor replacement, installed", type: "PART", price: 165.00 },
  { name: "Blower Motor (installed)", desc: "Indoor blower motor replacement, installed", type: "PART", price: 385.00 },
  { name: "Condenser Fan Motor (installed)", desc: "Outdoor condenser fan motor replacement, installed", type: "PART", price: 425.00 },
  { name: "Hot Surface Igniter (installed)", desc: "Furnace igniter replacement, installed", type: "PART", price: 185.00 },
  { name: "Compressor (installed)", desc: "Compressor replacement, installed", type: "PART", price: 1800.00 },
  { name: "TXV / Metering Device (installed)", desc: "Thermostatic expansion valve replacement, installed", type: "PART", price: 425.00 },
  { name: "Evaporator Coil (installed)", desc: "Indoor evaporator coil replacement, installed", type: "PART", price: 1200.00 },
  { name: "Annual Maintenance Tune-Up", desc: "Complete HVAC system maintenance service", type: "FLAT_RATE", price: 149.00 },
  { name: "Permit Fee", desc: "Municipal permit for equipment installation", type: "FLAT_RATE", price: 150.00, taxable: false },
]

const TIERS = [
  { name: "Gold", visits: 2, discount: 15, price: 329, diag: true, noOT: true, priority: true, order: 1 },
  { name: "Silver", visits: 2, discount: 10, price: 189, diag: false, noOT: false, priority: true, order: 2 },
  { name: "Bronze", visits: 1, discount: 5, price: 119, diag: false, noOT: false, priority: true, order: 3 },
]

// ── DB connection (DATABASE_URL / PG_* from web/.env.local) ───────────
async function connect(): Promise<Client> {
  const c = new Client(pgConfig())
  await c.connect()
  return c
}

// ── Main ──────────────────────────────────────────────────────────────
const RESET = process.argv.includes("--reset")

async function main() {
  const c = await connect()
  try {
    // Never seed over real data by accident.
    const existing = await c.query("SELECT count(*)::int AS n FROM tenants")
    if (existing.rows[0].n > 0 && !RESET) {
      console.error("This database already has a company. Refusing to seed demo data.")
      console.error("To WIPE EVERYTHING and load the demo instead: npm run seed -- --reset --yes")
      process.exitCode = 1
      return
    }
    if (RESET && !process.argv.includes("--yes")) {
      console.error("--reset deletes ALL data (customers, invoices, users...). Re-run with --reset --yes to confirm.")
      process.exitCode = 1
      return
    }

    await c.query("BEGIN")

    if (RESET) {
      console.log("Resetting demo data...")
      for (const t of [
        "job_status_history", "job_notes", "agreement_visits", "payments",
        "invoice_line_items", "invoices", "work_order_line_items", "work_orders",
        "appointments", "jobs", "sessions", "equipment", "service_agreements", "agreement_tiers",
        "price_book_items", "service_locations", "customers", "technicians", "audit_log", "login_attempts",
        "users", "tenants",
      ]) {
        await c.query(`DELETE FROM ${t}`)
      }
    }

    // ── Tenant ──
    const tenantId = (await c.query(
      `INSERT INTO tenants (company_name, is_primary, tax_rate_pct, phone, email, address_line1, city, state, postal_code, invoice_footer)
       VALUES ('Apex HVAC', true, 8, '(217) 555-0142', 'office@apexhvac.demo', '1200 Commerce Dr', 'Springfield', 'IL', '62704',
               'Thank you for your business! Questions about this invoice? Call (217) 555-0142.')
       RETURNING tenant_id`
    )).rows[0].tenant_id
    console.log(`tenant: ${tenantId}`)

    // ── Users ──
    const userDefs = [
      { sf: "ray", email: "ray@apexhvac.demo", name: "Ray Fontaine", role: "OWNER" },
      { sf: "dana", email: "dana@apexhvac.demo", name: "Dana Whitcombe", role: "DISPATCHER" },
      { sf: "carmen", email: "carmen@apexhvac.demo", name: "Carmen Reyes", role: "OFFICE_MANAGER" },
      { sf: "marcus", email: "marcus@apexhvac.demo", name: "Marcus Nguyen", role: "TECHNICIAN" },
      { sf: "sofia", email: "sofia@apexhvac.demo", name: "Sofia Reyes", role: "TECHNICIAN" },
      { sf: "wyatt", email: "wyatt@apexhvac.demo", name: "Wyatt Brooks", role: "TECHNICIAN" },
      { sf: "lena", email: "lena@apexhvac.demo", name: "Lena Park", role: "TECHNICIAN" },
      { sf: "carlos", email: "carlos@apexhvac.demo", name: "Carlos Mendez", role: "TECHNICIAN" },
    ]
    // All demo users share one password: SEED_PASSWORD if set, else a random one
    // printed at the end. Change or reset them from the Users page afterwards.
    const demoPassword = process.env.SEED_PASSWORD || generateTempPassword()
    const demoHash = await hashPassword(demoPassword)
    const users: { id: string; name: string; role: string }[] = []
    for (const u of userDefs) {
      const r = await c.query(
        `INSERT INTO users (tenant_id, username, email, full_name, role, password_hash, password_changed_at)
         VALUES ($1,$2,$3,$4,$5,$6, now()) RETURNING user_id`,
        [tenantId, u.sf, u.email, u.name, u.role, demoHash],
      )
      users.push({ id: r.rows[0].user_id, name: u.name, role: u.role })
    }
    const ownerUserId = users[0].id

    // ── Technicians ──
    const techSkills: string[][] = [
      ["HVAC","EPA_608","NATE_CERTIFIED"],
      ["HVAC","EPA_608"],
      ["HVAC","EPA_608","ELECTRICAL","GAS_COMBUSTION"],
      ["HVAC","EPA_608"],
      ["HVAC"],
    ]
    const techUsers = users.filter((u) => u.role === "TECHNICIAN")
    const techs: string[] = []
    for (let i = 0; i < techUsers.length; i++) {
      const r = await c.query(
        `INSERT INTO technicians (tenant_id, user_id, skills) VALUES ($1,$2,$3) RETURNING technician_id`,
        [tenantId, techUsers[i].id, `{${techSkills[i].join(",")}}`],
      )
      techs.push(r.rows[0].technician_id)
    }

    // ── Price book ──
    const pbIds: Map<string, string> = new Map()
    for (const p of PRICE_BOOK) {
      const r = await c.query(
        `INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price, taxable)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING price_book_item_id`,
        [tenantId, p.name, p.desc, p.type, p.price, p.taxable ?? true],
      )
      pbIds.set(p.name, r.rows[0].price_book_item_id)
    }

    // ── Customers + Locations ──
    interface CustRec { id: string; locId: string; locIds: string[]; name: string; type: string; idx: number }
    const customers: CustRec[] = []
    for (let i = 0; i < 55; i++) {
      const isCommercial = i >= 45
      const name = isCommercial ? COMMERCIAL_NAMES[i - 45] : `${FIRST_NAMES[i]} ${LAST_NAMES[i]}`
      const type = isCommercial ? "COMMERCIAL" : "RESIDENTIAL"
      const phone = `555-${String(i + 100).padStart(4, "0")}`
      const email = isCommercial
        ? name.toLowerCase().replace(/[^a-z]+/g, ".") + "@example.demo"
        : `${FIRST_NAMES[i].toLowerCase()}.${LAST_NAMES[i].toLowerCase()}@example.demo`
      const cr = await c.query(
        `INSERT INTO customers (tenant_id, name, customer_type, primary_phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING customer_id`,
        [tenantId, name, type, phone, email],
      )
      const custId = cr.rows[0].customer_id

      const locIds: string[] = []
      const numLocs = isCommercial && i >= 50 ? 2 : 1
      for (let l = 0; l < numLocs; l++) {
        const addr = `${100 + i * 2 + l} ${STREETS[(i + l) % STREETS.length]}, Springfield`
        const access = i % 3 === 0 ? "Gate code 4471, unit is in backyard" : null
        const hazard = i % 7 === 0 ? "Dog on property, friendly but loud" : null
        const lr = await c.query(
          `INSERT INTO service_locations (tenant_id, customer_id, address, access_notes, hazard_notes)
           VALUES ($1,$2,$3,$4,$5) RETURNING location_id`,
          [tenantId, custId, addr, access, hazard],
        )
        locIds.push(lr.rows[0].location_id)
      }
      customers.push({ id: custId, locId: locIds[0], locIds, name, type, idx: i })
    }

    // ── Equipment ──
    interface EquipRec { id: string; custId: string; locId: string; type: string; age: number; refrig: string }
    const equipList: EquipRec[] = []
    for (const cust of customers) {
      for (const locId of cust.locIds) {
        const numUnits = cust.type === "COMMERCIAL" ? between(2, 3) : between(1, 2)
        for (let u = 0; u < numUnits; u++) {
          const isCommercial = cust.type === "COMMERCIAL"
          const eqTypes = isCommercial
            ? ["ROOFTOP_UNIT", "ROOFTOP_UNIT", "AIR_HANDLER"]
            : ["AC_UNIT", "FURNACE", "HEAT_PUMP", "MINI_SPLIT", "AIR_HANDLER"]
          const eqType = pick(eqTypes)
          const mfr = pick(MANUFACTURERS)
          const models = eqType === "FURNACE" ? FURNACE_MODELS : eqType === "HEAT_PUMP" ? HP_MODELS : AC_MODELS
          const model = pick(models)
          const age = between(1, 15)
          const installDate = daysAgo(age * 365 + between(0, 180))
          const warrantyYears = age <= 5 ? 10 : 5
          const warrantyExpires = new Date(installDate.getTime() + warrantyYears * 365.25 * 86400000)
          const refrig = age > 10 ? "R-22" : age < 3 ? (rng() > 0.7 ? "R-454B" : "R-410A") : "R-410A"
          const isHeating = ["FURNACE", "BOILER"].includes(eqType)
          const tonnage = isCommercial ? between(5, 15) : between(1, 5)
          const rating = isHeating ? between(80, 98) : between(13, 21)
          const condition = age < 5 ? "GREEN" : age < 10 ? (rng() > 0.4 ? "GREEN" : "YELLOW") : (rng() > 0.5 ? "YELLOW" : "RED")
          const recommend = condition === "RED" && age > 12 && refrig === "R-22"
          const locs = isCommercial
            ? ["ROOFTOP", "UTILITY_ROOM"]
            : ["OUTDOOR", "ATTIC", "BASEMENT", "CLOSET", "GARAGE", "UTILITY_ROOM"]
          const serial = `${eqType.slice(0, 2)}${2026 - age}-${String(cust.idx * 10 + u).padStart(4, "0")}`
          const lastService = rng() > 0.3 ? daysAgo(between(30, 300)) : null

          const r = await c.query(
            `INSERT INTO equipment (tenant_id, location_id, customer_id, equipment_type, manufacturer, model,
              serial_number, tonnage, seer_afue_rating, refrigerant_type, install_date, warranty_expires,
              last_service_date, location_on_site, condition, recommend_replacement, replacement_reason, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
             RETURNING equipment_id`,
            [tenantId, locId, cust.id, eqType, mfr, model, serial, tonnage, rating,
              isHeating ? "NONE" : refrig, toDate(installDate), toDate(warrantyExpires),
              lastService ? toDate(lastService) : null, pick(locs), condition, recommend,
              recommend ? "R-22 system over 12 years old, high failure risk" : null,
              recommend ? `Consider ${mfr} replacement with R-454B system` : null],
          )
          equipList.push({ id: r.rows[0].equipment_id, custId: cust.id, locId, type: eqType, age, refrig })
        }
      }
    }

    // ── Agreement tiers ──
    const tierIds: string[] = []
    for (const t of TIERS) {
      const r = await c.query(
        `INSERT INTO agreement_tiers (tenant_id, name, visits_per_year, discount_pct, annual_price,
          includes_diagnostic, includes_no_overtime, priority_scheduling, display_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING tier_id`,
        [tenantId, t.name, t.visits, t.discount, t.price, t.diag, t.noOT, t.priority, t.order],
      )
      tierIds.push(r.rows[0].tier_id)
    }

    // ── Service agreements ──
    const agreementCusts = pickN(customers.slice(0, 45), 15)
    const agreements: { id: string; custId: string; tierIdx: number; status: string; start: Date; end: Date }[] = []
    for (let i = 0; i < 15; i++) {
      const tierIdx = i < 5 ? 0 : i < 11 ? 1 : 2
      const status: string = i < 12 ? "ACTIVE" : i < 14 ? "EXPIRED" : "PENDING_RENEWAL"
      const startMonthsAgo = status === "EXPIRED" ? between(14, 18) : between(2, 10)
      const start = daysAgo(startMonthsAgo * 30)
      const end = new Date(start.getTime() + 365 * 86400000)
      const r = await c.query(
        `INSERT INTO service_agreements (tenant_id, customer_id, tier_id, agreement_number, status, start_date, end_date, auto_renew, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING agreement_id`,
        [tenantId, agreementCusts[i].id, tierIds[tierIdx],
          `MA-${String(i + 1).padStart(4, "0")}`, status, toDate(start), toDate(end),
          status !== "CANCELLED", ownerUserId],
      )
      agreements.push({ id: r.rows[0].agreement_id, custId: agreementCusts[i].id, tierIdx, status, start, end })
    }

    // ── Agreement visits ──
    for (const ag of agreements) {
      const tier = TIERS[ag.tierIdx]
      const visitMonths: { month: Date; type: string }[] = []
      // Generate visits for the agreement's term
      const startYear = ag.start.getUTCFullYear()
      const endYear = ag.end.getUTCFullYear()
      for (let y = startYear; y <= endYear; y++) {
        if (tier.visits === 2) {
          visitMonths.push({ month: new Date(Date.UTC(y, 3, 1)), type: "SPRING_AC" })   // April
          visitMonths.push({ month: new Date(Date.UTC(y, 9, 1)), type: "FALL_HEAT" })   // October
        } else {
          visitMonths.push({ month: new Date(Date.UTC(y, 8, 1)), type: "ANNUAL" })      // September
        }
      }
      // Filter to visits within the agreement period
      const validVisits = visitMonths.filter((v) => v.month >= ag.start && v.month <= ag.end)
      for (const v of validVisits) {
        const status = v.month < NOW ? "COMPLETED" : "UPCOMING"
        await c.query(
          `INSERT INTO agreement_visits (tenant_id, agreement_id, scheduled_month, visit_type, status)
           VALUES ($1,$2,$3,$4,$5)`,
          [tenantId, ag.id, toDate(v.month), v.type, status],
        )
      }
    }

    // ── Jobs ──
    function jobTypeForMonth(monthIdx: number): string {
      if (monthIdx >= 5 && monthIdx <= 7) return pick(JOB_TYPES_SUMMER) // Jun-Aug
      if (monthIdx >= 10 || monthIdx === 0) return pick(JOB_TYPES_WINTER)  // Nov-Jan
      if ([2,3,8,9].includes(monthIdx)) return pick(JOB_TYPES_SHOULDER)   // Mar-Apr, Sep-Oct
      return pick(JOB_TYPES_ANY)
    }

    function priorityFor(jobType: string): string {
      if (jobType.includes("Emergency")) return "EMERGENCY"
      if (jobType === "Equipment Changeout") return "URGENT"
      return "STANDARD"
    }

    function lineItemsForJob(jobType: string): { pbName: string; qty: number }[] {
      switch (jobType) {
        case "AC Repair": return [{ pbName: "Diagnostic Fee", qty: 1 }, { pbName: "Standard Labor (per hour)", qty: 1 }, { pbName: pick(["Capacitor (installed)", "Contactor (installed)"]), qty: 1 }]
        case "Furnace Repair": return [{ pbName: "Diagnostic Fee", qty: 1 }, { pbName: "Standard Labor (per hour)", qty: 1 }, { pbName: "Hot Surface Igniter (installed)", qty: 1 }]
        case "Emergency No-Cool": return [{ pbName: "Overtime Labor (per hour)", qty: 1 }, { pbName: pick(["Capacitor (installed)", "Contactor (installed)"]), qty: 1 }]
        case "Emergency No-Heat": return [{ pbName: "Overtime Labor (per hour)", qty: 1 }, { pbName: "Hot Surface Igniter (installed)", qty: 1 }]
        case "Maintenance Tune-Up": return [{ pbName: "Annual Maintenance Tune-Up", qty: 1 }, { pbName: "Air Filter 16x20x1", qty: rng() > 0.5 ? 1 : 2 }]
        case "Thermostat Install": return [{ pbName: "Smart Thermostat Install", qty: 1 }]
        case "Refrigerant Recharge / Leak Search": return [{ pbName: "Diagnostic Fee", qty: 1 }, { pbName: "Refrigerant R-410A (per lb)", qty: between(2, 5) }]
        case "Equipment Changeout": return [{ pbName: "Standard Labor (per hour)", qty: 8 }, { pbName: "Compressor (installed)", qty: 1 }, { pbName: "Permit Fee", qty: 1 }]
        case "Diagnostic": return [{ pbName: "Diagnostic Fee", qty: 1 }]
        case "Duct Cleaning": return [{ pbName: "Standard Labor (per hour)", qty: 2 }, { pbName: "Air Filter 20x25x1", qty: between(1, 3) }]
        default: return [{ pbName: "Standard Labor (per hour)", qty: 1 }]
      }
    }

    const TIME_SLOTS = [
      { h: 8, m: 0, dh: 2 }, { h: 9, m: 0, dh: 2 }, { h: 10, m: 0, dh: 2 },
      { h: 13, m: 0, dh: 2 }, { h: 14, m: 0, dh: 2 },
    ]

    let invoiceNum = 0
    let woNum = 0
    const jobRecords: { id: string; custId: string; type: string; status: string; date: Date }[] = []

    // Track used (techId, dateStr, slotIdx) to avoid exclusion constraint violations.
    const usedSlots = new Set<string>()
    function findSlot(techIdx: number, date: Date): { techIdx: number; start: Date; end: Date } | null {
      const dateStr = toDate(date)
      // Try the preferred tech first, then others
      for (let t = 0; t < techs.length; t++) {
        const ti = (techIdx + t) % techs.length
        for (let s = 0; s < TIME_SLOTS.length; s++) {
          const key = `${techs[ti]}|${dateStr}|${s}`
          if (!usedSlots.has(key)) {
            usedSlots.add(key)
            const slot = TIME_SLOTS[s]
            const start = new Date(date); start.setUTCHours(slot.h, slot.m, 0, 0)
            const end = new Date(start.getTime() + slot.dh * 3600000)
            return { techIdx: ti, start, end }
          }
        }
      }
      return null // all slots full for this day across all techs
    }

    // 180 historical completed/invoiced jobs
    for (let j = 0; j < 180; j++) {
      const daysBack = between(10, 180)
      const date = daysAgo(daysBack)
      const monthIdx = date.getUTCMonth()
      const jobType = jobTypeForMonth(monthIdx)
      const priority = priorityFor(jobType)
      const cust = pick(customers)
      const equip = equipList.filter((e) => e.custId === cust.id)
      const eqId = equip.length ? pick(equip).id : null
      const isInvoiced = rng() > 0.15

      const jr = await c.query(
        `INSERT INTO jobs (tenant_id, customer_id, location_id, equipment_id, job_type, description, priority, status, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING job_id`,
        [tenantId, cust.id, cust.locId, eqId, jobType,
          `${jobType} for ${cust.name}`, priority, isInvoiced ? "INVOICED" : "COMPLETED",
          toTs(daysAgo(daysBack + 2)), toTs(date)],
      )
      const jobId = jr.rows[0].job_id
      jobRecords.push({ id: jobId, custId: cust.id, type: jobType, status: isInvoiced ? "INVOICED" : "COMPLETED", date })

      // Appointment (find an open slot to avoid exclusion constraint violations)
      const preferredTech = j % techs.length
      const slotInfo = findSlot(preferredTech, date)
      if (slotInfo) {
        try {
          await c.query("SAVEPOINT hist_appt")
          await c.query(
            `INSERT INTO appointments (tenant_id, job_id, technician_id, time_range, status, created_at)
             VALUES ($1,$2,$3,tstzrange($4,$5),'COMPLETED',$6)`,
            [tenantId, jobId, techs[slotInfo.techIdx], toTs(slotInfo.start), toTs(slotInfo.end), toTs(daysAgo(daysBack + 1))],
          )
          await c.query("RELEASE SAVEPOINT hist_appt")
        } catch (e: unknown) {
          await c.query("ROLLBACK TO SAVEPOINT hist_appt")
          if ((e as { code?: string }).code !== "23P01") throw e
        }
      }

      // Status history
      const techUser = techUsers[slotInfo?.techIdx ?? preferredTech]
      for (const [old, nw] of [
        [null, "UNSCHEDULED"], ["UNSCHEDULED", "SCHEDULED"], ["SCHEDULED", "EN_ROUTE"],
        ["EN_ROUTE", "IN_PROGRESS"], ["IN_PROGRESS", "COMPLETED"],
        ...(isInvoiced ? [["COMPLETED", "INVOICED"]] : []),
      ]) {
        await c.query(
          `INSERT INTO job_status_history (tenant_id, job_id, old_status, new_status, changed_by, changed_at)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [tenantId, jobId, old, nw, old === null ? ownerUserId : techUser.id,
            toTs(new Date(date.getTime() - (5 - (old === null ? 5 : 0)) * 3600000))],
        )
      }

      // Invoice (on invoiced jobs)
      if (isInvoiced) {
        invoiceNum++
        const lines = lineItemsForJob(jobType)
        let subtotal = 0
        const lineRows: { pbId: string; desc: string; qty: number; price: number; total: number }[] = []
        for (const l of lines) {
          const pbId = pbIds.get(l.pbName)!
          const price = PRICE_BOOK.find((p) => p.name === l.pbName)!.price
          const total = round2(l.qty * price)
          subtotal += total
          lineRows.push({ pbId, desc: l.pbName, qty: l.qty, price, total })
        }
        subtotal = round2(subtotal)
        const tax = round2(subtotal * 0.08)
        const total = round2(subtotal + tax)

        // Determine invoice status and age for AR aging
        let invStatus: string
        const ageInDays = daysBack
        if (j < 120) { invStatus = "PAID" }
        else if (j < 135) { invStatus = "PARTIALLY_PAID" }
        else if (j < 145) { invStatus = "SENT" }  // Some will be 30/60/90+ days old
        else if (j < 150) { invStatus = "VOID" }
        else { invStatus = "PAID" }

        const invNum = `INV-${String(invoiceNum).padStart(4, "0")}`
        const ir = await c.query(
          `INSERT INTO invoices (tenant_id, job_id, customer_id, invoice_number, status, subtotal, tax_amount, total, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING invoice_id`,
          [tenantId, jobId, cust.id, invNum, invStatus, subtotal, tax, total, toTs(date), toTs(date)],
        )
        const invId = ir.rows[0].invoice_id

        for (const l of lineRows) {
          await c.query(
            `INSERT INTO invoice_line_items (invoice_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [invId, tenantId, l.pbId, l.desc, l.qty, l.price, l.total],
          )
        }

        // Payment
        if (invStatus === "PAID") {
          const methods = ["CARD","CARD","CARD","CHECK","CHECK","CASH","ACH"]
          await c.query(
            `INSERT INTO payments (tenant_id, invoice_id, amount, payment_method, captured_at, received_on, recorded_by)
             VALUES ($1,$2,$3,$4,$5,$5::timestamptz::date,$6)`,
            [tenantId, invId, total, pick(methods), toTs(daysAgo(daysBack - between(0, 3))), ownerUserId],
          )
        } else if (invStatus === "PARTIALLY_PAID") {
          const partial = round2(total * 0.6)
          await c.query(
            `INSERT INTO payments (tenant_id, invoice_id, amount, payment_method, captured_at, received_on, recorded_by)
             VALUES ($1,$2,$3,$4,$5,$5::timestamptz::date,$6)`,
            [tenantId, invId, partial, pick(["CARD","CHECK"]), toTs(daysAgo(daysBack - 1)), ownerUserId],
          )
        }
      }

      // Job notes (on ~30 completed jobs)
      if (j < 30) {
        const numNotes = between(1, 3)
        for (let n = 0; n < numNotes; n++) {
          await c.query(
            `INSERT INTO job_notes (tenant_id, job_id, created_by, note_text, created_at)
             VALUES ($1,$2,$3,$4,$5)`,
            [tenantId, jobId, techUser.id, pick(TECH_NOTES), toTs(date)],
          )
        }
      }
    }

    // 25 recent/active jobs
    const ACTIVE_STATUSES = ["UNSCHEDULED","UNSCHEDULED","UNSCHEDULED","UNSCHEDULED","UNSCHEDULED",
      "SCHEDULED","SCHEDULED","SCHEDULED","SCHEDULED","SCHEDULED",
      "SCHEDULED","SCHEDULED","SCHEDULED","SCHEDULED","SCHEDULED",
      "EN_ROUTE","EN_ROUTE", "IN_PROGRESS","IN_PROGRESS","IN_PROGRESS",
      "COMPLETED","COMPLETED","COMPLETED","COMPLETED","COMPLETED"]
    for (let j = 0; j < 25; j++) {
      const status = ACTIVE_STATUSES[j]
      const futDays = status === "UNSCHEDULED" ? 0 : between(1, 14)  // start from day 1, not 0
      const date = status === "COMPLETED" ? daysAgo(between(1, 5)) : daysFromNow(futDays)
      const jobType = jobTypeForMonth(date.getUTCMonth())
      const priority = priorityFor(jobType)
      const cust = customers[j % customers.length]
      const equip = equipList.filter((e) => e.custId === cust.id)
      const eqId = equip.length ? pick(equip).id : null

      const jr = await c.query(
        `INSERT INTO jobs (tenant_id, customer_id, location_id, equipment_id, job_type, description, priority, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING job_id`,
        [tenantId, cust.id, cust.locId, eqId, jobType, `${jobType} for ${cust.name}`, priority, status],
      )
      const jobId = jr.rows[0].job_id
      jobRecords.push({ id: jobId, custId: cust.id, type: jobType, status, date })

      if (status !== "UNSCHEDULED") {
        const preferredTech = j % techs.length
        const slotInfo = findSlot(preferredTech, date)
        if (slotInfo) {
          const apptStatus = status === "EN_ROUTE" ? "EN_ROUTE" : status === "IN_PROGRESS" ? "ON_SITE" : status === "COMPLETED" ? "COMPLETED" : "SCHEDULED"
          try {
            await c.query("SAVEPOINT appt_check")
            await c.query(
              `INSERT INTO appointments (tenant_id, job_id, technician_id, time_range, status)
               VALUES ($1,$2,$3,tstzrange($4,$5),$6)`,
              [tenantId, jobId, techs[slotInfo.techIdx], toTs(slotInfo.start), toTs(slotInfo.end), apptStatus],
            )
            await c.query("RELEASE SAVEPOINT appt_check")
          } catch (e: unknown) {
            await c.query("ROLLBACK TO SAVEPOINT appt_check")
            const pgErr = e as { code?: string }
            if (pgErr.code === "23P01") {
              console.warn(`  skip appt for active job ${j} (slot conflict)`)
            } else throw e
          }
        }
      }

      // Work orders on some recent jobs
      if (j < 20) {
        woNum++
        const woStatus = j < 3 ? "DRAFT" : j < 8 ? "SENT" : j < 18 ? "APPROVED" : "DECLINED"
        const lines = lineItemsForJob(jobType)
        let subtotal = 0
        for (const l of lines) {
          const price = PRICE_BOOK.find((p) => p.name === l.pbName)!.price
          subtotal += round2(l.qty * price)
        }
        subtotal = round2(subtotal)
        const tax = round2(subtotal * 0.08)
        const total = round2(subtotal + tax)
        const woNumber = `WO-${String(woNum).padStart(4, "0")}`

        const terms = `I authorize Apex HVAC to perform the work described in ${woNumber} at the price(s) listed below (total $${total.toFixed(2)}, including estimated tax). I understand this constitutes an agreement to pay this amount upon completion of the work.`
        const wr = await c.query(
          `INSERT INTO work_orders (tenant_id, job_id, customer_id, work_order_number, status, subtotal, tax_amount, total, terms_text,
            ${woStatus === "APPROVED" ? "signature_image, approved_by_name, approved_at," : ""} created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,${woStatus === "APPROVED" ? "$10,$11,now()," : ""} $${woStatus === "APPROVED" ? "12" : "10"})
           RETURNING work_order_id`,
          woStatus === "APPROVED"
            ? [tenantId, jobId, cust.id, woNumber, woStatus, subtotal, tax, total, terms,
                "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
                cust.name, ownerUserId]
            : [tenantId, jobId, cust.id, woNumber, woStatus, subtotal, tax, total, terms, ownerUserId],
        )
        const woId = wr.rows[0].work_order_id

        for (const l of lines) {
          const pbId = pbIds.get(l.pbName)!
          const price = PRICE_BOOK.find((p) => p.name === l.pbName)!.price
          await c.query(
            `INSERT INTO work_order_line_items (work_order_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [woId, tenantId, pbId, l.pbName, l.qty, price, round2(l.qty * price)],
          )
        }
      }
    }

    await c.query("COMMIT")

    // ── Post-seed assertions ──
    const counts = await c.query(`SELECT
      (SELECT count(*)::int FROM customers) AS customers,
      (SELECT count(*)::int FROM jobs) AS jobs,
      (SELECT count(*)::int FROM equipment) AS equipment,
      (SELECT count(*)::int FROM service_agreements) AS agreements,
      (SELECT count(*)::int FROM agreement_visits) AS visits,
      (SELECT count(*)::int FROM invoices) AS invoices,
      (SELECT count(*)::int FROM payments) AS payments,
      (SELECT count(*)::int FROM job_notes) AS notes,
      (SELECT count(*)::int FROM job_status_history) AS history,
      (SELECT count(*)::int FROM work_orders) AS work_orders,
      (SELECT count(*)::int FROM price_book_items) AS price_book,
      (SELECT count(*)::int FROM technicians) AS technicians
    `)
    console.log("\nSeed complete:")
    console.table(counts.rows[0])

    // Financial reconciliation
    const fin = await c.query(`SELECT
      (SELECT COALESCE(SUM(total), 0)::numeric FROM invoices WHERE status = 'PAID') AS paid_total,
      (SELECT COALESCE(SUM(amount), 0)::numeric FROM payments) AS payment_total
    `)
    const { paid_total, payment_total } = fin.rows[0]
    console.log(`Financial check: invoices marked PAID total $${paid_total}, payments total $${payment_total}`)

    console.log(`\nDemo logins (${userDefs.map((u) => u.sf).join(", ")}) all use password: ${demoPassword}`)
    console.log("Owner login is 'ray'. Change it from Account → Change password.")

  } catch (e) {
    await c.query("ROLLBACK").catch(() => {})
    throw e
  } finally {
    await c.end()
  }
}

main().catch((e) => { console.error("seed failed:", e.message, e.stack); process.exit(1) })
