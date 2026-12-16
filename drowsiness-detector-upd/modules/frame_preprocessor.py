"""
File: frame_preprocessor.py

Purpose:
    Improve frame visibility under low-light conditions and estimate
    scene brightness for stability decisions, with strict type safety checks.
"""

import cv2
import numpy as np


def estimate_brightness(frame):
    """
    Purpose:
        Estimate average brightness of the frame.
    """
    if frame is None or not isinstance(frame, np.ndarray) or frame.size == 0:
        return 0.0

    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    return float(np.mean(gray))


def apply_gamma(frame, gamma=1.2):
    """
    Purpose:
        Apply gamma correction to brighten a dark frame.
    """
    if frame is None or not isinstance(frame, np.ndarray) or frame.size == 0:
        return frame

    inv_gamma = 1.0 / max(gamma, 1e-6)
    table = np.array(
        [(i / 255.0) ** inv_gamma * 255 for i in range(256)],
        dtype=np.uint8
    )
    return cv2.LUT(frame, table)


def enhance_low_light(frame):
    """
    Purpose:
        Enhance dark frames using CLAHE and mild gamma correction 
        with strict safety checks to prevent OpenCV Bad Argument errors.
    """
    if frame is None or not isinstance(frame, np.ndarray) or frame.size == 0:
        return frame, 0.0

    try:
        ycrcb = cv2.cvtColor(frame, cv2.COLOR_BGR2YCrCb)
        y, cr, cb = cv2.split(ycrcb)

        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        y = clahe.apply(y)

        enhanced = cv2.merge([y, cr, cb])
        enhanced = cv2.cvtColor(enhanced, cv2.COLOR_YCrCb2BGR)

        brightness = estimate_brightness(enhanced)

        if brightness < 85:
            enhanced = apply_gamma(enhanced, gamma=1.35)
            brightness = estimate_brightness(enhanced)

        return enhanced, brightness
    except Exception as e:
        print(f"WARNING: Frame preprocessing error: {e}")
        return frame, 0.0