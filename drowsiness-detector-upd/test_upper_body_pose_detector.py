import math
import unittest

from modules.upper_body_pose_detector import UpperBodyPoseDetector


class TestHeadYaw(unittest.TestCase):
    def test_yaw_is_reported_in_degrees(self):
        detector = UpperBodyPoseDetector()
        points = [
            (1.0, 0.0),
            (0.0, 2.0),
            (-1.0, -1.0),
            (1.0, -1.0),
            (-0.5, 1.0),
            (0.5, 1.0),
        ]
        expected = math.degrees(math.atan2(1.0, 2.0))
        self.assertAlmostEqual(detector.estimate_head_pose(points)["yaw"], expected)


if __name__ == "__main__":
    unittest.main()