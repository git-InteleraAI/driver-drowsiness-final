"""
File: stable_fatigue_monitor.py

Purpose:
    Stabilize raw EAR/MAR signals and generate real-time fatigue status
    using smoothing, hysteresis, persistence, hold logic, and cooldown.
"""

import time
from collections import deque


class StableFatigueMonitor:
    def __init__(
        self,
        fps,
        ear_alpha=0.25,
        mar_alpha=0.20,
        ear_closed_threshold=0.205,
        ear_open_threshold=0.235,
        mar_yawn_start=0.40,
        mar_yawn_end=0.28,
        yawn_min_frames=12,
        yawn_window_seconds=60,
        eye_warning_seconds=0.70,
        eye_sleep_seconds=1.60,
        perclos_warning_threshold=28.0,
        perclos_high_threshold=40.0,
        yawn_warning_count=2,
        yawn_high_risk_count=3,
        no_face_grace_seconds=1.5,
        low_light_threshold=65,
        alert_hold_seconds=2.0,
        normal_recovery_seconds=2.0
    ):
        """
        Purpose:
            Initialize stability rules and runtime counters.
        """
        self.fps = max(1, int(fps))

        # Smoothing
        self.ear_alpha = ear_alpha
        self.mar_alpha = mar_alpha
        self.smooth_ear = None
        self.smooth_mar = None

        # Hysteresis thresholds
        self.ear_closed_threshold = ear_closed_threshold
        self.ear_open_threshold = ear_open_threshold
        self.mar_yawn_start = mar_yawn_start
        self.mar_yawn_end = mar_yawn_end

        # Timing thresholds
        self.eye_warning_frames = int(eye_warning_seconds * self.fps)
        self.eye_sleep_frames = int(eye_sleep_seconds * self.fps)
        self.no_face_grace_frames = int(no_face_grace_seconds * self.fps)
        self.yawn_min_frames = yawn_min_frames

        # PERCLOS thresholds
        self.perclos_warning_threshold = perclos_warning_threshold
        self.perclos_high_threshold = perclos_high_threshold

        # Yawn thresholds
        self.yawn_warning_count = yawn_warning_count
        self.yawn_high_risk_count = yawn_high_risk_count
        self.yawn_window_seconds = yawn_window_seconds
        self.yawn_timestamps = deque()

        # Face / lighting
        self.low_light_threshold = low_light_threshold
        self.low_light_frames = 0
        self.no_face_frames = 0

        # Eye state
        self.eye_state = "OPEN"
        self.closed_eye_frames = 0

        # Mouth / yawn state
        self.in_yawn = False
        self.yawn_candidate_frames = 0
        self.mouth_state = "CLOSED"

        # Alert stability
        self.alert_hold_seconds = alert_hold_seconds
        self.normal_recovery_seconds = normal_recovery_seconds
        self.current_status = "NORMAL"
        self.current_reason = "Driver appears normal"
        self.last_non_normal_time = 0.0
        self.hold_until = 0.0

    def _ema(self, old_value, new_value, alpha):
        """
        Purpose:
            Compute exponential moving average.
        """
        if new_value is None:
            return old_value
        if old_value is None:
            return float(new_value)
        return alpha * float(new_value) + (1.0 - alpha) * float(old_value)

    def update_face_presence(self, face_detected):
        """
        Purpose:
            Track missing-face frames.
        """
        if face_detected:
            self.no_face_frames = 0
        else:
            self.no_face_frames += 1

    def update_lighting(self, brightness):
        """
        Purpose:
            Track low-light persistence.
        """
        if brightness < self.low_light_threshold:
            self.low_light_frames += 1
        else:
            self.low_light_frames = 0

    def update_eye(self, raw_ear):
        """
        Purpose:
            Smooth EAR and classify eye state with hysteresis.

        Inputs:
            raw_ear: raw EAR value

        Returns:
            tuple: (smoothed_ear, eye_state)
        """
        self.smooth_ear = self._ema(self.smooth_ear, raw_ear, self.ear_alpha)

        if self.smooth_ear is None:
            return 0.0, "UNKNOWN"

        # Hysteresis: different thresholds for closing and reopening
        if self.eye_state != "CLOSED":
            if self.smooth_ear < self.ear_closed_threshold:
                self.eye_state = "CLOSED"
        else:
            if self.smooth_ear > self.ear_open_threshold:
                self.eye_state = "OPEN"

        if self.eye_state == "CLOSED":
            self.closed_eye_frames += 1
        else:
            self.closed_eye_frames = 0

        return self.smooth_ear, self.eye_state

    def update_mouth(self, raw_mar):
        """
        Purpose:
            Smooth MAR and detect stable yawns.

        Inputs:
            raw_mar: raw MAR value

        Returns:
            tuple: (smoothed_mar, mouth_state, yawn_detected_now)
        """
        self.smooth_mar = self._ema(self.smooth_mar, raw_mar, self.mar_alpha)

        if self.smooth_mar is None:
            return 0.0, "UNKNOWN", False

        yawn_detected_now = False

        if self.smooth_mar >= self.mar_yawn_start:
            self.yawn_candidate_frames += 1
            self.mouth_state = "WIDE OPEN"

            if self.yawn_candidate_frames >= self.yawn_min_frames:
                self.in_yawn = True

        elif self.smooth_mar <= self.mar_yawn_end:
            self.mouth_state = "CLOSED"

            if self.in_yawn:
                self.yawn_timestamps.append(time.time())
                yawn_detected_now = True

            self.in_yawn = False
            self.yawn_candidate_frames = 0

        else:
            self.mouth_state = "OPEN"

        self._cleanup_old_yawns()
        return self.smooth_mar, self.mouth_state, yawn_detected_now

    def _cleanup_old_yawns(self):
        """
        Purpose:
            Remove old yawn timestamps outside the rolling time window.
        """
        now = time.time()
        while self.yawn_timestamps and (now - self.yawn_timestamps[0]) > self.yawn_window_seconds:
            self.yawn_timestamps.popleft()

    def get_recent_yawn_count(self):
        """
        Purpose:
            Return number of yawns in the recent rolling window.
        """
        self._cleanup_old_yawns()
        return len(self.yawn_timestamps)

    def get_closed_eye_duration(self):
        """
        Purpose:
            Convert closed-eye frames to seconds.
        """
        return self.closed_eye_frames / float(self.fps)

    def evaluate(self, perclos):
        """
        Purpose:
            Compute stable real-time status.

        Inputs:
            perclos: current PERCLOS value

        Returns:
            tuple: (status, reason)
        """
        now = time.time()
        recent_yawns = self.get_recent_yawn_count()
        closed_eye_duration = self.get_closed_eye_duration()

        # Do not generate fatigue alerts if the face is missing too briefly.
        if self.no_face_frames > self.no_face_grace_frames:
            candidate_status = "NO FACE"
            candidate_reason = "Face not clearly visible"
        elif self.low_light_frames > int(0.8 * self.fps):
            candidate_status = "LOW LIGHT"
            candidate_reason = "Scene is too dark for reliable analysis"
        else:
            candidate_status = "NORMAL"
            candidate_reason = "Driver appears normal"

            # Strong condition: likely sleep / microsleep
            if closed_eye_duration >= (self.eye_sleep_frames / self.fps):
                candidate_status = "HIGH RISK"
                candidate_reason = "Eyes closed for too long"

            elif perclos >= self.perclos_high_threshold:
                candidate_status = "HIGH RISK"
                candidate_reason = "Very high PERCLOS indicates fatigue"

            elif recent_yawns >= self.yawn_high_risk_count and closed_eye_duration >= 0.5:
                candidate_status = "HIGH RISK"
                candidate_reason = "Frequent yawning with prolonged eye closure"

            # Warning conditions
            elif closed_eye_duration >= (self.eye_warning_frames / self.fps):
                candidate_status = "WARNING"
                candidate_reason = "Eyes closing slowly / prolonged closure"

            elif perclos >= self.perclos_warning_threshold:
                candidate_status = "WARNING"
                candidate_reason = "PERCLOS is elevated"

            elif recent_yawns >= self.yawn_warning_count:
                candidate_status = "WARNING"
                candidate_reason = "Frequent yawning detected"

        severity = {
            "NORMAL": 0,
            "LOW LIGHT": 0,
            "NO FACE": 0,
            "WARNING": 1,
            "HIGH RISK": 2
        }

        current_level = severity[self.current_status]
        candidate_level = severity[candidate_status]

        # Escalate immediately
        if candidate_level > current_level:
            self.current_status = candidate_status
            self.current_reason = candidate_reason
            self.last_non_normal_time = now
            self.hold_until = now + self.alert_hold_seconds

        # Keep current non-normal alert for a short time to avoid flicker
        elif current_level > 0 and now < self.hold_until:
            pass

        # Recover only after a stable normal period
        elif candidate_level == 0 and current_level > 0:
            if (now - self.last_non_normal_time) >= self.normal_recovery_seconds:
                self.current_status = candidate_status
                self.current_reason = candidate_reason

        else:
            self.current_status = candidate_status
            self.current_reason = candidate_reason
            if candidate_level > 0:
                self.last_non_normal_time = now

        return self.current_status, self.current_reason