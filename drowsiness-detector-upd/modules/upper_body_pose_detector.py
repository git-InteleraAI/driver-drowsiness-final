"""
File: upper_body_pose_detector.py

Purpose:
    Estimate head pose angles (pitch, roll, yaw) and upper body/head
    posture states using MediaPipe Face Mesh facial landmarks.

Head Yaw:
    Positive yaw  -> Driver looking RIGHT
    Negative yaw  -> Driver looking LEFT

Yaw is used separately for driver distraction detection.

Important:
    Yaw is an approximate geometric estimate based on facial landmarks.
    It is intentionally kept independent from pitch/roll posture states.
"""

import math
import time
import cv2
import numpy as np

from utils.geometry import euclidean_distance


class UpperBodyPoseDetector:
    """
    Head pose estimator.

    Uses 3D face model points + OpenCV solvePnP to estimate
    pitch, yaw and roll.

    Yaw convention:
        Positive = RIGHT
        Negative = LEFT
    """

    def __init__(self):
        # ------------------------------------------------------------
        # Approximate 3D facial model.
        #
        # Coordinate system:
        # X = left/right
        # Y = up/down
        # Z = depth
        # ------------------------------------------------------------

        self.model_points = np.array(
            [
                (0.0, 0.0, 0.0),          # Nose tip
                (0.0, -63.0, -12.0),      # Chin
                (-43.0, 32.0, -26.0),     # Left eye outer corner
                (43.0, 32.0, -26.0),      # Right eye outer corner
                (-28.0, -28.0, -24.0),    # Left mouth corner
                (28.0, -28.0, -24.0),     # Right mouth corner
            ],
            dtype=np.float64,
        )

        # Camera parameters are estimated dynamically from frame size.
        self.camera_matrix = None

        # Small smoothing for stable display.
        self.previous_yaw = None
        self.previous_pitch = None
        self.previous_roll = None

        self.smoothing_alpha = 0.35

        # ------------------------------------------------------------
        # Severe posture persistence
        # ------------------------------------------------------------
        # A single noisy pose frame must not be classified as a fall.
        self.posture_candidate = "NORMAL"
        self.posture_candidate_since = None

        # Severe posture must persist before confirmation.
        self.severe_posture_seconds = 0.8

    # ================================================================
    # CAMERA MATRIX
    # ================================================================

    def _get_camera_matrix(self, image_width, image_height):
        """
        Create an approximate camera intrinsic matrix.

        This does not require camera calibration and is suitable
        for a webcam-based prototype.
        """

        focal_length = float(image_width)

        center_x = image_width / 2.0
        center_y = image_height / 2.0

        return np.array(
            [
                [focal_length, 0.0, center_x],
                [0.0, focal_length, center_y],
                [0.0, 0.0, 1.0],
            ],
            dtype=np.float64,
        )

    # ================================================================
    # SMOOTHING
    # ================================================================

    def _smooth(self, previous, current):
        if previous is None:
            return float(current)

        alpha = self.smoothing_alpha

        return (
            alpha * float(current)
            + (1.0 - alpha) * float(previous)
        )

    # ================================================================
    # POSTURE CLASSIFICATION
    # ================================================================

    def _classify_posture(self, pitch, roll):
        """
        Classify posture from pitch/roll, applying persistence to
        severe states so a single noisy frame is not treated as a fall.
        """

        instant_state = "NORMAL"

        if pitch > 25.0:
            instant_state = "FRONT SLUMP"

        elif pitch < -35.0:
            instant_state = "FALLEN FORWARD"

        elif roll > 30.0:
            instant_state = "FALLEN RIGHT"

        elif roll < -30.0:
            instant_state = "FALLEN LEFT"

        elif roll > 18.0:
            instant_state = "RIGHT SLUMP"

        elif roll < -18.0:
            instant_state = "LEFT SLUMP"

        # --------------------------------------------------------
        # Severe posture persistence
        # --------------------------------------------------------

        severe_states = {
            "FALLEN FORWARD",
            "FALLEN LEFT",
            "FALLEN RIGHT",
        }

        if instant_state in severe_states:

            now = time.monotonic()

            # Start timing a new severe posture event.
            if self.posture_candidate != instant_state:
                self.posture_candidate = instant_state
                self.posture_candidate_since = now

            # Confirm only after the posture persists.
            if (
                self.posture_candidate_since is not None
                and (now - self.posture_candidate_since)
                >= self.severe_posture_seconds
            ):
                return instant_state

            # Temporary/noisy posture excursion.
            return "NORMAL"

        # Severe posture has ended.
        self.posture_candidate = "NORMAL"
        self.posture_candidate_since = None

        # Preserve the existing non-severe states.
        return instant_state

    # ================================================================
    # HEAD POSE
    # ================================================================

    def estimate_head_pose(
        self,
        head_pose_points,
        image_width=1280,
        image_height=720,
    ):
        """
        Estimate 3D head pose from six facial landmarks.

        Input order:

            0 = nose
            1 = chin
            2 = left eye
            3 = right eye
            4 = left mouth
            5 = right mouth
        """

        default_result = {
            "pitch": 0.0,
            "roll": 0.0,
            "yaw": 0.0,
            "state": "NORMAL",
        }

        if not head_pose_points or len(head_pose_points) != 6:
            return default_result

        try:
            image_points = np.array(
                head_pose_points,
                dtype=np.float64,
            )

            # --------------------------------------------------------
            # Validate points
            # --------------------------------------------------------

            if not np.isfinite(image_points).all():
                return default_result

            # --------------------------------------------------------
            # Camera matrix
            # --------------------------------------------------------

            self.camera_matrix = self._get_camera_matrix(
                image_width,
                image_height,
            )

            dist_coeffs = np.zeros(
                (4, 1),
                dtype=np.float64,
            )

            # --------------------------------------------------------
            # Solve PnP
            # --------------------------------------------------------

            success, rotation_vector, translation_vector = cv2.solvePnP(
                self.model_points,
                image_points,
                self.camera_matrix,
                dist_coeffs,
                flags=cv2.SOLVEPNP_ITERATIVE,
            )

            if not success:
                return default_result

            # --------------------------------------------------------
            # Rotation vector -> rotation matrix
            # --------------------------------------------------------

            rotation_matrix, _ = cv2.Rodrigues(
                rotation_vector
            )

            # --------------------------------------------------------
            # Convert rotation matrix to Euler angles
            # --------------------------------------------------------

            sy = math.sqrt(
                rotation_matrix[0, 0] ** 2
                + rotation_matrix[1, 0] ** 2
            )

            singular = sy < 1e-6

            if not singular:

                pitch = math.atan2(
                    rotation_matrix[2, 1],
                    rotation_matrix[2, 2],
                )

                yaw = math.atan2(
                    -rotation_matrix[2, 0],
                    sy,
                )

                roll = math.atan2(
                    rotation_matrix[1, 0],
                    rotation_matrix[0, 0],
                )

            else:

                pitch = math.atan2(
                    -rotation_matrix[1, 2],
                    rotation_matrix[1, 1],
                )

                yaw = math.atan2(
                    -rotation_matrix[2, 0],
                    sy,
                )

                roll = 0.0

            # --------------------------------------------------------
            # Convert radians -> degrees
            # --------------------------------------------------------

            pitch = math.degrees(pitch)
            yaw = math.degrees(yaw)
            roll = math.degrees(roll)

            # --------------------------------------------------------
            # Normalize angles
            # --------------------------------------------------------

            yaw = max(-90.0, min(90.0, yaw))
            pitch = max(-90.0, min(90.0, pitch))
            roll = max(-90.0, min(90.0, roll))

            # --------------------------------------------------------
            # Smooth
            # --------------------------------------------------------

            yaw = self._smooth(
                self.previous_yaw,
                yaw,
            )

            pitch = self._smooth(
                self.previous_pitch,
                pitch,
            )

            roll = self._smooth(
                self.previous_roll,
                roll,
            )

            self.previous_yaw = yaw
            self.previous_pitch = pitch
            self.previous_roll = roll

            # --------------------------------------------------------
            # Posture classification (with severe-state persistence)
            # --------------------------------------------------------

            state = self._classify_posture(pitch, roll)

            return {
                "pitch": pitch,
                "roll": roll,
                "yaw": yaw,
                "state": state,
            }

        except Exception as e:

            print(
                f"[HeadPose] estimation error: {e}"
            )

            return default_result

    # ================================================================
    # LANDMARK EXTRACTION
    # ================================================================

    def detect_posture_state(
        self,
        landmark_points,
        image_width=None,
        image_height=None,
    ):
        """
        Extract the six required MediaPipe landmarks and
        calculate head pose.

        image_width / image_height are the real dimensions of the
        frame the landmarks came from. If they are not given,
        1280 x 720 is used as a fallback.
        """

        default_result = {
            "pitch": 0.0,
            "roll": 0.0,
            "yaw": 0.0,
            "state": "NORMAL",
        }

        if not landmark_points:
            return default_result

        # Use the real frame size when provided
        width = int(image_width) if image_width else 1280
        height = int(image_height) if image_height else 720

        try:

            # MediaPipe Face Mesh indices
            #
            # 1   = nose
            # 152 = chin
            # 33  = left eye
            # 263 = right eye
            # 61  = left mouth
            # 291 = right mouth

            head_pose_indices = [
                1,
                152,
                33,
                263,
                61,
                291,
            ]

            head_pose_points = []

            max_x = 0.0
            max_y = 0.0

            for index in head_pose_indices:

                if index >= len(landmark_points):
                    return default_result

                point = landmark_points[index]

                x = float(point[0])
                y = float(point[1])

                head_pose_points.append(
                    (x, y)
                )

                max_x = max(max_x, abs(x))
                max_y = max(max_y, abs(y))

            # --------------------------------------------------------
            # Normalized (0..1) coordinates are scaled to pixels using
            # the real frame size. Pixel coordinates are used as-is.
            # --------------------------------------------------------

            if max_x <= 2.0 and max_y <= 2.0:

                pixel_points = [
                    (x * width, y * height)
                    for x, y in head_pose_points
                ]

            else:

                pixel_points = head_pose_points

            return self.estimate_head_pose(
                pixel_points,
                image_width=width,
                image_height=height,
            )

        except Exception as e:

            print(
                f"[HeadPose] landmark error: {e}"
            )

            return default_result
