from typing import Optional, List
from fastapi import APIRouter, Depends, HTTPException, status, Query
from supabase import Client
from database import get_db
from datetime import datetime, timezone
from pydantic import BaseModel, Field

router = APIRouter(prefix="/admin", tags=["Admin Operations"])

# ---------------------------------------------------------
# Stricter Pydantic Validation Models
# ---------------------------------------------------------
class TripStatusUpdatePayload(BaseModel):
    trip_status: str = Field(..., pattern="^(PENDING|ACTIVE|COMPLETED|CANCELLED)$")

class CreateTripPayload(BaseModel):
    vehicle_id: str = Field(..., min_length=1)
    route_name: str = Field(..., min_length=1)
    trip_status: Optional[str] = Field("PENDING", pattern="^(PENDING|ACTIVE|COMPLETED|CANCELLED)$")
    trip_start_time: Optional[str] = None

class CreatePassengerTicketPayload(BaseModel):
    trip_id: str
    passenger_name: str = Field(..., min_length=1)
    pnr_number: Optional[str] = None
    ticket_number: Optional[str] = None
    serial_number: Optional[str] = None

# ---------------------------------------------------------
# Optimized Telemetry Fetcher
# ---------------------------------------------------------
def fetch_paginated_telemetry(db: Client, status_filter: Optional[str] = None, limit: int = 1000, offset: int = 0) -> List[dict]:
    """
    Fetches events using safe, single-pass pagination instead of a blocking while loop.
    """
    query = db.table("telemetry_events")\
        .select("*, driving_sessions(vehicle_id, trip_id, trips(route_name))")\
        .order("timestamp", desc=True)

    if status_filter == "WARNING":
        query = query.eq("status", "WARNING")
    elif status_filter == "HIGH_RISK":
        query = query.eq("status", "HIGH RISK")

    # Clamp max limit to 1000 to prevent server memory bloat
    safe_limit = min(limit, 1000)
    query = query.range(offset, offset + safe_limit - 1)
    
    res = query.execute()
    return res.data or []

def sync_session_safety_score(db: Client, trip_id: str):
    """
    Syncs the computed safety_score from latest_telemetry or telemetry_events to driving_sessions.safety_score
    """
    try:
        sessions_res = db.table("driving_sessions").select("id, latest_telemetry").eq("trip_id", trip_id).execute()
        if sessions_res.data:
            for s in sessions_res.data:
                latest = s.get("latest_telemetry") or {}
                if "safety_score" in latest and latest["safety_score"] is not None:
                    computed_score = latest["safety_score"]
                else:
                    ev_res = db.table("telemetry_events").select("status").eq("session_id", s["id"]).execute()
                    events = ev_res.data or []
                    w = sum(1 for e in events if e.get("status") == "WARNING")
                    hr = sum(1 for e in events if e.get("status") == "HIGH RISK")
                    computed_score = max(0, 100 - (w * 2) - (hr * 10))

                now_iso = datetime.utcnow().isoformat()
                db.table("driving_sessions").update({
                    "safety_score": computed_score,
                    "ended_at": now_iso
                }).eq("id", s["id"]).execute()
    except Exception as e:
        print(f"Error syncing session safety score: {e}")

def sync_completed_trips(db: Client):
    """
    Auto-updates trip statuses in database:
    1. Auto-activates PENDING trips whose scheduled start time has arrived (<= now).
    2. Auto-completes ACTIVE trips whose trip_end_time is set or whose linked driving sessions are ended.
    """
    try:
        # 1. Auto-activate PENDING trips whose scheduled start time has arrived
        pending_res = db.table("trips").select("id, trip_start_time").eq("trip_status", "PENDING").execute()
        if pending_res.data:
            now_utc = datetime.now(timezone.utc)
            for t in pending_res.data:
                st = t.get("trip_start_time")
                if st:
                    clean_st = st[:-1] + '+00:00' if st.endswith('Z') else st
                    try:
                        dt = datetime.fromisoformat(clean_st)
                        if dt.tzinfo is None:
                            dt = dt.replace(tzinfo=timezone.utc)
                        if dt <= now_utc:
                            db.table("trips").update({"trip_status": "ACTIVE"}).eq("id", t["id"]).execute()
                    except Exception:
                        pass

        # 2. Trips with non-null trip_end_time but still ACTIVE
        res = db.table("trips").select("id").eq("trip_status", "ACTIVE").not_.is_("trip_end_time", "null").execute()
        if res.data:
            for t in res.data:
                db.table("trips").update({"trip_status": "COMPLETED"}).eq("id", t["id"]).execute()
                sync_session_safety_score(db, t["id"])

        # 3. Active trips where all linked sessions have ended_at set
        active_trips_res = db.table("trips").select("id, driving_sessions(id, ended_at)").eq("trip_status", "ACTIVE").execute()
        if active_trips_res.data:
            for t in active_trips_res.data:
                sessions = t.get("driving_sessions", [])
                if sessions and all(s.get("ended_at") is not None for s in sessions):
                    latest_end = max(s.get("ended_at") for s in sessions)
                    db.table("trips").update({
                        "trip_status": "COMPLETED",
                        "trip_end_time": latest_end
                    }).eq("id", t["id"]).execute()
                    sync_session_safety_score(db, t["id"])
    except Exception as err:
        print(f"Warning syncing completed trips: {err}")

@router.get("/overview")
def get_admin_overview(db: Client = Depends(get_db)):
    """
    Returns trip status breakdown and exact PostgreSQL COUNT(*) totals for Dashboard.
    """
    try:
        sync_completed_trips(db)

        # 1. Trips count breakdown
        trips_res = db.table("trips").select("id, trip_status").execute()
        trips = trips_res.data or []
        
        total_trips = len(trips)
        active_trips = len([t for t in trips if t.get("trip_status") == "ACTIVE"])
        completed_trips = len([t for t in trips if t.get("trip_status") == "COMPLETED"])
        cancelled_trips = len([t for t in trips if t.get("trip_status") == "CANCELLED"])
        pending_trips = len([t for t in trips if t.get("trip_status") == "PENDING"])

        # 2. Exact PostgreSQL COUNT(*) queries for telemetry_events
        total_res = db.table("telemetry_events").select("id", count="exact").execute()
        total_telemetry = total_res.count if total_res.count is not None else len(total_res.data or [])

        warn_res = db.table("telemetry_events").select("id", count="exact").eq("status", "WARNING").execute()
        total_warnings = warn_res.count if warn_res.count is not None else 0

        risk_res = db.table("telemetry_events").select("id", count="exact").eq("status", "HIGH RISK").execute()
        total_high_risks = risk_res.count if risk_res.count is not None else 0

        return {
            "total_trips": total_trips,
            "active_trips": active_trips,
            "completed_trips": completed_trips,
            "cancelled_trips": cancelled_trips,
            "pending_trips": pending_trips,
            "total_telemetry": total_telemetry,
            "total_warnings": total_warnings,
            "total_high_risks": total_high_risks
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch admin overview stats: {str(e)}"
        )

@router.get("/trips")
def get_admin_trips(
    status_filter: Optional[str] = "ALL",
    search: Optional[str] = None,
    db: Client = Depends(get_db)
):
    """
    Returns list of all trip records with linked driving sessions.
    """
    try:
        sync_completed_trips(db)

        query = db.table("trips").select("*, driving_sessions(*)").order("created_at", desc=True)
        if status_filter and status_filter != "ALL":
            query = query.eq("trip_status", status_filter)

        res = query.execute()
        trips = res.data or []

        if search and search.strip():
            q = search.strip().lower()
            trips = [
                t for t in trips
                if (t.get("vehicle_id") and q in t["vehicle_id"].lower()) or
                   (t.get("route_name") and q in t["route_name"].lower())
            ]

        return trips
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch admin trips: {str(e)}"
        )

@router.post("/trips", status_code=status.HTTP_201_CREATED)
def create_admin_trip(payload: CreateTripPayload, db: Client = Depends(get_db)):
    """
    Create a new trip record in the trips database table.
    """
    veh_id = payload.vehicle_id.strip()
    route = payload.route_name.strip()
    if not veh_id or not route:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Vehicle ID and Route Name are required."
        )

    trip_status = (payload.trip_status or "PENDING").upper()
    valid_statuses = ["PENDING", "ACTIVE", "COMPLETED", "CANCELLED"]
    if trip_status not in valid_statuses:
        trip_status = "PENDING"

    start_time = payload.trip_start_time
    if not start_time:
        start_time = datetime.utcnow().isoformat()

    new_trip = {
        "vehicle_id": veh_id,
        "route_name": route,
        "trip_status": trip_status,
        "trip_start_time": start_time
    }

    try:
        res = db.table("trips").insert(new_trip).execute()
        if not res.data or len(res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to insert trip record."
            )
        return res.data[0]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to create trip: {str(e)}"
        )

@router.patch("/trips/{trip_id}/status")
def update_admin_trip_status(
    trip_id: str,
    payload: TripStatusUpdatePayload,
    db: Client = Depends(get_db)
):
    """
    Manually update a trip's status (ACTIVE, COMPLETED, PENDING, CANCELLED).
    """
    valid_statuses = ["PENDING", "ACTIVE", "COMPLETED", "CANCELLED"]
    new_status = payload.trip_status.upper()
    if new_status not in valid_statuses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid status '{new_status}'. Must be one of {valid_statuses}"
        )

    update_fields = {"trip_status": new_status}
    if new_status == "COMPLETED":
        update_fields["trip_end_time"] = datetime.utcnow().isoformat()
    elif new_status == "ACTIVE":
        update_fields["trip_end_time"] = None

    try:
        res = db.table("trips").update(update_fields).eq("id", trip_id).execute()
        if not res.data or len(res.data) == 0:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Trip not found")

        if new_status == "COMPLETED":
            sync_session_safety_score(db, trip_id)

        return res.data[0]
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to update trip status: {str(e)}"
        )

@router.get("/trips/{trip_id}")
def get_admin_trip_details(trip_id: str, db: Client = Depends(get_db)):
    """
    Returns full details for a single trip, including manifest and telemetry events.
    """
    try:
        # 1. Fetch trip record
        trip_res = db.table("trips").select("*").eq("id", trip_id).execute()
        if not trip_res.data or len(trip_res.data) == 0:
            raise HTTPException(status_code=404, detail="Trip not found")

        trip = trip_res.data[0]

        # 2. Linked driving sessions
        sessions_res = db.table("driving_sessions").select("*").eq("trip_id", trip_id).execute()
        sessions = sessions_res.data or []

        # 3. Passenger ticket manifest
        manifest_res = db.table("passenger_trip_details").select("*").eq("trip_id", trip_id).execute()
        manifest = manifest_res.data or []

        # 4. Telemetry events for sessions (chunked to bypass PostgREST's 1,000 row default limit)
        events = []
        if sessions:
            session_ids = [s["id"] for s in sessions]
            chunk_size = 1000
            current_offset = 0
            while True:
                ev_res = db.table("telemetry_events")\
                    .select("*")\
                    .in_("session_id", session_ids)\
                    .order("timestamp", desc=True)\
                    .range(current_offset, current_offset + chunk_size - 1)\
                    .execute()
                chunk = ev_res.data or []
                if not chunk:
                    break
                events.extend(chunk)
                if len(chunk) < chunk_size:
                    break
                current_offset += chunk_size

        return {
            "trip": trip,
            "sessions": sessions,
            "manifest": manifest,
            "events": events
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch trip details: {str(e)}"
        )

@router.get("/telemetry")
def get_admin_telemetry(
    limit: int = Query(1000, le=1000),
    offset: int = Query(0, ge=0),
    db: Client = Depends(get_db)
):
    """
    Returns paginated telemetry events log.
    """
    try:
        # Exact server-side DB counts
        total_res = db.table("telemetry_events").select("id", count="exact").execute()
        total_count = total_res.count if total_res.count is not None else 0

        risk_res = db.table("telemetry_events").select("id", count="exact").eq("status", "HIGH RISK").execute()
        high_risk_count = risk_res.count if risk_res.count is not None else 0

        warn_res = db.table("telemetry_events").select("id", count="exact").eq("status", "WARNING").execute()
        warning_count = warn_res.count if warn_res.count is not None else 0

        events = fetch_paginated_telemetry(db, limit=limit, offset=offset)

        return {
            "total_count": total_count,
            "high_risk_count": high_risk_count,
            "warning_count": warning_count,
            "events": events
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch telemetry events: {str(e)}"
        )

@router.get("/alerts")
def get_admin_alerts(
    severity_filter: Optional[str] = "ALL",
    search: Optional[str] = None,
    limit: int = Query(1000, le=1000),
    offset: int = Query(0, ge=0),
    db: Client = Depends(get_db)
):
    """
    Returns warnings and critical risk events.
    """
    try:
        total_res = db.table("telemetry_events").select("id", count="exact").execute()
        total_count = total_res.count if total_res.count is not None else 0

        risk_res = db.table("telemetry_events").select("id", count="exact").eq("status", "HIGH RISK").execute()
        high_risk_count = risk_res.count if risk_res.count is not None else 0

        warn_res = db.table("telemetry_events").select("id", count="exact").eq("status", "WARNING").execute()
        warning_count = warn_res.count if warn_res.count is not None else 0

        alerts = fetch_paginated_telemetry(db, status_filter=severity_filter, limit=limit, offset=offset)

        if search and search.strip():
            q = search.strip().lower()
            filtered = []
            for a in alerts:
                reason = (a.get("reason") or "").lower()
                status_val = (a.get("status") or "").lower()
                veh = (a.get("driving_sessions", {}).get("vehicle_id") or "").lower()
                route = (a.get("driving_sessions", {}).get("trips", {}).get("route_name") or "").lower()
                if q in reason or q in status_val or q in veh or q in route:
                    filtered.append(a)
            alerts = filtered

        return {
            "total_count": total_count,
            "high_risk_count": high_risk_count,
            "warning_count": warning_count,
            "alerts": alerts
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch admin alerts: {str(e)}"
        )

@router.get("/manifest")
def get_admin_manifest_and_audit(db: Client = Depends(get_db)):
    """
    Returns passenger ticket manifests and trip verification access audit logs.
    """
    try:
        manifest_res = db.table("passenger_trip_details")\
            .select("*, trips(vehicle_id, route_name, trip_status)")\
            .order("created_at", desc=True)\
            .execute()

        audit_res = db.table("trip_access_sessions")\
            .select("*, passengers(name, email), trips(vehicle_id, route_name)")\
            .order("verified_at", desc=True)\
            .execute()

        return {
            "manifests": manifest_res.data or [],
            "auditSessions": audit_res.data or []
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch manifest logs: {str(e)}"
        )

@router.post("/manifest", status_code=status.HTTP_201_CREATED)
def create_passenger_ticket(payload: CreatePassengerTicketPayload, db: Client = Depends(get_db)):
    """
    Create a new passenger ticket record for a trip.
    """
    trip_id = payload.trip_id.strip()
    name = payload.passenger_name.strip()
    pnr = (payload.pnr_number or "").strip() or None
    tkt = (payload.ticket_number or "").strip() or None
    srl = (payload.serial_number or "").strip() or None

    if not trip_id or not name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Trip selection and Passenger Name are required."
        )

    if not pnr and not tkt and not srl:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one ticket reference (PNR Number, Ticket Number, or Serial Number) is required."
        )

    new_ticket = {
        "trip_id": trip_id,
        "passenger_name": name,
        "pnr_number": pnr,
        "ticket_number": tkt,
        "serial_number": srl
    }

    try:
        res = db.table("passenger_trip_details").insert(new_ticket).execute()
        if not res.data or len(res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to create passenger ticket record."
            )
        return res.data[0]
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database insertion failed: {str(e)}"
        )