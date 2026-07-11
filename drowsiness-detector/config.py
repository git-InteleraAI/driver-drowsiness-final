"""
File: config.py

Purpose:
    Store all fixed configuration values for the project.

Note:
    These settings are tuned for better real-time stability, fewer false alerts,
    and smoother behavior on normal webcams.
"""

# ---------------------------------------------------------
# Camera settings
# ---------------------------------------------------------
CAMERA_INDEX = 0

# 960x540 is a good balance between stability and clarity.
# If your system is powerful, you can switch back to 1280x720.
FRAME_WIDTH = 960
FRAME_HEIGHT = 540
FPS = 30

WINDOW_NAME = "Driver Drowsiness Detection"

# ---------------------------------------------------------
# Display settings
# ---------------------------------------------------------
# Keep full face mesh OFF in normal use because it creates visual noise.
SHOW_FULL_FACE_MESH = False

# Show only important points like eyes and mouth.
SHOW_FEATURE_POINTS = True

# Show FPS for performance monitoring.
SHOW_FPS = True

# ---------------------------------------------------------
# Eye settings
# ---------------------------------------------------------
# Closed threshold:
# Lower value = fewer false "eye closed" detections
EAR_CLOSED_THRESHOLD = 0.200

# Open threshold:
# Slightly higher than closed threshold to create hysteresis
# and reduce OPEN/CLOSED flicker.
EAR_OPEN_THRESHOLD = 0.230

# Smoothing factor for EAR
# Lower = more stable, less reactive
EAR_SMOOTHING_ALPHA = 0.18

# ---------------------------------------------------------
# Eye fatigue persistence thresholds
# ---------------------------------------------------------
# Warning only if eyes remain closed for a noticeable duration.
EYE_WARNING_SECONDS = 1.00

# High risk if eyes stay closed long enough to indicate sleep/microsleep.
EYE_SLEEP_SECONDS = 2.00

# ---------------------------------------------------------
# Mouth / yawn settings
# ---------------------------------------------------------
# Slightly higher start threshold reduces false yawns from talking or smiling.
MAR_YAWN_START_THRESHOLD = 0.42

# Yawn ends only when mouth closes enough.
MAR_YAWN_END_THRESHOLD = 0.30

# Lower smoothing alpha makes MAR more stable.
MAR_SMOOTHING_ALPHA = 0.18

# Require wider-open mouth for more frames before considering a yawn.
YAWN_MIN_FRAMES = 15

# Rolling window for counting recent yawns.
YAWN_WINDOW_SECONDS = 60

# Raise counts so alert is triggered only for repeated yawning.
YAWN_WARNING_COUNT = 3
YAWN_HIGH_RISK_COUNT = 4

# ---------------------------------------------------------
# PERCLOS settings
# ---------------------------------------------------------
# Longer window gives more stable fatigue estimation.
PERCLOS_WINDOW_SECONDS = 30

# Slightly higher thresholds reduce false fatigue alerts.
PERCLOS_WARNING_THRESHOLD = 32.0
PERCLOS_HIGH_RISK_THRESHOLD = 42.0

# ---------------------------------------------------------
# Face / lighting stability settings
# ---------------------------------------------------------
# Do not react too quickly when face is briefly lost.
NO_FACE_GRACE_SECONDS = 2.0

# Low-light warning threshold.
# Lower value avoids marking moderate indoor scenes as "too dark".
LOW_LIGHT_BRIGHTNESS_THRESHOLD = 55

# ---------------------------------------------------------
# Alert stability settings
# ---------------------------------------------------------
# Keep alert visible a bit longer to avoid flicker.
ALERT_HOLD_SECONDS = 2.5

# Require more stable recovery before returning to NORMAL.
NORMAL_RECOVERY_SECONDS = 3.0
""""
File: config.py

Purpose:
    Store all fixed configuration values for the project.
"""

# ---------------------------------------------------------
# Camera settings
# ---------------------------------------------------------
CAMERA_INDEX = 0
FRAME_WIDTH = 960
FRAME_HEIGHT = 540
FPS = 30
WINDOW_NAME = "Driver Drowsiness Detection"

# ---------------------------------------------------------
# Display settings
# ---------------------------------------------------------
SHOW_FULL_FACE_MESH = True
SHOW_FEATURE_POINTS = True
SHOW_POSE_POINTS = True
SHOW_FPS = True

# ---------------------------------------------------------
# Face Mesh settings
# ---------------------------------------------------------
FACE_MIN_DETECTION_CONFIDENCE = 0.35
FACE_MIN_TRACKING_CONFIDENCE = 0.45

# ---------------------------------------------------------
# Upper body pose settings
# ---------------------------------------------------------
USE_UPPER_BODY_POSE = True
POSE_MIN_DETECTION_CONFIDENCE = 0.45
POSE_MIN_TRACKING_CONFIDENCE = 0.50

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
ALERT_HOLD_SECONDS = 1.0
NORMAL_RECOVERY_SECONDS = 1.2

# ---------------------------------------------------------
# Posture stability settings
# ---------------------------------------------------------
# Number of continuous frames required to trigger warnings or high-risk states.
# Higher values ensure brief normal movement shifts do not cause false alarms.
POSTURE_WARNING_FRAMES = 20  # ~1.3 seconds at 15 FPS
POSTURE_FALL_FRAMES = 35     # ~2.3 seconds at 15 FPS

# ---------------------------------------------------------
# Camera color settings
# ---------------------------------------------------------
# Default color mode: "RGB" or "GRAY"
DEFAULT_COLOR_MODE = "RGB"

# ---------------------------------------------------------
# Telemetry logging settings
# ---------------------------------------------------------
# Update intervals in seconds for live telemetry and alert/warning states
TELEMETRY_LOG_INTERVAL_NORMAL = 1.5
TELEMETRY_LOG_INTERVAL_ALERT = 2.5

# ---------------------------------------------------------
# Safety Score settings
# ---------------------------------------------------------
# Points deducted per hour for warning and high risk events
SAFETY_WARNING_WEIGHT = 2
SAFETY_HIGH_RISK_WEIGHT = 10
# Minimum session duration in hours to scale safety score penalties (0.25 hours = 15 mins)
SAFETY_MIN_DURATION_HOURS = 0.25

# ---------------------------------------------------------
# Speed Simulation settings (For development / testing only)
# ---------------------------------------------------------
SIMULATE_SPEED = False

# ---------------------------------------------------------
# Feature Toggles: Enable / Disable Eye and Posture checks
# ---------------------------------------------------------
ENABLE_EYE_DETECTION = True
ENABLE_POSTURE_DETECTION = True

# ----------------------1-----------------------------------
# Face-Mesh Posture Calibration & Thresholds
# ---------------------------------------------------------
# Head Tilt Angle (Degrees): roll left/right (measured via eyes line tilt).
# Only triggers if head is tilted significantly (e.g. falling asleep to side).
POSTURE_TILT_WARNING_DEGREES = 14.0  # Alert if head tilts more than 14 degrees
POSTURE_TILT_FALL_DEGREES = 25.0     # Alert if head tilts more than 25 degrees

# Head Drop (Pitch Drop deviation from baseline).
# Triggers if the nose moves up relative to eyes (head nodding down).
POSTURE_DROP_WARNING_RATIO = 0.08    # Mild forward slump deviation
POSTURE_DROP_FALL_RATIO = 0.15       # Heavy forward collapse deviation

# Side Lean/Turn (Yaw deviation from baseline).
# Triggers if the nose shifts left or right relative to eye midpoint.
POSTURE_LEAN_WARNING_RATIO = 0.08    # Mild body lean/turn deviation
POSTURE_LEAN_FALL_RATIO = 0.16       # Heavy body lean/collapse deviation

# Back Lean (Pitch Lift deviation from baseline).
# Triggers if the nose moves down relative to eyes (head leaning back).
POSTURE_BACK_WARNING_RATIO = 0.08    # Leaning back slightly deviation
POSTURE_BACK_FALL_RATIO = 0.15       # Leaning back heavily deviation
