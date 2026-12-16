import unittest

from modules.stable_fatigue_monitor import StableFatigueMonitor


class TestHeadAngleCondition(unittest.TestCase):
    def setUp(self):
        self.monitor = StableFatigueMonitor(
            fps=10,
            alert_hold_seconds=0.0,
            normal_recovery_seconds=0.0,
        )

    def evaluate_with_angle(self, seconds, angle=30.0):
        for _ in range(int(seconds * self.monitor.fps)):
            self.monitor.update_posture_trajectory(pitch=0.0, roll=0.0, head_angle=angle)
        return self.monitor.evaluate(perclos=0.0, speed=0)

    def test_head_angle_under_three_seconds_is_normal(self):
        status, _ = self.evaluate_with_angle(2.9)
        self.assertEqual(status, "NORMAL")

    def test_head_angle_at_three_seconds_is_warning(self):
        status, reason = self.evaluate_with_angle(3.0)
        self.assertEqual(status, "WARNING")
        self.assertIn("Head angle", reason)

    def test_head_angle_at_five_seconds_is_warning(self):
        status, _ = self.evaluate_with_angle(5.0)
        self.assertEqual(status, "WARNING")

    def test_head_angle_over_five_seconds_is_high_risk(self):
        status, _ = self.evaluate_with_angle(5.1)
        self.assertEqual(status, "HIGH RISK")

    def test_head_angle_resets_when_angle_returns_below_threshold(self):
        self.evaluate_with_angle(3.0)
        self.monitor.update_posture_trajectory(pitch=0.0, roll=0.0, head_angle=29.9)
        status, _ = self.monitor.evaluate(perclos=0.0, speed=0)
        self.assertEqual(status, "NORMAL")


if __name__ == "__main__":
    unittest.main()