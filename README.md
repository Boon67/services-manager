# Services Manager — Apex HVAC

A full-stack field service management platform for a residential and light-commercial HVAC company, deployed as a [Snowflake App Runtime](https://docs.snowflake.com/en/developer-guide/snowflake-apps/about-snowflake-apps) application with a Snowflake Postgres backend.

**Live demo:** [nofmn2pb-sfsenorthamerica-tboon-aws2.snowflakecomputing.app](https://nofmn2pb-sfsenorthamerica-tboon-aws2.snowflakecomputing.app)

## What it does

| Persona | Platform | Capabilities |
|---------|----------|-------------|
| **Owner / Office Manager** | Web console | Dispatch board (create, assign, reschedule, cancel jobs), calendar scheduling (day/week/month views), customer CRM with equipment ontology, maintenance agreements (Gold/Silver/Bronze tiers), work orders, invoicing with partial payments, reporting dashboard with charts |
| **Technician** | Flutter mobile app (iOS) | Daily job list, job status transitions, work order builder, customer signature capture, job notes with photo capture, schedule timeline, tap-to-call customer |

## Architecture

```
┌──────────────────────────────────────────────────────┐
│                 Snowflake Account                     │
│  ┌──────────────┐  ┌──────────────┐  ┌────────────┐ │
│  │  Application  │  │  Snowflake   │  │  Snowflake │ │
│  │  Service      │──│  Postgres    │  │  Identity  │ │
│  │  (Next.js)    │  │  (20 tables) │  │  (SSO/PAT) │ │
│  └──────┬───────┘  └──────────────┘  └────────────┘ │
│         │ HTTPS                                       │
└─────────┼────────────────────────────────────────────┘
          │
    ┌─────┴─────┐
    │           │
 Browser    Flutter
 (Owner)    (Technician)
```

- **Web console**: Next.js 16 with React Query, shadcn/ui, Tailwind CSS, Recharts
- **Mobile app**: Flutter with Dart, targeting iOS (iPhone)
- **Backend**: Next.js API routes → Snowflake Postgres (ACID transactions, GIST exclusion constraints for double-booking prevention)
- **Auth**: Snowflake caller's-rights identity — browser SSO for the web console, Programmatic Access Token for the mobile app
- **Deployment**: `snow app deploy` via the Snowflake CLI

## Project structure

```
services_manager/
├── db/
│   ├── schema.sql              # Canonical 20-table schema
│   ├── migrations/             # Ordered, idempotent migration files
│   └── seed_apex_hvac.sql      # Original seed (replaced by scripts/seed.ts)
├── web/                        # Next.js web console
│   ├── app/                    # Pages and API routes
│   │   ├── page.tsx            # Dispatch board
│   │   ├── schedule/           # Calendar scheduling (day/week/month)
│   │   ├── customers/          # Customer list + [id] detail with ontology
│   │   ├── agreements/         # Maintenance program management
│   │   ├── work-orders/        # Work order management
│   │   ├── invoices/           # Invoicing with partial payments
│   │   ├── dashboard/          # Reporting with charts
│   │   ├── pricebook/          # Price book
│   │   └── api/                # 18 API route files
│   ├── lib/
│   │   ├── auth.ts             # Snowflake identity → app RBAC
│   │   ├── db.ts               # Postgres connection pool
│   │   ├── pricing.ts          # Shared server-authoritative pricing
│   │   └── snowflake.ts        # Snowflake SDK wrapper
│   ├── scripts/
│   │   ├── seed.ts             # Deterministic demo data generator
│   │   ├── migrate.cjs         # Migration runner
│   │   └── verify-*.cjs        # Live deployment verification
│   └── app.yml                 # SAR deployment manifest
└── mobile/                     # Flutter mobile app
    └── lib/
        ├── main.dart           # App entry with bottom nav
        ├── api_client.dart     # HTTP client with PAT auth
        ├── models.dart         # Dart data models
        └── screens/            # 6 screens
```

## Demo data

The seed generator (`web/scripts/seed.ts`) creates a deterministic dataset for "Apex HVAC" in Springfield:

| Entity | Count |
|--------|------:|
| Customers | 55 (45 residential, 10 commercial) |
| Equipment | 106 (AC units, furnaces, heat pumps, RTUs; R-22/R-410A/R-454B) |
| Jobs (6 months) | 205 |
| Appointments | 200+ |
| Service agreements | 15 (Gold/Silver/Bronze tiers) |
| Invoices | 148 |
| Price book items | 20 (industry-accurate installed pricing) |
| Technicians | 5 (differentiated: service, maintenance, install, apprentice) |

## Running locally

### Web console
```bash
cd web
npm install
# Set Postgres connection in .env.local (see app.yml for the variable names)
SNOWFLAKE_CONNECTION_NAME=<your-connection> npm run dev
```

### Mobile app
```bash
cd mobile
flutter pub get
flutter run                                              # iOS simulator
flutter run --dart-define=SM_USE_DEPLOYED=true \          # against live app
  --dart-define=SM_PAT="$(cat ~/.snowflake/pat.txt)"
```

### Deploying to Snowflake
```bash
cd web
snow app deploy -c <connection> --role SYSADMIN
```

## Key features

- **Double-booking prevention**: Postgres GIST exclusion constraint on appointments, load-tested with 500 concurrent threads
- **Job status state machine**: enforced server-side transitions (no skipping steps, no backward movement)
- **Role-based access**: technicians can advance jobs and create work orders; only office staff can invoice, take payments, and see the dashboard
- **Customer ontology**: equipment → service location → customer → agreements → jobs → invoices with lifetime value
- **Maintenance programs**: configurable tiers with auto-generated seasonal visits, member pricing discounts on parts
- **Signature capture**: in-person drawn signature on the technician's phone with immutable snapshot
- **Reporting**: revenue trends, AR aging (30/60/90+), technician utilization, maintenance pipeline

## Built with

[Snowflake CoCo](https://docs.snowflake.com/en/user-guide/cortex-code/cortex-code) (Cortex Code)
