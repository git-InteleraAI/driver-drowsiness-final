"""
perclos_tracker.py

Purpose:
    Track PERCLOS (Percentage of Eye Closure) over a rolling window.

Definition:
    PERCLOS = (number of closed-eye frames / total frames in window) * 100

Use:
    Higher PERCLOS over time is a strong indicator of drowsiness.
"""

from collections import deque


class PerclosTracker:
    def __init__(self, window_size_frames=150):
        """
        Args:
            window_size_frames (int):
                Number of recent frames to consider for PERCLOS.
                Example:
                    - 150 frames at ~30 FPS ≈ 5 seconds
                    - 300 frames at ~30 FPS ≈ 10 seconds
        """
        self.window_size_frames = window_size_frames
        self.eye_state_history = deque(maxlen=window_size_frames)

    def update(self, eye_state):
        """
        Add current eye state to rolling history.

        Args:
            eye_state (str): "OPEN" or "CLOSED"
        """
        if eye_state == "CLOSED":
            self.eye_state_history.append(1)
        else:
            self.eye_state_history.append(0)

    def get_perclos(self):
        """
        Compute current PERCLOS percentage.

        Returns:
            float: PERCLOS percentage in the current window
        """
        total_frames = len(self.eye_state_history)

        if total_frames == 0:
            return 0.0

        closed_frames = sum(self.eye_state_history)
        perclos = (closed_frames / total_frames) * 100.0
        return perclos

    def get_closed_frame_count_in_window(self):
        """
        Returns:
            int: number of closed-eye frames in the rolling window
        """
        return sum(self.eye_state_history)

    def get_total_frame_count_in_window(self):
        """
        Returns:
            int: total frames currently stored in the rolling window
        """
        return len(self.eye_state_history)

    def is_drowsy(self, threshold=40.0):
        """
        Simple threshold-based drowsiness check using PERCLOS.

        Args:
            threshold (float): PERCLOS threshold percentage

        Returns:
            bool: True if PERCLOS exceeds threshold
        """
        return self.get_perclos() >= threshold

    def reset(self):
        """
        Clear PERCLOS history.
        """
        self.eye_state_history.clear()