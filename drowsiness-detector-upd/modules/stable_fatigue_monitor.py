"""
File: stable_fatigue_monitor.py

Purpose:
    Advanced multi-metric sensor fusion engine implementing a
    3-tier state machine:

        NORMAL
        WARNING
        HIGH RISK

    Includes:
        - Eye closure detection
        - PERCLOS integration
        - Confirmed yawn detection
        - Face visibility monitoring
        - Lighting monitoring
        - Pitch / roll posture trajectory
        - Real-time head-yaw distraction monitoring
        - Yaw hysteresis
        - Alert stability
        - Normal recovery
        - Vehicle speed context

    IMPORTANT:
        Head-yaw duration uses time.monotonic() instead of
        frame count so the yaw warning remains accurate even
        when actual processing FPS is lower than configured FPS.
"""

import time
from collections import deque


class StableFatigueMonitor:

    def __init__(
        self,
        fps,

        # ------------------------------------------------------------
        # Smoothing
        # ------------------------------------------------------------

        ear_alpha=0.25,
        mar_alpha=0.20,

        # ------------------------------------------------------------
        # Eye thresholds
        # ------------------------------------------------------------

        ear_closed_threshold=0.180,
        ear_open_threshold=0.205,

        # ------------------------------------------------------------
        # Yawn thresholds
        # ------------------------------------------------------------

        mar_yawn_start=0.40,
        mar_yawn_end=0.28,
        yawn_min_frames=12,
        yawn_window_seconds=60,

        # ------------------------------------------------------------
        # Eye timing
        # ------------------------------------------------------------

        eye_warning_seconds=0.70,
        eye_sleep_seconds=1.60,

        # ------------------------------------------------------------
        # PERCLOS
        # ------------------------------------------------------------

        perclos_warning_threshold=28.0,
        perclos_high_threshold=40.0,

        # ------------------------------------------------------------
        # Yawn counts
        # ------------------------------------------------------------

        yawn_warning_count=2,
        yawn_high_risk_count=3,

        # ------------------------------------------------------------
        # Face visibility
        # ------------------------------------------------------------

        no_face_grace_seconds=1.5,
        no_face_warning_seconds=3.0,
        no_face_high_risk_seconds=5.0,

        # ------------------------------------------------------------
        # Lighting
        # ------------------------------------------------------------

        low_light_threshold=65,

        # ------------------------------------------------------------
        # Alert stability
        # ------------------------------------------------------------

        alert_hold_seconds=2.0,
        normal_recovery_seconds=2.0,

        # ------------------------------------------------------------
        # HEAD YAW / DRIVER DISTRACTION
        # ------------------------------------------------------------

        head_yaw_warning_threshold=30.0,
        head_yaw_reset_threshold=25.0,
        head_yaw_warning_seconds=3.0,
        head_yaw_high_risk_seconds=5.0,

        # ------------------------------------------------------------
        # NODDING / FATIGUE DETECTION
        # ------------------------------------------------------------
        nodding_down_angle=12.0,
        nodding_return_angle=8.0,
        nodding_min_duration=0.20,
        nodding_max_duration=2.0,
        nodding_cooldown_seconds=0.50,
        nodding_window_seconds=30.0,
        nodding_warning_count=3,
        nodding_high_risk_count=5

    ):
        # ------------------------------------------------------------
        # NODDING / FATIGUE DETECTION
        # ------------------------------------------------------------

        self.nodding_down_angle = float(
            nodding_down_angle
            if nodding_down_angle is not None
            else 12.0
        )

        self.nodding_return_angle = float(
            nodding_return_angle
            if nodding_return_angle is not None
            else 8.0
        )

        self.nodding_min_duration = float(
            nodding_min_duration
            if nodding_min_duration is not None
            else 0.20
        )

        self.nodding_max_duration = float(
            nodding_max_duration
            if nodding_max_duration is not None
            else 2.0
        )

        self.nodding_cooldown_seconds = float(
            nodding_cooldown_seconds
            if nodding_cooldown_seconds is not None
            else 0.50
        )

        self.nodding_window_seconds = float(
            nodding_window_seconds
            if nodding_window_seconds is not None
            else 30.0
        )

        self.nodding_warning_count = int(
            nodding_warning_count
            if nodding_warning_count is not None
            else 3
        )

        self.nodding_high_risk_count = int(
            nodding_high_risk_count
            if nodding_high_risk_count is not None
            else 5
        )



        # ============================================================
        # BASIC CONFIGURATION
        # ============================================================

        self.fps = max(1, int(fps))

        # ============================================================
        # SMOOTHING PARAMETERS
        # ============================================================

        self.ear_alpha = ear_alpha
        self.mar_alpha = mar_alpha

        self.smooth_ear = None
        self.smooth_mar = None

        # ============================================================
        # EYE / MOUTH THRESHOLDS
        # ============================================================

        self.ear_closed_threshold = ear_closed_threshold
        self.ear_open_threshold = ear_open_threshold

        self.mar_yawn_start = mar_yawn_start
        self.mar_yawn_end = mar_yawn_end

        # ============================================================
        # FRAME-BASED TIMERS
        #
        # These remain for eye and face logic.
        # ============================================================

        self.eye_warning_frames = max(
            1,
            round(eye_warning_seconds * self.fps)
        )

        self.eye_sleep_frames = max(
            1,
            round(eye_sleep_seconds * self.fps)
        )

        self.no_face_grace_frames = max(
            1,
            round(no_face_grace_seconds * self.fps)
        )

        self.no_face_warning_seconds = (
            no_face_warning_seconds
        )

        self.no_face_high_risk_seconds = (
            no_face_high_risk_seconds
        )

        self.yawn_min_frames = yawn_min_frames

        # ============================================================
        # PERCLOS
        # ============================================================

        self.perclos_warning_threshold = (
            perclos_warning_threshold
        )

        self.perclos_high_threshold = (
            perclos_high_threshold
        )

        # ============================================================
        # YAWN TRACKING
        # ============================================================

        self.yawn_warning_count = (
            yawn_warning_count
        )

        self.yawn_high_risk_count = (
            yawn_high_risk_count
        )

        self.yawn_window_seconds = (
            yawn_window_seconds
        )

        self.yawn_timestamps = deque()

        # ============================================================
        # LIGHTING / FACE TRACKING
        # ============================================================

        self.low_light_threshold = (
            low_light_threshold
        )

        self.low_light_frames = 0
        self.no_face_frames = 0

        self.occlusion_seconds = 0.0
        self.unknown_face_seconds = 0.0

        self.face_missing_since = None

        # ============================================================
        # EYE STATE
        # ============================================================

        self.eye_state = "OPEN"
        self.closed_eye_frames = 0

        # ============================================================
        # YAWN STATE
        # ============================================================

        self.in_yawn = False
        self.yawn_start_time = 0.0
        self.mouth_state = "CLOSED"

        # ============================================================
        # POSTURE HISTORY
        # ============================================================

        self.pitch_history = deque(
            maxlen=max(1, int(self.fps * 5))
        )

        self.roll_history = deque(
            maxlen=max(1, int(self.fps * 5))
        )

        # ============================================================
        # HEAD YAW CONFIGURATION
        # ============================================================

        self.head_yaw_warning_threshold = float(
            head_yaw_warning_threshold
        )

        self.head_yaw_reset_threshold = float(
            head_yaw_reset_threshold
        )

        self.head_yaw_warning_seconds = float(
            head_yaw_warning_seconds
        )

        self.head_yaw_high_risk_seconds = float(
            head_yaw_high_risk_seconds
        )

        # ------------------------------------------------------------
        # Kept for compatibility with existing code.
        # ------------------------------------------------------------

        self.head_yaw_warning_frames = max(
            1,
            round(
                head_yaw_warning_seconds
                * self.fps
            )
        )

        self.head_yaw_high_risk_frames = max(
            1,
            round(
                head_yaw_high_risk_seconds
                * self.fps
            )
        )

        # ------------------------------------------------------------
        # Frame counter is retained for compatibility/display.
        # It is NOT used to determine real yaw duration.
        # ------------------------------------------------------------

        self.head_yaw_frames = 0

        # ------------------------------------------------------------
        # REAL-TIME YAW TIMER
        # ------------------------------------------------------------

        self.head_yaw_start_time = None

        self.current_head_yaw = 0.0

               

        # Current nod state
        self.nodding_state = "IDLE"

        # Time when downward movement started
        self.nodding_start_time = None

        # Last confirmed nod
        self.last_nod_time = 0.0

        # Confirmed nod timestamps
        self.nod_timestamps = deque()

        # Current pitch for display/debugging
        self.current_pitch = 0.0




        # ============================================================
        # ALERT STATE
        # ============================================================

        self.alert_hold_seconds = (
            alert_hold_seconds
        )

        self.normal_recovery_seconds = (
            normal_recovery_seconds
        )

        self.current_status = "NORMAL"

        self.current_reason = (
            "Driver appears normal"
        )

        self.last_non_normal_time = 0.0

        self.hold_until = 0.0

    # ================================================================
    # EMA SMOOTHING
    # ================================================================

    def _ema(
        self,
        old_value,
        new_value,
        alpha
    ):
        """
        Exponential Moving Average smoothing.
        """

        if new_value is None:
            return old_value

        if old_value is None:
            return float(new_value)

        return (
            alpha * float(new_value)
            + (1.0 - alpha)
            * float(old_value)
        )

    # ================================================================
    # FACE PRESENCE
    # ================================================================

    def update_face_presence(
        self,
        face_detected
    ):
        """
        Track whether the driver's face is visible.
        """

        if face_detected:

            self.no_face_frames = 0

            self.face_missing_since = None

        else:

            self.no_face_frames += 1

            if self.face_missing_since is None:

                self.face_missing_since = (
                    time.monotonic()
                )

    # ================================================================
    # LIGHTING
    # ================================================================

    def update_lighting(
        self,
        brightness
    ):
        """
        Track low-light conditions.
        """

        if brightness is None:
            return

        if brightness < self.low_light_threshold:

            self.low_light_frames += 1

        else:

            self.low_light_frames = 0





    # ================================================================
    # EYE DETECTION
    # ================================================================

    def update_eye(
        self,
        raw_ear,
        eyes_visible=True
    ):
        """
        Update eye state.

        States:

            OPEN
            CLOSED
            UNKNOWN
        """

        # ------------------------------------------------------------
        # Eyes not visible
        # ------------------------------------------------------------

        if (
            not eyes_visible
            or raw_ear is None
        ):

            self.eye_state = "UNKNOWN"

            self.closed_eye_frames = 0

            return (
                self.smooth_ear or 0.0,
                "UNKNOWN"
            )

        # ------------------------------------------------------------
        # EMA smoothing
        # ------------------------------------------------------------

        self.smooth_ear = self._ema(
            self.smooth_ear,
            raw_ear,
            self.ear_alpha
        )

        if self.smooth_ear is None:

            return 0.0, "UNKNOWN"

        # ============================================================
        # EYE HYSTERESIS
        # ============================================================

        if (
            self.smooth_ear
            >= self.ear_open_threshold
        ):

            self.eye_state = "OPEN"

        elif (
            self.eye_state != "CLOSED"
            and self.smooth_ear
            < self.ear_closed_threshold
        ):

            self.eye_state = "CLOSED"

        # ------------------------------------------------------------
        # Count continuous eye closure
        # ------------------------------------------------------------

        if self.eye_state == "CLOSED":

            self.closed_eye_frames += 1

        else:

            self.closed_eye_frames = 0

        return (
            self.smooth_ear,
            self.eye_state
        )

    # ================================================================
    # MOUTH / YAWN DETECTION
    # ================================================================

    def update_mouth(
        self,
        raw_mar,
        mouth_visible=True
    ):
        """
        Confirmed yawn detection.

        Mouth must remain wide open for at least
        one second before a yawn is confirmed.
        """

        # ------------------------------------------------------------
        # Mouth not visible
        # ------------------------------------------------------------

        if (
            not mouth_visible
            or raw_mar is None
        ):

            self.mouth_state = "UNKNOWN"

            return (
                0.0,
                "UNKNOWN",
                False
            )

        # ------------------------------------------------------------
        # EMA smoothing
        # ------------------------------------------------------------

        self.smooth_mar = self._ema(
            self.smooth_mar,
            raw_mar,
            self.mar_alpha
        )

        if self.smooth_mar is None:

            return (
                0.0,
                "UNKNOWN",
                False
            )

        yawn_detected_now = False

        now = time.monotonic()

        # ============================================================
        # YAWN START
        # ============================================================

        if (
            self.smooth_mar
            >= self.mar_yawn_start
        ):

            self.mouth_state = "WIDE OPEN"

            if not self.in_yawn:

                self.in_yawn = True

                self.yawn_start_time = now

        # ============================================================
        # MOUTH CLOSED
        # ============================================================

        elif (
            self.smooth_mar
            <= self.mar_yawn_end
        ):

            self.mouth_state = "CLOSED"

            if self.in_yawn:

                yawn_duration = (
                    now
                    - self.yawn_start_time
                )

                # Minimum confirmed yawn duration
                if yawn_duration >= 1.0:

                    self.yawn_timestamps.append(
                        now
                    )

                    yawn_detected_now = True

                self.in_yawn = False

        # ============================================================
        # INTERMEDIATE STATE
        # ============================================================

        else:

            self.mouth_state = "OPEN"

        # ------------------------------------------------------------
        # Remove expired yawns
        # ------------------------------------------------------------

        self._cleanup_old_yawns()

        return (
            self.smooth_mar,
            self.mouth_state,
            yawn_detected_now
        )


    # ================================================================
    # HEAD NODDING DETECTION
    # ================================================================

    def update_nodding(self, pitch):
        """
        Detect repeated downward/upward head nodding.

        A nod is confirmed when:

            1. Head moves downward beyond NODDING_DOWN_ANGLE.
            2. Head returns upward below NODDING_RETURN_ANGLE.
            3. Movement occurs within NODDING_MAX_DURATION.
            4. Cooldown has elapsed since the previous nod.

        Positive pitch is treated as downward head movement.

        Returns:
            True  -> a new nod was confirmed
            False -> no new nod
        """

        if pitch is None:
            return False

        try:
            pitch = float(pitch)

        except (
            TypeError,
            ValueError
        ):
            return False

        now = time.monotonic()

        self.current_pitch = pitch

        nod_confirmed = False

        # ============================================================
        # STATE 1: IDLE
        # ============================================================

        if self.nodding_state == "IDLE":

            if pitch >= self.nodding_down_angle:

                self.nodding_state = "DOWN"

                self.nodding_start_time = now

        # ============================================================
        # STATE 2: HEAD IS DOWN
        # ============================================================

        elif self.nodding_state == "DOWN":

            if self.nodding_start_time is None:

                self.nodding_start_time = now

            duration = (
                now
                - self.nodding_start_time
            )

            # --------------------------------------------------------
            # Head returned upward.
            # --------------------------------------------------------

            if pitch <= self.nodding_return_angle:

                # ----------------------------------------------------
                # Check whether this was a valid nod.
                # ----------------------------------------------------

                if (
                    self.nodding_min_duration
                    <= duration
                    <= self.nodding_max_duration
                ):

                    # ------------------------------------------------
                    # Cooldown prevents duplicate detections.
                    # ------------------------------------------------

                    if (
                        now
                        - self.last_nod_time
                        >= self.nodding_cooldown_seconds
                    ):

                        self.nod_timestamps.append(
                            now
                        )

                        self.last_nod_time = now

                        nod_confirmed = True

                # ----------------------------------------------------
                # Return to idle.
                # ----------------------------------------------------

                self.nodding_state = "IDLE"

                self.nodding_start_time = None

            # --------------------------------------------------------
            # Head stayed down too long.
            #
            # This is not counted as a nod.
            # It may be handled by other fatigue logic.
            # --------------------------------------------------------

            elif duration > self.nodding_max_duration:

                self.nodding_state = "IDLE"

                self.nodding_start_time = None

        # ============================================================
        # CLEAN OLD NODS
        # ============================================================

        self._cleanup_old_nods()

        return nod_confirmed

    # ================================================================
    # POSTURE + HEAD YAW
    # ================================================================

    def update_posture_trajectory(
        self,
        pitch,
        roll,
        head_yaw=None
    ):
        """
        Update pitch, roll and head yaw.

        Head yaw behavior:

            |yaw| < 25°
                Reset timer.

            25° <= |yaw| < 30°
                Hysteresis zone.
                Keep timer.

            |yaw| >= 30°
                Start / continue timer.

        WARNING:
            >= 30° continuously for 3 real seconds.

        HIGH RISK:
            >= 30° continuously for 5 real seconds.

        Positive yaw = RIGHT
        Negative yaw = LEFT
        """

        # ============================================================
        # STORE PITCH
        # ============================================================

        if pitch is not None:

            try:

                self.pitch_history.append(
                    float(pitch)
                )

            except (
                TypeError,
                ValueError
            ):

                pass


        # ============================================================
        # UPDATE NODDING DETECTION
        # ============================================================

        if pitch is not None:

            self.update_nodding(
                pitch
            )

        # ============================================================
        # STORE ROLL
        # ============================================================

        if roll is not None:

            try:

                self.roll_history.append(
                    float(roll)
                )

            except (
                TypeError,
                ValueError
            ):

                pass

        # ============================================================
        # NO YAW VALUE
        # ============================================================

        if head_yaw is None:

            # No valid pose in this frame.
            #
            # Reset because we cannot safely establish
            # continuous head orientation.

            self.head_yaw_frames = 0

            self.head_yaw_start_time = None

            self.current_head_yaw = 0.0

            return

        # ============================================================
        # READ YAW
        # ============================================================

        try:

            yaw = float(head_yaw)

        except (
            TypeError,
            ValueError
        ):

            self.head_yaw_frames = 0

            self.head_yaw_start_time = None

            self.current_head_yaw = 0.0

            return

        self.current_head_yaw = yaw

        abs_yaw = abs(yaw)

        now = time.monotonic()

        # ============================================================
        # CASE 1
        #
        # Driver returned to near-center.
        #
        # < 25°
        #
        # RESET TIMER
        # ============================================================

        if (
            abs_yaw
            < self.head_yaw_reset_threshold
        ):

            self.head_yaw_frames = 0

            self.head_yaw_start_time = None

        # ============================================================
        # CASE 2
        #
        # HYSTERESIS ZONE
        #
        # 25° <= yaw < 30°
        #
        # DO NOT RESET TIMER
        # ============================================================

        elif (
            abs_yaw
            < self.head_yaw_warning_threshold
        ):

            # Keep the current timer.
            #
            # This prevents timer flickering when yaw
            # moves slightly around the 30° boundary.

            pass

        # ============================================================
        # CASE 3
        #
        # SIGNIFICANT HEAD YAW
        #
        # >= 30°
        # ============================================================

        else:

            # --------------------------------------------------------
            # Start real-time timer on first >=30° frame.
            # --------------------------------------------------------

            if self.head_yaw_start_time is None:

                self.head_yaw_start_time = now

            # --------------------------------------------------------
            # Frame count retained only for compatibility.
            # --------------------------------------------------------

            self.head_yaw_frames += 1

    # ================================================================
    # HEAD YAW DURATION
    # ================================================================

    def get_head_yaw_duration(self):
        """
        Return real continuous head-yaw duration.

        IMPORTANT:

            This uses time.monotonic() rather than:

                head_yaw_frames / fps

        Therefore the timer is independent of actual
        processing FPS.
        """

        if self.head_yaw_start_time is None:

            return 0.0

        duration = (
            time.monotonic()
            - self.head_yaw_start_time
        )

        return max(
            0.0,
            duration
        )

    # ================================================================
    # HEAD YAW DIRECTION
    # ================================================================

    def get_head_yaw_direction(self):
        """
        Positive -> RIGHT
        Negative -> LEFT
        Zero -> CENTER
        """

        if self.current_head_yaw > 0:

            return "RIGHT"

        elif self.current_head_yaw < 0:

            return "LEFT"

        return "CENTER"

    

    # ================================================================
    # CLEANUP OLD NODS
    # ================================================================

    def _cleanup_old_nods(self):
        """
        Remove nods outside the configured rolling window.
        """

        now = time.monotonic()

        while (
            self.nod_timestamps
            and (
                now
                - self.nod_timestamps[0]
                > self.nodding_window_seconds
            )
        ):

            self.nod_timestamps.popleft()

    # ================================================================
    # CLEANUP OLD YAWNS
    # ================================================================

    def _cleanup_old_yawns(self):
        """
        Remove yawns outside configured window.
        """

        now = time.monotonic()

        while (
            self.yawn_timestamps
            and (
                now
                - self.yawn_timestamps[0]
                > self.yawn_window_seconds
            )
        ):

            self.yawn_timestamps.popleft()

    # ================================================================
    # RECENT YAWN COUNT
    # ================================================================

    def get_recent_yawn_count(self):
        """
        Return number of confirmed yawns
        inside configured time window.
        """

        self._cleanup_old_yawns()

        return len(
            self.yawn_timestamps
        )
    

    # ================================================================
    # RECENT NOD COUNT
    # ================================================================

    def get_recent_nod_count(self):
        """
        Return number of confirmed nods inside
        the configured rolling window.
        """

        self._cleanup_old_nods()

        return len(
            self.nod_timestamps
        )

    # ================================================================
    # CLOSED EYE DURATION
    # ================================================================

    def get_closed_eye_duration(self):
        """
        Return continuous eye-closure duration.
        """

        return (
            self.closed_eye_frames
            / float(self.fps)
        )

    # ================================================================
    # MAIN EVALUATION
    # ================================================================

    def evaluate(
        self,
        perclos,
        speed,
        face_visible=True,
        eyes_visible=True,
        posture_state="NORMAL"
    ):
        """
        Sensor fusion evaluation engine.

        Returns:

            (
                status,
                reason
            )

        Status:

            NORMAL
            WARNING
            HIGH RISK
        """

        now = time.monotonic()

        # ============================================================
        # CURRENT SENSOR VALUES
        # ============================================================

        recent_yawns = (
            self.get_recent_yawn_count()
        )
        recent_nods = (
            self.get_recent_nod_count()
        )

        closed_sec = (
            self.get_closed_eye_duration()
        )

        # IMPORTANT:
        # Real-time yaw duration.
        yaw_duration = (
            self.get_head_yaw_duration()
        )

        # ============================================================
        # OCCLUSION TRACKING
        # ============================================================

        if (
            not face_visible
            or not eyes_visible
        ):

            self.occlusion_seconds += (
                1.0 / self.fps
            )

        else:

            self.occlusion_seconds = max(
                0.0,
                self.occlusion_seconds - 0.5
            )

        # ============================================================
        # FACE-MISSING DURATION
        # ============================================================

        if not face_visible:

            if (
                self.face_missing_since
                is None
            ):

                self.face_missing_since = (
                    time.monotonic()
                )

            self.unknown_face_seconds = (
                time.monotonic()
                - self.face_missing_since
            )

        else:

            self.unknown_face_seconds = 0.0

        # ============================================================
        # OPEN-EYE EARLY RETURN
        #
        # IMPORTANT:
        # Use REAL yaw duration, not frame count.
        # ============================================================

        if (
            eyes_visible
            and self.eye_state == "OPEN"
            and yaw_duration
            < self.head_yaw_warning_seconds
        ):

            self.current_status = "NORMAL"

            self.current_reason = (
                "Driver eyes open"
            )

            self.last_non_normal_time = 0.0

            self.hold_until = 0.0

            return (
                self.current_status,
                self.current_reason
            )

        # ============================================================
        # RISK INITIALIZATION
        # ============================================================

        risk_score = 0

        candidate_status = "NORMAL"

        candidate_reason = (
            "Driver appears normal"
        )

        threshold_epsilon = 1e-9

        # ============================================================
        # 1. CRITICAL OVERRIDES
        # ============================================================

        # ------------------------------------------------------------
        # OVERSPEED ALERT
        # ------------------------------------------------------------
        if speed is not None and speed > 80:
            candidate_status = "WARNING"
            candidate_reason = f"Overspeed Alert: Current speed is {int(speed)} km/h (Limit: 80 km/h)."

        # ------------------------------------------------------------
        # FACE MISSING HIGH RISK
        # ------------------------------------------------------------

        if (
            self.unknown_face_seconds
            + threshold_epsilon
            >= self.no_face_high_risk_seconds
        ):

            candidate_status = "HIGH RISK"

            candidate_reason = (
                "Critical: Face mesh not detected "
                "for 5 seconds"
            )

        # ------------------------------------------------------------
        # FACE MISSING WARNING
        # ------------------------------------------------------------

        elif (
            self.unknown_face_seconds
            + threshold_epsilon
            >= self.no_face_warning_seconds
        ):

            candidate_status = "WARNING"

            candidate_reason = (
                "Warning: Face mesh not detected "
                "for 3 seconds"
            )

        # ------------------------------------------------------------
        # EYES CLOSED HIGH RISK
        # ------------------------------------------------------------

        elif (
            closed_sec
            >= (
                self.eye_sleep_frames
                / float(self.fps)
            )
        ):

            candidate_status = "HIGH RISK"

            candidate_reason = (
                "Critical: Eyes closed continuously "
                "for >= 10 seconds"
            )

        # ------------------------------------------------------------
        # MULTIPLE CONFIRMED YAWNS
        # ------------------------------------------------------------

        elif (
            recent_yawns
            >= self.yawn_high_risk_count
            and (
                closed_sec >= 0.5
                or perclos > 20
            )
        ):

            candidate_status = "HIGH RISK"

            candidate_reason = (
                "Critical Fatigue: "
                "3+ confirmed yawns in 60s "
                "with fatigue signs"
            )

        # ------------------------------------------------------------
        # HIGH PERCLOS
        # ------------------------------------------------------------

        elif (
            perclos
            >= self.perclos_high_threshold
        ):

            candidate_status = "HIGH RISK"

            candidate_reason = (
                "Extreme Fatigue: Very high "
                "PERCLOS score"
            )


        # ============================================================
        # HEAD NODDING HIGH RISK
        #
        # 5 or more confirmed nods within 30 seconds.
        # ============================================================

        elif (
            recent_nods
            >= self.nodding_high_risk_count
        ):

            candidate_status = "HIGH RISK"

            candidate_reason = (
                f"High Risk: Repeated head nodding "
                f"detected ({recent_nods} nods "
                f"in {self.nodding_window_seconds:.0f}s)"
            )


        # ============================================================
        # HEAD NODDING WARNING
        #
        # 3 or more confirmed nods within 30 seconds.
        # ============================================================

        elif (
            recent_nods
            >= self.nodding_warning_count
        ):

            candidate_status = "WARNING"

            candidate_reason = (
                f"Warning: Repeated head nodding "
                f"detected ({recent_nods} nods "
                f"in {self.nodding_window_seconds:.0f}s)"
            )

        # ============================================================
        # HEAD YAW HIGH RISK
        #
        # >= 30° for >= 5 REAL seconds
        # ============================================================

        elif (
            yaw_duration
            >= self.head_yaw_high_risk_seconds
        ):

            direction = (
                self.get_head_yaw_direction()
            )

            yaw = abs(
                self.current_head_yaw
            )

            candidate_status = "HIGH RISK"

            candidate_reason = (
                f"High Risk: Driver looking "
                f"{direction} "
                f"({yaw:.1f}° yaw) continuously "
                f"for {yaw_duration:.1f} seconds"
            )

        # ============================================================
        # HEAD YAW WARNING
        #
        # >= 30° for >= 3 REAL seconds
        # ============================================================

        elif (
            yaw_duration
            >= self.head_yaw_warning_seconds
        ):

            direction = (
                self.get_head_yaw_direction()
            )

            yaw = abs(
                self.current_head_yaw
            )

            candidate_status = "WARNING"

            candidate_reason = (
                f"Warning: Driver looking "
                f"{direction} "
                f"({yaw:.1f}° yaw) continuously "
                f"for {yaw_duration:.1f} seconds"
            )

        # ============================================================
        # 2. SENSOR FUSION SCORE
        # ============================================================

        else:

            # --------------------------------------------------------
            # Continuous eye closure
            # --------------------------------------------------------

            if (
                closed_sec
                >= (
                    self.eye_warning_frames
                    / float(self.fps)
                )
            ):

                risk_score += 40

            # --------------------------------------------------------
            # PERCLOS warning
            # --------------------------------------------------------

            if (
                perclos
                >= self.perclos_warning_threshold
            ):

                risk_score += 25

            # --------------------------------------------------------
            # Two confirmed yawns
            # --------------------------------------------------------

            if (
                recent_yawns
                >= self.yawn_warning_count
            ):

                risk_score += 20

            # --------------------------------------------------------
            # Gradual head droop
            # --------------------------------------------------------

            if (
                len(self.pitch_history)
                >= max(
                    1,
                    int(self.fps * 2)
                )
            ):

                pitch_change = (
                    self.pitch_history[-1]
                    - self.pitch_history[0]
                )

                if pitch_change > 0.08:

                    risk_score += 30

            # --------------------------------------------------------
            # Gradual sideways lean
            # --------------------------------------------------------

            if (
                len(self.roll_history)
                >= max(
                    1,
                    int(self.fps * 2)
                )
            ):

                roll_change = abs(
                    self.roll_history[-1]
                    - self.roll_history[0]
                )

                if roll_change > 0.12:

                    risk_score += 25

            # --------------------------------------------------------
            # Sustained occlusion at high speed
            # --------------------------------------------------------

            if (
                self.occlusion_seconds > 2.0
                and speed > 70
            ):

                risk_score += 35

            # ========================================================
            # MAP SCORE TO STATUS
            # ========================================================

            if risk_score >= 70:

                candidate_status = "HIGH RISK"

                candidate_reason = (
                    "Multiple fatigue and posture "
                    "indicators combined"
                )

            elif risk_score >= 30:

                candidate_status = "WARNING"

                candidate_reason = (
                    "Early fatigue or distraction "
                    "symptoms monitored"
                )

            else:

                candidate_status = "NORMAL"

                candidate_reason = (
                    "Driver appears normal"
                )

        # ============================================================
        # STATE TRANSITION HYSTERESIS
        # ============================================================

        severity = {
            "NORMAL": 0,
            "WARNING": 1,
            "HIGH RISK": 2
        }

        curr_lvl = severity.get(
            self.current_status,
            0
        )

        cand_lvl = severity.get(
            candidate_status,
            0
        )

        # ============================================================
        # CANDIDATE SEVERITY HIGHER
        # ============================================================

        if cand_lvl > curr_lvl:

            self.current_status = (
                candidate_status
            )

            self.current_reason = (
                candidate_reason
            )

            self.last_non_normal_time = now

            self.hold_until = (
                now
                + self.alert_hold_seconds
            )

        # ============================================================
        # HOLD CURRENT ALERT
        # ============================================================

        elif (
            curr_lvl > 0
            and now < self.hold_until
        ):

            # Keep current alert temporarily.
            pass

        # ============================================================
        # RECOVER FROM WARNING / HIGH RISK
        # ============================================================

        elif (
            cand_lvl == 0
            and curr_lvl > 0
        ):

            if (
                now
                - self.last_non_normal_time
                >= self.normal_recovery_seconds
            ):

                self.current_status = (
                    candidate_status
                )

                self.current_reason = (
                    candidate_reason
                )

                self.last_non_normal_time = 0.0

        # ============================================================
        # NORMAL / SAME LEVEL UPDATE
        # ============================================================

        else:

            self.current_status = (
                candidate_status
            )

            self.current_reason = (
                candidate_reason
            )

            if cand_lvl > 0:

                self.last_non_normal_time = now

        # ============================================================
        # RETURN RESULT
        # ============================================================

        return (
            self.current_status,
            self.current_reason
        )
