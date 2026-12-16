"""
File: blink_detector.py

Purpose:
    Detect blinks using eye state transitions across frames.
"""

class BlinkDetector:
    def __init__(self, min_closed_frames=1, max_closed_frames=20, cooldown_frames=3):
        """
        Purpose:
            Initialize blink counting rules.

        Inputs:
            min_closed_frames:
                Minimum number of consecutive CLOSED frames needed
                before a blink can be counted.

            max_closed_frames:
                Maximum number of consecutive CLOSED frames that still
                qualifies as a normal blink. Longer closures are treated
                as drowsiness, not a blink.

            cooldown_frames:
                Small cooldown after a blink so one blink is not counted twice.
        """
        self.min_closed_frames = min_closed_frames
        self.max_closed_frames = max_closed_frames
        self.cooldown_frames = cooldown_frames

        self.closed_frame_count = 0
        self.total_blinks = 0
        self.previous_eye_state = "OPEN"
        self.cooldown_counter = 0

    def update(self, eye_state):
        """
        Purpose:
            Update blink logic using current eye state.

        Inputs:
            eye_state (str):
                Expected values: "OPEN", "CLOSED", or "UNKNOWN"

        Returns:
            bool:
                True only on the frame where a blink is confirmed.
        """
        blink_detected = False

        if self.cooldown_counter > 0:
            self.cooldown_counter -= 1

        if eye_state == "UNKNOWN":
            return False

        if eye_state == "CLOSED":
            self.closed_frame_count += 1
        elif eye_state == "OPEN":
            if self.previous_eye_state == "CLOSED":
                if self.cooldown_counter == 0:
                    if self.min_closed_frames <= self.closed_frame_count <= self.max_closed_frames:
                        self.total_blinks += 1
                        blink_detected = True
                        self.cooldown_counter = self.cooldown_frames

            self.closed_frame_count = 0

        self.previous_eye_state = eye_state
        return blink_detected

    def get_total_blinks(self):
        """Return total blink count."""
        return self.total_blinks

    def get_closed_frame_count(self):
        """Return current consecutive closed-eye frame count."""
        return self.closed_frame_count

    def reset(self):
        """Reset all blink counters and state."""
        self.closed_frame_count = 0
        self.total_blinks = 0
        self.previous_eye_state = "OPEN"
        self.cooldown_counter = 0