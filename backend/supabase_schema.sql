-- Enable UUID extension if it is not already loaded
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Drivers Table
CREATE TABLE IF NOT EXISTS public.drivers (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Driving Sessions Table
CREATE TABLE IF NOT EXISTS public.driving_sessions (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    driver_id UUID REFERENCES public.drivers(id) ON DELETE CASCADE NOT NULL,
    vehicle_id TEXT NOT NULL,
    started_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    ended_at TIMESTAMP WITH TIME ZONE,
    total_alerts INTEGER DEFAULT 0 NOT NULL
);

-- 3. Telemetry & Fatigue Events Table
CREATE TABLE IF NOT EXISTS public.telemetry_events (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    session_id UUID REFERENCES public.driving_sessions(id) ON DELETE CASCADE NOT NULL,
    status TEXT NOT NULL, -- 'WARNING', 'HIGH RISK'
    reason TEXT NOT NULL, -- e.g., 'Micro-sleep Pattern', 'Posture: FALLEN LEFT', 'Frequent Yawning'
    ear NUMERIC(5, 3),    -- Eye Aspect Ratio at event time
    mar NUMERIC(5, 3),    -- Mouth Aspect Ratio at event time
    perclos NUMERIC(5, 2),   -- PERCLOS value at event time
    posture_state TEXT,       -- Posture state at event time (e.g. 'NORMAL', 'FRONT SLUMP')
    risk_score NUMERIC(5, 2),  -- Computed risk score
    latitude NUMERIC(9, 6),  -- GPS Coordinate
    longitude NUMERIC(9, 6), -- GPS Coordinate
    timestamp TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable Row Level Security (RLS) optionally, or allow direct service access.
-- For local testing and rapid setup, we can define direct select policies.
ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driving_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_events ENABLE ROW LEVEL SECURITY;

-- Create default permissive policies for API client access
CREATE POLICY "Allow all operations for authenticated service keys"
ON public.drivers
FOR ALL
USING (true)
WITH CHECK (true);

CREATE POLICY "Allow all operations for sessions"
ON public.driving_sessions
FOR ALL
USING (true)
WITH CHECK (true);

CREATE POLICY "Allow all operations for telemetry"
ON public.telemetry_events
FOR ALL
USING (true)
WITH CHECK (true);

-- =========================================================================
-- SCHEMA MIGRATIONS / ALTERATIONS
-- =========================================================================
-- Run the queries below in your Supabase SQL Editor if your tables already exist:

ALTER TABLE public.telemetry_events ADD COLUMN IF NOT EXISTS perclos NUMERIC(5, 2);
ALTER TABLE public.telemetry_events ADD COLUMN IF NOT EXISTS posture_state TEXT;
ALTER TABLE public.telemetry_events ADD COLUMN IF NOT EXISTS risk_score NUMERIC(5, 2);
ALTER TABLE public.driving_sessions ADD COLUMN IF NOT EXISTS latest_telemetry JSONB;
ALTER TABLE public.driving_sessions ADD COLUMN IF NOT EXISTS safety_score INTEGER DEFAULT 100 NOT NULL;


-- =========================================================================
-- Drivko Passenger Safety Monitoring System (Phase 1) - New Schemas Below
-- =========================================================================

-- 1. Passengers Table
CREATE TABLE IF NOT EXISTS public.passengers (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Trips Table
CREATE TABLE IF NOT EXISTS public.trips (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    vehicle_id TEXT NOT NULL,
    route_name TEXT NOT NULL,
    trip_status TEXT NOT NULL CHECK (trip_status IN ('PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED')),
    trip_start_time TIMESTAMP WITH TIME ZONE NOT NULL,
    trip_end_time TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    -- Timing Constraint: End time cannot precede start time
    CONSTRAINT chk_trip_times CHECK (
        trip_end_time IS NULL OR 
        trip_end_time >= trip_start_time
    )
);

-- 3. Passenger Trip Details Table (Trip Manifests)
CREATE TABLE IF NOT EXISTS public.passenger_trip_details (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    trip_id UUID REFERENCES public.trips(id) ON DELETE CASCADE NOT NULL,
    passenger_name TEXT NOT NULL,
    pnr_number TEXT,
    ticket_number TEXT,
    serial_number TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    -- Business Rule Constraint: At least one reference field must be populated
    CONSTRAINT chk_at_least_one_reference CHECK (
        (pnr_number IS NOT NULL AND TRIM(pnr_number) <> '') OR 
        (ticket_number IS NOT NULL AND TRIM(ticket_number) <> '') OR 
        (serial_number IS NOT NULL AND TRIM(serial_number) <> '')
    )
);

-- 4. Trip Access Sessions Table (Audit Tracking)
CREATE TABLE IF NOT EXISTS public.trip_access_sessions (
    id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
    passenger_id UUID REFERENCES public.passengers(id) ON DELETE SET NULL,
    trip_id UUID REFERENCES public.trips(id) ON DELETE CASCADE NOT NULL,
    reference_type TEXT NOT NULL CHECK (reference_type IN ('ticket_number', 'pnr_number', 'serial_number')),
    reference_value TEXT NOT NULL,
    verified_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Alter driving_sessions Table to Support Trips and make driver_id optional
ALTER TABLE public.driving_sessions ADD COLUMN IF NOT EXISTS trip_id UUID REFERENCES public.trips(id) ON DELETE SET NULL;
ALTER TABLE public.driving_sessions ALTER COLUMN driver_id DROP NOT NULL;

-- 6. Indexes for Scalability & Lookup Optimization
CREATE INDEX IF NOT EXISTS idx_trips_vehicle_status ON public.trips(vehicle_id, trip_status);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle_active_time ON public.trips(vehicle_id, trip_status, trip_start_time);
CREATE INDEX IF NOT EXISTS idx_sessions_trip_ended ON public.driving_sessions(trip_id, ended_at);
CREATE INDEX IF NOT EXISTS idx_passenger_trip_pnr ON public.passenger_trip_details(pnr_number) WHERE pnr_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_passenger_trip_ticket ON public.passenger_trip_details(ticket_number) WHERE ticket_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_passenger_trip_serial ON public.passenger_trip_details(serial_number) WHERE serial_number IS NOT NULL;

-- 7. Enable RLS for New Tables
ALTER TABLE public.passengers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.passenger_trip_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_access_sessions ENABLE ROW LEVEL SECURITY;

-- 8. Create permissive policies for new tables (DEVELOPMENT ONLY - NOT FOR PRODUCTION)
CREATE POLICY "Allow all operations for passengers" ON public.passengers FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations for trips" ON public.trips FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations for passenger_trip_details" ON public.passenger_trip_details FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all operations for trip_access_sessions" ON public.trip_access_sessions FOR ALL USING (true) WITH CHECK (true);

-- 9. Mock Seed Scripts (Execute in Supabase SQL Editor to populate MVP data)
/*
-- Seed two active trips
INSERT INTO public.trips (id, vehicle_id, route_name, trip_status, trip_start_time)
VALUES 
    ('a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d', 'BUS-101', 'Bangalore - Chennai Express', 'ACTIVE', timezone('utc'::text, now())),
    ('b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e', 'BUS-202', 'Chennai - Bangalore Express', 'ACTIVE', timezone('utc'::text, now()))
ON CONFLICT (id) DO NOTHING;

-- Seed passenger manifest records linked to active trips
INSERT INTO public.passenger_trip_details (trip_id, passenger_name, pnr_number, ticket_number, serial_number)
VALUES 
    ('a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d', 'John Doe', 'PNR1002030', 'TKT998877', 'SRL112233'),
    ('b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e', 'Jane Smith', 'PNR2004060', 'TKT112233', 'SRL445566');
    */
    
-- Disable Row Level Security on all tables
ALTER TABLE public.drivers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.driving_sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_events DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.passengers DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.passenger_trip_details DISABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_access_sessions DISABLE ROW LEVEL SECURITY;

-- Drop existing RLS policies
DROP POLICY IF EXISTS "Allow all operations for authenticated service keys" ON public.drivers;
DROP POLICY IF EXISTS "Allow all operations for sessions" ON public.driving_sessions;
DROP POLICY IF EXISTS "Allow all operations for telemetry" ON public.telemetry_events;
DROP POLICY IF EXISTS "Allow all operations for passengers" ON public.passengers;
DROP POLICY IF EXISTS "Allow all operations for trips" ON public.trips;
DROP POLICY IF EXISTS "Allow all operations for passenger_trip_details" ON public.passenger_trip_details;
DROP POLICY IF EXISTS "Allow all operations for trip_access_sessions" ON public.trip_access_sessions;

