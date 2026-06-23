"""
File: upper_body_pose_detector.py

Purpose:
    Detect upper-body posture using MediaPipe Pose so the system can
    identify left/right/front slumping, possible collapse, and an
    approximate backward lean condition.

Important:
    This module is designed for a single front-facing camera.
    Left/right/front detection is stronger than backward detection.
"""

import cv2
import math
import mediapipe as mp


class UpperBodyPoseDetector:
    def __init__(
        self,
        min_detection_confidence=0.45,
        min_tracking_confidence=0.50,
        warning_frames=10,
        fall_frames=16
    ):
        """
        Purpose:
            Initialize MediaPipe Pose and posture persistence counters.

        Inputs:
            min_detection_confidence: pose detection confidence threshold
            min_tracking_confidence: pose tracking confidence threshold
            warning_frames: number of continuous frames for warning posture
            fall_frames: number of continuous frames for severe posture
        """
        self.mp_pose = mp.solutions.pose

        self.pose = self.mp_pose.Pose(
            static_image_mode=False,
            model_complexity=1,
            smooth_landmarks=True,
            enable_segmentation=False,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence
        )

        self.landmark_map = {
            "nose": self.mp_pose.PoseLandmark.NOSE.value,
            "left_ear": self.mp_pose.PoseLandmark.LEFT_EAR.value,
            "right_ear": self.mp_pose.PoseLandmark.RIGHT_EAR.value,
            "left_eye": self.mp_pose.PoseLandmark.LEFT_EYE.value,
            "right_eye": self.mp_pose.PoseLandmark.RIGHT_EYE.value,
            "left_shoulder": self.mp_pose.PoseLandmark.LEFT_SHOULDER.value,
            "right_shoulder": self.mp_pose.PoseLandmark.RIGHT_SHOULDER.value
        }

        self.warning_frames = warning_frames
        self.fall_frames = fall_frames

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

    def process(self, frame):
        """
        Purpose:
            Run pose detection on the current frame.

        Inputs:
            frame: BGR frame

        Returns:
            MediaPipe pose results
        """
        if frame is None:
            return None

        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        rgb_frame.flags.writeable = False
        results = self.pose.process(rgb_frame)
        rgb_frame.flags.writeable = True

        return results

    def get_upper_body_points(self, results, frame_shape, visibility_threshold=0.50):
        """
        Purpose:
            Extract required upper-body landmarks as pixel coordinates.

        Inputs:
            results: pose results
            frame_shape: frame.shape
            visibility_threshold: minimum landmark visibility

        Returns:
            dict: landmark name -> (x, y)
        """
        if results is None or not results.pose_landmarks:
            return {}

        frame_height, frame_width = frame_shape[:2]
        pose_landmarks = results.pose_landmarks.landmark

        points = {}

        for name, index in self.landmark_map.items():
            landmark = pose_landmarks[index]
            if landmark.visibility < visibility_threshold:
                continue

            x = int(landmark.x * frame_width)
            y = int(landmark.y * frame_height)
            points[name] = (x, y)

        return points

    def _distance(self, p1, p2):
        """
        Purpose:
            Compute Euclidean distance between two 2D points.
        """
        return math.sqrt((p2[0] - p1[0]) ** 2 + (p2[1] - p1[1]) ** 2)

    def _increment_state(self, active_state):
        """
        Purpose:
            Increment only the active posture state counter and reset others.
        """
        for state_name in self.state_counter:
            if state_name == active_state:
                self.state_counter[state_name] += 1
            else:
                self.state_counter[state_name] = 0

    def detect_posture_state(self, points):
        """
        Purpose:
            Detect multi-direction posture state using nose, ears, eyes,
            and shoulders.

        Logic:
            - front slump: nose drops close to shoulder line
            - left/right slump: nose shifts strongly from shoulder midpoint
            - fall left/right: larger sustained side displacement
            - back lean (approx): face appears smaller relative to shoulders

        Returns:
            tuple:
                posture_state (str)
                metrics (dict)
        """
        nose = points.get("nose")
        left_shoulder = points.get("left_shoulder")
        right_shoulder = points.get("right_shoulder")
        left_ear = points.get("left_ear")
        right_ear = points.get("right_ear")
        left_eye = points.get("left_eye")
        right_eye = points.get("right_eye")

        if nose is None or left_shoulder is None or right_shoulder is None:
            self._increment_state("NORMAL")
            return "UNKNOWN", {}

        shoulder_mid_x = (left_shoulder[0] + right_shoulder[0]) / 2.0
        shoulder_mid_y = (left_shoulder[1] + right_shoulder[1]) / 2.0

        shoulder_width = self._distance(left_shoulder, right_shoulder)
        if shoulder_width < 1.0:
            self._increment_state("NORMAL")
            return "UNKNOWN", {}

        # Positive means head is above shoulders.
        head_height_ratio = (shoulder_mid_y - nose[1]) / shoulder_width

        # Negative or near zero means nose dropped close to or below shoulder line.
        # Negative = head much lower -> strong forward slump
        horizontal_offset_ratio = (nose[0] - shoulder_mid_x) / shoulder_width

        # Ear tilt gives extra left/right evidence.
        ear_tilt_ratio = 0.0
        if left_ear is not None and right_ear is not None:
            ear_tilt_ratio = (left_ear[1] - right_ear[1]) / shoulder_width

        # Approximate face width for backward/head-away detection.
        face_width_ratio = 0.0
        if left_ear is not None and right_ear is not None:
            face_width_ratio = self._distance(left_ear, right_ear) / shoulder_width
        elif left_eye is not None and right_eye is not None:
            face_width_ratio = self._distance(left_eye, right_eye) / shoulder_width

        metrics = {
            "head_height_ratio": round(head_height_ratio, 3),
            "horizontal_offset_ratio": round(horizontal_offset_ratio, 3),
            "ear_tilt_ratio": round(ear_tilt_ratio, 3),
            "face_width_ratio": round(face_width_ratio, 3)
        }

        # -----------------------------------------------------
        # Raw posture decision
        # -----------------------------------------------------
        raw_state = "NORMAL"

        # Severe forward collapse
        if head_height_ratio < 0.02:
            raw_state = "FALLEN FORWARD"

        # Moderate forward slump
        elif head_height_ratio < 0.14:
            raw_state = "FRONT SLUMP"

        # Strong side collapse
        elif horizontal_offset_ratio <= -0.42 or ear_tilt_ratio <= -0.18:
            raw_state = "FALLEN LEFT"

        elif horizontal_offset_ratio >= 0.42 or ear_tilt_ratio >= 0.18:
            raw_state = "FALLEN RIGHT"

        # Moderate side slump
        elif horizontal_offset_ratio <= -0.24:
            raw_state = "LEFT SLUMP"

        elif horizontal_offset_ratio >= 0.24:
            raw_state = "RIGHT SLUMP"

        # Back lean approximation:
        # face becomes relatively small while shoulders remain visible
        # and head is still above shoulders
        elif 0.0 < face_width_ratio < 0.16 and head_height_ratio > 0.18:
            raw_state = "BACK LEAN"

        self._increment_state(raw_state)

        # -----------------------------------------------------
        # Persistence-based stable decision
        # -----------------------------------------------------
        if self.state_counter["FALLEN FORWARD"] >= self.fall_frames:
            return "FALLEN FORWARD", metrics

        if self.state_counter["FALLEN LEFT"] >= self.fall_frames:
            return "FALLEN LEFT", metrics

        if self.state_counter["FALLEN RIGHT"] >= self.fall_frames:
            return "FALLEN RIGHT", metrics

        if self.state_counter["FRONT SLUMP"] >= self.warning_frames:
            return "FRONT SLUMP", metrics

        if self.state_counter["LEFT SLUMP"] >= self.warning_frames:
            return "LEFT SLUMP", metrics

        if self.state_counter["RIGHT SLUMP"] >= self.warning_frames:
            return "RIGHT SLUMP", metrics

        if self.state_counter["BACK LEAN"] >= self.warning_frames:
            return "BACK LEAN", metrics

        return "NORMAL", metrics

    def draw_pose_points(self, frame, points):
        """
        Purpose:
            Draw upper-body pose points on the frame.
        """
        if frame is None or not points:
            return frame

        for point_name, (x, y) in points.items():
            cv2.circle(frame, (x, y), 4, (180, 80, 0), -1)
            cv2.putText(
                frame,
                point_name,
                (x + 5, y - 5),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.4,
                (120, 60, 0),
                1,
                cv2.LINE_AA
            )

        # Optional lines between shoulders and nose reference
        left_shoulder = points.get("left_shoulder")
        right_shoulder = points.get("right_shoulder")
        nose = points.get("nose")

        if left_shoulder is not None and right_shoulder is not None:
            cv2.line(frame, left_shoulder, right_shoulder, (120, 80, 20), 2)

        if nose is not None and left_shoulder is not None and right_shoulder is not None:
            shoulder_mid = (
                int((left_shoulder[0] + right_shoulder[0]) / 2.0),
                int((left_shoulder[1] + right_shoulder[1]) / 2.0)
            )
            cv2.line(frame, nose, shoulder_mid, (80, 120, 200), 1)

        return frame

    def close(self):
        """
        Purpose:
            Release MediaPipe Pose resources.
        """
        if self.pose is not None:
            self.pose.close()