"""
File: modules/report_service.py

Purpose:
    Provide driver safety summary statistics and detailed session metrics
    aggregated from driving_sessions and telemetry_events.
"""

from datetime import datetime, timezone, timedelta
from typing import List, Dict, Any, Optional
from modules.safety_score_service import SafetyScoreService

class ReportService:
    def __init__(self, db_client: Any):
        """
        Initialize ReportService with a Supabase client.
        """
        self.db = db_client

    def generate_driver_report(self, driver_id: str, days: Optional[int] = None) -> Dict[str, Any]:
        """
        Retrieve driver driving session logs, tally alerts per session,
        and aggregate driver summary performance stats.
        """
        # Query driving sessions and join telemetry events (status column only)
        query = self.db.table("driving_sessions")\
            .select("id, vehicle_id, started_at, ended_at, safety_score, total_alerts, telemetry_events(status)")\
            .eq("driver_id", driver_id)

        if days:
            cutoff = datetime.now(timezone.utc) - timedelta(days=days)
            query = query.gte("started_at", cutoff.isoformat())

        response = query.order("started_at", desc=True).execute()
        raw_sessions = response.data or []

        sessions_list = []
        
        # Summary totals variables
        total_trips = len(raw_sessions)
        total_duration_seconds = 0.0
        sum_safety_score = 0.0
        best_safety_score = 0
        worst_safety_score = 100 if total_trips > 0 else 100
        total_warnings = 0
        total_high_risks = 0
        
        # Grade distribution buckets
        excellent_count = 0
        good_count = 0
        needs_attention_count = 0
        high_risk_count = 0

        score_service = SafetyScoreService(None)

        for s in raw_sessions:
            session_id = s["id"]
            vehicle_id = s["vehicle_id"]
            started_at_str = s["started_at"]
            ended_at_str = s.get("ended_at")
            safety_score = s.get("safety_score", 100)
            
            # Calculate duration
            try:
                clean_start = started_at_str[:-1] + '+00:00' if started_at_str.endswith('Z') else started_at_str
                start_dt = datetime.fromisoformat(clean_start)
                
                if ended_at_str:
                    clean_end = ended_at_str[:-1] + '+00:00' if ended_at_str.endswith('Z') else ended_at_str
                    end_dt = datetime.fromisoformat(clean_end)
                else:
                    end_dt = datetime.now(timezone.utc)
                
                if start_dt.tzinfo is None:
                    start_dt = start_dt.replace(tzinfo=timezone.utc)
                if end_dt.tzinfo is None:
                    end_dt = end_dt.replace(tzinfo=timezone.utc)

                duration_secs = max(0.0, (end_dt - start_dt).total_seconds())
            except Exception as e:
                print(f"WARNING: ReportService error parsing session time: {e}")
                duration_secs = 0.0

            duration_hours = duration_secs / 3600.0
            total_duration_seconds += duration_secs

            # Count warnings and high risks from telemetry_events status list
            telemetry_events = s.get("telemetry_events", [])
            warning_count = sum(1 for e in telemetry_events if e.get("status") == "WARNING")
            high_risk_count = sum(1 for e in telemetry_events if e.get("status") == "HIGH RISK")
            total_alerts = warning_count + high_risk_count

            # Alert Rate
            alert_rate = score_service.calculate_alert_rate(total_alerts, duration_hours)

            # Safety Grade
            safety_grade = score_service.get_grade(safety_score)

            # Safety Score aggregates
            sum_safety_score += safety_score
            if safety_score > best_safety_score:
                best_safety_score = safety_score
            if safety_score < worst_safety_score:
                worst_safety_score = safety_score

            # Warnings & High Risks totals
            total_warnings += warning_count
            total_high_risks += high_risk_count

            # Grade distribution counts
            if safety_score >= 90:
                excellent_count += 1
            elif safety_score >= 75:
                good_count += 1
            elif safety_score >= 60:
                needs_attention_count += 1
            else:
                high_risk_count += 1

            sessions_list.append({
                "id": session_id,
                "vehicle_id": vehicle_id,
                "started_at": started_at_str,
                "ended_at": ended_at_str,
                "duration_seconds": duration_secs,
                "safety_score": safety_score,
                "safety_grade": safety_grade,
                "alert_rate": alert_rate,
                "warning_count": warning_count,
                "high_risk_count": high_risk_count,
                "total_alerts": total_alerts
            })

        # Calculate averages for summary
        total_driving_hours = total_duration_seconds / 3600.0
        average_safety_score = (sum_safety_score / total_trips) if total_trips > 0 else 100.0
        average_trip_duration_minutes = ((total_duration_seconds / 60.0) / total_trips) if total_trips > 0 else 0.0
        average_alert_rate = (score_service.calculate_alert_rate(total_warnings + total_high_risks, total_driving_hours)) if total_driving_hours > 0 else 0.0

        # Cap sessions array to 100 items for frontend performance
        sessions_list = sessions_list[:100]

        return {
            "summary": {
                "total_trips": total_trips,
                "total_driving_hours": round(total_driving_hours, 2),
                "average_safety_score": round(average_safety_score, 1),
                "best_safety_score": best_safety_score,
                "worst_safety_score": worst_safety_score,
                "average_trip_duration_minutes": round(average_trip_duration_minutes, 1),
                "average_alert_rate": round(average_alert_rate, 2),
                "total_warnings": total_warnings,
                "total_high_risks": total_high_risks,
                "grade_distribution": {
                    "excellent": excellent_count,
                    "good": good_count,
                    "needs_attention": needs_attention_count,
                    "high_risk": high_risk_count
                }
            },
            "sessions": sessions_list
        }
