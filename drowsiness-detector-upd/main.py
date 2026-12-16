"""
Purpose:
    Run the complete real-time driver drowsiness detection pipeline using:
    - webcam input
    - low-light frame enhancement
    - MediaPipe face mesh & multi-axis posture tracking
    - sensor fusion temporal risk engine (NORMAL, WARNING, HIGH RISK)
    - PERCLOS tracking & confirmed yawn detection
    - head-yaw distraction detection
    - digital audio alarms for high-risk alerts
    - Supabase telemetry synchronization
"""

import cv2
import time
import argparse
import os
from collections import deque

from config import (
    CAMERA_INDEX,
    FRAME_WIDTH,
    FRAME_HEIGHT,
    FPS,
    WINDOW_NAME,

    SHOW_FULL_FACE_MESH,
    SHOW_FEATURE_POINTS,
    SHOW_POSE_POINTS,
    SHOW_FPS,

    FACE_MIN_DETECTION_CONFIDENCE,
    FACE_MIN_TRACKING_CONFIDENCE,

    PERCLOS_WINDOW_SECONDS,

    EAR_CLOSED_THRESHOLD,
    EAR_OPEN_THRESHOLD,
    EAR_SMOOTHING_ALPHA,

    EYE_WARNING_SECONDS,
    EYE_SLEEP_SECONDS,

    MAR_YAWN_START_THRESHOLD,
    MAR_YAWN_END_THRESHOLD,
    MAR_SMOOTHING_ALPHA,

    YAWN_MIN_FRAMES,
    YAWN_WINDOW_SECONDS,
    YAWN_WARNING_COUNT,
    YAWN_HIGH_RISK_COUNT,

    PERCLOS_WARNING_THRESHOLD,
    PERCLOS_HIGH_RISK_THRESHOLD,

    NO_FACE_GRACE_SECONDS,
    NO_FACE_WARNING_SECONDS,
    NO_FACE_HIGH_RISK_SECONDS,

    LOW_LIGHT_BRIGHTNESS_THRESHOLD,

    ALERT_HOLD_SECONDS,
    NORMAL_RECOVERY_SECONDS,

    # ============================================================
    # NEW HEAD YAW SETTINGS
    # ============================================================
    HEAD_YAW_WARNING_THRESHOLD,
    HEAD_YAW_RESET_THRESHOLD,
    HEAD_YAW_WARNING_SECONDS,
    HEAD_YAW_HIGH_RISK_SECONDS,

    DEFAULT_COLOR_MODE,
    SIMULATE_SPEED,
    # Nodding settings
    NODDING_DOWN_ANGLE,
    NODDING_RETURN_ANGLE,
    NODDING_MIN_DURATION,
    NODDING_MAX_DURATION,
    NODDING_COOLDOWN_SECONDS,
    NODDING_WINDOW_SECONDS,
    NODDING_WARNING_COUNT,
    NODDING_HIGH_RISK_COUNT,
)

from modules.websocket_stream import WebSocketStream
from modules.face_mesh_detector import FaceMeshDetector
from modules.landmark_extractor import LandmarkExtractor
from modules.eye_features import EyeFeatureExtractor
from modules.mouth_features import MouthFeatureExtractor
from modules.perclos_tracker import PerclosTracker
from modules.frame_preprocessor import enhance_low_light
from modules.stable_fatigue_monitor import StableFatigueMonitor
from modules.upper_body_pose_detector import UpperBodyPoseDetector
from modules.supabase_connector import SupabaseConnector
from modules.session_service import SessionService
from modules.telemetry_service import TelemetryService
from modules.safety_score_service import SafetyScoreService
from utils.geolocation import resolve_host_location
from modules.audio_service import DigitalAlarmService


# ================================================================
# MODE
# ================================================================
# Legacy browser-demo environment flag retained for compatibility.
# Runtime behavior is now selected from the 3-option menu in main():
#   1 = Live Camera testing
#   2 = Upload Video testing
#   3 = Active Trips production/fleet monitoring
# ================================================================

BROWSER_DEMO_MODE = (
    os.environ.get("BROWSER_DEMO_MODE", "1") != "0"
)

# A closed-eye episode shorter than this counts as a blink
# (longer closures are treated as eyes shut, not blinks)
BLINK_MAX_SECONDS = 0.8

# Frames per second arriving from the browser in live-camera mode.
# Keep in sync with FRAME_INTERVAL_MS in Dashboard.jsx (100 ms = 10 fps).
LIVE_INPUT_FPS = 10


# ================================================================
# DRAWING HELPERS
# ================================================================

def draw_dark_text(
    frame,
    text,
    position,
    color=(20, 20, 20),
    font_scale=0.58
):
    """
    Draw one clean, high-contrast text layer.
    """

    cv2.putText(
        frame,
        text,
        position,
        cv2.FONT_HERSHEY_SIMPLEX,
        font_scale,
        color,
        1,
        cv2.LINE_AA
    )

    return frame


def draw_overlay_panel(
    frame,
    width=700,
    height=500
):
    """
    Add a translucent background so telemetry remains readable
    over the video.
    """

    panel_width = min(
        width,
        frame.shape[1] - 20
    )

    panel_height = min(
        height,
        frame.shape[0] - 20
    )

    overlay = frame.copy()

    cv2.rectangle(
        overlay,
        (10, 10),
        (
            10 + panel_width,
            10 + panel_height
        ),
        (12, 18, 24),
        -1
    )

    cv2.addWeighted(
        overlay,
        0.72,
        frame,
        0.28,
        0,
        frame
    )

    return frame


def draw_feature_points(
    frame,
    points,
    color=(0, 255, 0),
    radius=2
):
    """
    Draw selected feature points such as eye and mouth landmarks.
    """

    if frame is None or not points:
        return frame

    for x, y in points:
        cv2.circle(
            frame,
            (int(x), int(y)),
            radius,
            color,
            -1
        )

    return frame


def get_status_color(status):
    """
    Return a vivid, high-contrast color for the current system status.
    """

    if status == "NORMAL":
        return (80, 220, 100)

    if status == "WARNING":
        return (0, 190, 255)

    if status == "HIGH RISK":
        return (80, 80, 255)

    return (40, 40, 40)


# ================================================================
# MAIN
# ================================================================

def main():

    # ============================================================
    # SUPABASE CONNECTION
    # ============================================================

    connector = SupabaseConnector()

    if not connector.is_connected():

        print(
            "WARNING: Supabase is not connected. "
            "Live camera and uploaded-video testing can still run, "
            "but Active Trips mode will be unavailable."
        )

    # ============================================================
    # RESOLVE HOST LOCATION
    # ============================================================

    real_lat, real_lon, real_loc_name = (
        resolve_host_location()
    )

    # ============================================================
    # PARSE VEHICLE ID
    # ============================================================

    parser = argparse.ArgumentParser(
        description="Driver Drowsiness Detection System"
    )

    parser.add_argument(
        "-v",
        "--vehicle",
        type=str,
        help="Vehicle ID to monitor (e.g. BUS-101)"
    )

    args, unknown = parser.parse_known_args()

    vehicle_id = args.vehicle

    # Environment variable
    if not vehicle_id:

        vehicle_id = os.environ.get(
            "VEHICLE_ID"
        )

    # ============================================================
    # Read backend/.env if vehicle ID is still missing
    # ============================================================

    if not vehicle_id:

        module_dir = os.path.dirname(
            os.path.abspath(__file__)
        )

        env_path = os.path.join(
            module_dir,
            "..",
            "backend",
            ".env"
        )

        if os.path.exists(env_path):

            try:

                with open(
                    env_path,
                    "r",
                    encoding="utf-8"
                ) as f:

                    for line in f:

                        line = line.strip()

                        if (
                            not line
                            or line.startswith("#")
                        ):
                            continue

                        if "=" in line:

                            parts = line.split(
                                "=",
                                1
                            )

                            if (
                                parts[0].strip()
                                == "VEHICLE_ID"
                            ):

                                vehicle_id = (
                                    parts[1]
                                    .strip()
                                    .strip('"')
                                    .strip("'")
                                )

            except Exception as e:

                print(
                    "WARNING: Failed to parse "
                    f"backend/.env for VEHICLE_ID: {e}"
                )

    # ============================================================
    # Vehicle selection is intentionally deferred until the input
    # source is chosen. Option 3 selects a real ACTIVE trip from
    # Supabase; options 1 and 2 remain testing/demo modes.
    # ============================================================

    selected_active_trip = None
    fleet_mode = False

    # ============================================================
    # SERVICES
    # ============================================================

    session_service = SessionService(
        connector
    )

    telemetry_service = TelemetryService(
        connector
    )

    safety_score_service = SafetyScoreService(
        connector
    )

    alarm_service = DigitalAlarmService()


    # ============================================================
    # INPUT SOURCE / MONITORING MODE SELECTION
    # ------------------------------------------------------------
    # 1. Live Camera   -> browser webcam testing (no trip logging)
    # 2. Upload Video  -> recorded-video testing (no trip logging)
    # 3. Active Trips  -> choose ACTIVE trip, then use browser camera
    #                    with driving session, telemetry and safety score
    # ============================================================

    print("\nSelect Input Source")
    print("1. Live Camera")
    print("2. Upload Video")
    print("3. Active Trips")

    while True:
        source = input("Enter choice [1-3]: ").strip()
        if source in {"1", "2", "3"}:
            break
        print("Invalid choice. Please enter 1, 2, or 3.")

    use_video_file = False
    video_capture = None
    video_stream = None

    # ------------------------------------------------------------
    # OPTION 3: REAL ACTIVE-TRIP / FLEET MODE
    # ------------------------------------------------------------
    if source == "3":

        if not connector.is_connected():
            print(
                "ERROR: Active Trips mode requires Supabase. "
                "Check backend/.env credentials and try again."
            )
            return

        print(
            "\nResolving active trips "
            "from Supabase database..."
        )

        active_trips = connector.fetch_all_active_trips()

        if not active_trips:
            print(
                "\nNo ACTIVE trips found in the database. "
                "Create or activate a trip from the admin panel first."
            )
            return

        print("\nAvailable Active Trips:")
        print("-" * 72)

        for idx, trip in enumerate(active_trips, 1):
            print(
                f" [{idx}] Vehicle: {trip.get('vehicle_id')} | "
                f"Route: {trip.get('route_name')} | "
                f"Status: {trip.get('trip_status')}"
            )

        print("-" * 72)

        while True:
            choice = input(
                f"Select active trip [1-{len(active_trips)}]: "
            ).strip()

            try:
                choice_idx = int(choice)
                if 1 <= choice_idx <= len(active_trips):
                    selected_active_trip = active_trips[choice_idx - 1]
                    break
                print(
                    f"Invalid option. Enter 1 to {len(active_trips)}."
                )
            except ValueError:
                print("Invalid input. Enter a valid number.")

        vehicle_id = selected_active_trip.get("vehicle_id")

        if not vehicle_id:
            print("ERROR: Selected trip has no vehicle_id.")
            return

        fleet_mode = True

        print("\n>>> ACTIVE TRIP SELECTED <<<")
        print(f"Trip ID    : {selected_active_trip.get('id')}")
        print(f"Vehicle    : {vehicle_id}")
        print(f"Route      : {selected_active_trip.get('route_name')}")
        print(f"Status     : {selected_active_trip.get('trip_status')}")

        # Active Trips mode reuses the existing browser WebSocket camera.
        video_stream = WebSocketStream()
        video_stream.start()
        input_source = video_stream

        print("Browser WebCamera WebSocket initialized")
        print(
            "Open the web-camera dashboard and press Start monitoring. "
            "Camera frames will be processed against the selected trip."
        )

    # ------------------------------------------------------------
    # OPTION 2: RECORDED VIDEO TESTING
    # ------------------------------------------------------------
    elif source == "2":

        vehicle_id = vehicle_id or "VIDEO-DEMO"

        video_path = input(
            "Enter video file path: "
        ).strip().strip('"').strip("'")

        video_capture = cv2.VideoCapture(
            video_path
        )

        if not video_capture.isOpened():

            print(
                "ERROR: Could not open video file:",
                video_path
            )

            return

        use_video_file = True
        input_source = video_capture

        print(
            "Video mode selected:",
            video_path
        )

    # ------------------------------------------------------------
    # OPTION 1: LIVE CAMERA TESTING
    # ------------------------------------------------------------
    else:

        vehicle_id = vehicle_id or "BROWSER-DEMO"

        video_stream = WebSocketStream()
        video_stream.start()

        print(
            "Browser WebCamera WebSocket initialized"
        )

        input_source = video_stream

        print(
            "Camera mode selected"
        )

    print(
        f"\nTarget Vehicle Selected: {vehicle_id}"
    )

    # Set to True when the uploaded video ends,
    # so we leave the outer trip loop as well
    video_finished = False


    # ============================================================
    # ACTIVE TRIP LOOP
    # ============================================================

    while True:

        # ========================================================
        # TESTING MODE: no trip, no Supabase session
        # ========================================================

        if not fleet_mode:

            session_id = None

            started_at_iso = None

            route_name = "Browser demo"

            driver_name = "Browser Demo"

            print(
                "\n>>> TESTING MODE <<<"
            )

            print(
                "No active trip needed. Results go to the "
                "browser only; nothing is written to Supabase."
            )

            print(
                f"Vehicle    : {vehicle_id}"
            )

        # ========================================================
        # FLEET MODE: use the selected ACTIVE trip
        # ========================================================

        else:

            print(
                "\n====================================================================="
            )

            print(
                "Scanning for active passenger trip "
                f"details for vehicle {vehicle_id}..."
            )

            print(
                "====================================================================="
            )

            # Option 3 already resolved the exact ACTIVE trip selected
            # by the operator. Reuse that trip directly instead of
            # performing a second vehicle-based lookup.
            active_trip = selected_active_trip

            if not active_trip:
                print(
                    "ERROR: Selected active trip is no longer available."
                )
                break

            # ----------------------------------------------------
            # TRIP DETAILS
            # ----------------------------------------------------

            trip_id = active_trip["id"]

            route_name = (
                active_trip["route_name"]
            )

            active_session = (
                connector.get_or_create_driving_session(
                    trip_id,
                    vehicle_id
                )
            )

            if not active_session:

                print(
                    "ERROR: Failed to establish "
                    "driving session. "
                    "Retrying in 5 seconds..."
                )

                time.sleep(5.0)

                continue

            session_id = active_session["id"]

            started_at_iso = (
                active_session.get("started_at")
            )

            driver_name = "Autonomous System"

            print(
                "\n>>> ACTIVE SESSION RESOLVED <<<"
            )

            print(
                f"Session ID : {session_id}"
            )

            print(
                f"Route      : {route_name}"
            )

            print(
                f"Vehicle    : {vehicle_id}"
            )

        print(
            "Initializing cameras "
            "and detection models..."
        )

        # ========================================================
        # INITIALIZE COMPONENTS
        # ========================================================

        face_detector = None
        pose_detector = None

        try:

            # ----------------------------------------------------
            # Face detector
            # ----------------------------------------------------

            face_detector = FaceMeshDetector(
                min_detection_confidence=(
                    FACE_MIN_DETECTION_CONFIDENCE
                ),
                min_tracking_confidence=(
                    FACE_MIN_TRACKING_CONFIDENCE
                )
            )

            # ----------------------------------------------------
            # Feature extractors
            # ----------------------------------------------------

            landmark_extractor = (
                LandmarkExtractor()
            )

            eye_feature_extractor = (
                EyeFeatureExtractor()
            )

            mouth_feature_extractor = (
                MouthFeatureExtractor()
            )

            # ----------------------------------------------------
            # Pose detector
            # ----------------------------------------------------

            pose_detector = (
                UpperBodyPoseDetector()
            )

            # ----------------------------------------------------
            # PERCLOS
            # ----------------------------------------------------

            if use_video_file:

                input_fps = (
                    video_capture.get(cv2.CAP_PROP_FPS)
                    or FPS
                )

            else:

                input_fps = LIVE_INPUT_FPS

            perclos_tracker = PerclosTracker(
                window_size_frames=max(
                    1,
                    int(
                        input_fps
                        * PERCLOS_WINDOW_SECONDS
                    )
                )
            )

            # ====================================================
            # STABLE FATIGUE MONITOR
            # ====================================================

            stable_monitor = StableFatigueMonitor(

                # CHANGE 1: use the real input FPS, not the
                # configured FPS, so frame-based timers
                # (eye closure, occlusion) match real time.
                fps=input_fps,

                # ------------------------------------------------
                # Eye smoothing
                # ------------------------------------------------

                ear_alpha=(
                    EAR_SMOOTHING_ALPHA
                ),

                mar_alpha=(
                    MAR_SMOOTHING_ALPHA
                ),

                ear_closed_threshold=(
                    EAR_CLOSED_THRESHOLD
                ),

                ear_open_threshold=(
                    EAR_OPEN_THRESHOLD
                ),

                # ------------------------------------------------
                # Mouth / Yawn
                # ------------------------------------------------

                mar_yawn_start=(
                    MAR_YAWN_START_THRESHOLD
                ),

                mar_yawn_end=(
                    MAR_YAWN_END_THRESHOLD
                ),

                yawn_min_frames=(
                    YAWN_MIN_FRAMES
                ),

                yawn_window_seconds=(
                    YAWN_WINDOW_SECONDS
                ),

                # ------------------------------------------------
                # Eye duration
                # ------------------------------------------------

                eye_warning_seconds=(
                    EYE_WARNING_SECONDS
                ),

                eye_sleep_seconds=(
                    EYE_SLEEP_SECONDS
                ),

                # ------------------------------------------------
                # PERCLOS
                # ------------------------------------------------

                perclos_warning_threshold=(
                    PERCLOS_WARNING_THRESHOLD
                ),

                perclos_high_threshold=(
                    PERCLOS_HIGH_RISK_THRESHOLD
                ),

                # ------------------------------------------------
                # Yawn count
                # ------------------------------------------------

                yawn_warning_count=(
                    YAWN_WARNING_COUNT
                ),

                yawn_high_risk_count=(
                    YAWN_HIGH_RISK_COUNT
                ),

                # ------------------------------------------------
                # Face visibility
                # ------------------------------------------------

                no_face_grace_seconds=(
                    NO_FACE_GRACE_SECONDS
                ),

                no_face_warning_seconds=(
                    NO_FACE_WARNING_SECONDS
                ),

                no_face_high_risk_seconds=(
                    NO_FACE_HIGH_RISK_SECONDS
                ),

                # ------------------------------------------------
                # Lighting
                # ------------------------------------------------

                low_light_threshold=(
                    LOW_LIGHT_BRIGHTNESS_THRESHOLD
                ),

                # ------------------------------------------------
                # Alert state machine
                # ------------------------------------------------

                alert_hold_seconds=(
                    ALERT_HOLD_SECONDS
                ),

                normal_recovery_seconds=(
                    NORMAL_RECOVERY_SECONDS
                ),

                # =================================================
                # HEAD YAW / DRIVER DISTRACTION
                # =================================================

                head_yaw_warning_threshold=(
                    HEAD_YAW_WARNING_THRESHOLD
                ),

                head_yaw_reset_threshold=(
                    HEAD_YAW_RESET_THRESHOLD
                ),

                head_yaw_warning_seconds=(
                    HEAD_YAW_WARNING_SECONDS
                ),

                head_yaw_high_risk_seconds=(
                    HEAD_YAW_HIGH_RISK_SECONDS
                )
            )

            # ====================================================
            # FRAME LOOP INITIALIZATION
            # ====================================================

            previous_time = time.time()

            color_mode = DEFAULT_COLOR_MODE

            frame_count = 0

            # ----------------------------------------------------
            # Blink tracking for the browser "Blink rate" card
            # ----------------------------------------------------

            blink_times = deque()

            eyes_closed_since = None

            # ====================================================
            # REAL-TIME FRAME LOOP
            # ====================================================

            while True:

                success, frame = (
                    input_source.read()
                )

                # ------------------------------------------------
                # Uploaded video finished: stop cleanly
                # ------------------------------------------------

                if use_video_file and not success:

                    print(
                        "\nEnd of video reached. "
                        "Stopping detection."
                    )

                    video_finished = True

                    break

                if (
                    not success
                    or frame is None
                ):

                    time.sleep(0.05)

                    continue

                # ------------------------------------------------
                # Color mode
                # ------------------------------------------------

                if color_mode == "GRAY":

                    gray = cv2.cvtColor(
                        frame,
                        cv2.COLOR_BGR2GRAY
                    )

                    frame = cv2.cvtColor(
                        gray,
                        cv2.COLOR_GRAY2BGR
                    )

                # ------------------------------------------------
                # Low-light enhancement
                # ------------------------------------------------

                (
                    processed_frame,
                    brightness
                ) = enhance_low_light(frame)

                # ------------------------------------------------
                # Reset per-frame values
                # ------------------------------------------------

                smoothed_ear = 0.0
                smoothed_mar = 0.0

                eye_state = "UNKNOWN"
                mouth_state = "UNKNOWN"

                total_blinks = 0

                face_detected = False

                left_eye_points = []
                right_eye_points = []
                mouth_points = []
                landmark_points = []

                posture_state = "NORMAL"
                posture_metrics = {}

                eyes_visible = False
                mouth_visible = False

                # ------------------------------------------------
                # Lighting update
                # ------------------------------------------------

                stable_monitor.update_lighting(
                    brightness
                )

                # ------------------------------------------------
                # Face processing
                # ------------------------------------------------

                face_results = (
                    face_detector.process(
                        processed_frame
                    )
                )

                if (
                    face_results is not None
                    and face_results.multi_face_landmarks
                ):

                    face_detected = True

                    stable_monitor.update_face_presence(
                        True
                    )

                    # --------------------------------------------
                    # Extract landmarks
                    # --------------------------------------------

                    landmark_points = (
                        landmark_extractor
                        .get_all_landmarks(
                            face_results,
                            processed_frame.shape
                        )
                    )

                    left_eye_points = (
                        landmark_extractor
                        .get_left_eye_landmarks(
                            landmark_points
                        )
                    )

                    right_eye_points = (
                        landmark_extractor
                        .get_right_eye_landmarks(
                            landmark_points
                        )
                    )

                    mouth_points = (
                        landmark_extractor
                        .get_mouth_landmarks(
                            landmark_points
                        )
                    )

                    # ============================================
                    # EYE DETECTION
                    # ============================================

                    if (
                        len(left_eye_points) == 6
                        and len(right_eye_points) == 6
                    ):

                        left_ear = (
                            eye_feature_extractor
                            .compute_ear(
                                left_eye_points
                            )
                        )

                        right_ear = (
                            eye_feature_extractor
                            .compute_ear(
                                right_eye_points
                            )
                        )

                        raw_ear = (
                            left_ear
                            + right_ear
                        ) / 2.0

                        eyes_visible = True

                        (
                            smoothed_ear,
                            eye_state
                        ) = stable_monitor.update_eye(
                            raw_ear,
                            eyes_visible=True
                        )

                        perclos_tracker.update(
                            eye_state
                        )

                    # ============================================
                    # MOUTH DETECTION
                    # ============================================

                    if len(mouth_points) == 6:

                        raw_mar = (
                            mouth_feature_extractor
                            .compute_mar(
                                mouth_points
                            )
                        )

                        mouth_visible = True

                        (
                            smoothed_mar,
                            mouth_state,
                            _
                        ) = stable_monitor.update_mouth(
                            raw_mar,
                            mouth_visible=True
                        )

                # =================================================
                # FACE NOT DETECTED
                # =================================================

                else:

                    stable_monitor.update_face_presence(
                        False
                    )

                    stable_monitor.update_eye(
                        0.0,
                        eyes_visible=False
                    )

                    stable_monitor.update_mouth(
                        0.0,
                        mouth_visible=False
                    )

                # =================================================
                # HEAD POSTURE + HEAD YAW
                # =================================================

                if (
                    pose_detector is not None
                    and landmark_points
                ):

                    # CHANGE 6: pass the real frame size so the
                    # PnP camera matrix matches the image.
                    # (UpperBodyPoseDetector.detect_posture_state
                    #  must accept these two keyword arguments.)
                    posture_metrics = (
                        pose_detector
                        .detect_posture_state(
                            landmark_points,
                            image_width=processed_frame.shape[1],
                            image_height=processed_frame.shape[0]
                        )
                    )

                    if posture_metrics:

                        posture_state = (
                            posture_metrics.get(
                                "state",
                                "NORMAL"
                            )
                        )

                        # ----------------------------------------
                        # IMPORTANT:
                        # Pass calculated YAW to monitor
                        # ----------------------------------------

                        stable_monitor.update_posture_trajectory(

                            pitch=(
                                posture_metrics.get(
                                    "pitch",
                                    0.0
                                )
                            ),

                            roll=(
                                posture_metrics.get(
                                    "roll",
                                    0.0
                                )
                            ),

                            head_yaw=(
                                posture_metrics.get(
                                    "yaw",
                                    0.0
                                )
                            )
                        )

                    else:

                        stable_monitor.update_posture_trajectory(
                            pitch=None,
                            roll=None,
                            head_yaw=None
                        )

                else:

                    stable_monitor.update_posture_trajectory(
                        pitch=None,
                        roll=None,
                        head_yaw=None
                    )

                # =================================================
                # PERCLOS
                # =================================================

                perclos_value = (
                    perclos_tracker.get_perclos()
                )

                # =================================================
                # BLINK RATE (blinks in the last 60 seconds)
                # =================================================

                now = time.time()

                if eye_state == "CLOSED":

                    if eyes_closed_since is None:

                        eyes_closed_since = now

                elif eye_state == "OPEN":

                    if eyes_closed_since is not None:

                        if (
                            now - eyes_closed_since
                            <= BLINK_MAX_SECONDS
                        ):

                            blink_times.append(now)

                        eyes_closed_since = None

                elif eye_state == "UNKNOWN":

                    eyes_closed_since = None

                while (
                    blink_times
                    and now - blink_times[0] > 60
                ):

                    blink_times.popleft()

                blink_rate = len(blink_times)

                # =================================================
                # SPEED
                # =================================================

                current_speed = (
                    int(
                        65
                        + (time.time() % 30)
                    )
                    if SIMULATE_SPEED
                    else 0
                )

                # =================================================
                # SENSOR FUSION EVALUATION
                # =================================================

                # CHANGE 2: posture now enters sensor fusion
                status, reason = (
                    stable_monitor.evaluate(

                        perclos=perclos_value,

                        speed=current_speed,

                        face_visible=face_detected,

                        eyes_visible=eyes_visible,

                        posture_state=posture_state
                    )
                )

                # =================================================
                # SEND RESULT TO BROWSER
                # =================================================

                browser_result = {

                    "status": status,

                    "reason": reason,

                    "ear": float(smoothed_ear),

                    "mar": float(smoothed_mar),

                    "perclos": float(perclos_value),

                    "alarm": True if status == "HIGH RISK" else False,

                    # Extra fields for the dashboard cards
                    "blink_rate": int(blink_rate),

                    "lateral_shift": float(
                        stable_monitor.current_head_yaw or 0.0
                    ),

                    "eye_closure": float(
                        stable_monitor.get_closed_eye_duration()
                    ),

                    "yawns": int(
                        stable_monitor.get_recent_yawn_count()
                    ),

                    # Face mesh data (pixel coordinates)
                    "face_landmarks": [
                        {
                            "x": int(p[0]),
                            "y": int(p[1])
                        }
                        for p in landmark_points
                    ] if landmark_points else [],

                    # Frame size the coordinates refer to,
                    # so the browser can scale them to its canvas
                    "frame_width": int(processed_frame.shape[1]),
                    "frame_height": int(processed_frame.shape[0])

                }

                # Frame ID so the browser can drop stale results.
                # Live-camera mode only. In uploaded-video mode the key
                # is left out on purpose so the browser skips the check.
                if not use_video_file and video_stream is not None:

                    browser_result["frame_id"] = int(
                        video_stream.current_frame_id
                    )

                # =================================================
                # DISPLAY STATUS + ACTIVITY ON VIDEO FRAME
                # =================================================

                cv2.putText(
                    frame,
                    f"STATUS: {status}",
                    (30, 50),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    1.2,
                    get_status_color(status),
                    3
                )

                cv2.putText(
                    frame,
                    f"ACTIVITY: {reason}",
                    (30, 95),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 0),
                    2
                )

                # =================================================
                # LIVE VIDEO ANALYSIS WINDOW
                # =================================================

                cv2.putText(
                    frame,
                    f"EAR: {smoothed_ear:.3f}",
                    (30, 120),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 255),
                    2
                )

                cv2.putText(
                    frame,
                    f"MAR: {smoothed_mar:.3f}",
                    (30, 160),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 255),
                    2
                )

                cv2.putText(
                    frame,
                    f"BLINK: {blink_rate}/min",
                    (30, 200),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 255),
                    2
                )

                cv2.putText(
                    frame,
                    f"YAWNS: {stable_monitor.get_recent_yawn_count()}",
                    (30, 240),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 255),
                    2
                )

                cv2.putText(
                    frame,
                    f"HEAD YAW: {(stable_monitor.current_head_yaw or 0.0):.1f}",
                    (30, 280),
                    cv2.FONT_HERSHEY_SIMPLEX,
                    0.7,
                    (255, 255, 255),
                    2
                )

                cv2.imshow(
                    "Drowsiness Video Analysis",
                    frame
               )

                wait_time = 33 if use_video_file else 1
                key = cv2.waitKey(wait_time) & 0xFF

                if video_stream:

                    video_stream.send_detection_result(
                        browser_result
                    )

                # =================================================
                # HIGH-RISK AUDIO ALARM
                # =================================================

                if status == "HIGH RISK":

                    browser_alarm = (
                        alarm_service.play_alarm()
                    )

                else:

                    browser_alarm = False

                # =================================================
                # SESSION CHECK (fleet mode only)
                # =================================================

                frame_count += 1

                if (
                    fleet_mode
                    and frame_count % 30 == 0
                ):

                    if session_service.has_session_ended(
                        session_id
                    ):

                        print(
                            "\n[Session] "
                            f"Session {session_id} "
                            "ended by mobile client. "
                            "Stopping stream..."
                        )

                        break

                # =================================================
                # TELEMETRY (fleet mode only)
                # =================================================

                if (
                    fleet_mode
                    and telemetry_service.should_log(
                        status,
                        reason
                    )
                ):

                    live_score = (
                        safety_score_service
                        .update_live_score(
                            session_id,
                            status,
                            started_at_iso
                        )
                    )

                    telemetry_service.log_event(

                        session_id=session_id,

                        status=status,

                        reason=reason,

                        ear=smoothed_ear,

                        mar=smoothed_mar,

                        perclos=perclos_value,

                        posture_state=posture_state,

                        safety_score=live_score,

                        warning_count=(
                            safety_score_service
                            .warning_count
                        ),

                        high_risk_count=(
                            safety_score_service
                            .high_risk_count
                        ),

                        alert_rate=(
                            safety_score_service
                            .alert_rate
                        ),

                        speed=current_speed,

                        latitude=real_lat,

                        longitude=real_lon,

                        location_name=real_loc_name
                    )

                # =================================================
                # DISPLAY
                # =================================================

                display_frame = (
                    processed_frame.copy()
                )

                # ------------------------------------------------
                # Face mesh
                # ------------------------------------------------

                if (
                    SHOW_FULL_FACE_MESH
                    and face_detected
                ):

                    display_frame = (
                        face_detector
                        .draw_landmarks(
                            display_frame,
                            face_results
                        )
                    )

                # ------------------------------------------------
                # Feature points
                # ------------------------------------------------

                if SHOW_FEATURE_POINTS:

                    display_frame = draw_feature_points(
                        display_frame,
                        left_eye_points,
                        color=(0, 180, 0),
                        radius=2
                    )

                    display_frame = draw_feature_points(
                        display_frame,
                        right_eye_points,
                        color=(0, 180, 0),
                        radius=2
                    )

                    display_frame = draw_feature_points(
                        display_frame,
                        mouth_points,
                        color=(180, 120, 0),
                        radius=2
                    )

                # ------------------------------------------------
                # Overlay
                # ------------------------------------------------

                display_frame = (
                    draw_overlay_panel(
                        display_frame
                    )
                )

                status_color = (
                    get_status_color(status)
                )

                info_color = (
                    235,
                    245,
                    250
                )

                eye_color = (
                    (90, 230, 120)
                    if eye_state == "OPEN"
                    else
                    (80, 100, 255)
                    if eye_state == "CLOSED"
                    else info_color
                )

                # =================================================
                # TEXT INFORMATION
                # =================================================

                y = 35

                line_gap = 28

                draw_dark_text(
                    display_frame,
                    f"Status: {status}",
                    (20, y),
                    status_color,
                    0.70
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Reason: {reason}",
                    (20, y),
                    info_color,
                    0.52
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Driver: {driver_name}",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Vehicle: {vehicle_id}",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Brightness: {brightness:.1f}",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Face Detected: {face_detected}",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    (
                        f"EAR: {smoothed_ear:.3f} | "
                        f"Eye State: {eye_state}"
                    ),
                    (20, y),
                    eye_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    (
                        f"MAR: {smoothed_mar:.3f} | "
                        f"Mouth State: {mouth_state}"
                    ),
                    (20, y),
                    (110, 70, 0),
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"PERCLOS: {perclos_value:.2f}%",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    (
                        f"Yawns in "
                        f"{YAWN_WINDOW_SECONDS}s: "
                        f"{stable_monitor.get_recent_yawn_count()}"
                    ),
                    (20, y),
                    (110, 70, 0),
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    (
                        "Closed Duration: "
                        f"{stable_monitor.get_closed_eye_duration():.2f}s"
                    ),
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Posture: {posture_state}",
                    (20, y),
                    (90, 50, 0),
                    0.55
                )

                y += line_gap

                # =================================================
                # HEAD YAW DISPLAY
                # =================================================

                current_yaw = stable_monitor.current_head_yaw
                yaw_direction = stable_monitor.get_head_yaw_direction()
                yaw_duration = stable_monitor.get_head_yaw_duration()

                draw_dark_text(
                    display_frame,
                    f"Head Yaw: {current_yaw:.1f}° ({yaw_direction})",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Yaw Duration: {yaw_duration:.2f}s",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                # NOD COUNT
                nod_count = stable_monitor.get_recent_nod_count()

                draw_dark_text(
                    display_frame,
                    f"Nods in 30s: {nod_count}",
                    (20, y),
                    info_color,
                    0.55
                )

                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Camera Mode: {color_mode} (Press 'G' to switch)",
                    (20, y),
                    info_color,
                    0.55
                )

                # =================================================
                # FPS
                # =================================================

                if SHOW_FPS:

                    current_time = time.time()

                    fps_value = (
                        1.0
                        / max(
                            current_time
                            - previous_time,
                            1e-6
                        )
                    )

                    previous_time = (
                        current_time
                    )

                    draw_dark_text(
                        display_frame,
                        f"FPS: {fps_value:.1f}",
                        (
                            display_frame.shape[1] - 150,
                            30
                        ),
                        info_color,
                        0.58
                    )

                # =================================================
                # SHOW FRAME
                # =================================================

                # ------------------------------------------------
                # Quit
                # ------------------------------------------------

                if (
                    key == ord("q")
                    or key == 27
                ):

                    print(
                        "Exiting..."
                    )

                    break

                # ------------------------------------------------
                # Toggle grayscale
                # ------------------------------------------------

                if (
                    key == ord("g")
                    or key == ord("G")
                ):

                    color_mode = (
                        "GRAY"
                        if color_mode == "RGB"
                        else "RGB"
                    )

                    print(
                        "Switched camera mode to: "
                        f"{color_mode}"
                    )

        # ========================================================
        # CLEANUP
        # ========================================================

        finally:

            if face_detector is not None:

                face_detector.close()

            if (
                pose_detector is not None
                and hasattr(
                    pose_detector,
                    "close"
                )
            ):

                pose_detector.close()

            cv2.destroyAllWindows()

        # ========================================================
        # Leave the trip loop once the uploaded video is done
        # ========================================================

        if video_finished:

            if video_capture is not None:

                video_capture.release()

            break


# ================================================================
# ENTRY POINT
# ================================================================

if __name__ == "__main__":

    try:

        main()

    except KeyboardInterrupt:

        print(
            "\nDetection stopped by user."
        )
