"""
File: landmark_extractor.py

Purpose:
    Convert MediaPipe facial landmarks into pixel coordinates and
    provide helper methods to extract only the required landmark groups
    such as eyes, mouth, and head-pose points.
"""


class LandmarkExtractor:
    def __init__(self):
        """
        Purpose:
            Store landmark indices for important facial regions.
        """
        self.left_eye_indices = [33, 160, 158, 133, 153, 144]
        self.right_eye_indices = [362, 385, 387, 263, 373, 380]

    def get_all_landmarks(self, results, frame_shape):
        """
        Purpose:
            Convert normalized MediaPipe landmarks into pixel coordinates.

        Inputs:
            results: MediaPipe face mesh result object
            frame_shape: shape of the frame as (height, width, channels)

        Returns:
            list: all facial landmark points as [(x1, y1), (x2, y2), ...]
        """
        if not results.multi_face_landmarks:
            return []

        frame_height, frame_width, _ = frame_shape
        face_landmarks = results.multi_face_landmarks[0]

        landmark_points = []

        for landmark in face_landmarks.landmark:
            x = int(landmark.x * frame_width)
            y = int(landmark.y * frame_height)
            landmark_points.append((x, y))

        return landmark_points

    def get_left_eye_landmarks(self, landmark_points):
        """
        Purpose:
            Extract left eye landmark points in the correct order
            required for EAR calculation.

        Inputs:
            landmark_points: full list of facial landmark points

        Returns:
            list: 6 left-eye landmark points
        """
        if not landmark_points:
            return []

        left_eye_points = []
        for index in self.left_eye_indices:
            left_eye_points.append(landmark_points[index])

        return left_eye_points

    def get_right_eye_landmarks(self, landmark_points):
        """
        Purpose:
            Extract right eye landmark points in the correct order
            required for EAR calculation.

        Inputs:
            landmark_points: full list of facial landmark points

        Returns:
            list: 6 right-eye landmark points
        """
        if not landmark_points:
            return []

        right_eye_points = []
        for index in self.right_eye_indices:
            right_eye_points.append(landmark_points[index])

        return right_eye_points

    def get_mouth_landmarks(self, landmark_points):
        """
        Purpose:
            Return mouth points in this exact order for MAR calculation:

            [left_corner, upper_outer, upper_inner,
             right_corner, lower_inner, lower_outer]

        MediaPipe FaceMesh indices used:
            left_corner  = 61
            upper_outer  = 13
            upper_inner  = 81
            right_corner = 291
            lower_inner  = 178
            lower_outer  = 14

        Inputs:
            landmark_points: full list of facial landmark points

        Returns:
            list: 6 mouth landmark points
        """
        required_indices = [61, 13, 81, 291, 178, 14]

        if not landmark_points:
            return []

        if max(required_indices) >= len(landmark_points):
            return []

        mouth_points = [landmark_points[i] for i in required_indices]
        return mouth_points

    def get_head_pose_landmarks(self, landmark_points):
        """
        Purpose:
            Return image points in this exact order for head pose estimation:

            [nose_tip, chin, left_eye_outer, right_eye_outer, mouth_left, mouth_right]

        MediaPipe FaceMesh indices used:
            nose_tip        = 1
            chin            = 152
            left_eye_outer  = 33
            right_eye_outer = 263
            mouth_left      = 61
            mouth_right     = 291

        Inputs:
            landmark_points: full list of facial landmark points

        Returns:
            list: 6 landmark points for head pose estimation
        """
        required_indices = [1, 152, 33, 263, 61, 291]

        if not landmark_points:
            return []

        if max(required_indices) >= len(landmark_points):
            return []

        head_pose_points = [landmark_points[i] for i in required_indices]
        return head_pose_points