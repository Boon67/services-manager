-- 001: Equipment tracking — HVAC units installed at service locations.
-- Idempotent: safe to re-run.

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

-- Link jobs to the equipment they service (nullable — existing jobs have none).
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS equipment_id UUID REFERENCES equipment(equipment_id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_jobs_equipment ON jobs(equipment_id) WHERE equipment_id IS NOT NULL;
