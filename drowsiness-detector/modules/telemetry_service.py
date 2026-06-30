"""
File: modules/telemetry_service.py

Purpose:
    Provide service layer logic for driver telemetry, including risk score calculations,
    telemetry logging orchestration (live updates and alert logging), and state-based throttling.
"""

import time
from datetime import datetime
from config import TELEMETRY_LOG_INTERVAL_NORMAL, TELEMETRY_LOG_INTERVAL_ALERT
from modules.supabase_connector import SupabaseConnector

class TelemetryService:
    def __init__(self, connector: SupabaseConnector):
        """
        Initialize the TelemetryService with a SupabaseConnector and default tracking states.
        """
        self.connector = connector
        self.last_status = "NORMAL"
        self.last_reason = "Driver appears normal"
        self.last_log_time = 0.0

    def calculate_risk_score(self, status: str, perclos: float) -> float:
        """
        Calculate a risk score percentage based on driver status and PERCLOS value.
        """
        if status == "HIGH RISK":
            return 100.0
        elif status == "WARNING":
            return 50.0
        elif status in ["NORMAL", "LOW LIGHT", "NO FACE"]:
            val = perclos if perclos is not None else 0.0
            return min(49.0, val * 3.0)
        return 0.0

    def should_log(self, status: str, reason: str) -> bool:
        """
        Determine if the current telemetry event should be logged based on status change
        or the time elapsed since the last log relative to the configured intervals.
        """
        now = time.time()
        status_changed = (status != self.last_status) or (reason != self.last_reason)
        time_elapsed = now - self.last_log_time
        
        # Select throttling interval based on status
        log_interval = (
            TELEMETRY_LOG_INTERVAL_NORMAL 
            if status == "NORMAL" 
            else TELEMETRY_LOG_INTERVAL_ALERT
        )
        
        return status_changed or (time_elapsed >= log_interval)

    def log_event(
        self, 
        session_id: str, 
        status: str, 
        reason: str, 
        ear: float, 
        mar: float, 
        perclos: float, 
        posture_state: str,
        safety_score: int = None,
        warning_count: int = None,
        high_risk_count: int = None,
        alert_rate: float = None,
        speed: int = 0,
        latitude: float = None,
        longitude: float = None,
        location_name: str = None
    ) -> bool:
        """
        Orchestrate telemetry logging:
        1. Calculate custom risk score.
        2. Format and update the latest telemetry data on the session for real-time mobile app monitoring.
        3. For non-normal status events, insert a permanent alert record and increment session alert counts.
        4. Update internal tracking state.
        """
        risk_score = self.calculate_risk_score(status, perclos)
        
        # 1. Update the latest telemetry column on the session row for live phone gauges
        telemetry = {
            "status": status,
            "reason": reason,
            "ear": round(ear, 3) if ear is not None else None,
            "mar": round(mar, 3) if mar is not None else None,
            "perclos": round(perclos, 2) if perclos is not None else None,
            "posture_state": posture_state,
            "risk_score": round(risk_score, 2) if risk_score is not None else None,
            "last_updated": datetime.utcnow().isoformat() + "Z",
            "speed": speed,
            "latitude": latitude,
            "longitude": longitude,
            "location_name": location_name
        }
        if safety_score is not None:
            telemetry["safety_score"] = safety_score
        if warning_count is not None:
            telemetry["warning_count"] = warning_count
        if high_risk_count is not None:
            telemetry["high_risk_count"] = high_risk_count
        if alert_rate is not None:
            telemetry["alert_rate"] = alert_rate
        
        # Update the session with latest telemetry payload
        self.connector.update_session(session_id, {"latest_telemetry": telemetry})
        
        # 2. Only write a permanent row to telemetry_events for actual alerts/warnings
        success = True
        if status != "NORMAL":
            is_new_incident = (status != self.last_status) or (reason != self.last_reason)
            if is_new_incident:
                payload = {
                    "session_id": session_id,
                    "status": status,
                    "reason": reason,
                    "ear": round(ear, 3) if ear is not None else None,
                    "mar": round(mar, 3) if mar is not None else None,
                    "perclos": round(perclos, 2) if perclos is not None else None,
                    "posture_state": posture_state,
                    "risk_score": round(risk_score, 2) if risk_score is not None else None,
                    "latitude": latitude,
                    "longitude": longitude
                }
                success = self.connector.insert_telemetry_event(payload)
                if success:
                    self.connector.increment_alert_count(session_id)
                    print(f"[TelemetryService] Permanent Alert Logged: {status} ({reason}) with Risk Score {risk_score:.1f}%")
            else:
                print(f"[TelemetryService] Continued Alert: {status} ({reason}) - Live Telemetry updated, DB logging skipped.")
        else:
            print(f"[TelemetryService] Live Telemetry Updated: {status} ({reason})")

        # 3. Update internal tracking state
        self.last_status = status
        self.last_reason = reason
        self.last_log_time = time.time()
        
        return success

    def get_latest_status(self) -> dict:
        """
        Retrieve the latest logged status and reason details.
        """
        return {
            "status": self.last_status,
            "reason": self.last_reason
        }
