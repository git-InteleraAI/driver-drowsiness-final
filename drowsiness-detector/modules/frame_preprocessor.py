"""
File: frame_preprocessor.py

Purpose:
    Improve frame visibility under low-light conditions and estimate
    scene brightness for stability decisions.
"""

import cv2
import numpy as np


def estimate_brightness(frame):
    """
    Purpose:
        Estimate average brightness of the frame.

    Inputs:
        frame: BGR image

    Returns:
        float: average grayscale brightness
    """
    if frame is None:
        return 0.0

    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    return float(np.mean(gray))


def apply_gamma(frame, gamma=1.2):
    """
    Purpose:
        Apply gamma correction to brighten a dark frame.

    Inputs:
        frame: BGR image
        gamma: gamma value

    Returns:
        BGR image
    """
    inv_gamma = 1.0 / max(gamma, 1e-6)
    table = np.array(
        [(i / 255.0) ** inv_gamma * 255 for i in range(256)],
        dtype=np.uint8
    )
    return cv2.LUT(frame, table)


def enhance_low_light(frame):
    """
    Purpose:
        Enhance dark frames using CLAHE and mild gamma correction.

    Inputs:
        frame: BGR image

    Returns:
        enhanced_frame: processed BGR image
        brightness: estimated brightness after enhancement
    """
    if frame is None:
        return frame, 0.0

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