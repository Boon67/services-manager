-- Migration 014: photos of equipment, model/serial plates and sites.
-- Files live in SM_PHOTO_DIR (default /var/lib/services-manager/photos) as
-- <photo_id>.jpg (resized original) and <photo_id>_t.jpg (thumbnail). Files are
-- never modified after upload, which lets backups snapshot them with hard links.

CREATE TABLE IF NOT EXISTS photos (
    photo_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(tenant_id),
    customer_id UUID NOT NULL REFERENCES customers(customer_id),
    location_id UUID NOT NULL REFERENCES service_locations(location_id),
    equipment_id UUID REFERENCES equipment(equipment_id) ON DELETE SET NULL,
    job_id UUID REFERENCES jobs(job_id) ON DELETE SET NULL,
    category TEXT NOT NULL DEFAULT 'EQUIPMENT' CHECK (category IN
        ('EQUIPMENT', 'MODEL_PLATE', 'SITE', 'PROBLEM', 'COMPLETED_WORK', 'OTHER')),
    caption TEXT CHECK (length(caption) <= 500),
    -- From the photo's EXIF data when present.
    taken_at TIMESTAMPTZ,
    camera TEXT,
    gps_lat NUMERIC(9, 6),
    gps_lng NUMERIC(9, 6),
    width INT NOT NULL,
    height INT NOT NULL,
    size_bytes INT NOT NULL,
    original_filename TEXT,
    uploaded_by UUID REFERENCES users(user_id),
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_photos_location ON photos (location_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_customer ON photos (customer_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_photos_equipment ON photos (equipment_id) WHERE equipment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_photos_job ON photos (job_id) WHERE job_id IS NOT NULL;

-- Backups record how many photos their snapshot holds.
ALTER TABLE backups ADD COLUMN IF NOT EXISTS photo_count INT;
