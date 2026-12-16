from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from supabase import Client

import os
import sys
project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
detector_root = os.path.join(project_root, "drowsiness-detector-upd")
if detector_root not in sys.path:
    sys.path.append(detector_root)

from modules.safety_score_service import SafetyScoreService  # type: ignore

from database import get_db
from routes.auth import get_current_driver

router = APIRouter(prefix="/sessions", tags=["Driving Sessions"])

# Pydantic Schemas
class SessionStartRequest(BaseModel):
    vehicle_id: str = Field(..., description="Unique identifier for the vehicle")

class SessionStartResponse(BaseModel):
    id: str
    driver_id: str
    vehicle_id: str
    started_at: str

class SessionEndRequest(BaseModel):
    session_id: str

class SessionEndResponse(BaseModel):
    id: str
    driver_id: str
    vehicle_id: str
    started_at: str
    ended_at: Optional[str]
    total_alerts: int
    safety_score: Optional[int] = 100
    safety_grade: Optional[str] = "Excellent"
    alert_rate: Optional[float] = None

class SafetyGradeDistribution(BaseModel):
    excellent: int
    good: int
    needs_attention: int
    high_risk: int

class DriverSummary(BaseModel):
    total_trips: int
    total_driving_hours: float
    average_safety_score: float
    best_safety_score: int
    worst_safety_score: int
    average_trip_duration_minutes: float
    average_alert_rate: float
    total_warnings: int
    total_high_risks: int
    grade_distribution: SafetyGradeDistribution

class SessionReportItem(BaseModel):
    id: str
    vehicle_id: str
    started_at: str
    ended_at: Optional[str]
    duration_seconds: float
    safety_score: int
    safety_grade: str
    alert_rate: float
    warning_count: int
    high_risk_count: int
    total_alerts: int

class DriverReportResponse(BaseModel):
    summary: DriverSummary
    sessions: List[SessionReportItem]

class TelemetryEventCreate(BaseModel):
    session_id: str
    status: str = Field(..., description="E.g., WARNING, HIGH RISK")
    reason: str = Field(..., description="E.g., Micro-sleep Pattern, Posture: FALLEN FORWARD")
    ear: Optional[float] = None
    mar: Optional[float] = None
    perclos: Optional[float] = None
    posture_state: Optional[str] = None
    risk_score: Optional[float] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None

class TelemetryEventResponse(BaseModel):
    id: str
    session_id: str
    status: str
    reason: str
    ear: Optional[float] = None
    mar: Optional[float] = None
    perclos: Optional[float] = None
    posture_state: Optional[str] = None
    risk_score: Optional[float] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    timestamp: str
    safety_score: Optional[int] = None
    safety_grade: Optional[str] = None
    warning_count: Optional[int] = None
    high_risk_count: Optional[int] = None

class EventLocationUpdate(BaseModel):
    latitude: float
    longitude: float

class SessionLocationUpdate(BaseModel):
    latitude: float
    longitude: float


# API Endpoints

@router.post("/start", response_model=SessionStartResponse, status_code=status.HTTP_201_CREATED)
def start_session(
    payload: SessionStartRequest, 
    current_driver: dict = Depends(get_current_driver), 
    db: Client = Depends(get_db)
):
    """
    Start a new driving session.
    """
    # 1. Auto-close any previous active sessions for this driver to prevent dangling sessions
    try:
        now_str = datetime.utcnow().isoformat()
        active_query = db.table("driving_sessions")\
            .select("id")\
            .eq("driver_id", current_driver["id"])\
            .is_("ended_at", "null")\
            .execute()
        
        if active_query.data and len(active_query.data) > 0:
            session_ids = [s["id"] for s in active_query.data]
            print(f"INFO: Auto-closing dangling active sessions for driver {current_driver['email']}: {session_ids}")
            db.table("driving_sessions")\
                .update({"ended_at": now_str})\
                .in_("id", session_ids)\
                .execute()
    except Exception as e:
        print(f"WARNING: Failed to auto-close previous active sessions: {e}")

    # 2. Link session to active or pending trip for this vehicle
    trip_id = None
    try:
        trip_res = db.table("trips")\
            .select("id, trip_status")\
            .eq("vehicle_id", payload.vehicle_id)\
            .in_("trip_status", ["ACTIVE", "PENDING"])\
            .order("trip_start_time", desc=True)\
            .limit(1)\
            .execute()
        if trip_res.data and len(trip_res.data) > 0:
            matched_trip = trip_res.data[0]
            trip_id = matched_trip["id"]
            if matched_trip.get("trip_status") == "PENDING":
                db.table("trips").update({"trip_status": "ACTIVE"}).eq("id", trip_id).execute()
    except Exception as trip_err:
        print(f"WARNING: Could not link trip to session: {trip_err}")

    session_data = {
        "driver_id": current_driver["id"],
        "vehicle_id": payload.vehicle_id
    }
    if trip_id:
        session_data["trip_id"] = trip_id
    
    try:
        response = db.table("driving_sessions").insert(session_data).execute()
        if not response.data or len(response.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Could not create driving session"
            )
        session = response.data[0]
        return SessionStartResponse(
            id=session["id"],
            driver_id=session["driver_id"],
            vehicle_id=session["vehicle_id"],
            started_at=session["started_at"]
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database insert failed: {str(e)}"
        )


@router.post("/end", response_model=SessionEndResponse)
def end_session(
    payload: SessionEndRequest, 
    current_driver: dict = Depends(get_current_driver), 
    db: Client = Depends(get_db)
):
    """
    End an active driving session.
    Automatically tallies all telemetry warnings logged during the ride.
    """
    # 1. Verify session exists and belongs to current driver
    try:
        session_query = db.table("driving_sessions").select("*").eq("id", payload.session_id).execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_440_NOT_FOUND,
                detail="Session not found"
            )
        
        session = session_query.data[0]
        if session["driver_id"] != current_driver["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized access to this session"
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Session query failed: {str(e)}"
        )

    # 2. Count telemetry events logged during this session
    try:
        warnings_res = db.table("telemetry_events")\
            .select("id")\
            .eq("session_id", payload.session_id)\
            .eq("status", "WARNING")\
            .execute()
        warnings_count = len(warnings_res.data) if warnings_res.data else 0

        high_risk_res = db.table("telemetry_events")\
            .select("id")\
            .eq("session_id", payload.session_id)\
            .eq("status", "HIGH RISK")\
            .execute()
        high_risk_count = len(high_risk_res.data) if high_risk_res.data else 0
        total_alerts = warnings_count + high_risk_count
    except Exception as e:
        warnings_count = 0
        high_risk_count = 0
        total_alerts = 0

    # 3. Calculate session safety score and update driving_sessions record
    started_at_str = session.get("started_at")
    try:
        if started_at_str:
            clean_iso = started_at_str
            if clean_iso.endswith('Z'):
                clean_iso = clean_iso[:-1] + '+00:00'
            start_time = datetime.fromisoformat(clean_iso)
        else:
            start_time = datetime.utcnow()
    except Exception:
        start_time = datetime.utcnow()

    from datetime import timezone
    if start_time.tzinfo is None:
        start_time = start_time.replace(tzinfo=timezone.utc)
    
    now = datetime.now(timezone.utc)
    elapsed_seconds = (now - start_time).total_seconds()
    duration_hours = max(0.0, elapsed_seconds / 3600.0)

    score_service = SafetyScoreService(None)
    final_score = score_service.calculate_score(warnings_count, high_risk_count)
    final_alert_rate = score_service.calculate_alert_rate(total_alerts, duration_hours)

    now_str = datetime.utcnow().isoformat()
    try:
        update_res = db.table("driving_sessions").update({
            "ended_at": now_str,
            "total_alerts": total_alerts,
            "safety_score": final_score
        }).eq("id", payload.session_id).execute()
        
        if not update_res.data or len(update_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Could not update session end status"
            )
        
        ended_session = update_res.data[0]
        if ended_session.get("trip_id"):
            try:
                db.table("trips").update({
                    "trip_status": "COMPLETED",
                    "trip_end_time": now_str
                }).eq("id", ended_session["trip_id"]).execute()
            except Exception as t_err:
                print(f"Warning: Failed to sync trip status on session end: {t_err}")

        score_val = ended_session.get("safety_score", 100)
        return SessionEndResponse(
            id=ended_session["id"],
            driver_id=ended_session["driver_id"],
            vehicle_id=ended_session["vehicle_id"],
            started_at=ended_session["started_at"],
            ended_at=ended_session["ended_at"],
            total_alerts=ended_session["total_alerts"],
            safety_score=score_val,
            safety_grade=score_service.get_grade(score_val),
            alert_rate=final_alert_rate
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database update failed: {str(e)}"
        )


@router.post("/event", response_model=TelemetryEventResponse, status_code=status.HTTP_201_CREATED)
def log_telemetry_event(
    event_data: TelemetryEventCreate,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Log a real-time fatigue or drowsiness event during a session.
    """
    # 1. Verify session exists and belongs to the driver
    try:
        session_query = db.table("driving_sessions").select("driver_id, total_alerts").eq("id", event_data.session_id).execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Driving session does not exist"
            )
        
        session = session_query.data[0]
        if session["driver_id"] != current_driver["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied to this session"
            )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Session verification failed: {str(e)}"
        )

    # 2. Insert telemetry event
    new_event = {
        "session_id": event_data.session_id,
        "status": event_data.status,
        "reason": event_data.reason,
        "ear": event_data.ear,
        "mar": event_data.mar,
        "perclos": event_data.perclos,
        "posture_state": event_data.posture_state,
        "risk_score": event_data.risk_score,
        "latitude": event_data.latitude,
        "longitude": event_data.longitude
    }

    try:
        response = db.table("telemetry_events").insert(new_event).execute()
        if not response.data or len(response.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Could not save telemetry event"
            )
        
        logged_event = response.data[0]

        # 3. Increment alert count on session
        current_alerts = session.get("total_alerts", 0)
        db.table("driving_sessions").update({
            "total_alerts": current_alerts + 1
        }).eq("id", event_data.session_id).execute()

        return TelemetryEventResponse(
            id=logged_event["id"],
            session_id=logged_event["session_id"],
            status=logged_event["status"],
            reason=logged_event["reason"],
            ear=logged_event["ear"],
            mar=logged_event["mar"],
            perclos=logged_event.get("perclos"),
            posture_state=logged_event.get("posture_state"),
            risk_score=logged_event.get("risk_score"),
            latitude=logged_event["latitude"],
            longitude=logged_event["longitude"],
            timestamp=logged_event["timestamp"]
        )
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to record event: {str(e)}"
        )


@router.get("/history", response_model=List[SessionEndResponse])
def get_session_history(
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Get all driving sessions for the logged in driver.
    """
    try:
        response = db.table("driving_sessions")\
            .select("*")\
            .eq("driver_id", current_driver["id"])\
            .order("started_at", desc=True)\
            .execute()
        
        sessions = []
        score_service = SafetyScoreService(None)
        from datetime import timezone
        for s in response.data:
            score_val = s.get("safety_score", 100)
            total_alerts = s.get("total_alerts", 0)
            
            started_at_str = s.get("started_at")
            ended_at_str = s.get("ended_at")
            
            duration_hours = 0.0
            try:
                if started_at_str:
                    clean_iso_start = started_at_str[:-1] + '+00:00' if started_at_str.endswith('Z') else started_at_str
                    start_time = datetime.fromisoformat(clean_iso_start)
                    
                    if ended_at_str:
                        clean_iso_end = ended_at_str[:-1] + '+00:00' if ended_at_str.endswith('Z') else ended_at_str
                        end_time = datetime.fromisoformat(clean_iso_end)
                    else:
                        end_time = datetime.utcnow().replace(tzinfo=timezone.utc)
                    
                    if start_time.tzinfo is None:
                        start_time = start_time.replace(tzinfo=timezone.utc)
                    if end_time.tzinfo is None:
                        end_time = end_time.replace(tzinfo=timezone.utc)
                        
                    elapsed_seconds = (end_time - start_time).total_seconds()
                    duration_hours = max(0.0, elapsed_seconds / 3600.0)
            except Exception as parse_err:
                print(f"WARNING: Error parsing session duration in history: {parse_err}")
                
            rate_val = score_service.calculate_alert_rate(total_alerts, duration_hours)
            
            sessions.append(
                SessionEndResponse(
                    id=s["id"],
                    driver_id=s["driver_id"],
                    vehicle_id=s["vehicle_id"],
                    started_at=s["started_at"],
                    ended_at=s.get("ended_at"),
                    total_alerts=total_alerts,
                    safety_score=score_val,
                    safety_grade=score_service.get_grade(score_val),
                    alert_rate=rate_val
                )
            )
        return sessions
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to retrieve history: {str(e)}"
        )


@router.get("/{session_id}/events", response_model=List[TelemetryEventResponse])
def get_session_events(
    session_id: str,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Get all telemetry events for a specific driving session.
    """
    # Verify ownership
    try:
        session_query = db.table("driving_sessions").select("driver_id").eq("id", session_id).execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Session not found"
            )
        if session_query.data[0]["driver_id"] != current_driver["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized access to this session data"
            )
            
        # Get events
        response = db.table("telemetry_events")\
            .select("*")\
            .eq("session_id", session_id)\
            .order("timestamp", desc=False)\
            .execute()
            
        events = []
        for e in response.data:
            events.append(
                TelemetryEventResponse(
                    id=e["id"],
                    session_id=e["session_id"],
                    status=e["status"],
                    reason=e["reason"],
                    ear=e.get("ear"),
                    mar=e.get("mar"),
                    perclos=e.get("perclos"),
                    posture_state=e.get("posture_state"),
                    risk_score=e.get("risk_score"),
                    latitude=e.get("latitude"),
                    longitude=e.get("longitude"),
                    timestamp=e["timestamp"]
                )
            )
        return events
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error loading events: {str(e)}"
        )


@router.get("/{session_id}/latest-event", response_model=Optional[TelemetryEventResponse])
def get_latest_session_event(
    session_id: str,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Get the single latest telemetry event logged for this active session.
    Reads from the lightweight latest_telemetry column for NORMAL state,
    and from the database table for alerts to provide the persistent event ID.
    """
    try:
        # 1. Verify session ownership and select latest_telemetry
        session_query = db.table("driving_sessions")\
            .select("driver_id, latest_telemetry")\
            .eq("id", session_id)\
            .execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Session not found"
            )
        
        session = session_query.data[0]
        if session["driver_id"] != current_driver["id"]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized access to this session data"
            )

        latest_telemetry = session.get("latest_telemetry") or {}
        score_val = latest_telemetry.get("safety_score")
        warning_cnt = latest_telemetry.get("warning_count")
        high_risk_cnt = latest_telemetry.get("high_risk_count")
        score_service = SafetyScoreService(None)
        grade_val = score_service.get_grade(score_val) if score_val is not None else None

        status_val = latest_telemetry.get("status", "NORMAL")

        # 2. If it is an alert, query telemetry_events table to get the persistent ID
        if status_val != "NORMAL":
            events_res = db.table("telemetry_events")\
                .select("*")\
                .eq("session_id", session_id)\
                .order("timestamp", desc=True)\
                .limit(1)\
                .execute()
            
            if events_res.data and len(events_res.data) > 0:
                e = events_res.data[0]
                return TelemetryEventResponse(
                    id=e["id"],
                    session_id=e["session_id"],
                    status=e["status"],
                    reason=e["reason"],
                    ear=e.get("ear"),
                    mar=e.get("mar"),
                    perclos=e.get("perclos"),
                    posture_state=e.get("posture_state"),
                    risk_score=e.get("risk_score"),
                    latitude=e.get("latitude"),
                    longitude=e.get("longitude"),
                    timestamp=e["timestamp"],
                    safety_score=score_val,
                    safety_grade=grade_val,
                    warning_count=warning_cnt,
                    high_risk_count=high_risk_cnt
                )

        # 3. Fallback/Default: return telemetry data directly from JSON
        dummy_id = f"telemetry-{session_id}"
        now_str = datetime.utcnow().isoformat() + "Z"
        
        return TelemetryEventResponse(
            id=dummy_id,
            session_id=session_id,
            status=status_val,
            reason=latest_telemetry.get("reason", "Driver appears normal"),
            ear=latest_telemetry.get("ear"),
            mar=latest_telemetry.get("mar"),
            perclos=latest_telemetry.get("perclos"),
            posture_state=latest_telemetry.get("posture_state"),
            risk_score=latest_telemetry.get("risk_score"),
            latitude=None,
            longitude=None,
            timestamp=now_str,
            safety_score=score_val,
            safety_grade=grade_val,
            warning_count=warning_cnt,
            high_risk_count=high_risk_cnt
        )
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error loading latest event: {str(e)}"
        )


@router.post("/{session_id}/location")
def update_session_location(
    session_id: str,
    payload: SessionLocationUpdate,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Bulk update latitude and longitude for all telemetry events in a session that lack coordinates.
    """
    try:
        # 1. Verify session ownership
        session_query = db.table("driving_sessions").select("driver_id").eq("id", session_id).execute()
        if not session_query.data or len(session_query.data) == 0:
            raise HTTPException(status_code=404, detail="Session not found")
        if session_query.data[0]["driver_id"] != current_driver["id"]:
            raise HTTPException(status_code=403, detail="Unauthorized access to this session")

        # 2. Bulk update events where latitude is NULL
        db.table("telemetry_events")\
            .update({
                "latitude": payload.latitude,
                "longitude": payload.longitude
            })\
            .eq("session_id", session_id)\
            .is_("latitude", "null")\
            .execute()
            
        return {"status": "success", "message": "Bulk coordinates updated successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database error bulk updating locations: {str(e)}"
        )


@router.get("/reports", response_model=DriverReportResponse)
def get_reports(
    days: Optional[int] = None,
    current_driver: dict = Depends(get_current_driver),
    db: Client = Depends(get_db)
):
    """
    Get Driver Safety reports and session analytics.
    """
    try:
        from modules.report_service import ReportService  # type: ignore
        service = ReportService(db)
        return service.generate_driver_report(current_driver["id"], days)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate safety reports: {str(e)}"
        )
