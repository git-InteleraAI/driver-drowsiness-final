"""
File: video_stream.py

Purpose:
    Handle webcam initialization, frame capture, and camera release
    with better real-time stability and lower latency.
"""


import cv2
import platform
import time


class VideoStream:
    def __init__(
        self,
        camera_index=0,
        frame_width=None,
        frame_height=None,
        fps=None,
        warmup_frames=10
    ):
        """
        Purpose:
            Initialize video source configuration.

        Inputs:
            camera_index: webcam index
            frame_width: optional target frame width
            frame_height: optional target frame height
            fps: optional target FPS
            warmup_frames: number of startup frames to discard
        """
        self.camera_index = camera_index
        self.frame_width = frame_width
        self.frame_height = frame_height
        self.fps = fps
        self.warmup_frames = warmup_frames

        self.cap = None
        self.actual_width = None
        self.actual_height = None
        self.actual_fps = None

    def _get_backend(self):
        """
        Purpose:
            Select a stable capture backend depending on operating system.

        Returns:
            int or None: OpenCV backend flag if preferred
        """
        system_name = platform.system().lower()

        # DirectShow is often more stable on Windows webcams.
        if "windows" in system_name:
            return cv2.CAP_DSHOW

        # Use default backend on Linux/macOS.
        return None

    def start(self):
        """
        Purpose:
            Open camera, apply capture properties, and warm up the stream.

        Returns:
            self
        """
        backend = self._get_backend()

        if backend is None:
            self.cap = cv2.VideoCapture(self.camera_index)
        else:
            self.cap = cv2.VideoCapture(self.camera_index, backend)

        if not self.cap.isOpened():
            raise RuntimeError(f"Unable to open camera with index {self.camera_index}")

        # Try to reduce camera lag by limiting internal buffering.
        try:
            self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:
            pass

        # Request MJPG when possible to improve webcam throughput
        # at higher resolutions on many systems.
        try:
            self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
        except Exception:
            pass

        if self.frame_width is not None:
            self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.frame_width)

        if self.frame_height is not None:
            self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.frame_height)

        if self.fps is not None:
            self.cap.set(cv2.CAP_PROP_FPS, self.fps)

        # Read back actual negotiated capture settings.
        self.actual_width = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.actual_height = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        self.actual_fps = float(self.cap.get(cv2.CAP_PROP_FPS))

        # Warm up the camera so first frames are not dark/noisy.
        for _ in range(self.warmup_frames):
            self.cap.read()
            time.sleep(0.01)

        return self

    def read(self):
        """
        Purpose:
            Read the current frame from the camera.

        Returns:
            tuple: (success, frame)
        """
        if self.cap is None:
            return False, None

        success, frame = self.cap.read()

        # Retry once if the first read fails.
        if not success or frame is None:
            success, frame = self.cap.read()

        return success, frame

    def get_capture_info(self):
        """
        Purpose:
            Return actual capture settings negotiated by the webcam.

        Returns:
            dict: capture information
        """
        return {
            "camera_index": self.camera_index,
            "width": self.actual_width,
            "height": self.actual_height,
            "fps": self.actual_fps
        }

    def stop(self):
        """
        Purpose:
            Release the video capture object.
        """
        if self.cap is not None:
            self.cap.release()
            self.cap = None