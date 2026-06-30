"""
File: face_mesh_detector.py

Purpose:
    Detect facial landmarks using MediaPipe Face Mesh.
"""

import cv2
import mediapipe as mp


class FaceMeshDetector:
    def __init__(
        self,
        max_num_faces=1,
        refine_landmarks=True,
        min_detection_confidence=0.35,
        min_tracking_confidence=0.45
    ):
        """
        Purpose:
            Initialize MediaPipe Face Mesh for real-time detection.
        """
        self.mp_face_mesh = mp.solutions.face_mesh
        self.mp_drawing = mp.solutions.drawing_utils

        self.mesh_spec = self.mp_drawing.DrawingSpec(
            color=(70, 170, 70),
            thickness=1,
            circle_radius=1
        )

        self.contour_spec = self.mp_drawing.DrawingSpec(
            color=(30, 120, 30),
            thickness=1,
            circle_radius=1
        )

        self.face_mesh = self.mp_face_mesh.FaceMesh(
            static_image_mode=False,
            max_num_faces=max_num_faces,
            refine_landmarks=refine_landmarks,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence
        )

    def process(self, frame):
        """
        Purpose:
            Convert BGR frame to RGB and run face mesh detection.
        """
        if frame is None:
            return None

        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        rgb_frame.flags.writeable = False
        results = self.face_mesh.process(rgb_frame)
        rgb_frame.flags.writeable = True
        return results

    def draw_landmarks(self, frame, results):
        """
        Purpose:
            Draw full face mesh and contours.
        """
        if frame is None or results is None or not results.multi_face_landmarks:
            return frame

        for face_landmarks in results.multi_face_landmarks:
            self.mp_drawing.draw_landmarks(
                image=frame,
                landmark_list=face_landmarks,
                connections=self.mp_face_mesh.FACEMESH_TESSELATION,
                landmark_drawing_spec=None,
                connection_drawing_spec=self.mesh_spec
            )

            self.mp_drawing.draw_landmarks(
                image=frame,
                landmark_list=face_landmarks,
                connections=self.mp_face_mesh.FACEMESH_CONTOURS,
                landmark_drawing_spec=None,
                connection_drawing_spec=self.contour_spec
            )

        return frame

    def close(self):
        """
        Purpose:
            Release MediaPipe resources.
        """
        if self.face_mesh is not None:
            self.face_mesh.close()