"""
File: video_stream.py

Purpose:
    Handle webcam initialization, frame capture, and camera release
    with real-time stability, lower latency, and self-healing dropped frames.
"""

import cv2
import platform
import time
import sys

class VideoStream:
    def __init__(
        self,
        camera_index=0,
        frame_width=None,
        frame_height=None,
        fps=None,
        warmup_frames=10
    ):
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
        system_name = platform.system().lower()
        if "windows" in system_name:
            return cv2.CAP_DSHOW
        return None

    def start(self):
        backend = self._get_backend()

        if backend is None:
            self.cap = cv2.VideoCapture(self.camera_index)
        else:
            self.cap = cv2.VideoCapture(self.camera_index, backend)

        if not self.cap.isOpened():
            raise RuntimeError(f"Unable to open camera with index {self.camera_index}")

        try:
            self.cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:
            pass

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

        self.actual_width = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        self.actual_height = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        self.actual_fps = float(self.cap.get(cv2.CAP_PROP_FPS))

        for _ in range(self.warmup_frames):
            self.cap.read()
            time.sleep(0.01)

        return self

    def read(self):
        """
        Read the current frame from the camera with hardware auto-recovery.
        """
        if self.cap is None:
            return False, None

        success, frame = self.cap.read()

        # Self-Healing: If USB bandwidth hiccups or frame drops
        if not success or frame is None:
            print("WARNING: Camera frame dropped. Waiting 50ms...", file=sys.stderr)
            time.sleep(0.05)
            success, frame = self.cap.read()
            
            # Hard Reset: If hardware completely disconnects
            if not success or frame is None:
                print("CRITICAL: Camera connection lost. Attempting hardware reset...", file=sys.stderr)
                self.cap.release()
                time.sleep(0.5)
                self.start()  # Re-initialize the feed and apply configurations
                success, frame = self.cap.read()

        return success, frame

    def get_capture_info(self):
        return {
            "camera_index": self.camera_index,
            "width": self.actual_width,
            "height": self.actual_height,
            "fps": self.actual_fps
        }

    def stop(self):
        if self.cap is not None:
            self.cap.release()
            self.cap = None