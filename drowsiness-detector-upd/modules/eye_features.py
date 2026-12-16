"""
eye_features.py

Purpose:
    Compute eye-related features such as Eye Aspect Ratio (EAR).
"""

from utils.geometry import euclidean_distance


class EyeFeatureExtractor:

    def __init__(self):
        pass

    def compute_ear(self, eye_points):
        """
        Purpose:
            Compute Eye Aspect Ratio (EAR) from 6 eye landmarks.

        Input:
            eye_points: list of 6 points in this order
                        [p1, p2, p3, p4, p5, p6]

        Returns:
            ear_value: floating-point EAR
        """
        if len(eye_points) != 6:
            return 0.0

        p1, p2, p3, p4, p5, p6 = eye_points

        vertical_distance_1 = euclidean_distance(p2, p6)
        vertical_distance_2 = euclidean_distance(p3, p5)
        horizontal_distance = euclidean_distance(p1, p4)

        if horizontal_distance == 0:
            return 0.0

        ear_value = (vertical_distance_1 + vertical_distance_2) / (2.0 * horizontal_distance)

        return ear_value