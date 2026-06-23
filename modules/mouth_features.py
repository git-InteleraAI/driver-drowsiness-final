"""
mouth_features.py

Purpose:
    Compute mouth-related features such as Mouth Aspect Ratio (MAR)
"""

from utils.geometry import euclidean_distance


class MouthFeatureExtractor:
    def __init__(self):
        pass

    def compute_mar(self, mouth_points):
        """
        Expected order:
        [left_corner, upper_outer, upper_inner, right_corner,
         lower_inner, lower_outer]

        Returns:
            mar_value
        """
        if not mouth_points or len(mouth_points) != 6:
            return 0.0

        left_corner, upper_outer, upper_inner, right_corner, lower_inner, lower_outer = mouth_points

        horizontal_distance = euclidean_distance(left_corner, right_corner)
        if horizontal_distance == 0:
            return 0.0

        vertical_1 = euclidean_distance(upper_outer, lower_outer)
        vertical_2 = euclidean_distance(upper_inner, lower_inner)

        mar_value = (vertical_1 + vertical_2) / (2.0 * horizontal_distance)
        return mar_value

    def classify_mouth_state(self, mar_value):
        if mar_value <= 0:
            return "UNKNOWN"
        elif mar_value < 0.20:
            return "CLOSED"
        elif mar_value < 0.35:
            return "OPEN"
        else:
            return "WIDE OPEN"