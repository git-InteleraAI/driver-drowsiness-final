"""
File: config.py
Purpose: Configuration parameters for the drowsiness detector module.
"""

import os
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")

# ============================================================
# Camera & Window settings
# ============================================================

CAMERA_INDEX = 0
FRAME_WIDTH = 1280
FRAME_HEIGHT = 720
FPS = 30
WINDOW_NAME = "Drivko AI - Safety Operations Camera"


# ============================================================
# Visual Overlays
# ============================================================

SHOW_FULL_FACE_MESH = True
SHOW_FEATURE_POINTS = True
SHOW_POSE_POINTS = True
SHOW_FPS = True
DEFAULT_COLOR_MODE = "RGB"


# ============================================================
# MediaPipe Confidence Thresholds
# ============================================================

FACE_MIN_DETECTION_CONFIDENCE = 0.60
FACE_MIN_TRACKING_CONFIDENCE = 0.60

USE_UPPER_BODY_POSE = True

POSE_MIN_DETECTION_CONFIDENCE = 0.50
POSE_MIN_TRACKING_CONFIDENCE = 0.50


# ============================================================
# Detection & Monitoring Thresholds
# ============================================================

# -------------------------
# Eye / Drowsiness
# -------------------------

PERCLOS_WINDOW_SECONDS = 5

EAR_CLOSED_THRESHOLD = 0.180
EAR_OPEN_THRESHOLD = 0.205
EAR_SMOOTHING_ALPHA = 0.25

EYE_WARNING_SECONDS = 2.0
EYE_SLEEP_SECONDS = 5.0


# -------------------------
# Mouth / Yawn Detection
# -------------------------

MAR_YAWN_START_THRESHOLD = 0.40
MAR_YAWN_END_THRESHOLD = 0.28
MAR_SMOOTHING_ALPHA = 0.20

YAWN_MIN_FRAMES = 6
YAWN_WINDOW_SECONDS = 60

YAWN_WARNING_COUNT = 2
YAWN_HIGH_RISK_COUNT = 3


# -------------------------
# PERCLOS
# -------------------------

PERCLOS_WARNING_THRESHOLD = 28.0
PERCLOS_HIGH_RISK_THRESHOLD = 40.0


# -------------------------
# Face Visibility
# -------------------------

NO_FACE_GRACE_SECONDS = 1.5
NO_FACE_WARNING_SECONDS = 3.0
NO_FACE_HIGH_RISK_SECONDS = 5.0


# -------------------------
# Lighting
# -------------------------

LOW_LIGHT_BRIGHTNESS_THRESHOLD = 65


# -------------------------
# Alert State Machine
# -------------------------

ALERT_HOLD_SECONDS = 2.0
NORMAL_RECOVERY_SECONDS = 2.0


# ============================================================
# HEAD YAW / DRIVER DISTRACTION
# ============================================================

# Driver is considered to be looking away when the absolute
# yaw angle reaches 30 degrees.
#
# Positive yaw  = looking RIGHT
# Negative yaw  = looking LEFT
#
HEAD_YAW_WARNING_THRESHOLD = 30.0


# Hysteresis/reset threshold.
#
# Once the driver has looked away, the distraction timer will
# not immediately reset when the angle fluctuates between
# 25 and 30 degrees.
#
# Timer resets only when yaw returns below 25 degrees.
#
HEAD_YAW_RESET_THRESHOLD = 25.0


# Looking away continuously for 3 seconds -> WARNING
HEAD_YAW_WARNING_SECONDS = 3.0


# Looking away continuously for 5 seconds -> HIGH RISK
HEAD_YAW_HIGH_RISK_SECONDS = 5.0

# ============================================================
# HEAD NODDING / FATIGUE DETECTION
# ============================================================

# Minimum downward pitch required to consider a nod.
NODDING_DOWN_ANGLE = 12.0

# Angle at which the head is considered to have returned upward.
NODDING_RETURN_ANGLE = 8.0

# Minimum time the head must remain in the nod movement.
NODDING_MIN_DURATION = 0.20

# Maximum time allowed for one complete nod.
NODDING_MAX_DURATION = 2.0

# Minimum time between confirmed nods.
NODDING_COOLDOWN_SECONDS = 0.50

# Number of confirmed nods inside the rolling window.
NODDING_WINDOW_SECONDS = 30.0

# Risk thresholds.
NODDING_WARNING_COUNT = 3
NODDING_HIGH_RISK_COUNT = 5

# ============================================================
# Posture Detection
# ============================================================

POSTURE_WARNING_FRAMES = 10
POSTURE_FALL_FRAMES = 20


# ============================================================
# Enable / Disable Detection Modules
# ============================================================

ENABLE_EYE_DETECTION = True
ENABLE_POSTURE_DETECTION = True


# ============================================================
# Telemetry & Speed settings
# ============================================================

TELEMETRY_LOG_INTERVAL_NORMAL = 2.0
TELEMETRY_LOG_INTERVAL_ALERT = 0.5

SAFETY_WARNING_WEIGHT = 2
SAFETY_HIGH_RISK_WEIGHT = 10

SAFETY_MIN_DURATION_HOURS = 0.05

SIMULATE_SPEED = True
