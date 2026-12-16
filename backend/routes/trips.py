from datetime import datetime, timedelta, timezone
from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from supabase import Client

import os
import sys
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
detector_root = os.path.join(project_root, "drowsiness-detector-upd")
if detector_root not in sys.path:
    sys.path.append(detector_root)

from modules.safety_score_service import SafetyScoreService  # type: ignore

from database import get_db
from backend_config import settings
from routes.passengers import get_current_passenger
from routes.auth import get_current_driver

router = APIRouter(prefix="/trips", tags=["Passenger Trips & Verification"])

# Pydantic Schemas
class VerificationRequest(BaseModel):
    reference_number: str

class VerifiedTripResponse(BaseModel):
    trip_id: str
    vehicle_id: str
    route_name: str
    trip_status: str

class PassengerDashboardResponse(BaseModel):
    vehicle_id: str
    route_name: str
    trip_status: str
    driver_safety_status: str  # Safe | Fatigue Warning | High Risk | Camera Obstruction | Overspeed Alert
    latest_alert: str         # Passenger-friendly message
    current_speed: int
    location_name: Optional[str] = None
    map_supported: bool
    last_updated: str
    passenger_name: Optional[str] = None


@router.post("/verify", response_model=VerifiedTripResponse)
def verify_trip(
    payload: VerificationRequest,
    db: Client = Depends(get_db),
    current_passenger: dict = Depends(get_current_passenger)
):
    ref = payload.reference_number.strip()
    if not ref:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ticket reference number cannot be empty."
        )

    try:
        # Query manifest table for matching references
        # PostgREST syntax logic: check each reference column
        res = db.table("passenger_trip_details")\
            .select("*, trips(*)")\
            .or_(f"pnr_number.eq.{ref},ticket_number.eq.{ref},serial_number.eq.{ref}")\
            .limit(1)\
            .execute()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database query failed: {str(e)}"
        )

    if not res.data or len(res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                "We couldn't find a matching ticket reference.\n\n"
                "Please check the number and try again.\n\n"
                "You may enter your:\n"
                "• Ticket Number\n"
                "• PNR Number\n"
                "• Serial Number"
            )
        )

    manifest_item = res.data[0]
    trip_data = manifest_item.get("trips")
    if not trip_data:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Associated trip details not found."
        )

    # Determine which field matched for auditing
    matched_type = None
    if manifest_item.get("pnr_number") == ref:
        matched_type = "pnr_number"
    elif manifest_item.get("ticket_number") == ref:
        matched_type = "ticket_number"
    elif manifest_item.get("serial_number") == ref:
        matched_type = "serial_number"
    else:
        # Fallback detection
        matched_type = "ticket_number"

    # Write audit log to trip_access_sessions
    audit_log = {
        "passenger_id": current_passenger["id"],
        "trip_id": trip_data["id"],
        "reference_type": matched_type,
        "reference_value": ref
    }

    try:
        db.table("trip_access_sessions").insert(audit_log).execute()
    except Exception as audit_err:
        # Log error locally but do not crash the user verification flow
        print(f"WARNING: Failed to write trip access audit log: {audit_err}")

    return VerifiedTripResponse(
        trip_id=trip_data["id"],
        vehicle_id=trip_data["vehicle_id"],
        route_name=trip_data["route_name"],
        trip_status=trip_data["trip_status"]
    )


@router.get("/{trip_id}/passenger-dashboard", response_model=PassengerDashboardResponse)
def get_passenger_dashboard(
    trip_id: str,
    db: Client = Depends(get_db),
    current_passenger: dict = Depends(get_current_passenger)
):
    # 1. Fetch trip metadata
    try:
        trip_res = db.table("trips").select("*").eq("id", trip_id).execute()
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to query trip metadata: {str(e)}"
        )

    if not trip_res.data or len(trip_res.data) == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Trip not found."
        )

    trip = trip_res.data[0]

    # 1b. Enforce strict isolation: check if this passenger has verified access for this trip_id
    ticket_passenger_name = "Passenger"
    try:
        access_res = db.table("trip_access_sessions")\
            .select("id, reference_value")\
            .eq("passenger_id", current_passenger["id"])\
            .eq("trip_id", trip_id)\
            .limit(1)\
            .execute()
        if not access_res.data or len(access_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. You have not verified your ticket reference for this trip."
            )
        
        # Query passenger_trip_details for manifest passenger_name
        ref_val = access_res.data[0].get("reference_value")
        if ref_val:
            manifest_res = db.table("passenger_trip_details")\
                .select("passenger_name")\
                .eq("trip_id", trip_id)\
                .or_(f"pnr_number.eq.{ref_val},ticket_number.eq.{ref_val},serial_number.eq.{ref_val}")\
                .limit(1)\
                .execute()
            if manifest_res.data and len(manifest_res.data) > 0:
                ticket_passenger_name = manifest_res.data[0].get("passenger_name") or "Passenger"
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Access verification failed: {str(e)}"
        )


    # 2. Update last_seen_at in audit logs for active presence tracking
    try:
        now_str = datetime.utcnow().isoformat()
        db.table("trip_access_sessions")\
            .update({"last_seen_at": now_str})\
            .eq("passenger_id", current_passenger["id"])\
            .eq("trip_id", trip_id)\
            .execute()
    except Exception as e:
        print(f"WARNING: Failed to update last_seen_at for audit trail: {e}")

    # Default safety values if no telemetry streams yet
    safety_status = "Safe"
    latest_alert = "System active. Safe conditions."
    speed = 0
    last_updated_time = datetime.utcnow().isoformat() + "Z"
    location_name = "Trip active"
    map_supported = False

    # 3. Query the single latest active driving session associated with this trip_id
    try:
        session_res = db.table("driving_sessions")\
            .select("*")\
            .eq("trip_id", trip_id)\
            .is_("ended_at", "null")\
            .order("started_at", desc=True)\
            .limit(1)\
            .execute()
    except Exception as audit_err:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to query driving session: {str(e)}"
        )

    if session_res.data and len(session_res.data) > 0:
        session = session_res.data[0]
        telemetry = session.get("latest_telemetry") or {}
        
        status_val = telemetry.get("status", "NORMAL")
        reason_val = telemetry.get("reason", "")
        
        # Centralized safety status mapping
        if status_val == "HIGH RISK":
            safety_status = "High Risk"
            latest_alert = reason_val if reason_val else "Driver warning: High Risk Detected."
        elif status_val == "WARNING":
            safety_status = "Fatigue Warning"
            latest_alert = reason_val if reason_val else "Driver warning: Fatigue Alert."
        elif status_val == "NO FACE":
            safety_status = "Camera Obstruction"
            latest_alert = "Driver camera obstruction / No face detected"
        else:
            safety_status = "Safe"
            latest_alert = "Operator status is normal."

        # Fetch current speed and check thresholds
        speed = int(telemetry.get("speed") or 0)

        # Resolve map support and updates
        if telemetry.get("latitude") and telemetry.get("longitude"):
            map_supported = True
            location_name = telemetry.get("location_name") or "Location Available"
        else:
            map_supported = False
            location_name = "Coordinates unavailable"

        # Read last updated timestamp from telemetry or fallback to session started/current time
        last_updated_time = telemetry.get("timestamp") or telemetry.get("last_updated") or session.get("started_at") or last_updated_time

    return PassengerDashboardResponse(
        vehicle_id=trip["vehicle_id"],
        route_name=trip["route_name"],
        trip_status=trip["trip_status"],
        driver_safety_status=safety_status,
        latest_alert=latest_alert,
        current_speed=speed,
        location_name=location_name,
        map_supported=map_supported,
        last_updated=last_updated_time,
        passenger_name=ticket_passenger_name
    )


# -------------------------------------------------------------
# Passenger History & Reports Endpoints
# -------------------------------------------------------------

@router.get("/history")
def get_passenger_history(
    db: Client = Depends(get_db),
    current_passenger: dict = Depends(get_current_passenger)
):
    try:
        # Fetch access sessions joined with trips
        res = db.table("trip_access_sessions")\
            .select("*, trips(*)")\
            .eq("passenger_id", current_passenger["id"])\
            .order("verified_at", desc=True)\
            .execute()
        
        history = []
        if not res.data:
            return history

        # Deduplicate trip access logs by trip_id, keeping the most recent access
        seen_trips = set()
        unique_items = []
        for item in res.data:
            trip = item.get("trips")
            if not trip:
                continue
            trip_id = trip["id"]
            if trip_id not in seen_trips:
                seen_trips.add(trip_id)
                unique_items.append(item)

        # Gather unique trip ids to query driving sessions
        trip_ids = [item["trip_id"] for item in unique_items if item.get("trip_id")]
        
        # Query driving sessions for these trips
        sessions_map = {}
        if trip_ids:
            sessions_res = db.table("driving_sessions")\
                .select("*")\
                .in_("trip_id", trip_ids)\
                .execute()
            
            if sessions_res.data:
                for s in sessions_res.data:
                    sessions_map[s["trip_id"]] = s

        score_service = SafetyScoreService(None)

        for item in unique_items:
            trip = item.get("trips")
            if not trip:
                continue

            trip_id = trip["id"]
            session = sessions_map.get(trip_id)

            warnings = 0
            high_risks = 0

            if session:
                session_id = session["id"]
                score_val = session.get("safety_score", 100)
                total_alerts = session.get("total_alerts", 0)
                started_at = session.get("started_at")
                ended_at = session.get("ended_at")
                
                duration_hours = 0.0
                try:
                    if started_at:
                        clean_iso_start = started_at[:-1] + '+00:00' if started_at.endswith('Z') else started_at
                        start_time = datetime.fromisoformat(clean_iso_start)
                        if ended_at:
                            clean_iso_end = ended_at[:-1] + '+00:00' if ended_at.endswith('Z') else ended_at
                            end_time = datetime.fromisoformat(clean_iso_end)
                        else:
                            end_time = datetime.utcnow().replace(tzinfo=timezone.utc)
                        
                        if start_time.tzinfo is None:
                            start_time = start_time.replace(tzinfo=timezone.utc)
                        if end_time.tzinfo is None:
                            end_time = end_time.replace(tzinfo=timezone.utc)
                            
                        elapsed_seconds = (end_time - start_time).total_seconds()
                        duration_hours = max(0.0, elapsed_seconds / 3600.0)
                except Exception:
                    pass
                
                # Fetch warnings and high risks count
                try:
                    events_query = db.table("telemetry_events")\
                        .select("status")\
                        .eq("session_id", session_id)\
                        .execute()
                    if events_query.data:
                        for ev in events_query.data:
                            if ev.get("status") == "WARNING":
                                warnings += 1
                            elif ev.get("status") == "HIGH RISK":
                                high_risks += 1
                except Exception:
                    pass

                alert_rate = score_service.calculate_alert_rate(total_alerts, duration_hours)
                safety_grade = score_service.get_grade(score_val)
            else:
                session_id = f"dummy-{trip_id}"
                score_val = 100
                total_alerts = 0
                started_at = item.get("verified_at")
                ended_at = None if trip.get("trip_status") == "ACTIVE" else trip.get("trip_start_time")
                alert_rate = 0.0
                safety_grade = "Excellent"

            history.append({
                "id": session_id,
                "trip_id": trip_id,
                "vehicle_id": trip["vehicle_id"],
                "route_name": trip["route_name"],
                "trip_status": trip["trip_status"],
                "verified_at": item["verified_at"],
                "started_at": started_at,
                "ended_at": ended_at,
                "total_alerts": total_alerts,
                "warning_count": warnings,
                "high_risk_count": high_risks,
                "safety_score": score_val,
                "safety_grade": safety_grade,
                "alert_rate": alert_rate
            })

        return history
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch passenger history: {str(e)}"
        )


@router.get("/session/{session_id}/events")
def get_passenger_session_events(
    session_id: str,
    db: Client = Depends(get_db),
    current_passenger: dict = Depends(get_current_passenger)
):
    try:
        if session_id.startswith("dummy-"):
            return []

        # 1. Fetch driving session to get trip_id
        session_query = db.table("driving_sessions").select("trip_id").eq("id", session_id).execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(status_code=404, detail="Session not found")
        
        trip_id = session_query.data[0]["trip_id"]

        # 2. Verify passenger has access to this trip_id
        access_res = db.table("trip_access_sessions")\
            .select("id")\
            .eq("passenger_id", current_passenger["id"])\
            .eq("trip_id", trip_id)\
            .limit(1)\
            .execute()
        
        if not access_res.data or len(access_res.data) == 0:
            raise HTTPException(status_code=403, detail="Unauthorized access to this session events")

        # 3. Retrieve events (chunked to bypass PostgREST's 1,000 row default limit)
        all_events = []
        chunk_size = 1000
        current_offset = 0
        while True:
            ev_res = db.table("telemetry_events")\
                .select("*")\
                .eq("session_id", session_id)\
                .order("timestamp", desc=False)\
                .range(current_offset, current_offset + chunk_size - 1)\
                .execute()
            chunk = ev_res.data or []
            if not chunk:
                break
            all_events.extend(chunk)
            if len(chunk) < chunk_size:
                break
            current_offset += chunk_size
        
        return all_events
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch session events: {str(e)}"
        )


@router.get("/reports")
def get_passenger_reports(
    days: Optional[int] = None,
    db: Client = Depends(get_db),
    current_passenger: dict = Depends(get_current_passenger)
):
    try:
        res = db.table("trip_access_sessions")\
            .select("*, trips(*)")\
            .eq("passenger_id", current_passenger["id"])\
            .order("verified_at", desc=True)\
            .execute()
        
        if not res.data:
            return {
                "summary": {
                    "total_trips": 0,
                    "total_driving_hours": 0.0,
                    "average_safety_score": 100.0,
                    "best_safety_score": 100,
                    "worst_safety_score": 100,
                    "average_trip_duration_minutes": 0.0,
                    "average_alert_rate": 0.0,
                    "total_warnings": 0,
                    "total_high_risks": 0,
                    "grade_distribution": {
                        "excellent": 0,
                        "good": 0,
                        "needs_attention": 0,
                        "high_risk": 0
                    }
                },
                "sessions": []
            }
        
        # Deduplicate trip access logs by trip_id, keeping the most recent access
        seen_trips = set()
        unique_items = []
        for item in res.data:
            trip = item.get("trips")
            if not trip:
                continue
            trip_id = trip["id"]
            if trip_id not in seen_trips:
                seen_trips.add(trip_id)
                unique_items.append(item)

        trip_ids = [item["trip_id"] for item in unique_items if item.get("trip_id")]
        
        sessions_map = {}
        if trip_ids:
            query = db.table("driving_sessions").select("*").in_("trip_id", trip_ids)
            if days:
                time_limit = (datetime.utcnow() - timedelta(days=days)).isoformat()
                query = query.gte("started_at", time_limit)
            
            sessions_res = query.execute()
            if sessions_res.data:
                for s in sessions_res.data:
                    sessions_map[s["trip_id"]] = s

        total_trips = len(sessions_map)
        if total_trips == 0:
            return {
                "summary": {
                    "total_trips": 0,
                    "total_driving_hours": 0.0,
                    "average_safety_score": 100.0,
                    "best_safety_score": 100,
                    "worst_safety_score": 100,
                    "average_trip_duration_minutes": 0.0,
                    "average_alert_rate": 0.0,
                    "total_warnings": 0,
                    "total_high_risks": 0,
                    "grade_distribution": {
                        "excellent": 0,
                        "good": 0,
                        "needs_attention": 0,
                        "high_risk": 0
                    }
                },
                "sessions": []
            }

        total_duration_secs = 0
        total_score = 0
        best_score = 0
        worst_score = 100
        total_alerts = 0
        total_warnings = 0
        total_high_risks = 0
        
        grade_dist = {
            "excellent": 0,
            "good": 0,
            "needs_attention": 0,
            "high_risk": 0
        }
        
        report_sessions = []
        score_service = SafetyScoreService(None)
        
        for item in unique_items:
            trip = item.get("trips")
            if not trip:
                continue
            
            session = sessions_map.get(trip["id"])
            if not session:
                continue
            
            started_at = session.get("started_at")
            ended_at = session.get("ended_at")
            duration_secs = 0
            if started_at:
                try:
                    clean_iso_start = started_at[:-1] + '+00:00' if started_at.endswith('Z') else started_at
                    start_time = datetime.fromisoformat(clean_iso_start)
                    if ended_at:
                        clean_iso_end = ended_at[:-1] + '+00:00' if ended_at.endswith('Z') else ended_at
                        end_time = datetime.fromisoformat(clean_iso_end)
                    else:
                        end_time = datetime.utcnow().replace(tzinfo=timezone.utc)
                    
                    if start_time.tzinfo is None:
                        start_time = start_time.replace(tzinfo=timezone.utc)
                    if end_time.tzinfo is None:
                        end_time = end_time.replace(tzinfo=timezone.utc)
                        
                    duration_secs = int((end_time - start_time).total_seconds())
                except Exception:
                    pass
            
            score_val = session.get("safety_score", 100)
            alerts_cnt = session.get("total_alerts", 0)
            grade = score_service.get_grade(score_val)
            
            warnings = 0
            high_risks = 0
            try:
                events_query = db.table("telemetry_events")\
                    .select("status")\
                    .eq("session_id", session["id"])\
                    .execute()
                if events_query.data:
                    for ev in events_query.data:
                        if ev.get("status") == "WARNING":
                            warnings += 1
                        elif ev.get("status") == "HIGH RISK":
                            high_risks += 1
            except Exception:
                pass
            
            total_duration_secs += duration_secs
            total_score += score_val
            total_alerts += alerts_cnt
            total_warnings += warnings
            total_high_risks += high_risks
            
            if score_val > best_score:
                best_score = score_val
            if score_val < worst_score:
                worst_score = score_val
                
            if grade == "Excellent":
                grade_dist["excellent"] += 1
            elif grade == "Good":
                grade_dist["good"] += 1
            elif grade == "Needs Attention":
                grade_dist["needs_attention"] += 1
            else:
                grade_dist["high_risk"] += 1
            
            duration_hours = max(0.0, duration_secs / 3600.0)
            alert_rate = score_service.calculate_alert_rate(alerts_cnt, duration_hours)
            
            report_sessions.append({
                "id": session["id"],
                "vehicle_id": trip["vehicle_id"],
                "route_name": trip["route_name"],
                "started_at": started_at,
                "ended_at": ended_at,
                "duration_seconds": duration_secs,
                "safety_score": score_val,
                "safety_grade": grade,
                "alert_rate": alert_rate,
                "warning_count": warnings,
                "high_risk_count": high_risks,
                "total_alerts": alerts_cnt
            })
            
        avg_score = total_score / total_trips if total_trips > 0 else 100.0
        avg_duration_mins = (total_duration_secs / 60.0) / total_trips if total_trips > 0 else 0.0
        total_hours = total_duration_secs / 3600.0
        avg_alert_rate = total_alerts / total_hours if total_hours > 0 else 0.0
        
        return {
            "summary": {
                "total_trips": total_trips,
                "total_driving_hours": total_hours,
                "average_safety_score": avg_score,
                "best_safety_score": best_score,
                "worst_safety_score": worst_score,
                "average_trip_duration_minutes": avg_duration_mins,
                "average_alert_rate": avg_alert_rate,
                "total_warnings": total_warnings,
                "total_high_risks": total_high_risks,
                "grade_distribution": grade_dist
            },
            "sessions": report_sessions
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate reports: {str(e)}"
        )

@router.get("/assigned")
def get_assigned_trip(
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Get the currently assigned active/pending trip for the authenticated driver.
    """

    try:
        driver_id = current_driver["id"]

        # First look for an ACTIVE trip assigned to this driver.
        trip_res = (
            db.table("trips")
            .select("*")
            .eq("driver_id", driver_id)
            .eq("trip_status", "ACTIVE")
            .order("trip_start_time", desc=True)
            .limit(1)
            .execute()
        )

        # If there is no ACTIVE trip, allow a PENDING assignment.
        if not trip_res.data:
            trip_res = (
                db.table("trips")
                .select("*")
                .eq("driver_id", driver_id)
                .eq("trip_status", "PENDING")
                .order("trip_start_time", desc=True)
                .limit(1)
                .execute()
            )

        if not trip_res.data:
            return None

        trip = trip_res.data[0]

        return {
            "id": trip["id"],
            "vehicle_id": trip["vehicle_id"],
            "route_name": trip["route_name"],
            "trip_status": trip["trip_status"],
            "trip_start_time": trip.get("trip_start_time"),
            "trip_end_time": trip.get("trip_end_time"),
            "driver_id": trip.get("driver_id")
        }

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch assigned trip: {str(e)}"
        )

@router.get("/{trip_id}/passengers")
def get_trip_passengers(
    trip_id: str,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Return the passenger manifest for the authenticated driver's assigned trip.
    """

    try:
        # Verify that this trip belongs to the authenticated driver.
        trip_res = (
            db.table("trips")
            .select("id, driver_id, vehicle_id, route_name, trip_status")
            .eq("id", trip_id)
            .eq("driver_id", current_driver["id"])
            .limit(1)
            .execute()
        )

        if not trip_res.data:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found or not assigned to this driver."
            )

        passenger_res = (
            db.table("passenger_trip_details")
            .select(
                "id, passenger_name, pnr_number, ticket_number, serial_number"
            )
            .eq("trip_id", trip_id)
            .order("created_at", desc=False)
            .execute()
        )

        return passenger_res.data or []

    except HTTPException:
        raise

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch trip passengers: {str(e)}"
        )