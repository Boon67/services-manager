-- Services Manager: Starter tier schema
-- Applied to a Snowflake Postgres instance (real OLTP store, validated for
-- exclusion-constraint-based double-booking prevention in the backend spike).

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS tenants (
    tenant_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    company_name TEXT NOT NULL,
    subdomain TEXT UNIQUE NOT NULL,
    plan_tier TEXT NOT NULL DEFAULT 'STARTER' CHECK (plan_tier IN ('STARTER', 'GROWTH', 'PRO')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS users (
    user_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    username TEXT UNIQUE, -- login name (matched case-insensitively); see migration 008 for auth columns
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('TECHNICIAN', 'DISPATCHER', 'OFFICE_MANAGER', 'OWNER')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_users_tenant ON users(tenant_id);

CREATE TABLE IF NOT EXISTS technicians (
    technician_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    user_id UUID NOT NULL REFERENCES users(user_id),
    skills TEXT[] NOT NULL DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_technicians_tenant ON technicians(tenant_id);

CREATE TABLE IF NOT EXISTS customers (
    customer_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    name TEXT NOT NULL,
    customer_type TEXT NOT NULL DEFAULT 'RESIDENTIAL' CHECK (customer_type IN ('RESIDENTIAL', 'COMMERCIAL')),
    primary_phone TEXT,
    email TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customers_tenant ON customers(tenant_id);

CREATE TABLE IF NOT EXISTS service_locations (
    location_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    address TEXT NOT NULL,
    access_notes TEXT,
    hazard_notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_locations_tenant ON service_locations(tenant_id);
CREATE INDEX IF NOT EXISTS idx_locations_customer ON service_locations(customer_id);

CREATE TABLE IF NOT EXISTS price_book_items (
    price_book_item_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    name TEXT NOT NULL,
    description TEXT,
    item_type TEXT NOT NULL DEFAULT 'LABOR' CHECK (item_type IN ('LABOR', 'PART', 'FLAT_RATE')),
    unit_price NUMERIC(10, 2) NOT NULL,
    taxable BOOLEAN NOT NULL DEFAULT true,
    is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE INDEX IF NOT EXISTS idx_pricebook_tenant ON price_book_items(tenant_id);

CREATE TABLE IF NOT EXISTS jobs (
    job_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    location_id UUID NOT NULL REFERENCES service_locations(location_id),
    job_type TEXT NOT NULL,
    description TEXT,
    priority TEXT NOT NULL DEFAULT 'STANDARD' CHECK (priority IN ('EMERGENCY', 'URGENT', 'STANDARD', 'FLEXIBLE')),
    status TEXT NOT NULL DEFAULT 'UNSCHEDULED' CHECK (status IN
        ('UNSCHEDULED', 'SCHEDULED', 'EN_ROUTE', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'INVOICED')),
    equipment_id UUID, -- populated when the job services a specific unit; FK added after equipment table
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_jobs_tenant ON jobs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_jobs_customer ON jobs(customer_id);
CREATE INDEX IF NOT EXISTS idx_jobs_equipment ON jobs(equipment_id) WHERE equipment_id IS NOT NULL;

-- The exclusion constraint validated in the backend spike: prevents double-booking
-- a technician for overlapping time ranges within the same tenant.
CREATE TABLE IF NOT EXISTS appointments (
    appointment_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id),
    technician_id UUID NOT NULL REFERENCES technicians(technician_id),
    time_range TSTZRANGE NOT NULL,
    status TEXT NOT NULL DEFAULT 'SCHEDULED' CHECK (status IN
        ('SCHEDULED', 'EN_ROUTE', 'ON_SITE', 'COMPLETED', 'CANCELLED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Cancelled appointments keep their original time for history but no
    -- longer hold the slot, so a job can be rescheduled onto the same tech.
    CONSTRAINT appointments_no_overlap EXCLUDE USING GIST
        (tenant_id WITH =, technician_id WITH =, time_range WITH &&)
        WHERE (status <> 'CANCELLED')
);
CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON appointments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_appointments_job ON appointments(job_id);

-- Work orders: a priced, itemized estimate tied to a job that a customer
-- authorizes before the job can be invoiced. Signing happens in person, on
-- the technician's phone (see mobile/lib/screens/signature_capture_screen.dart) —
-- not a remote link — because Snowflake App Runtime/SPCS ingress has no
-- anonymous-access mode and customers cannot be Snowflake identities.
-- `approval_channel` and `signing_token` are reserved for a future
-- remote-link flow and are unused today.
--
-- This is a "good-practice" signature capture (immutable snapshot of terms +
-- drawn signature + typed name + timestamp), NOT a lawyer-reviewed,
-- ESIGN Act/UETA-compliant e-signature implementation. See DEMO_STATUS.md.
CREATE TABLE IF NOT EXISTS work_orders (
    work_order_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    work_order_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN
        ('DRAFT', 'SENT', 'APPROVED', 'DECLINED')),
    subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total NUMERIC(10, 2) NOT NULL DEFAULT 0,
    terms_text TEXT,
    signature_image TEXT,
    approved_by_name TEXT,
    approved_at TIMESTAMPTZ,
    approval_channel TEXT NOT NULL DEFAULT 'IN_PERSON' CHECK (approval_channel IN
        ('IN_PERSON', 'REMOTE_LINK')),
    signing_token TEXT UNIQUE,
    created_by UUID REFERENCES users(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, work_order_number)
);
CREATE INDEX IF NOT EXISTS idx_workorders_tenant ON work_orders(tenant_id);
CREATE INDEX IF NOT EXISTS idx_workorders_job ON work_orders(job_id);

CREATE TABLE IF NOT EXISTS work_order_line_items (
    line_item_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    work_order_id UUID NOT NULL REFERENCES work_orders(work_order_id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    price_book_item_id UUID REFERENCES price_book_items(price_book_item_id),
    description TEXT NOT NULL,
    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
    unit_price NUMERIC(10, 2) NOT NULL,
    line_total NUMERIC(10, 2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wolineitems_workorder ON work_order_line_items(work_order_id);

CREATE TABLE IF NOT EXISTS invoices (
    invoice_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    work_order_id UUID REFERENCES work_orders(work_order_id),
    invoice_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN
        ('DRAFT', 'SENT', 'PARTIALLY_PAID', 'PAID', 'VOID')),
    subtotal NUMERIC(10, 2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(10, 2) NOT NULL DEFAULT 0,
    total NUMERIC(10, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, invoice_number)
);
CREATE INDEX IF NOT EXISTS idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_invoices_job ON invoices(job_id);

CREATE TABLE IF NOT EXISTS invoice_line_items (
    line_item_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    invoice_id UUID NOT NULL REFERENCES invoices(invoice_id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    price_book_item_id UUID REFERENCES price_book_items(price_book_item_id),
    description TEXT NOT NULL,
    quantity NUMERIC(10, 2) NOT NULL DEFAULT 1,
    unit_price NUMERIC(10, 2) NOT NULL,
    line_total NUMERIC(10, 2) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lineitems_invoice ON invoice_line_items(invoice_id);

-- Mock payment capture only. No real processor is wired up yet (Stripe/10DLC
-- tabled per product decision). This table exists so the invoice state machine
-- and owner dashboard revenue numbers are real, even though the "payment" here
-- never touches an actual card network.
CREATE TABLE IF NOT EXISTS payments (
    payment_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    invoice_id UUID NOT NULL REFERENCES invoices(invoice_id),
    amount NUMERIC(10, 2) NOT NULL,
    payment_method TEXT NOT NULL DEFAULT 'MOCK' CHECK (payment_method IN ('MOCK', 'CARD', 'CHECK', 'CASH')),
    captured_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);

-- ============================================================
-- Equipment, agreements, notes, and history (Phase 1 overhaul)
-- ============================================================

CREATE TABLE IF NOT EXISTS equipment (
    equipment_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    location_id UUID NOT NULL REFERENCES service_locations(location_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    equipment_type TEXT NOT NULL CHECK (equipment_type IN (
        'AC_UNIT', 'FURNACE', 'HEAT_PUMP', 'BOILER', 'MINI_SPLIT',
        'THERMOSTAT', 'AIR_HANDLER', 'ROOFTOP_UNIT', 'IAQ_SYSTEM', 'OTHER')),
    manufacturer TEXT,
    model TEXT,
    serial_number TEXT,
    tonnage NUMERIC(4, 1),
    seer_afue_rating NUMERIC(4, 1),
    refrigerant_type TEXT CHECK (refrigerant_type IN ('R-22', 'R-410A', 'R-454B', 'R-32', 'NONE', 'OTHER')),
    install_date DATE,
    warranty_expires DATE,
    last_service_date DATE,
    location_on_site TEXT CHECK (location_on_site IN (
        'ATTIC', 'BASEMENT', 'CLOSET', 'CRAWLSPACE', 'GARAGE',
        'ROOFTOP', 'OUTDOOR', 'UTILITY_ROOM', 'OTHER')),
    condition TEXT NOT NULL DEFAULT 'GREEN' CHECK (condition IN ('GREEN', 'YELLOW', 'RED')),
    recommend_replacement BOOLEAN NOT NULL DEFAULT false,
    replacement_reason TEXT,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_equipment_tenant_location ON equipment(tenant_id, location_id);
CREATE INDEX IF NOT EXISTS idx_equipment_tenant_customer ON equipment(tenant_id, customer_id);

-- Now add the FK from jobs to equipment (the column was added above without the FK
-- because equipment didn't exist yet at that point in the file).
ALTER TABLE jobs ADD CONSTRAINT fk_jobs_equipment FOREIGN KEY (equipment_id)
    REFERENCES equipment(equipment_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS agreement_tiers (
    tier_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    name TEXT NOT NULL,
    visits_per_year INT NOT NULL DEFAULT 2,
    discount_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
    annual_price NUMERIC(10, 2) NOT NULL,
    includes_diagnostic BOOLEAN NOT NULL DEFAULT false,
    includes_no_overtime BOOLEAN NOT NULL DEFAULT false,
    priority_scheduling BOOLEAN NOT NULL DEFAULT true,
    display_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agreement_tiers_tenant ON agreement_tiers(tenant_id);

CREATE TABLE IF NOT EXISTS service_agreements (
    agreement_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    tier_id UUID NOT NULL REFERENCES agreement_tiers(tier_id),
    agreement_number TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN
        ('ACTIVE', 'EXPIRED', 'CANCELLED', 'PENDING_RENEWAL')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    auto_renew BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES users(user_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, agreement_number),
    CHECK (end_date > start_date)
);
CREATE INDEX IF NOT EXISTS idx_agreements_tenant ON service_agreements(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agreements_customer ON service_agreements(tenant_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_agreements_status ON service_agreements(tenant_id, status);

CREATE TABLE IF NOT EXISTS agreement_visits (
    visit_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    agreement_id UUID NOT NULL REFERENCES service_agreements(agreement_id) ON DELETE CASCADE,
    job_id UUID REFERENCES jobs(job_id) ON DELETE SET NULL,
    scheduled_month DATE NOT NULL,
    visit_type TEXT NOT NULL DEFAULT 'ANNUAL' CHECK (visit_type IN ('SPRING_AC', 'FALL_HEAT', 'ANNUAL')),
    status TEXT NOT NULL DEFAULT 'UPCOMING' CHECK (status IN ('UPCOMING', 'SCHEDULED', 'COMPLETED', 'SKIPPED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (agreement_id, scheduled_month)
);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_tenant ON agreement_visits(tenant_id);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_agreement ON agreement_visits(agreement_id);
CREATE INDEX IF NOT EXISTS idx_agreement_visits_month ON agreement_visits(tenant_id, scheduled_month);

CREATE TABLE IF NOT EXISTS job_notes (
    note_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    created_by UUID REFERENCES users(user_id),
    note_text TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_job_notes_job ON job_notes(job_id, created_at);
CREATE INDEX IF NOT EXISTS idx_job_notes_tenant ON job_notes(tenant_id);

CREATE TABLE IF NOT EXISTS job_status_history (
    history_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    job_id UUID NOT NULL REFERENCES jobs(job_id) ON DELETE CASCADE,
    old_status TEXT,
    new_status TEXT NOT NULL,
    changed_by UUID REFERENCES users(user_id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_job_history_job ON job_status_history(job_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_job_history_tenant ON job_status_history(tenant_id);
