"""
File: main.py

Purpose:
    Run the complete real-time driver drowsiness detection pipeline using:
    - webcam input
    - low-light frame enhancement
    - MediaPipe face mesh
    - eye and mouth feature extraction
    - blink counting
    - PERCLOS tracking
    - stable fatigue monitoring
    - upper-body pose detection for slump/fall alerts
    - dark readable text overlays without white background panels
"""

import cv2
import time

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
    USE_UPPER_BODY_POSE,
    POSE_MIN_DETECTION_CONFIDENCE,
    POSE_MIN_TRACKING_CONFIDENCE,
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
    LOW_LIGHT_BRIGHTNESS_THRESHOLD,
    ALERT_HOLD_SECONDS,
    NORMAL_RECOVERY_SECONDS,
    POSTURE_WARNING_FRAMES,
    POSTURE_FALL_FRAMES,
    DEFAULT_COLOR_MODE,
    SIMULATE_SPEED,
    ENABLE_EYE_DETECTION,
    ENABLE_POSTURE_DETECTION,
)

from modules.video_stream import VideoStream
from modules.face_mesh_detector import FaceMeshDetector
from modules.landmark_extractor import LandmarkExtractor
from modules.eye_features import EyeFeatureExtractor
from modules.mouth_features import MouthFeatureExtractor
from modules.blink_detector import BlinkDetector
from modules.perclos_tracker import PerclosTracker
from modules.frame_preprocessor import enhance_low_light
from modules.stable_fatigue_monitor import StableFatigueMonitor
from modules.upper_body_pose_detector import UpperBodyPoseDetector
from modules.supabase_connector import SupabaseConnector
from modules.session_service import SessionService
from modules.telemetry_service import TelemetryService
from modules.safety_score_service import SafetyScoreService
from utils.geolocation import resolve_host_location



def draw_dark_text(frame, text, position, color=(20, 20, 20), font_scale=0.58):
    """
    Purpose:
        Draw readable dark text without bold/heavy appearance.

    Note:
        A very light outline is used for readability, but the text is kept
        visually soft and not thick.
    """
    cv2.putText(
        frame,
        text,
        position,
        cv2.FONT_HERSHEY_SIMPLEX,
        font_scale,
        (0, 0, 0),
        2,
        cv2.LINE_AA
    )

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


def draw_feature_points(frame, points, color=(0, 255, 0), radius=2):
    """
    Purpose:
        Draw selected feature points such as eye and mouth landmarks.
    """
    if frame is None or not points:
        return frame

    for x, y in points:
        cv2.circle(frame, (int(x), int(y)), radius, color, -1)

    return frame


def get_status_color(status):
    """
    Purpose:
        Return a dark color for the current system status.
    """
    if status == "NORMAL":
        return (0, 100, 0)
    if status == "WARNING":
        return (0, 120, 180)
    if status == "HIGH RISK":
        return (0, 0, 170)
    if status == "LOW LIGHT":
        return (70, 70, 70)
    if status == "NO FACE":
        return (90, 70, 0)
    return (40, 40, 40)


def main():
    """
    Purpose:
        Initialize modules and run the real-time monitoring loop with Supabase integration.
    """
    connector = SupabaseConnector()
    if not connector.is_connected():
        print("ERROR: Supabase is not connected. Make sure backend/.env has valid credentials.")
        return

    # Resolve actual host location at startup
    real_lat, real_lon, real_loc_name = resolve_host_location()


    # Parse VEHICLE_ID with precedence: 
    # 1. Command-line argument (--vehicle or -v)
    # 2. Environment Variable
    # 3. env file
    # 4. Interactive selection from active trips in database
    import argparse
    import os
    
    parser = argparse.ArgumentParser(description="Driver Drowsiness Detection System")
    parser.add_argument("-v", "--vehicle", type=str, help="Vehicle ID to monitor (e.g. BUS-101)")
    args, unknown = parser.parse_known_args()
    
    vehicle_id = args.vehicle
    
    if not vehicle_id:
        vehicle_id = os.environ.get("VEHICLE_ID")
    
    if not vehicle_id:
        module_dir = os.path.dirname(os.path.abspath(__file__))
        env_path = os.path.join(module_dir, "..", "backend", ".env")
        if os.path.exists(env_path):
            try:
                with open(env_path, "r", encoding="utf-8") as f:
                    for line in f:
                        line = line.strip()
                        if not line or line.startswith("#"):
                            continue
                        if "=" in line:
                            parts = line.split("=", 1)
                            if parts[0].strip() == "VEHICLE_ID":
                                vehicle_id = parts[1].strip().strip('"').strip("'")
            except Exception as e:
                print(f"WARNING: Failed to parse backend/.env for VEHICLE_ID: {e}")

    if not vehicle_id:
        print("\nResolving active trips from Supabase database...")
        active_trips = connector.fetch_all_active_trips()
        
        if active_trips:
            print("\nAvailable Active Trips:")
            for idx, trip in enumerate(active_trips, 1):
                print(f" [{idx}] Vehicle: {trip.get('vehicle_id')} | Route: {trip.get('route_name')}")
            print(f" [{len(active_trips) + 1}] Enter a custom Vehicle ID")
            
            while True:
                choice = input(f"Select vehicle option [1-{len(active_trips) + 1}] (default: 1): ").strip()
                if not choice:
                    vehicle_id = active_trips[0].get("vehicle_id")
                    break
                try:
                    choice_idx = int(choice)
                    if 1 <= choice_idx <= len(active_trips):
                        vehicle_id = active_trips[choice_idx - 1].get("vehicle_id")
                        break
                    elif choice_idx == len(active_trips) + 1:
                        custom_id = input("Enter custom Vehicle ID: ").strip()
                        if custom_id:
                            vehicle_id = custom_id
                            break
                        else:
                            print("Vehicle ID cannot be empty. Please try again.")
                    else:
                        print(f"Invalid option. Please enter a number between 1 and {len(active_trips) + 1}.")
                except ValueError:
                    print("Invalid input. Please enter a valid number.")
        else:
            print("\nNo active trips found in the database.")
            while True:
                custom_id = input("Enter Vehicle ID to monitor (e.g. BUS-101): ").strip()
                if custom_id:
                    vehicle_id = custom_id
                    break
                print("Vehicle ID cannot be empty. Please try again.")

    print(f"\nTarget Vehicle Selected: {vehicle_id}")


    session_service = SessionService(connector)
    telemetry_service = TelemetryService(connector)
    safety_score_service = SafetyScoreService(connector)

    while True:
        print("\n=====================================================================")
        print(f"Scanning for active passenger trip details for vehicle {vehicle_id}...")
        print("=====================================================================")
        
        active_trip = None
        try:
            while True:
                active_trip = connector.fetch_active_trip_for_vehicle(vehicle_id)
                if active_trip:
                    break
                time.sleep(5.0)
        except KeyboardInterrupt:
            print("\nExiting Driver Drowsiness Detection System. Goodbye!")
            break

        trip_id = active_trip["id"]
        route_name = active_trip["route_name"]

        # Get or create driving session directly linked to the resolved trip
        active_session = connector.get_or_create_driving_session(trip_id, vehicle_id)
        if not active_session:
            print("ERROR: Failed to establish driving session. Retrying in 5 seconds...")
            time.sleep(5.0)
            continue

        session_id = active_session["id"]
        started_at_iso = active_session.get("started_at")
        
        driver_name = "Autonomous System"
        driver_email = "node@drivko.com"

        print("\n>>> ACTIVE SESSION RESOLVED <<<")
        print(f"Session ID : {session_id}")
        print(f"Route      : {route_name}")
        print(f"Vehicle    : {vehicle_id}")
        print("Initializing cameras and detection models...")

        video_stream = None
        face_detector = None
        pose_detector = None

        try:
            # ---------------------------------------------------------
            # Initialize camera stream
            # ---------------------------------------------------------
            video_stream = VideoStream(
                camera_index=CAMERA_INDEX,
                frame_width=FRAME_WIDTH,
                frame_height=FRAME_HEIGHT,
                fps=FPS
            ).start()

            # ---------------------------------------------------------
            # Initialize face, landmark, eye, mouth, and temporal modules
            # ---------------------------------------------------------
            face_detector = FaceMeshDetector(
                min_detection_confidence=FACE_MIN_DETECTION_CONFIDENCE,
                min_tracking_confidence=FACE_MIN_TRACKING_CONFIDENCE
            )

            landmark_extractor = LandmarkExtractor()
            eye_feature_extractor = EyeFeatureExtractor()
            mouth_feature_extractor = MouthFeatureExtractor()

            blink_detector = BlinkDetector(min_closed_frames=1, max_closed_frames=10, cooldown_frames=2)
            perclos_tracker = PerclosTracker(window_size_frames=FPS * PERCLOS_WINDOW_SECONDS)

            stable_monitor = StableFatigueMonitor(
                fps=FPS,
                ear_alpha=EAR_SMOOTHING_ALPHA,
                mar_alpha=MAR_SMOOTHING_ALPHA,
                ear_closed_threshold=EAR_CLOSED_THRESHOLD,
                ear_open_threshold=EAR_OPEN_THRESHOLD,
                mar_yawn_start=MAR_YAWN_START_THRESHOLD,
                mar_yawn_end=MAR_YAWN_END_THRESHOLD,
                yawn_min_frames=YAWN_MIN_FRAMES,
                yawn_window_seconds=YAWN_WINDOW_SECONDS,
                eye_warning_seconds=EYE_WARNING_SECONDS,
                eye_sleep_seconds=EYE_SLEEP_SECONDS,
                perclos_warning_threshold=PERCLOS_WARNING_THRESHOLD,
                perclos_high_threshold=PERCLOS_HIGH_RISK_THRESHOLD,
                yawn_warning_count=YAWN_WARNING_COUNT,
                yawn_high_risk_count=YAWN_HIGH_RISK_COUNT,
                no_face_grace_seconds=NO_FACE_GRACE_SECONDS,
                low_light_threshold=LOW_LIGHT_BRIGHTNESS_THRESHOLD,
                alert_hold_seconds=ALERT_HOLD_SECONDS,
                normal_recovery_seconds=NORMAL_RECOVERY_SECONDS
            )

            # ---------------------------------------------------------
            # Initialize upper-body pose detector if enabled
            # ---------------------------------------------------------
            if USE_UPPER_BODY_POSE:
                pose_detector = UpperBodyPoseDetector(
                    min_detection_confidence=POSE_MIN_DETECTION_CONFIDENCE,
                    min_tracking_confidence=POSE_MIN_TRACKING_CONFIDENCE,
                    warning_frames=POSTURE_WARNING_FRAMES,
                    fall_frames=POSTURE_FALL_FRAMES
                )

            previous_time = time.time()
            color_mode = DEFAULT_COLOR_MODE

            # Supabase logging variables
            frame_count = 0

            while True:
                success, frame = video_stream.read()
                if not success or frame is None:
                    print("Failed to read frame from camera.")
                    break

                # -----------------------------------------------------
                # Grayscale processing if enabled
                # -----------------------------------------------------
                if color_mode == "GRAY":
                    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                    frame = cv2.cvtColor(gray, cv2.COLOR_GRAY2BGR)

                # -----------------------------------------------------
                # Low-light enhancement
                # -----------------------------------------------------
                processed_frame, brightness = enhance_low_light(frame)
                

                # -----------------------------------------------------
                # Default values for this frame
                # -----------------------------------------------------
                smoothed_ear = 0.0
                smoothed_mar = 0.0
                eye_state = "UNKNOWN"
                mouth_state = "UNKNOWN"
                total_blinks = blink_detector.get_total_blinks()

                face_detected = False
                left_eye_points = []
                right_eye_points = []
                mouth_points = []
                landmark_points = []

                posture_state = "UNKNOWN"
                posture_metrics = {}

                # -----------------------------------------------------
                # Update lighting status
                # -----------------------------------------------------
                stable_monitor.update_lighting(brightness)

                # -----------------------------------------------------
                # Face mesh detection
                # -----------------------------------------------------
                face_results = face_detector.process(processed_frame)

                if face_results is not None and face_results.multi_face_landmarks:
                    face_detected = True
                    stable_monitor.update_face_presence(True)

                    landmark_points = landmark_extractor.get_all_landmarks(face_results, processed_frame.shape)

                    left_eye_points = landmark_extractor.get_left_eye_landmarks(landmark_points)
                    right_eye_points = landmark_extractor.get_right_eye_landmarks(landmark_points)
                    mouth_points = landmark_extractor.get_mouth_landmarks(landmark_points)

                    # -------------------------------------------------
                    # Eye processing
                    # -------------------------------------------------
                    if len(left_eye_points) == 6 and len(right_eye_points) == 6:
                        left_ear = eye_feature_extractor.compute_ear(left_eye_points)
                        right_ear = eye_feature_extractor.compute_ear(right_eye_points)
                        raw_ear = (left_ear + right_ear) / 2.0

                        smoothed_ear, eye_state = stable_monitor.update_eye(raw_ear)
                        blink_detector.update(eye_state)
                        total_blinks = blink_detector.get_total_blinks()
                        perclos_tracker.update(eye_state)

                    # -------------------------------------------------
                    # Mouth processing
                    # -------------------------------------------------
                    if len(mouth_points) == 6:
                        raw_mar = mouth_feature_extractor.compute_mar(mouth_points)
                        smoothed_mar, mouth_state, _ = stable_monitor.update_mouth(raw_mar)

                else:
                    stable_monitor.update_face_presence(False)

                # -----------------------------------------------------
                # Face-mesh-based head posture detection for slump/fall analysis
                # -----------------------------------------------------
                if pose_detector is not None:
                    # Pass the 468 landmark coordinates directly to the face-mesh posture tracker
                    posture_state, posture_metrics = pose_detector.detect_posture_state(landmark_points)

                # -----------------------------------------------------
                # Long-term fatigue signal (PERCLOS)
                # -----------------------------------------------------
                perclos_value = perclos_tracker.get_perclos()

                # -----------------------------------------------------
                # Independent Stable eye fatigue evaluation
                # -----------------------------------------------------
                eye_status = "NORMAL"
                eye_reason = ""
                if ENABLE_EYE_DETECTION:
                    eye_status, eye_reason = stable_monitor.evaluate(perclos_value)

                # -----------------------------------------------------
                # Independent head posture fatigue evaluation
                # -----------------------------------------------------
                posture_status = "NORMAL"
                posture_reason = ""
                if ENABLE_POSTURE_DETECTION:
                    if posture_state in ["FALLEN FORWARD", "FALLEN LEFT", "FALLEN RIGHT"]:
                        posture_status = "HIGH RISK"
                        if posture_state == "FALLEN FORWARD":
                            posture_reason = "Driver head/body collapsed forward"
                        elif posture_state == "FALLEN LEFT":
                            posture_reason = "Driver collapsed toward left side"
                        elif posture_state == "FALLEN RIGHT":
                            posture_reason = "Driver collapsed toward right side"

                    elif posture_state in ["FRONT SLUMP", "LEFT SLUMP", "RIGHT SLUMP", "BACK LEAN"]:
                        posture_status = "WARNING"
                        if posture_state == "FRONT SLUMP":
                            posture_reason = "Driver is slumping forward"
                        elif posture_state == "LEFT SLUMP":
                            posture_reason = "Driver head/body leaning left"
                        elif posture_state == "RIGHT SLUMP":
                            posture_reason = "Driver head/body leaning right"
                        elif posture_state == "BACK LEAN":
                            posture_reason = "Driver head leaning backward"

                # -----------------------------------------------------
                # Combine eye and posture signals
                # -----------------------------------------------------
                # 1. Determine final combined status (HIGH RISK/WARNING overrides NO FACE/LOW LIGHT)
                if eye_status == "HIGH RISK" or posture_status == "HIGH RISK":
                    status = "HIGH RISK"
                elif eye_status == "WARNING" or posture_status == "WARNING":
                    status = "WARNING"
                elif eye_status in ["NO FACE", "LOW LIGHT"]:
                    status = eye_status
                else:
                    status = "NORMAL"

                # 2. Combine reasons for trigger explanation
                reasons_list = []
                if status in ["HIGH RISK", "WARNING"]:
                    if eye_status in ["HIGH RISK", "WARNING"] and eye_reason:
                        reasons_list.append(eye_reason)
                    if posture_status in ["HIGH RISK", "WARNING"] and posture_reason:
                        reasons_list.append(posture_reason)
                        
                    if reasons_list:
                        reason = " & ".join(reasons_list)
                    else:
                        reason = "Fatigue detected"
                elif status == "NO FACE":
                    reason = "Face not clearly visible"
                elif status == "LOW LIGHT":
                    reason = "Scene is too dark for reliable analysis"
                else:
                    reason = "Driver appears normal"

                # -----------------------------------------------------
                # Logging and Session Checking Controller
                # -----------------------------------------------------
                frame_count += 1
                if frame_count % 30 == 0:
                    # Check if session has been ended on mobile app
                    if session_service.has_session_ended(session_id):
                        print(f"\n[Session] Session {session_id} has been ended by the mobile client. Stopping camera stream...")
                        break

                if telemetry_service.should_log(status, reason):
                    live_score = safety_score_service.update_live_score(session_id, status, started_at_iso)
                    
                    # Resolve telemetry speed (simulate if flag is active)
                    current_speed = 0
                    if SIMULATE_SPEED:
                        current_speed = int(65 + (time.time() % 30))
                        
                    telemetry_service.log_event(
                        session_id=session_id,
                        status=status,
                        reason=reason,
                        ear=smoothed_ear,
                        mar=smoothed_mar,
                        perclos=perclos_value,
                        posture_state=posture_state,
                        safety_score=live_score,
                        warning_count=safety_score_service.warning_count,
                        high_risk_count=safety_score_service.high_risk_count,
                        alert_rate=safety_score_service.alert_rate,
                        speed=current_speed,
                        latitude=real_lat,
                        longitude=real_lon,
                        location_name=real_loc_name
                    )


                # -----------------------------------------------------
                # Prepare display frame
                # -----------------------------------------------------
                display_frame = processed_frame.copy()

                if SHOW_FULL_FACE_MESH and face_detected:
                    display_frame = face_detector.draw_landmarks(display_frame, face_results)

                if SHOW_FEATURE_POINTS:
                    display_frame = draw_feature_points(display_frame, left_eye_points, color=(0, 180, 0), radius=2)
                    display_frame = draw_feature_points(display_frame, right_eye_points, color=(0, 180, 0), radius=2)
                    display_frame = draw_feature_points(display_frame, mouth_points, color=(180, 120, 0), radius=2)

                if SHOW_POSE_POINTS and pose_detector is not None:
                    display_frame = pose_detector.draw_pose_points(display_frame, landmark_points)

                # -----------------------------------------------------
                # Dark text colors
                # -----------------------------------------------------
                status_color = get_status_color(status)
                info_color = (35, 35, 35)
                eye_color = (
                    (0, 90, 0) if eye_state == "OPEN"
                    else (0, 0, 160) if eye_state == "CLOSED"
                    else (35, 35, 35)
                )
                mouth_color = (110, 70, 0)
                posture_color = (90, 50, 0)

                # -----------------------------------------------------
                # Draw status and feature values
                # -----------------------------------------------------
                y = 35
                line_gap = 28

                draw_dark_text(display_frame, f"Status: {status}", (20, y), status_color, 0.70)
                y += line_gap

                draw_dark_text(display_frame, f"Reason: {reason}", (20, y), info_color, 0.52)
                y += line_gap

                draw_dark_text(display_frame, f"Driver: {driver_name}", (20, y), info_color, 0.55)
                y += line_gap

                draw_dark_text(display_frame, f"Vehicle: {vehicle_id}", (20, y), info_color, 0.55)
                y += line_gap

                draw_dark_text(display_frame, f"Brightness: {brightness:.1f}", (20, y), info_color, 0.55)
                y += line_gap

                draw_dark_text(display_frame, f"Face Detected: {face_detected}", (20, y), info_color, 0.55)
                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"EAR: {smoothed_ear:.3f} | Eye State: {eye_state}",
                    (20, y),
                    eye_color,
                    0.55
                )
                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"MAR: {smoothed_mar:.3f} | Mouth State: {mouth_state}",
                    (20, y),
                    mouth_color,
                    0.55
                )
                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Blinks: {total_blinks} | PERCLOS: {perclos_value:.2f}%",
                    (20, y),
                    info_color,
                    0.55
                )
                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Yawns in last {YAWN_WINDOW_SECONDS}s: {stable_monitor.get_recent_yawn_count()}",
                    (20, y),
                    mouth_color,
                    0.55
                )
                y += line_gap

                draw_dark_text(
                    display_frame,
                    f"Closed Eye Duration: {stable_monitor.get_closed_eye_duration():.2f}s",
                    (20, y),
                    info_color,
                    0.55
                )
                y += line_gap

                metrics_text = ""
                if posture_metrics:
                    if posture_metrics.get("calibrating"):
                        metrics_text = "[CALIBRATING...]"
                    else:
                        metrics_text = (
                            f"Tilt:{posture_metrics.get('tilt_angle', 0):.1f}deg "
                            f"Drop:{posture_metrics.get('head_drop_ratio', 0):.2f} "
                            f"Lean:{posture_metrics.get('side_lean_ratio', 0):.2f}"
                        )

                draw_dark_text(
                    display_frame,
                    f"Posture: {posture_state} {metrics_text}",
                    (20, y),
                    posture_color,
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

                # -----------------------------------------------------
                # Show FPS if enabled
                # -----------------------------------------------------
                if SHOW_FPS:
                    current_time = time.time()
                    fps_value = 1.0 / max(current_time - previous_time, 1e-6)
                    previous_time = current_time

                    draw_dark_text(
                        display_frame,
                        f"FPS: {fps_value:.1f}",
                        (display_frame.shape[1] - 150, 30),
                        info_color,
                        0.58
                    )

                # -----------------------------------------------------
                # Show frame
                # -----------------------------------------------------
                cv2.imshow(WINDOW_NAME, display_frame)

                key = cv2.waitKey(1) & 0xFF
                if key == ord("q") or key == 27:
                    print("Exiting...")
                    break

                if key == ord("g") or key == ord("G"):
                    color_mode = "GRAY" if color_mode == "RGB" else "RGB"
                    print(f"Switched camera mode to: {color_mode}")

                if cv2.getWindowProperty(WINDOW_NAME, cv2.WND_PROP_VISIBLE) < 1:
                    print("Window closed. Exiting...")
                    break

        finally:
            if video_stream is not None:
                video_stream.stop()

            if face_detector is not None:
                face_detector.close()

            if pose_detector is not None:
                pose_detector.close()

            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()