"""
File: modules/safety_score_service.py

Purpose:
    Provide safety score logic, calculating normalized scores (0-100)
    scaled by trip duration, resolving safety grades, and keeping track of active counts.
"""

import sys
from datetime import datetime, timezone
from config import SAFETY_WARNING_WEIGHT, SAFETY_HIGH_RISK_WEIGHT, SAFETY_MIN_DURATION_HOURS
from modules.supabase_connector import SupabaseConnector

class SafetyScoreService:
    def __init__(self, connector: SupabaseConnector):
        """
        Initialize the SafetyScoreService with a SupabaseConnector.
        """
        self.connector = connector
        self.active_session_id = None
        self.warning_count = 0
        self.high_risk_count = 0
        self.last_status = "NORMAL"
        self.alert_rate = 0.0

    def get_grade(self, score: int) -> str:
        """
        Return the text grade classification based on the numerical safety score.
        """
        if score >= 90:
            return "Excellent"
        elif score >= 75:
            return "Good"
        elif score >= 60:
            return "Needs Attention"
        return "High Risk"

    def calculate_score(self, warning_count: int, high_risk_count: int, duration_hours: float = None) -> int:
        """
        Calculate the safety score (0-100) using cumulative subtraction.
        """
        # Calculate raw penalty deductions
        raw_deductions = (warning_count * SAFETY_WARNING_WEIGHT) + (high_risk_count * SAFETY_HIGH_RISK_WEIGHT)
        return int(max(0, 100 - raw_deductions))

    def calculate_alert_rate(self, total_alerts: int, duration_hours: float) -> float:
        """
        Calculate normalized alert rate (alerts per driving hour).
        Clamps to 0.0 for very short durations (< 3 mins) to avoid high initial rates.
        """
        if duration_hours <= 0.05:
            return 0.0
        return round(float(total_alerts) / duration_hours, 2)

    def update_live_score(self, session_id: str, status: str, started_at_iso: str) -> int:
        """
        Update local warning and high-risk tallies for the active session, 
        and calculate the current real-time safety score.
        Queries database counts once upon session transition for crash resilience.
        """
        if not session_id:
            return 100

        # Handle session transition or restart: load initial alert tallies from database
        if self.active_session_id != session_id:
            self.active_session_id = session_id
            try:
                counts = self.connector.fetch_session_alert_counts(session_id)
                self.warning_count = counts.get("warning", 0)
                self.high_risk_count = counts.get("high_risk", 0)
                self.last_status = "NORMAL"
                print(f"[SafetyScore] Initialized session {session_id} with tallies: "
                      f"Warnings={self.warning_count}, High Risks={self.high_risk_count}")
            except Exception as e:
                print(f"WARNING: SafetyScoreService failed loading session alert counts: {e}", file=sys.stderr)
                self.warning_count = 0
                self.high_risk_count = 0
                self.last_status = "NORMAL"

        # Increment counts on warnings only on transitions
        if status != self.last_status:
            if status == "WARNING":
                self.warning_count += 1
            elif status == "HIGH RISK":
                self.high_risk_count += 1
            self.last_status = status

        # Calculate decimal duration hours since started_at_iso
        try:
            # Handle standard 'Z' suffix replacement for fromisoformat compatibility in python versions < 3.11
            clean_iso = started_at_iso
            if clean_iso.endswith('Z'):
                clean_iso = clean_iso[:-1] + '+00:00'
            start_time = datetime.fromisoformat(clean_iso)
        except Exception as e:
            print(f"WARNING: Error parsing start time '{started_at_iso}': {e}", file=sys.stderr)
            start_time = datetime.now(timezone.utc)

        # Make naive datetime timezone-aware (UTC) if needed
        if start_time.tzinfo is None:
            start_time = start_time.replace(tzinfo=timezone.utc)

        now = datetime.now(timezone.utc)
        elapsed_seconds = (now - start_time).total_seconds()
        duration_hours = max(0.0, elapsed_seconds / 3600.0)

        # Calculate safety score
        score = self.calculate_score(self.warning_count, self.high_risk_count)

        # Calculate alert rate
        total_alerts = self.warning_count + self.high_risk_count
        self.alert_rate = self.calculate_alert_rate(total_alerts, duration_hours)

        return score
