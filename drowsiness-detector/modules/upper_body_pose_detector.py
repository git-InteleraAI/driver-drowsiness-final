"""
File: upper_body_pose_detector.py

Purpose:
    Detect head posture (tilt, slump, side lean, and back lean) using Face Mesh landmarks.
    This replaces MediaPipe Pose (shoulders) to ensure stable posture tracking 
    even when the driver's shoulders are cut off by the camera frame.
"""

import cv2
import math
import sys
import os

# Try importing threshold configurations from config.py
try:
    from config import (
        POSTURE_TILT_WARNING_DEGREES,
        POSTURE_TILT_FALL_DEGREES,
        POSTURE_DROP_WARNING_RATIO,
        POSTURE_DROP_FALL_RATIO,
        POSTURE_LEAN_WARNING_RATIO,
        POSTURE_LEAN_FALL_RATIO,
        POSTURE_BACK_WARNING_RATIO,
        POSTURE_BACK_FALL_RATIO
    )
except ImportError:
    # Safe fallbacks if run outside main project context
    POSTURE_TILT_WARNING_DEGREES = 12.0
    POSTURE_TILT_FALL_DEGREES = 22.0
    POSTURE_DROP_WARNING_RATIO = 0.12
    POSTURE_DROP_FALL_RATIO = 0.25
    POSTURE_LEAN_WARNING_RATIO = 0.15
    POSTURE_LEAN_FALL_RATIO = 0.30
    POSTURE_BACK_WARNING_RATIO = 0.88
    POSTURE_BACK_FALL_RATIO = 0.75


class UpperBodyPoseDetector:
    def __init__(
        self,
        min_detection_confidence=0.45,
        min_tracking_confidence=0.50,
        warning_frames=10,
        fall_frames=16
    ):
        """
        Initialize face-mesh-based posture detector and trackers.
        Tracks head posture roll, pitch, and yaw relative to a baseline.
        """
        self.warning_frames = warning_frames
        self.fall_frames = fall_frames

        # State counters for persistence verification
        self.state_counter = {
            "NORMAL": 0,
            "LEFT SLUMP": 0,
            "RIGHT SLUMP": 0,
            "FRONT SLUMP": 0,
            "BACK LEAN": 0,
            "FALLEN LEFT": 0,
            "FALLEN RIGHT": 0,
            "FALLEN FORWARD": 0
        }

        # Calibration parameters
        self.calibrated = False
        self.calibration_data = []  # List of tuples: (face_center_x, face_center_y, face_width, face_height)
        self.baseline_x = 0.0
        self.baseline_y = 0.0
        self.baseline_width = 1.0
        self.baseline_height = 1.0
        
        # We collect 45 frames (approx 3 seconds at 15 FPS) to calculate baseline averages
        self.required_calibration_frames = 45 

        # Persistent state tracking to prevent flickering alerts
        self.current_state = "NORMAL"

    def _distance(self, p1, p2):
        """Helper to calculate Euclidean distance between two 2D coordinates."""
        return math.sqrt((p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2)

    def _increment_state(self, active_state):
        """Increment counter for the active state and reset all other states."""
        for state_name in self.state_counter:
            if state_name == active_state:
                self.state_counter[state_name] += 1
            else:
                self.state_counter[state_name] = 0

    def process(self, frame):
        """Stub method to maintain compatibility with main.py process pipeline."""
        return True

    def get_upper_body_points(self, results, frame_shape):
        """Stub method to maintain compatibility with main.py pipeline."""
        return {}

    def detect_posture_state(self, landmark_points):
        """
        Analyze head posture using Face Mesh landmarks.
        Calculates head roll (tilt), drop (slump), side lean, and back lean.
        """
        # Face Mesh Landmark Index Mappings:
        # Left eye outer corner = 33
        # Right eye outer corner = 263
        # Nose tip = 1
        # Chin = 152

        if not landmark_points or len(landmark_points) < 264:
            # Return UNKNOWN without resetting the state tracker.
            # This preserves the last active posture warning/collapse alert when the face is lost.
            return "UNKNOWN", {}

        left_eye = landmark_points[33]
        right_eye = landmark_points[263]
        nose = landmark_points[1]
        chin = landmark_points[152]

        # Calculate current face dimensions
        face_width = self._distance(left_eye, right_eye)
        face_height = self._distance(nose, chin)
        
        if face_width < 1.0 or face_height < 1.0:
            # Return UNKNOWN without resetting state tracker
            return "UNKNOWN", {}

        # Define eye midpoint reference
        eye_mid_x = (left_eye[0] + right_eye[0]) / 2.0
        eye_mid_y = (left_eye[1] + right_eye[1]) / 2.0

        # Calculate current relative features:
        # 1. Pitch: vertical nose displacement relative to eye level, normalized by face width
        current_pitch = (nose[1] - eye_mid_y) / face_width
        
        # 2. Yaw: horizontal nose displacement relative to eye midpoint, normalized by face width
        current_yaw = (nose[0] - eye_mid_x) / face_width

        # -----------------------------------------------------
        # 1. Calibration Phase (First 3 seconds of travel)
        # -----------------------------------------------------
        if not self.calibrated:
            self.calibration_data.append((current_pitch, current_yaw))
            if len(self.calibration_data) >= self.required_calibration_frames:
                # Establish average baseline relative values
                self.baseline_pitch = sum(d[0] for d in self.calibration_data) / len(self.calibration_data)
                self.baseline_yaw = sum(d[1] for d in self.calibration_data) / len(self.calibration_data)
                self.calibrated = True
                print(f"[Posture Calibration] Baseline relative pitch/yaw established! Pitch: {self.baseline_pitch:.3f}, Yaw: {self.baseline_yaw:.3f}")
            
            self._increment_state("NORMAL")
            return "NORMAL", {
                "tilt_angle": 0.0,
                "head_drop_ratio": 0.0,
                "side_lean_ratio": 0.0,
                "head_back_ratio": 0.0,
                "calibrating": True
            }

        # -----------------------------------------------------
        # 2. Live Feature Calculations (Comparing to Baseline)
        # -----------------------------------------------------
        
        # A. Head Tilt (Roll Angle in degrees)
        # Calculated from the slope of the line connecting eye outer corners
        tilt_angle = math.degrees(math.atan2(right_eye[1] - left_eye[1], right_eye[0] - left_eye[0]))
        abs_tilt = abs(tilt_angle)

        # B. Head Drop (Pitch Drop - vertical displacement from baseline)
        # Positive values indicate the head has drooped downward.
        head_drop_ratio = self.baseline_pitch - current_pitch

        # C. Side Lean (Yaw Shift - horizontal displacement from baseline)
        # Negative = body leaning left; Positive = body leaning right.
        side_lean_ratio = current_yaw - self.baseline_yaw

        # D. Back Lean (Pitch Lift - vertical displacement upward from baseline)
        # Positive values indicate the head has tilted backward.
        head_back_ratio = current_pitch - self.baseline_pitch

        metrics = {
            "tilt_angle": round(tilt_angle, 2),
            "head_drop_ratio": round(head_drop_ratio, 3),
            "side_lean_ratio": round(side_lean_ratio, 3),
            "head_back_ratio": round(head_back_ratio, 3),
            "calibrating": False
        }

        # -----------------------------------------------------
        # 3. Posture Decision Tree using Custom Config Thresholds
        # -----------------------------------------------------
        raw_state = "NORMAL"

        # Check Fallen Forward (Severe drop)
        if head_drop_ratio >= POSTURE_DROP_FALL_RATIO:
            raw_state = "FALLEN FORWARD"
            
        # Check Fallen Side (Severe tilt)
        elif abs_tilt >= POSTURE_TILT_FALL_DEGREES:
            if tilt_angle < 0:
                raw_state = "FALLEN LEFT"
            else:
                raw_state = "FALLEN RIGHT"
                
        # Check Fallen Lean Side (Severe body lean)
        elif side_lean_ratio <= -POSTURE_LEAN_FALL_RATIO:
            raw_state = "FALLEN LEFT"
        elif side_lean_ratio >= POSTURE_LEAN_FALL_RATIO:
            raw_state = "FALLEN RIGHT"

        # Check Moderate Head Drop (Front Slump / Nodding)
        elif head_drop_ratio >= POSTURE_DROP_WARNING_RATIO:
            raw_state = "FRONT SLUMP"

        # Check Moderate Head Tilt (Left / Right Slump)
        elif abs_tilt >= POSTURE_TILT_WARNING_DEGREES:
            if tilt_angle < 0:
                raw_state = "LEFT SLUMP"
            else:
                raw_state = "RIGHT SLUMP"

        # Check Moderate Body Lean Side (Left / Right Slump)
        elif side_lean_ratio <= -POSTURE_LEAN_WARNING_RATIO:
            raw_state = "LEFT SLUMP"
        elif side_lean_ratio >= POSTURE_LEAN_WARNING_RATIO:
            raw_state = "RIGHT SLUMP"

        # Check Back Lean (Pitch Lift)
        elif head_back_ratio >= POSTURE_BACK_WARNING_RATIO:
            raw_state = "BACK LEAN"

        # Update persistence state counters
        self._increment_state(raw_state)

        # -----------------------------------------------------
        # 4. State Machine Transition Logic
        # -----------------------------------------------------
        # Only change the persistent state if the new posture state is held continuously.
        # This prevents flickering alerts on brief glances, wiggles, or seat shifts.
        if raw_state in ["FALLEN FORWARD", "FALLEN LEFT", "FALLEN RIGHT"]:
            if self.state_counter[raw_state] >= self.fall_frames:
                self.current_state = raw_state
        elif raw_state in ["FRONT SLUMP", "LEFT SLUMP", "RIGHT SLUMP", "BACK LEAN"]:
            if self.state_counter[raw_state] >= self.warning_frames:
                self.current_state = raw_state
        elif raw_state == "NORMAL":
            # Recovering back to NORMAL requires a sustained period of straight posture
            if self.state_counter["NORMAL"] >= self.warning_frames:
                self.current_state = "NORMAL"

        return self.current_state, metrics

    def draw_pose_points(self, frame, landmark_points):
        """Draw visual helpers for calibration and posture coordinates on the screen."""
        if frame is None or not landmark_points or len(landmark_points) < 264:
            return frame

        left_eye = landmark_points[33]
        right_eye = landmark_points[263]
        nose = landmark_points[1]
        chin = landmark_points[152]

        # Draw circles at face landmarks
        cv2.circle(frame, left_eye, 4, (0, 255, 0), -1)
        cv2.circle(frame, right_eye, 4, (0, 255, 0), -1)
        cv2.circle(frame, nose, 4, (0, 165, 255), -1)
        cv2.circle(frame, chin, 4, (0, 0, 255), -1)

        # Draw lines between eye corners and to chin for visual reference
        cv2.line(frame, left_eye, right_eye, (0, 255, 0), 1)
        cv2.line(frame, nose, chin, (0, 165, 255), 1)
        
        return frame

    def close(self):
        """Stub close method."""
        pass