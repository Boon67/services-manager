> **Historical.** This describes the original Snowflake App Runtime deployment. The app now runs self-hosted on a Raspberry Pi with local PostgreSQL and username/password auth; see README.md. The Snowflake-specific notes below (PATs, SPCS ingress, network policy) no longer apply.

# Services Manager — Demo Status

**Live demo URL:** https://nofmn2pb-sfsenorthamerica-tboon-aws2.snowflakecomputing.app
(browser SSO — sign in with a Snowflake identity mapped in the `users` table)

**Account:** OREGON (`SFSENORTHAMERICA-TBOON_AWS2`), app service
`SERVICES_MANAGER_APP.CORE.SERVICES_MANAGER`, Postgres instance
`SERVICES_MANAGER_PG`. Redeploy with `cd web && snow app deploy -c OREGON --role SYSADMIN`.
The original OHIO deployment (`ecj5eh-...-aws1`) and its Postgres instance no
longer exist; everything was re-provisioned on OREGON on 2026-11-07 from
`db/schema.sql` + `db/scripts/seed.ts`, so earlier demo data is gone.

## What's real and demo-ready

- **Real persistent backend.** Snowflake Postgres instance `SERVICES_MANAGER_PG`
  (not a mock, not SQLite) with a 12-table schema (including `work_orders` and
  `work_order_line_items`) and a seeded "Apex HVAC" demo tenant: 15 customers,
  3 technicians, 8 jobs, 6 appointments, invoices, and mock payments.
- **Real deployment.** The web console is a genuine Snowflake App Runtime
  (SPCS `APPLICATION SERVICE`) app, deployed via `snow app deploy` — not a
  locally-run dev server pretending to be one.
- **Double-booking protection is real, not aspirational.** The `appointments`
  table's GIST exclusion constraint was load-tested with 500 concurrent
  threads before any application code was written; it holds under contention
  (occasionally surfacing as a retryable deadlock rather than a clean
  rejection — the API layer catches the clean case, code `23P01`, and returns
  a 409; a deadlock on `23P01`'s sibling path would surface as a 500 today,
  which is a known, documented gap, not a silent one).
- **Unified auth architecture, proven end-to-end.** One deployed app serves
  both audiences:
  - **Web (dispatcher/owner):** browser SSO → Snowflake OAuth → caller's
    identity resolved via `CURRENT_USER()`.
  - **Mobile (technician):** Snowflake Programmatic Access Token in the
    `Authorization: Snowflake Token="..."` header → same caller's-rights code
    path, same identity resolution, same Postgres data.
  Both were verified against the live deployed endpoint, not just locally:
  `GET /api/jobs`, `/api/technicians`, `/api/pricebook`, `/api/customers`,
  `/api/dashboard` all return real data over PAT auth, and `PATCH /api/jobs`
  (the mobile app's core technician action — advancing job status) was
  exercised end-to-end against the live app and confirmed to write to
  Postgres.
- **Real Flutter app**, scaffolded with `flutter create` (not hand-rolled
  boilerplate), `flutter analyze` clean, and **verified running on a real iOS
  Simulator** (iPhone 17, iOS 27) after Xcode + CocoaPods were installed —
  built successfully (first cold build ~8.5 minutes for Xcode/SPM setup) and
  confirmed rendering real job data from the live Postgres-backed API.
  Screens: My Day (job list, including en-route and in-progress jobs) → Job
  Detail (tap-to-call customer; confirmed status transitions: SCHEDULED →
  EN_ROUTE → IN_PROGRESS → COMPLETED) → Price Book (read-only lookup), plus
  a Work Order screen (itemized lines and totals, removable draft lines,
  capture the customer's drawn signature or record a decline) reachable from
  Job Detail's toolbar. After the OREGON move it was re-run on the iOS
  Simulator (iPhone 17, iOS 27) against the live deployment with its PAT and
  confirmed loading live job data.
- **Web console covers the full Starter-tier core loop**: Dispatch Board
  (log new jobs, assign, reschedule, cancel; conflict-checked; filter by
  status; emergencies sorted first; auto-refreshes), Customers (create with a
  first service location; search), Price Book, Work Orders (expandable line
  items, "Create invoice" on approved ones), Invoices (one-click invoice from
  an approved work order; manual lines only for jobs without one; partial and
  check/cash payments with balance due), Owner Dashboard (revenue this week,
  jobs completed, open AR net of payments, upcoming appointments).
- **Server-side guardrails.** Job status follows an explicit state machine
  (no skipping steps, no setting INVOICED by hand, cancelled/invoiced jobs are
  terminal). Role checks on every write: technicians advance their jobs and
  run work orders; dispatch/office create and schedule jobs and customers;
  only office manager/owner invoice, take payments, or see the dashboard.
  Every write is scoped to the caller's tenant. A job can be invoiced once,
  only when COMPLETED; price-book prices are re-read server-side; payments
  can't exceed the balance due. Verified live: 18 technician-side checks via
  PAT against the deployed app, 20 owner-side checks against the same
  database (`web/scripts/verify-live.cjs`, `web/scripts/verify-owner.cjs`).
- **Work orders — priced, signed customer authorization before invoicing.**
  A technician builds an itemized work order (parts/services priced from the
  price book) for a job, then gets the customer to draw their signature and
  type their name on the technician's phone. Once signed, the work order is
  immutable (the API rejects further line-item edits) and the job's
  eventual invoice is blocked (`409`) until that work order is `APPROVED`.
  Verified end-to-end against the **live deployed app**, not just locally:
  create work order → attempt to invoice (blocked, 409) → approve with a
  signature → invoice succeeds and is linked back to the work order.
  See "What's explicitly deferred" below for the legal-rigor and
  remote-signing caveats.

## What's explicitly deferred (told to the user up front, not discovered by them)

- **Real payments are not wired up.** "Mock card" payments write a real row
  and advance the invoice to PARTIALLY_PAID or PAID by balance — there is no
  Stripe integration. This was an explicit, agreed scope cut for this demo
  phase.
- **10DLC / SMS notifications are not built.** Also an explicit, agreed scope
  cut.
- **iOS Simulator / physical device builds require Xcode** (not just Command
  Line Tools) — this is now installed and confirmed working (CocoaPods was
  also needed and has been installed). First cold build takes several
  minutes; subsequent builds and hot reload are fast.
- **Postgres network policy is demo-scoped, not production-scoped.** The
  ingress rule was widened to `0.0.0.0/0` because Snowpark Container Services'
  egress IPs are dynamically NAT'd and not published as a fixed range. The
  instance still requires a real username/password (via a Snowflake Secret,
  never exposed in app code); this is an acceptable posture for a demo
  database with synthetic data, not for a database holding real customer
  data.
- **Offline-first mobile sync is not built.** The Flutter app is online-only
  by design for this phase (this was corrected earlier in the project's
  planning: background location was found not to be a real justification for
  Flutter; local caching/offline-write-queueing was identified as a
  legitimate future justification but was explicitly scoped out of this demo
  build).
- **Deadlock-on-double-booking retry is not implemented in the API layer.**
  The concurrency spike found that extreme contention can surface as a
  Postgres deadlock in addition to the clean exclusion-violation path; only
  the clean path (`23P01`) is caught today. Low risk for a live demo
  (unlikely to hit that race by hand), but a real gap before any real
  concurrent multi-dispatcher usage.
- **RBAC is app-level, not Postgres-level.** Role checks (`assertRole`) happen
  in the Next.js API routes based on the `users.role` lookup — there is no
  Postgres row-level security. Fine for a single demo tenant; would need
  hardening for multi-tenant production use.
- **Work order signature capture is a good-practice demo, not a compliant
  e-signature product.** It snapshots the exact terms text, a drawn
  signature image, a typed name, and a server timestamp at the moment of
  approval — but it has not been reviewed by counsel and does not implement
  ESIGN Act / UETA compliance requirements (e.g. consent-to-electronic-
  records disclosures, tamper-evident audit trails, identity verification
  beyond a typed name). Treat it as a realistic demo of the *pattern*, not
  as something to put in front of real customers for real legal effect
  without a compliance review.
- **Remote-link signing (customer's own device) is deferred, not built.**
  The original ask was for the customer to approve via an emailed/texted
  link on their own phone. That's not possible with this architecture as
  deployed: Snowflake App Runtime / SPCS `APPLICATION SERVICE` ingress has
  no anonymous-access mode — every request, even to a service spec'd
  `public: true`, must carry an authenticated Snowflake identity (browser
  SSO, PAT, or key-pair-exchanged OAuth). A customer has no Snowflake
  identity, so they cannot be a caller of this app today. Signing is
  in-person on the technician's device instead. The data model is already
  future-proofed for remote-link signing if this constraint is later
  worked around (a second, differently-secured public endpoint; a
  short-lived signed URL service in front of SPCS; etc.): `work_orders` has
  unused `approval_channel` (`IN_PERSON` / `REMOTE_LINK`) and `signing_token`
  columns reserved for that flow.

## Identities in this demo

| Persona | Role | Auth | Snowflake identity |
|---|---|---|---|
| Ray Fontaine | Owner | Browser SSO (local dev and deployed) | `DEPLOY_USER` |
| Dana Whitcombe | Dispatcher | — (not yet mapped for live login) | `DEMO_DISPATCHER` |
| Marcus Nguyen | Technician | PAT (mobile) | `SERVICES_MANAGER_TECH_DEMO` |

To demo as Ray Fontaine (Owner), open the deployed URL above and sign in as
`DEPLOY_USER` on the OREGON account.
To demo the mobile app, run it with the deployed flag and the PAT saved at
`~/.snowflake/services_manager_tech_pat.txt` (expires after 30 days; the
technician user's network policy only allows this machine's public IP):

```
flutter run --dart-define=SM_USE_DEPLOYED=true \
  --dart-define=SM_PAT="$(cat ~/.snowflake/services_manager_tech_pat.txt)"
```

Note: the demo work order WO-0001 (Maria Chen) was created by the live
verification script, so its "signature" is a 1×1 placeholder image signed
by "Verify Script" — create a fresh one on the phone for a real demo.
