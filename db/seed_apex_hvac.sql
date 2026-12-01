-- Services Manager: demo seed data for "Apex HVAC"
-- Realistic small HVAC business: 3 technicians, ~15 customers, a week of jobs.

DO $$
DECLARE
    v_tenant_id UUID;
    v_owner_id UUID;
    v_dispatcher_id UUID;
    v_tech1_user UUID; v_tech2_user UUID; v_tech3_user UUID;
    v_tech1 UUID; v_tech2 UUID; v_tech3 UUID;
    v_cust UUID; v_loc UUID; v_job UUID;
    v_labor_item UUID; v_filter_item UUID; v_thermostat_item UUID; v_refrigerant_item UUID;
    i INT;
    cust_names TEXT[] := ARRAY[
        'Maria Chen','James Patterson','Linda Osei','Robert Kim','Angela Torres',
        'David Whitfield','Priya Nair','Marcus Reilly','Susan Voss','Tom Halloran',
        'Denise Palmer','Eric Sandoval','Karen Ibarra','Frank Delgado','Naomi Whitaker'
    ];
BEGIN
    INSERT INTO tenants (company_name, subdomain, plan_tier)
    VALUES ('Apex HVAC', 'apex-hvac', 'STARTER')
    RETURNING tenant_id INTO v_tenant_id;

    INSERT INTO users (tenant_id, snowflake_username, email, full_name, role)
    VALUES (v_tenant_id, 'DEMO_OWNER', 'ray@apexhvac.demo', 'Ray Fontaine', 'OWNER')
    RETURNING user_id INTO v_owner_id;

    INSERT INTO users (tenant_id, snowflake_username, email, full_name, role)
    VALUES (v_tenant_id, 'DEMO_DISPATCHER', 'dana@apexhvac.demo', 'Dana Whitcombe', 'DISPATCHER')
    RETURNING user_id INTO v_dispatcher_id;

    INSERT INTO users (tenant_id, snowflake_username, email, full_name, role)
    VALUES (v_tenant_id, 'DEMO_TECH_1', 'marcus@apexhvac.demo', 'Marcus Nguyen', 'TECHNICIAN')
    RETURNING user_id INTO v_tech1_user;
    INSERT INTO technicians (tenant_id, user_id, skills) VALUES (v_tenant_id, v_tech1_user, ARRAY['HVAC', 'Refrigerant']) RETURNING technician_id INTO v_tech1;

    INSERT INTO users (tenant_id, snowflake_username, email, full_name, role)
    VALUES (v_tenant_id, 'DEMO_TECH_2', 'sofia@apexhvac.demo', 'Sofia Reyes', 'TECHNICIAN')
    RETURNING user_id INTO v_tech2_user;
    INSERT INTO technicians (tenant_id, user_id, skills) VALUES (v_tenant_id, v_tech2_user, ARRAY['HVAC']) RETURNING technician_id INTO v_tech2;

    INSERT INTO users (tenant_id, snowflake_username, email, full_name, role)
    VALUES (v_tenant_id, 'DEMO_TECH_3', 'wyatt@apexhvac.demo', 'Wyatt Brooks', 'TECHNICIAN')
    RETURNING user_id INTO v_tech3_user;
    INSERT INTO technicians (tenant_id, user_id, skills) VALUES (v_tenant_id, v_tech3_user, ARRAY['HVAC', 'Electrical']) RETURNING technician_id INTO v_tech3;

    INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price)
    VALUES (v_tenant_id, 'Standard Labor (per hour)', 'Standard HVAC service labor', 'LABOR', 95.00)
    RETURNING price_book_item_id INTO v_labor_item;
    INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price)
    VALUES (v_tenant_id, 'Air Filter (16x20x1)', 'Standard pleated air filter', 'PART', 18.50)
    RETURNING price_book_item_id INTO v_filter_item;
    INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price)
    VALUES (v_tenant_id, 'Smart Thermostat Install', 'Customer-supplied or stocked smart thermostat, installed', 'FLAT_RATE', 225.00)
    RETURNING price_book_item_id INTO v_thermostat_item;
    INSERT INTO price_book_items (tenant_id, name, description, item_type, unit_price)
    VALUES (v_tenant_id, 'Refrigerant Recharge (R-410A, per lb)', 'R-410A refrigerant recharge', 'PART', 65.00)
    RETURNING price_book_item_id INTO v_refrigerant_item;

    FOR i IN 1..array_length(cust_names, 1) LOOP
        INSERT INTO customers (tenant_id, name, customer_type, primary_phone, email)
        VALUES (
            v_tenant_id, cust_names[i],
            CASE WHEN i % 5 = 0 THEN 'COMMERCIAL' ELSE 'RESIDENTIAL' END,
            '555-01' || LPAD(i::TEXT, 2, '0'),
            lower(replace(cust_names[i], ' ', '.')) || '@example.demo'
        )
        RETURNING customer_id INTO v_cust;

        INSERT INTO service_locations (tenant_id, customer_id, address, access_notes, hazard_notes)
        VALUES (
            v_tenant_id, v_cust,
            (100 + i) || ' ' || (ARRAY['Maple St','Oak Ave','Cedar Ln','Birch Rd','Pine Ct'])[1 + (i % 5)] || ', Springfield',
            CASE WHEN i % 3 = 0 THEN 'Gate code 4471, unit is in backyard' ELSE NULL END,
            CASE WHEN i % 7 = 0 THEN 'Dog on property, friendly but loud' ELSE NULL END
        )
        RETURNING location_id INTO v_loc;

        -- give the first 8 customers a job this week, in varying states
        IF i <= 8 THEN
            INSERT INTO jobs (tenant_id, customer_id, location_id, job_type, description, priority, status)
            VALUES (
                v_tenant_id, v_cust, v_loc,
                (ARRAY['Maintenance - AC Tune-Up','No Cooling Service Call','Thermostat Install','Refrigerant Recharge'])[1 + (i % 4)],
                'Demo seed job for Apex HVAC walkthrough',
                CASE WHEN i = 1 THEN 'EMERGENCY' ELSE 'STANDARD' END,
                (ARRAY['UNSCHEDULED','SCHEDULED','SCHEDULED','COMPLETED','COMPLETED'])[1 + (i % 5)]
            )
            RETURNING job_id INTO v_job;

            -- schedule the ones that aren't UNSCHEDULED, spread across techs and the coming week
            IF i % 5 != 1 THEN
                INSERT INTO appointments (tenant_id, job_id, technician_id, time_range, status)
                VALUES (
                    v_tenant_id, v_job,
                    (ARRAY[v_tech1, v_tech2, v_tech3])[1 + (i % 3)],
                    tstzrange(
                        (now()::date + (i || ' days')::interval + '09:00:00'::time),
                        (now()::date + (i || ' days')::interval + '11:00:00'::time)
                    ),
                    CASE WHEN i % 5 = 3 OR i % 5 = 4 THEN 'COMPLETED' ELSE 'SCHEDULED' END
                );
            END IF;

            -- invoice + mock payment for the completed jobs
            IF i % 5 = 3 OR i % 5 = 4 THEN
                INSERT INTO invoices (tenant_id, job_id, customer_id, invoice_number, status, subtotal, tax_amount, total)
                VALUES (v_tenant_id, v_job, v_cust, 'INV-' || LPAD(i::TEXT, 4, '0'), 'PAID', 190.00, 15.20, 205.20)
                RETURNING invoice_id INTO v_job; -- reuse var for invoice_id

                INSERT INTO invoice_line_items (invoice_id, tenant_id, price_book_item_id, description, quantity, unit_price, line_total)
                VALUES
                    (v_job, v_tenant_id, v_labor_item, 'Standard Labor (per hour)', 2, 95.00, 190.00);

                INSERT INTO payments (tenant_id, invoice_id, amount, payment_method)
                VALUES (v_tenant_id, v_job, 205.20, (ARRAY['MOCK','CARD','CHECK'])[1 + (i % 3)]);
            END IF;
        END IF;
    END LOOP;
END $$;
