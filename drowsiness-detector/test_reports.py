"""
File: test_reports.py

Purpose:
    Unit test script to verify ReportService analytics calculations.
    Mocks Supabase client queries to isolate calculations testing.
"""

import unittest
from unittest.mock import MagicMock
from datetime import datetime, timezone, timedelta
from modules.report_service import ReportService

class TestReportService(unittest.TestCase):
    def test_generate_driver_report(self):
        # Create a mock database client
        mock_db = MagicMock()
        mock_table = MagicMock()
        mock_select = MagicMock()
        mock_eq = MagicMock()
        mock_gte = MagicMock()
        mock_order = MagicMock()
        mock_execute = MagicMock()

        # Wire up the mock query chain
        mock_db.table.return_value = mock_table
        mock_table.select.return_value = mock_select
        mock_select.eq.return_value = mock_eq
        mock_eq.gte.return_value = mock_gte
        mock_eq.order.return_value = mock_order
        mock_gte.order.return_value = mock_order
        mock_order.execute.return_value = mock_execute

        # Mock query response data
        # We will mock two sessions:
        # Session 1: completed, duration 1 hour, 1 warning (safety score 98)
        # Session 2: active, duration 30 minutes, 1 warning + 1 high risk (safety score 88)
        now_utc = datetime.now(timezone.utc)
        started_1 = (now_utc - timedelta(hours=2)).isoformat()
        ended_1 = (now_utc - timedelta(hours=1)).isoformat()
        started_2 = (now_utc - timedelta(minutes=30)).isoformat()

        mock_execute.data = [
            {
                "id": "session_1",
                "vehicle_id": "VEHICLE-777",
                "started_at": started_1,
                "ended_at": ended_1,
                "safety_score": 98,
                "total_alerts": 1,
                "telemetry_events": [{"status": "WARNING"}]
            },
            {
                "id": "session_2",
                "vehicle_id": "VEHICLE-777",
                "started_at": started_2,
                "ended_at": None,
                "safety_score": 88,
                "total_alerts": 2,
                "telemetry_events": [{"status": "WARNING"}, {"status": "HIGH RISK"}]
            }
        ]

        service = ReportService(mock_db)
        report = service.generate_driver_report(driver_id="driver_123", days=7)

        # Assert summary aggregations
        summary = report["summary"]
        self.assertEqual(summary["total_trips"], 2)
        # total_driving_hours = 1.0 (session 1) + 0.5 (session 2) = 1.5 hours
        self.assertAlmostEqual(summary["total_driving_hours"], 1.5, places=2)
        # average_safety_score = (98 + 88) / 2 = 93.0
        self.assertEqual(summary["average_safety_score"], 93.0)
        self.assertEqual(summary["best_safety_score"], 98)
        self.assertEqual(summary["worst_safety_score"], 88)
        # average_trip_duration_minutes = (60.0 + 30.0) / 2 = 45.0
        self.assertAlmostEqual(summary["average_trip_duration_minutes"], 45.0, places=1)
        # total_warnings = 1 (session 1) + 1 (session 2) = 2
        self.assertEqual(summary["total_warnings"], 2)
        # total_high_risks = 0 (session 1) + 1 (session 2) = 1
        self.assertEqual(summary["total_high_risks"], 1)
        
        # Check grade distribution
        self.assertEqual(summary["grade_distribution"]["excellent"], 1)  # 98
        self.assertEqual(summary["grade_distribution"]["good"], 1)       # 88

        # Check sessions list details
        sessions = report["sessions"]
        self.assertEqual(len(sessions), 2)
        self.assertEqual(sessions[0]["id"], "session_1")
        self.assertEqual(sessions[0]["warning_count"], 1)
        self.assertEqual(sessions[0]["high_risk_count"], 0)
        self.assertEqual(sessions[1]["id"], "session_2")
        self.assertEqual(sessions[1]["warning_count"], 1)
        self.assertEqual(sessions[1]["high_risk_count"], 1)

if __name__ == "__main__":
    unittest.main()
