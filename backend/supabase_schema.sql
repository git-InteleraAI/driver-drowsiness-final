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
