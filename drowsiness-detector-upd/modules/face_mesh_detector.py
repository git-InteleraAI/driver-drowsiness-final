"""
File: face_mesh_detector.py

Purpose:
    Detect facial landmarks using MediaPipe Face Mesh.
"""

import cv2
import mediapipe as mp
from pathlib import Path
from types import SimpleNamespace
from urllib.request import urlretrieve


FACE_LANDMARKER_URL = (
    "https://storage.googleapis.com/mediapipe-models/face_landmarker/"
    "face_landmarker/float16/1/face_landmarker.task"
)


class FaceMeshDetector:
    def __init__(
        self,
        max_num_faces=1,
        refine_landmarks=True,
        min_detection_confidence=0.60,
        min_tracking_confidence=0.60
    ):
        """
        Purpose:
            Initialize MediaPipe Face Mesh for real-time detection.
        """
        model_path = Path(__file__).resolve().parent.parent / "models" / "face_landmarker.task"
        model_path.parent.mkdir(parents=True, exist_ok=True)
        if not model_path.exists():
            print("Downloading MediaPipe face landmarker model...")
            urlretrieve(FACE_LANDMARKER_URL, model_path)

        self.face_landmarker = mp.tasks.vision.FaceLandmarker.create_from_options(
            mp.tasks.vision.FaceLandmarkerOptions(
                base_options=mp.tasks.BaseOptions(model_asset_path=str(model_path)),
                running_mode=mp.tasks.vision.RunningMode.VIDEO,
                num_faces=max_num_faces,
                min_face_detection_confidence=min_detection_confidence,
                min_tracking_confidence=min_tracking_confidence,
                output_face_blendshapes=False,
                output_facial_transformation_matrixes=False
            )
        )
        self._timestamp_ms = 0

    def process(self, frame):
        """
        Purpose:
            Convert BGR frame to RGB and run face mesh detection.
        """
        if frame is None:
            return None

        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        rgb_frame.flags.writeable = False
        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb_frame)
        results = self.face_landmarker.detect_for_video(image, self._timestamp_ms)
        self._timestamp_ms += 1
        rgb_frame.flags.writeable = True
        return SimpleNamespace(
            multi_face_landmarks=[
                SimpleNamespace(landmark=face_landmarks)
                for face_landmarks in results.face_landmarks
            ]
        )

    def draw_landmarks(self, frame, results):
        """
        Purpose:
            Draw full face mesh and contours.
        """
        if frame is None or results is None or not results.multi_face_landmarks:
            return frame

        frame_height, frame_width = frame.shape[:2]
        for face_landmarks in results.multi_face_landmarks:
            for landmark in face_landmarks.landmark:
                point = (int(landmark.x * frame_width), int(landmark.y * frame_height))
                cv2.circle(frame, point, 1, (70, 170, 70), -1)

        return frame

    def close(self):
        """
        Purpose:
            Release MediaPipe resources.
        """
        if self.face_landmarker is not None:
            self.face_landmarker.close()