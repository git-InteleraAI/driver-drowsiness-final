"""
File: modules/supabase_connector.py

Purpose:
    Provide direct integration with the Supabase database.
    Loads credentials from the backend/.env file, polls/checks
    for active sessions, and streams telemetry events.
"""

import os
import sys
from datetime import datetime, timedelta, timezone
from supabase import create_client, Client

class SupabaseConnector:
    def __init__(self):
        self.client = None
        self._initialize_client()

    def _initialize_client(self):
        """
        Load backend/.env configuration and initialize the Supabase client.
        """
        # Resolve path to backend/.env
        module_dir = os.path.dirname(os.path.abspath(__file__))
        env_path = os.path.join(module_dir, "..", "backend", ".env")

        if not os.path.exists(env_path):
            print(f"WARNING: Backend env file not found at '{env_path}'. Checking default paths.", file=sys.stderr)
            # Try workspace root
            env_path = os.path.join(module_dir, "..", ".env")

        # Basic parsing of .env manually to avoid issues if python-dotenv is not active
        supabase_url = None
        supabase_key = None

        if os.path.exists(env_path):
            try:
                with open(env_path, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if not line or line.startswith("#"):
                            continue
                        if "=" in line:
                            parts = line.split("=", 1)
                            key = parts[0].strip()
                            val = parts[1].strip().strip('"').strip("'")
                            if key == "SUPABASE_URL":
                                supabase_url = val
                            elif key == "SUPABASE_KEY":
                                supabase_key = val
            except Exception as e:
                print(f"ERROR: Failed reading env file: {e}", file=sys.stderr)

        # Fallback to system env if manual parsing didn't find it
        if not supabase_url:
            supabase_url = os.environ.get("SUPABASE_URL")
        if not supabase_key:
            supabase_key = os.environ.get("SUPABASE_KEY")

        if not supabase_url or not supabase_key:
            print("ERROR: Supabase URL or Key is missing. Please verify 'backend/.env'.", file=sys.stderr)
            return

        try:
            self.client = create_client(supabase_url, supabase_key)
            print("INFO: Supabase connector successfully connected directly to database.")
        except Exception as e:
            print(f"ERROR: Failed to connect to Supabase: {e}", file=sys.stderr)

    def is_connected(self) -> bool:
        return self.client is not None

    def fetch_active_session(self) -> dict:
        """
        Query for the oldest active driving session (where ended_at is NULL).
        Only returns sessions started in the last 15 minutes to prevent picking up
        abandoned dangling sessions from previous days/crashes.
        """
        if not self.is_connected():
            return None
        
        try:
            # Query driving_sessions where ended_at is null and started_at is within the last 15 minutes
            time_limit = (datetime.now(timezone.utc) - timedelta(minutes=15)).isoformat()
            res = self.client.table("driving_sessions")\
                .select("*, drivers(*)")\
                .is_("ended_at", "null")\
                .gte("started_at", time_limit)\
                .order("started_at", desc=True)\
                .limit(1)\
                .execute()
            if res.data and len(res.data) > 0:
                return res.data[0]
        except Exception as e:
            print(f"ERROR querying active session: {e}", file=sys.stderr)
        return None

    def is_session_ended(self, session_id: str) -> bool:
        """
        Check if a given driving session has ended (ended_at is no longer NULL).
        """
        if not self.is_connected() or not session_id:
            return True
        try:
            res = self.client.table("driving_sessions").select("ended_at").eq("id", session_id).execute()
            if res.data and len(res.data) > 0:
                ended_at = res.data[0].get("ended_at")
                return ended_at is not None
        except Exception as e:
            print(f"ERROR checking session ended status: {e}", file=sys.stderr)
        return True

    def insert_telemetry_event(self, payload: dict) -> bool:
        """
        Insert a telemetry event into the database. Handles exceptions gracefully
        if some database columns are not yet provisioned.
        """
        if not self.is_connected() or not payload or not payload.get("session_id"):
            return False

        try:
            res = self.client.table("telemetry_events").insert(payload).execute()
            if res.data:
                return True
        except Exception as e:
            err_str = str(e)
            if "column" in err_str or "does not exist" in err_str:
                print("WARNING: Live database table does not support new telemetry columns (perclos, posture_state, risk_score).", file=sys.stderr)
                print("Falling back to inserting standard schema columns only...", file=sys.stderr)
                # Fallback schema insert
                fallback_payload = {
                    "session_id": payload.get("session_id"),
                    "status": payload.get("status"),
                    "reason": f"[{payload.get('posture_state')}] {payload.get('reason')} (PERCLOS: {payload.get('perclos'):.1f}%)" if payload.get('perclos') is not None else f"[{payload.get('posture_state')}] {payload.get('reason')}",
                    "ear": payload.get("ear"),
                    "mar": payload.get("mar"),
                }
                try:
                    res_fb = self.client.table("telemetry_events").insert(fallback_payload).execute()
                    if res_fb.data:
                        return True
                except Exception as fb_err:
                    print(f"ERROR in fallback insert: {fb_err}", file=sys.stderr)
            else:
                print(f"ERROR inserting telemetry event: {e}", file=sys.stderr)
        return False

    def increment_alert_count(self, session_id: str):
        """
        Increment the total alert count in the driving_sessions record.
        """
        if not self.is_connected() or not session_id:
            return
        try:
            # First fetch current alert count
            res = self.client.table("driving_sessions").select("total_alerts").eq("id", session_id).execute()
            if res.data and len(res.data) > 0:
                current_alerts = res.data[0].get("total_alerts", 0)
                # Update with incremented value
                self.client.table("driving_sessions").update({
                    "total_alerts": current_alerts + 1
                }).eq("id", session_id).execute()
        except Exception as e:
            print(f"ERROR incrementing alert count: {e}", file=sys.stderr)

    def update_session(self, session_id: str, updates: dict) -> bool:
        """
        Update session columns (such as latest_telemetry) in driving_sessions.
        """
        if not self.is_connected() or not session_id or not updates:
            return False
        try:
            self.client.table("driving_sessions")\
                .update(updates)\
                .eq("id", session_id)\
                .execute()
            return True
        except Exception as e:
            print(f"ERROR updating session {session_id} with updates {updates}: {e}", file=sys.stderr)
            return False

    def fetch_session_alert_counts(self, session_id: str) -> dict:
        """
        Query the telemetry_events table to aggregate current alert counts (grouped by status) for a session.
        Useful for crash recovery / re-initializing SafetyScoreService tallies.
        """
        if not self.is_connected() or not session_id:
            return {"warning": 0, "high_risk": 0}
        try:
            res = self.client.table("telemetry_events")\
                .select("status")\
                .eq("session_id", session_id)\
                .execute()
            
            warning_cnt = 0
            high_risk_cnt = 0
            if res.data:
                for event in res.data:
                    status = event.get("status")
                    if status == "WARNING":
                        warning_cnt += 1
                    elif status == "HIGH RISK":
                        high_risk_cnt += 1
            return {"warning": warning_cnt, "high_risk": high_risk_cnt}
        except Exception as e:
            print(f"ERROR fetching alert counts for session {session_id}: {e}", file=sys.stderr)
            return {"warning": 0, "high_risk": 0}
