"""
File: modules/session_service.py

Purpose:
    Provide service layer logic for driving sessions, managing session state checks,
    and verifying if sessions are active or have ended.
"""

from modules.supabase_connector import SupabaseConnector

class SessionService:
    def __init__(self, connector: SupabaseConnector):
        """
        Initialize the SessionService with a SupabaseConnector.
        """
        self.connector = connector

    def get_active_session(self) -> dict:
        """
        Retrieve the active driving session metadata from the database connector.
        Returns a dict representing the session, or None if no active session is found.
        """
        return self.connector.fetch_active_session()

    def has_session_ended(self, session_id: str) -> bool:
        """
        Check if the specified session has ended.
        """
        if not session_id:
            return True
        return self.connector.is_session_ended(session_id)

    def is_session_active(self, session_id: str) -> bool:
        """
        Check if the specified session is still active.
        """
        if not session_id:
            return False
        return not self.has_session_ended(session_id)
