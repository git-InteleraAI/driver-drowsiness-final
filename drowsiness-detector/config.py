"""
File: config.py

Purpose:
    Store all fixed configuration values for the project.
    Tuned for real-time stability, fewer false alerts, and smooth webcam behavior.
"""

# ---------------------------------------------------------
# Camera & Display settings
# ---------------------------------------------------------
CAMERA_INDEX = 0
FRAME_WIDTH = 960
FRAME_HEIGHT = 540
FPS = 30
WINDOW_NAME = "Driver Drowsiness Detection"
DEFAULT_COLOR_MODE = "RGB"

SHOW_FULL_FACE_MESH = False  # Kept false to reduce visual noise
SHOW_FEATURE_POINTS = True
SHOW_POSE_POINTS = True
SHOW_FPS = True

# ---------------------------------------------------------
# Face Mesh settings
# ---------------------------------------------------------
FACE_MIN_DETECTION_CONFIDENCE = 0.35
FACE_MIN_TRACKING_CONFIDENCE = 0.45

# ---------------------------------------------------------
# Feature Toggles: Enable / Disable Eye and Posture checks
# ---------------------------------------------------------
ENABLE_EYE_DETECTION = True
ENABLE_POSTURE_DETECTION = True

# ---------------------------------------------------------
# Eye settings
# ---------------------------------------------------------
EAR_CLOSED_THRESHOLD = 0.200
EAR_OPEN_THRESHOLD = 0.230
EAR_SMOOTHING_ALPHA = 0.18

EYE_WARNING_SECONDS = 1.00
EYE_SLEEP_SECONDS = 2.00

# ---------------------------------------------------------
# Mouth / yawn settings
# ---------------------------------------------------------
MAR_YAWN_START_THRESHOLD = 0.42
MAR_YAWN_END_THRESHOLD = 0.30
MAR_SMOOTHING_ALPHA = 0.18
YAWN_MIN_FRAMES = 15
YAWN_WINDOW_SECONDS = 60
YAWN_WARNING_COUNT = 3
YAWN_HIGH_RISK_COUNT = 4

# ---------------------------------------------------------
# PERCLOS settings
# ---------------------------------------------------------
PERCLOS_WINDOW_SECONDS = 30
PERCLOS_WARNING_THRESHOLD = 32.0
PERCLOS_HIGH_RISK_THRESHOLD = 42.0

# ---------------------------------------------------------
# Face / lighting stability settings
# ---------------------------------------------------------
NO_FACE_GRACE_SECONDS = 2.0
LOW_LIGHT_BRIGHTNESS_THRESHOLD = 55

# ---------------------------------------------------------
# Alert stability settings
# ---------------------------------------------------------
ALERT_HOLD_SECONDS = 2.5
NORMAL_RECOVERY_SECONDS = 3.0

# ---------------------------------------------------------
# Upper body pose / Posture settings
# ---------------------------------------------------------
USE_UPPER_BODY_POSE = True
POSE_MIN_DETECTION_CONFIDENCE = 0.45
POSE_MIN_TRACKING_CONFIDENCE = 0.50

POSTURE_WARNING_FRAMES = 20  # ~1.3 seconds at 15 FPS
POSTURE_FALL_FRAMES = 35     # ~2.3 seconds at 15 FPS

POSTURE_TILT_WARNING_DEGREES = 14.0  
POSTURE_TILT_FALL_DEGREES = 25.0     
POSTURE_DROP_WARNING_RATIO = 0.08    
POSTURE_DROP_FALL_RATIO = 0.15       
POSTURE_LEAN_WARNING_RATIO = 0.08    
POSTURE_LEAN_FALL_RATIO = 0.16       
POSTURE_BACK_WARNING_RATIO = 0.08    
POSTURE_BACK_FALL_RATIO = 0.15       

# ---------------------------------------------------------
# Telemetry logging settings
# ---------------------------------------------------------
TELEMETRY_LOG_INTERVAL_NORMAL = 1.5
TELEMETRY_LOG_INTERVAL_ALERT = 2.5

# ---------------------------------------------------------
# Safety Score settings
# ---------------------------------------------------------
SAFETY_WARNING_WEIGHT = 2
SAFETY_HIGH_RISK_WEIGHT = 10
SAFETY_MIN_DURATION_HOURS = 0.25

# ---------------------------------------------------------
# Speed Simulation settings (For development / testing only)
# ---------------------------------------------------------
SIMULATE_SPEED = False