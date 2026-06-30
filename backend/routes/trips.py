from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from supabase import Client

from database import get_db
from backend_config import settings
from routes.passengers import get_current_passenger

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
    try:
        access_res = db.table("trip_access_sessions")\
            .select("id")\
            .eq("passenger_id", current_passenger["id"])\
            .eq("trip_id", trip_id)\
            .limit(1)\
            .execute()
        if not access_res.data or len(access_res.data) == 0:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied. You have not verified your ticket reference for this trip."
            )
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
    except Exception as e:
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
        # Pull speed alert threshold from configuration (safely fallback to 80 if setting is missing)
        threshold = getattr(settings, "SPEED_ALERT_THRESHOLD", 80)
        if speed > threshold:
            safety_status = "Overspeed Alert"
            latest_alert = f"Overspeed Alert: Current speed is {speed} km/h (Limit: {threshold} km/h)."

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
        last_updated=last_updated_time
    )
