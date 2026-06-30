"""
File: test_services.py

Purpose:
    Unit test script to verify SessionService and TelemetryService logic.
    Mocks SupabaseConnector to isolate service testing from database connection.
"""

import unittest
from unittest.mock import MagicMock

from modules.session_service import SessionService
from modules.telemetry_service import TelemetryService
from modules.supabase_connector import SupabaseConnector
from modules.safety_score_service import SafetyScoreService

class TestSessionService(unittest.TestCase):
    def setUp(self):
        self.mock_connector = MagicMock(spec=SupabaseConnector)
        self.session_service = SessionService(self.mock_connector)

    def test_get_active_session(self):
        expected_session = {"id": "session_123", "vehicle_id": "car_abc"}
        self.mock_connector.fetch_active_session.return_value = expected_session
        
        session = self.session_service.get_active_session()
        self.assertEqual(session, expected_session)
        self.mock_connector.fetch_active_session.assert_called_once()

    def test_has_session_ended_true(self):
        self.mock_connector.is_session_ended.return_value = True
        
        ended = self.session_service.has_session_ended("session_123")
        self.assertTrue(ended)
        self.mock_connector.is_session_ended.assert_called_once_with("session_123")

    def test_has_session_ended_false(self):
        self.mock_connector.is_session_ended.return_value = False
        
        ended = self.session_service.has_session_ended("session_123")
        self.assertFalse(ended)

    def test_is_session_active(self):
        self.mock_connector.is_session_ended.return_value = False
        self.assertTrue(self.session_service.is_session_active("session_123"))

        self.mock_connector.is_session_ended.return_value = True
        self.assertFalse(self.session_service.is_session_active("session_123"))

class TestTelemetryService(unittest.TestCase):
    def setUp(self):
        self.mock_connector = MagicMock(spec=SupabaseConnector)
        self.telemetry_service = TelemetryService(self.mock_connector)

    def test_calculate_risk_score(self):
        # High Risk
        score = self.telemetry_service.calculate_risk_score("HIGH RISK", 10.0)
        self.assertEqual(score, 100.0)

        # Warning
        score = self.telemetry_service.calculate_risk_score("WARNING", 5.0)
        self.assertEqual(score, 50.0)

        # Normal states with PERCLOS below threshold
        score = self.telemetry_service.calculate_risk_score("NORMAL", 10.0)
        self.assertEqual(score, 30.0) # 10.0 * 3.0

        # Normal states with high PERCLOS capped at 49.0
        score = self.telemetry_service.calculate_risk_score("NORMAL", 20.0)
        self.assertEqual(score, 49.0) # min(49.0, 20.0 * 3.0)

        # Invalid state
        score = self.telemetry_service.calculate_risk_score("UNKNOWN_STATE", 0.0)
        self.assertEqual(score, 0.0)

    def test_should_log_status_change(self):
        # Initial status is NORMAL. Change to WARNING should log immediately.
        self.assertTrue(self.telemetry_service.should_log("WARNING", "Driver closed eyes"))

    def test_should_log_throttling(self):
        import time
        # Log once
        self.telemetry_service.last_status = "NORMAL"
        self.telemetry_service.last_reason = "Driver appears normal"
        self.telemetry_service.last_log_time = time.time()

        # Try to log normal status again immediately (should be throttled)
        self.assertFalse(self.telemetry_service.should_log("NORMAL", "Driver appears normal"))

        # Advance time mock past 1.5 seconds normal interval
        self.telemetry_service.last_log_time = time.time() - 2.0
        self.assertTrue(self.telemetry_service.should_log("NORMAL", "Driver appears normal"))

    def test_log_event_normal(self):
        session_id = "session_123"
        self.telemetry_service.log_event(
            session_id=session_id,
            status="NORMAL",
            reason="Driver normal",
            ear=0.25,
            mar=0.15,
            perclos=5.0,
            posture_state="NORMAL",
            safety_score=95
        )
        
        # Verify it updates session (latest_telemetry)
        self.mock_connector.update_session.assert_called_once()
        args, kwargs = self.mock_connector.update_session.call_args
        self.assertEqual(args[0], session_id)
        self.assertEqual(args[1]["latest_telemetry"]["status"], "NORMAL")
        self.assertEqual(args[1]["latest_telemetry"]["risk_score"], 15.0) # 5.0 * 3.0
        self.assertEqual(args[1]["latest_telemetry"]["safety_score"], 95)
        
        # Verify it does NOT insert telemetry event row for NORMAL status
        self.mock_connector.insert_telemetry_event.assert_not_called()
        self.mock_connector.increment_alert_count.assert_not_called()

    def test_log_event_warning(self):
        session_id = "session_123"
        self.mock_connector.insert_telemetry_event.return_value = True
        
        self.telemetry_service.log_event(
            session_id=session_id,
            status="WARNING",
            reason="Driver eyes closed",
            ear=0.15,
            mar=0.15,
            perclos=12.0,
            posture_state="NORMAL",
            safety_score=88
        )
        
        # Verify session is updated
        self.mock_connector.update_session.assert_called_once()
        args, kwargs = self.mock_connector.update_session.call_args
        self.assertEqual(args[1]["latest_telemetry"]["safety_score"], 88)
        
        # Verify telemetry event row is inserted
        self.mock_connector.insert_telemetry_event.assert_called_once()
        insert_args = self.mock_connector.insert_telemetry_event.call_args[0][0]
        self.assertEqual(insert_args["status"], "WARNING")
        self.assertEqual(insert_args["risk_score"], 50.0)
        
        # Verify alert count incremented
        self.mock_connector.increment_alert_count.assert_called_once_with(session_id)

class TestSafetyScoreService(unittest.TestCase):
    def setUp(self):
        self.mock_connector = MagicMock(spec=SupabaseConnector)
        self.score_service = SafetyScoreService(self.mock_connector)

    def test_get_grade(self):
        self.assertEqual(self.score_service.get_grade(95), "Excellent")
        self.assertEqual(self.score_service.get_grade(90), "Excellent")
        self.assertEqual(self.score_service.get_grade(85), "Good")
        self.assertEqual(self.score_service.get_grade(75), "Good")
        self.assertEqual(self.score_service.get_grade(70), "Needs Attention")
        self.assertEqual(self.score_service.get_grade(60), "Needs Attention")
        self.assertEqual(self.score_service.get_grade(50), "High Risk")

    def test_calculate_score(self):
        # 4 warnings and 1 high risk:
        # Deduction = (4 * 2) + (1 * 10) = 18 points.
        # Score = 100 - 18 = 82.
        score = self.score_service.calculate_score(warning_count=4, high_risk_count=1)
        self.assertEqual(score, 82)

        # Capped at 0:
        # 10 warnings and 10 high risks = 120 points deduction.
        # Score should be 0.
        score = self.score_service.calculate_score(warning_count=10, high_risk_count=10)
        self.assertEqual(score, 0)

    def test_calculate_alert_rate(self):
        # 4 alerts in 1 hour = 4.0 alerts/hour
        rate = self.score_service.calculate_alert_rate(total_alerts=4, duration_hours=1.0)
        self.assertEqual(rate, 4.0)

        # 4 alerts in 4 hours = 1.0 alerts/hour
        rate = self.score_service.calculate_alert_rate(total_alerts=4, duration_hours=4.0)
        self.assertEqual(rate, 1.0)

        # Very short duration (clamped to 0.0)
        rate = self.score_service.calculate_alert_rate(total_alerts=4, duration_hours=0.04)
        self.assertEqual(rate, 0.0)

    def test_update_live_score_transition_and_fetch(self):
        # Mock database fetch response for alert counts
        self.mock_connector.fetch_session_alert_counts.return_value = {"warning": 3, "high_risk": 1}
        
        # Test transition: new session_id triggers DB load
        started_at = "2026-06-16T12:00:00Z"
        
        # Calling update_live_score should count the current event and compute
        # Total warnings = 3 + 1 = 4. Total High Risk = 1.
        # Deductions = (4 * 2) + (1 * 10) = 18.
        # Score = 100 - 18 = 82.
        score = self.score_service.update_live_score(
            session_id="session_xyz",
            status="WARNING",
            started_at_iso=started_at
        )
        
        # Verify db called on initialization
        self.mock_connector.fetch_session_alert_counts.assert_called_once_with("session_xyz")
        self.assertEqual(self.score_service.active_session_id, "session_xyz")
        self.assertEqual(self.score_service.warning_count, 4)
        self.assertEqual(self.score_service.high_risk_count, 1)
        self.assertEqual(score, 82)

if __name__ == "__main__":
    unittest.main()
