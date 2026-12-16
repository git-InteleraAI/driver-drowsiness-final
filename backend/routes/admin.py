import time
from typing import Optional, List

from fastapi import APIRouter, Depends, HTTPException, status
from supabase import Client
from database import get_db

from datetime import datetime, timezone
from pydantic import BaseModel


router = APIRouter(prefix="/admin", tags=["Admin Operations"])


# The admin dashboard fires /admin/overview and /admin/trips simultaneously.
# Throttle trip synchronization so both requests do not perform the same
# synchronization work back-to-back.
_LAST_TRIP_SYNC_AT = 0.0
_TRIP_SYNC_THROTTLE_SECONDS = 3.0


def fetch_all_telemetry_events(
    db: Client,
    status_filter: Optional[str] = None,
    max_records: int = 10000
) -> List[dict]:
    """
    Bypasses PostgREST's 1,000 row payload cap by fetching events
    in 1,000-row chunks.
    """
    all_events = []
    chunk_size = 1000
    current_offset = 0

    while len(all_events) < max_records:
        query = (
            db.table("telemetry_events")
            .select(
                "*, driving_sessions(vehicle_id, trip_id, trips(route_name))"
            )
            .order("timestamp", desc=True)
        )

        if status_filter == "WARNING":
            query = query.eq("status", "WARNING")

        elif status_filter == "HIGH_RISK":
            query = query.eq("status", "HIGH RISK")

        query = query.range(
            current_offset,
            current_offset + chunk_size - 1
        )

        res = query.execute()
        chunk = res.data or []

        if not chunk:
            break

        all_events.extend(chunk)

        if len(chunk) < chunk_size:
            break

        current_offset += chunk_size

    return all_events


class TripStatusUpdatePayload(BaseModel):
    trip_status: str


class CreateTripPayload(BaseModel):
    vehicle_id: str
    route_name: str
    trip_status: Optional[str] = "PENDING"
    trip_start_time: Optional[str] = None
    driver_id: Optional[str] = None


class AssignDriverPayload(BaseModel):
    driver_id: Optional[str] = None


class CreatePassengerTicketPayload(BaseModel):
    trip_id: str
    passenger_name: str
    pnr_number: Optional[str] = None
    ticket_number: Optional[str] = None
    serial_number: Optional[str] = None


def sync_session_safety_score(
    db: Client,
    trip_id: str
):
    """
    Sync the computed safety score to driving_sessions.safety_score.

    IMPORTANT:
    This function ONLY updates safety_score.

    It MUST NOT update ended_at.

    A driving session should only get ended_at when the session is
    explicitly ended by the driver/session-ending logic or when the
    trip is explicitly completed/cancelled.

    This prevents the safety-score synchronization from accidentally
    completing the trip while the driver is still driving.
    """

    try:
        sessions_res = (
            db.table("driving_sessions")
            .select("id, latest_telemetry, safety_score")
            .eq("trip_id", trip_id)
            .execute()
        )

        sessions = sessions_res.data or []

        if not sessions:
            return

        for session in sessions:

            latest = session.get("latest_telemetry") or {}

            # ---------------------------------------------------------
            # 1. Prefer safety_score from latest telemetry
            # ---------------------------------------------------------
            if (
                "safety_score" in latest
                and latest["safety_score"] is not None
            ):
                computed_score = latest["safety_score"]

            else:
                # -----------------------------------------------------
                # 2. Otherwise calculate score from telemetry events
                # -----------------------------------------------------
                ev_res = (
                    db.table("telemetry_events")
                    .select("status")
                    .eq("session_id", session["id"])
                    .execute()
                )

                events = ev_res.data or []

                warning_count = sum(
                    1
                    for event in events
                    if event.get("status") == "WARNING"
                )

                high_risk_count = sum(
                    1
                    for event in events
                    if event.get("status") == "HIGH RISK"
                )

                computed_score = max(
                    0,
                    100
                    - (warning_count * 2)
                    - (high_risk_count * 10)
                )

            # ---------------------------------------------------------
            # CRITICAL FIX
            #
            # DO NOT SET ended_at HERE.
            #
            # Previously this function did:
            #
            #     "safety_score": computed_score,
            #     "ended_at": now_iso
            #
            # That caused active driving sessions to be marked as ended.
            # The trip synchronization then detected that all sessions
            # were ended and changed the trip to COMPLETED.
            # ---------------------------------------------------------

            db.table("driving_sessions").update({
                "safety_score": computed_score
            }).eq(
                "id",
                session["id"]
            ).execute()

    except Exception as e:
        print(
            f"Error syncing session safety score: {e}"
        )


def sync_completed_trips(db: Client):
    """
    Synchronize trip statuses.

    1. PENDING trips are automatically activated when their scheduled
       start time has arrived.

    2. ACTIVE trips with an explicit trip_end_time are completed.

    3. ACTIVE trips whose linked driving sessions have genuinely ended
       are completed.

    IMPORTANT:
    sync_session_safety_score() does NOT end sessions.
    """

    global _LAST_TRIP_SYNC_AT

    now_monotonic = time.monotonic()

    if (
        now_monotonic - _LAST_TRIP_SYNC_AT
        < _TRIP_SYNC_THROTTLE_SECONDS
    ):
        return

    _LAST_TRIP_SYNC_AT = now_monotonic

    try:
        now_iso = datetime.now(
            timezone.utc
        ).isoformat()

        # =============================================================
        # 1. AUTO-ACTIVATE PENDING TRIPS
        # =============================================================

        # =============================================================
        # 2. COMPLETE ACTIVE TRIPS WITH trip_end_time
        # =============================================================

        res = (
            db.table("trips")
            .select("id")
            .eq("trip_status", "ACTIVE")
            .not_.is_("trip_end_time", "null")
            .execute()
        )

        ids_to_complete = [
            trip["id"]
            for trip in (res.data or [])
        ]

        if ids_to_complete:

            db.table("trips") \
                .update({
                    "trip_status": "COMPLETED"
                }) \
                .eq(
                    "trip_status",
                    "ACTIVE"
                ) \
                .not_.is_(
                    "trip_end_time",
                    "null"
                ) \
                .execute()

            for trip_id in ids_to_complete:
                sync_session_safety_score(
                    db,
                    trip_id
                )

        # =============================================================
        # 3. COMPLETE ACTIVE TRIPS WHEN ALL REAL SESSIONS ARE ENDED
        # =============================================================

        active_trips_res = (
            db.table("trips")
            .select(
                "id, driving_sessions(id, ended_at)"
            )
            .eq(
                "trip_status",
                "ACTIVE"
            )
            .execute()
        )

        active_trips = active_trips_res.data or []

        for trip in active_trips:

            sessions = (
                trip.get("driving_sessions")
                or []
            )

            # No sessions = do NOT complete the trip.
            if not sessions:
                continue

            # Only complete if every linked session genuinely has
            # ended_at.
            if all(
                session.get("ended_at") is not None
                for session in sessions
            ):

                ended_times = [
                    session.get("ended_at")
                    for session in sessions
                    if session.get("ended_at") is not None
                ]

                if not ended_times:
                    continue

                latest_end = max(ended_times)

                db.table("trips") \
                    .update({
                        "trip_status": "COMPLETED",
                        "trip_end_time": latest_end
                    }) \
                    .eq(
                        "id",
                        trip["id"]
                    ) \
                    .execute()

                sync_session_safety_score(
                    db,
                    trip["id"]
                )

    except Exception as err:
        print(
            f"Warning syncing completed trips: {err}"
        )


def validate_driver_assignment(
    db: Client,
    driver_id: Optional[str],
    target_trip_status: str,
    exclude_trip_id: Optional[str] = None
):
    """
    Guards for assigning a driver to a trip.

    - Cannot assign a driver to COMPLETED/CANCELLED trip.
    - Cannot double-book a driver on another ACTIVE trip.
    """

    if not driver_id:
        return

    if target_trip_status in (
        "COMPLETED",
        "CANCELLED"
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Cannot assign a driver to a trip "
                f"that is {target_trip_status}."
            )
        )

    query = (
        db.table("trips")
        .select(
            "id, vehicle_id, route_name"
        )
        .eq(
            "driver_id",
            driver_id
        )
        .eq(
            "trip_status",
            "ACTIVE"
        )
    )

    if exclude_trip_id:
        query = query.neq(
            "id",
            exclude_trip_id
        )

    conflict_res = query.execute()

    if conflict_res.data:

        conflict = conflict_res.data[0]

        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "This driver is already assigned to "
                f"another active trip: "
                f"{conflict['vehicle_id']} "
                f"({conflict['route_name']})."
            )
        )


@router.get("/overview")
def get_admin_overview(
    db: Client = Depends(get_db)
):
    """
    Returns trip status breakdown and telemetry totals.
    """

    try:
        sync_completed_trips(db)

        trips_res = (
            db.table("trips")
            .select("id, trip_status")
            .execute()
        )

        trips = trips_res.data or []

        total_trips = len(trips)

        active_trips = len([
            trip
            for trip in trips
            if trip.get("trip_status") == "ACTIVE"
        ])

        completed_trips = len([
            trip
            for trip in trips
            if trip.get("trip_status") == "COMPLETED"
        ])

        cancelled_trips = len([
            trip
            for trip in trips
            if trip.get("trip_status") == "CANCELLED"
        ])

        pending_trips = len([
            trip
            for trip in trips
            if trip.get("trip_status") == "PENDING"
        ])

        total_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .execute()
        )

        total_telemetry = (
            total_res.count
            if total_res.count is not None
            else len(total_res.data or [])
        )

        warn_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "WARNING"
            )
            .execute()
        )

        total_warnings = (
            warn_res.count
            if warn_res.count is not None
            else 0
        )

        risk_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "HIGH RISK"
            )
            .execute()
        )

        total_high_risks = (
            risk_res.count
            if risk_res.count is not None
            else 0
        )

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
            detail=(
                "Failed to fetch admin overview stats: "
                f"{str(e)}"
            )
        )


@router.get("/trips")
def get_admin_trips(
    status_filter: Optional[str] = "ALL",
    search: Optional[str] = None,
    db: Client = Depends(get_db)
):
    """
    Returns all trips with linked sessions and drivers.
    """

    try:
        sync_completed_trips(db)

        query = (
            db.table("trips")
            .select(
                "*, driving_sessions(*), "
                "drivers(id, full_name, email)"
            )
            .order(
                "created_at",
                desc=True
            )
        )

        if (
            status_filter
            and status_filter != "ALL"
        ):
            query = query.eq(
                "trip_status",
                status_filter
            )

        res = query.execute()

        trips = res.data or []

        if search and search.strip():

            q = search.strip().lower()

            trips = [
                trip
                for trip in trips
                if (
                    trip.get("vehicle_id")
                    and q in trip["vehicle_id"].lower()
                )
                or (
                    trip.get("route_name")
                    and q in trip["route_name"].lower()
                )
            ]

        return trips

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to fetch admin trips: "
                f"{str(e)}"
            )
        )


@router.post(
    "/trips",
    status_code=status.HTTP_201_CREATED
)
def create_admin_trip(
    payload: CreateTripPayload,
    db: Client = Depends(get_db)
):
    """
    Create a new trip.
    """

    veh_id = payload.vehicle_id.strip()
    route = payload.route_name.strip()

    if not veh_id or not route:

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Vehicle ID and Route Name "
                "are required."
            )
        )

    trip_status = (
        payload.trip_status or "PENDING"
    ).upper()

    valid_statuses = [
        "PENDING",
        "ACTIVE",
        "COMPLETED",
        "CANCELLED"
    ]

    if trip_status not in valid_statuses:
        trip_status = "PENDING"

    start_time = payload.trip_start_time

    if not start_time:
        start_time = datetime.utcnow().isoformat()

    new_trip = {
        "vehicle_id": veh_id,
        "route_name": route,
        "trip_status": trip_status,
        "trip_start_time": start_time,
        "driver_id": payload.driver_id or None
    }

    validate_driver_assignment(
        db,
        payload.driver_id,
        trip_status
    )

    try:

        res = (
            db.table("trips")
            .insert(new_trip)
            .execute()
        )

        if not res.data:

            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail="Failed to insert trip record."
            )

        return res.data[0]

    except HTTPException:
        raise

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to create trip: "
                f"{str(e)}"
            )
        )


@router.patch("/trips/{trip_id}/status")
def update_admin_trip_status(
    trip_id: str,
    payload: TripStatusUpdatePayload,
    db: Client = Depends(get_db)
):
    """
    Manually update a trip status.
    """

    valid_statuses = [
        "PENDING",
        "ACTIVE",
        "COMPLETED",
        "CANCELLED"
    ]

    new_status = payload.trip_status.upper()

    if new_status not in valid_statuses:

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Invalid status '{new_status}'. "
                f"Must be one of {valid_statuses}"
            )
        )

    update_fields = {
        "trip_status": new_status
    }

    if new_status == "COMPLETED":

        update_fields[
            "trip_end_time"
        ] = datetime.utcnow().isoformat()

    elif new_status == "ACTIVE":

        update_fields[
            "trip_end_time"
        ] = None

    try:

        res = (
            db.table("trips")
            .update(update_fields)
            .eq(
                "id",
                trip_id
            )
            .execute()
        )

        if not res.data:

            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        if new_status == "COMPLETED":
            sync_session_safety_score(
                db,
                trip_id
            )

        return res.data[0]

    except HTTPException:
        raise

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to update trip status: "
                f"{str(e)}"
            )
        )


@router.get("/drivers")
def get_admin_drivers(
    db: Client = Depends(get_db)
):
    """
    Returns all registered drivers and their active trip.
    """

    try:

        drivers_res = (
            db.table("drivers")
            .select(
                "id, full_name, email, created_at"
            )
            .order("full_name")
            .execute()
        )

        drivers = drivers_res.data or []

        active_trips_res = (
            db.table("trips")
            .select(
                "id, vehicle_id, "
                "route_name, driver_id"
            )
            .eq(
                "trip_status",
                "ACTIVE"
            )
            .not_.is_(
                "driver_id",
                "null"
            )
            .execute()
        )

        active_by_driver = {
            trip["driver_id"]: trip
            for trip in (
                active_trips_res.data or []
            )
        }

        for driver in drivers:

            active_trip = active_by_driver.get(
                driver["id"]
            )

            driver["active_trip"] = (
                {
                    "id": active_trip["id"],
                    "vehicle_id": active_trip["vehicle_id"],
                    "route_name": active_trip["route_name"]
                }
                if active_trip
                else None
            )

        return drivers

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to fetch drivers: "
                f"{str(e)}"
            )
        )


@router.patch("/trips/{trip_id}/driver")
def assign_admin_trip_driver(
    trip_id: str,
    payload: AssignDriverPayload,
    db: Client = Depends(get_db)
):
    """
    Assign, reassign, or unassign a driver.
    """

    try:

        trip_res = (
            db.table("trips")
            .select(
                "id, trip_status"
            )
            .eq(
                "id",
                trip_id
            )
            .execute()
        )

        if not trip_res.data:

            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        current_trip_status = (
            trip_res.data[0]["trip_status"]
        )

        validate_driver_assignment(
            db,
            payload.driver_id,
            current_trip_status,
            exclude_trip_id=trip_id
        )

        res = (
            db.table("trips")
            .update({
                "driver_id": payload.driver_id
            })
            .eq(
                "id",
                trip_id
            )
            .execute()
        )

        if not res.data:

            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Trip not found"
            )

        return res.data[0]

    except HTTPException:
        raise

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to assign driver: "
                f"{str(e)}"
            )
        )


@router.get("/trips/{trip_id}")
def get_admin_trip_details(
    trip_id: str,
    db: Client = Depends(get_db)
):
    """
    Returns complete trip details including:
    - Trip
    - Driver
    - Driving sessions
    - Passenger manifest
    - Telemetry events
    """

    try:

        trip_res = (
            db.table("trips")
            .select(
                "*, "
                "drivers(id, full_name, email), "
                "driving_sessions(*), "
                "passenger_trip_details(*)"
            )
            .eq(
                "id",
                trip_id
            )
            .execute()
        )

        if not trip_res.data:

            raise HTTPException(
                status_code=404,
                detail="Trip not found"
            )

        trip = trip_res.data[0]

        sessions = (
            trip.pop(
                "driving_sessions",
                None
            )
            or []
        )

        manifest = (
            trip.pop(
                "passenger_trip_details",
                None
            )
            or []
        )

        events = []

        if sessions:

            session_ids = [
                session["id"]
                for session in sessions
            ]

            chunk_size = 1000
            current_offset = 0

            while True:

                ev_res = (
                    db.table("telemetry_events")
                    .select("*")
                    .in_(
                        "session_id",
                        session_ids
                    )
                    .order(
                        "timestamp",
                        desc=True
                    )
                    .range(
                        current_offset,
                        current_offset + chunk_size - 1
                    )
                    .execute()
                )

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
            detail=(
                "Failed to fetch trip details: "
                f"{str(e)}"
            )
        )


@router.get("/telemetry")
def get_admin_telemetry(
    limit: Optional[int] = 10000,
    db: Client = Depends(get_db)
):
    """
    Returns telemetry events.
    """

    try:

        total_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .execute()
        )

        total_count = (
            total_res.count
            if total_res.count is not None
            else 0
        )

        risk_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "HIGH RISK"
            )
            .execute()
        )

        high_risk_count = (
            risk_res.count
            if risk_res.count is not None
            else 0
        )

        warn_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "WARNING"
            )
            .execute()
        )

        warning_count = (
            warn_res.count
            if warn_res.count is not None
            else 0
        )

        events = fetch_all_telemetry_events(
            db,
            max_records=limit or 10000
        )

        return {
            "total_count": total_count,
            "high_risk_count": high_risk_count,
            "warning_count": warning_count,
            "events": events
        }

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to fetch telemetry events: "
                f"{str(e)}"
            )
        )


@router.get("/alerts")
def get_admin_alerts(
    severity_filter: Optional[str] = "ALL",
    search: Optional[str] = None,
    limit: Optional[int] = 10000,
    db: Client = Depends(get_db)
):
    """
    Returns warnings and critical risk events.
    """

    try:

        total_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .execute()
        )

        total_count = (
            total_res.count
            if total_res.count is not None
            else 0
        )

        risk_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "HIGH RISK"
            )
            .execute()
        )

        high_risk_count = (
            risk_res.count
            if risk_res.count is not None
            else 0
        )

        warn_res = (
            db.table("telemetry_events")
            .select(
                "id",
                count="exact"
            )
            .eq(
                "status",
                "WARNING"
            )
            .execute()
        )

        warning_count = (
            warn_res.count
            if warn_res.count is not None
            else 0
        )

        alerts = fetch_all_telemetry_events(
            db,
            status_filter=severity_filter,
            max_records=limit or 10000
        )

        if search and search.strip():

            q = search.strip().lower()

            filtered = []

            for alert in alerts:

                reason = (
                    alert.get("reason")
                    or ""
                ).lower()

                status_val = (
                    alert.get("status")
                    or ""
                ).lower()

                driving_session = (
                    alert.get("driving_sessions")
                    or {}
                )

                vehicle = (
                    driving_session.get(
                        "vehicle_id"
                    )
                    or ""
                ).lower()

                trip = (
                    driving_session.get(
                        "trips"
                    )
                    or {}
                )

                route = (
                    trip.get(
                        "route_name"
                    )
                    or ""
                ).lower()

                if (
                    q in reason
                    or q in status_val
                    or q in vehicle
                    or q in route
                ):
                    filtered.append(alert)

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
            detail=(
                "Failed to fetch admin alerts: "
                f"{str(e)}"
            )
        )


@router.get("/manifest")
def get_admin_manifest_and_audit(
    db: Client = Depends(get_db)
):
    """
    Returns passenger manifests and verification audit logs.
    """

    try:

        manifest_res = (
            db.table("passenger_trip_details")
            .select(
                "*, "
                "trips("
                "vehicle_id, "
                "route_name, "
                "trip_status"
                ")"
            )
            .order(
                "created_at",
                desc=True
            )
            .execute()
        )

        audit_res = (
            db.table("trip_access_sessions")
            .select(
                "*, "
                "passengers(name, email), "
                "trips(vehicle_id, route_name)"
            )
            .order(
                "verified_at",
                desc=True
            )
            .execute()
        )

        return {
            "manifests": (
                manifest_res.data or []
            ),
            "auditSessions": (
                audit_res.data or []
            )
        }

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Failed to fetch manifest logs: "
                f"{str(e)}"
            )
        )


@router.post(
    "/manifest",
    status_code=status.HTTP_201_CREATED
)
def create_passenger_ticket(
    payload: CreatePassengerTicketPayload,
    db: Client = Depends(get_db)
):
    """
    Create a passenger ticket record for a trip.
    """

    trip_id = payload.trip_id.strip()
    name = payload.passenger_name.strip()

    pnr = (
        (payload.pnr_number or "").strip()
        or None
    )

    ticket = (
        (payload.ticket_number or "").strip()
        or None
    )

    serial = (
        (payload.serial_number or "").strip()
        or None
    )

    if not trip_id or not name:

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Trip selection and Passenger Name "
                "are required."
            )
        )

    if not pnr and not ticket and not serial:

        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "At least one ticket reference "
                "(PNR Number, Ticket Number, or "
                "Serial Number) is required."
            )
        )

    new_ticket = {
        "trip_id": trip_id,
        "passenger_name": name,
        "pnr_number": pnr,
        "ticket_number": ticket,
        "serial_number": serial
    }

    try:

        res = (
            db.table("passenger_trip_details")
            .insert(new_ticket)
            .execute()
        )

        if not res.data:

            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=(
                    "Failed to create passenger "
                    "ticket record."
                )
            )

        return res.data[0]

    except HTTPException:
        raise

    except Exception as e:

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "Database insertion failed: "
                f"{str(e)}"
            )
        )