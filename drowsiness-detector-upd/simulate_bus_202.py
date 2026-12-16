"""
File: simulate_bus_202.py

Purpose:
    Simulate telemetry streams for BUS-202 to enable multi-vehicle testing 
    without needing a second webcam.
"""

import time
from datetime import datetime
import sys
import os

# Append current directory to import modules
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from modules.supabase_connector import SupabaseConnector
from utils.geolocation import resolve_host_location


def main():
    print("=== STARTING BUS-202 TELEMETRY SIMULATOR ===")
    connector = SupabaseConnector()
    if not connector.is_connected():
        print("ERROR: Supabase is not connected. Verify backend/.env configuration.")
        return

    # Resolve actual host location at startup
    real_lat, real_lon, real_loc_name = resolve_host_location()


    vehicle_id = "BUS-202"
    
    # 1. Resolve active trip for BUS-202
    print(f"Resolving active trip details for {vehicle_id}...")
    active_trip = connector.fetch_active_trip_for_vehicle(vehicle_id)
    if not active_trip:
        print(f"ERROR: No ACTIVE trip found for {vehicle_id} in the database.")
        print("Please ensure the Supabase trips table is seeded and status is 'ACTIVE'.")
        return

    trip_id = active_trip["id"]
    route_name = active_trip["route_name"]
    print(f"Active Trip Found: {route_name} (Trip ID: {trip_id})")

    # 2. Get or create driving session
    session = connector.get_or_create_driving_session(trip_id, vehicle_id)
    if not session:
        print("ERROR: Failed to establish driving session.")
        return
    
    session_id = session["id"]
    print(f"Bound to Session ID: {session_id}")
    print("Streaming normal simulated telemetry. Press Ctrl+C to terminate.")

    # 3. Simulate telemetry loop
    try:
        while True:
            # Check if trip is still active
            if connector.is_session_ended(session_id):
                print("Session or trip has ended in the database. Exiting simulator...")
                break

            now_str = datetime.utcnow().isoformat() + "Z"
            # Simulate a safe driving speed
            speed = int(60 + (time.time() % 15)) # Fluctuates safely between 60-75 km/h

            telemetry = {
                "status": "NORMAL",
                "reason": "Operator status is normal.",
                "ear": 0.285,
                "mar": 0.150,
                "perclos": 2.50,
                "posture_state": "NORMAL",
                "risk_score": 5.0,
                "last_updated": now_str,
                "speed": speed,
                "latitude": real_lat,
                "longitude": real_lon,
                "location_name": real_loc_name
            }

            # Update the session's latest telemetry in the database
            success = connector.update_session(session_id, {"latest_telemetry": telemetry})
            if success:
                print(f"[{datetime.now().strftime('%H:%M:%S')}] Pushed Telemetry -> Speed: {speed} km/h, Status: NORMAL")
            else:
                print("WARNING: Telemetry update failed.")

            time.sleep(1.5)

    except KeyboardInterrupt:
        print("\nSimulator stopped by operator. Exiting.")

if __name__ == "__main__":
    main()
