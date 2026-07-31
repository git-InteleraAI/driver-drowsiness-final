import { config } from '../lib/config';

/**
 * adminApi.js
 * 
 * Clean REST API client that interacts strictly with the FastAPI Backend server.
 * No database credentials, keys, or direct database connections exist in the frontend.
 */

const API_URL = config.API_BASE_URL;

export const adminApi = {
  /**
   * Fetch high-level summary KPIs for Dashboard
   */
  fetchOverviewStats: async () => {
    try {
      const res = await fetch(`${API_URL}/overview`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        totalTrips: data.total_trips || 0,
        activeTrips: data.active_trips || 0,
        completedTrips: data.completed_trips || 0,
        cancelledTrips: data.cancelled_trips || 0,
        pendingTrips: data.pending_trips || 0,
        totalTelemetry: data.total_telemetry || 0,
        totalWarnings: data.total_warnings || 0,
        totalHighRisks: data.total_high_risks || 0
      };
    } catch (err) {
      console.error('Error fetching admin overview stats:', err);
      return {
        totalTrips: 0,
        activeTrips: 0,
        completedTrips: 0,
        cancelledTrips: 0,
        pendingTrips: 0,
        totalTelemetry: 0,
        totalWarnings: 0,
        totalHighRisks: 0
      };
    }
  },

  /**
   * Fetch trip records with linked driving sessions
   */
  fetchTrips: async (statusFilter = 'ALL', searchQuery = '') => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status_filter', statusFilter);
      if (searchQuery) params.append('search', searchQuery);

      const res = await fetch(`${API_URL}/trips?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error fetching admin trips:', err);
      return [];
    }
  },

  /**
   * Create a new trip record (PENDING or ACTIVE)
   */
  createTrip: async (tripData) => {
    try {
      const res = await fetch(`${API_URL}/trips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tripData)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error creating trip:', err);
      return null;
    }
  },

  /**
   * Fetch single trip details along with its session telemetry and passenger details
   */
  fetchTripDetails: async (tripId) => {
    try {
      const res = await fetch(`${API_URL}/trips/${tripId}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error fetching trip details:', err);
      return null;
    }
  },

  /**
   * Update trip status (ACTIVE, COMPLETED, PENDING, CANCELLED)
   */
  updateTripStatus: async (tripId, tripStatus) => {
    try {
      const res = await fetch(`${API_URL}/trips/${tripId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip_status: tripStatus })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error updating trip status:', err);
      return null;
    }
  },

  /**
   * Fetch raw telemetry events up to full database volume (10,000 max limit)
   */
  fetchTelemetryEvents: async (limit = 10000) => {
    try {
      const res = await fetch(`${API_URL}/telemetry?limit=${limit}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        totalCount: data.total_count || 0,
        highRiskCount: data.high_risk_count || 0,
        warningCount: data.warning_count || 0,
        events: data.events || []
      };
    } catch (err) {
      console.error('Error fetching telemetry events:', err);
      return {
        totalCount: 0,
        highRiskCount: 0,
        warningCount: 0,
        events: []
      };
    }
  },

  /**
   * Fetch Warnings & High Risk alerts with server-side exact counts up to 10,000 volume
   */
  fetchAlerts: async (severityFilter = 'ALL', searchQuery = '', limit = 10000) => {
    try {
      const params = new URLSearchParams();
      if (severityFilter) params.append('severity_filter', severityFilter);
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', limit);

      const res = await fetch(`${API_URL}/alerts?${params.toString()}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return {
        totalCount: data.total_count || 0,
        highRiskCount: data.high_risk_count || 0,
        warningCount: data.warning_count || 0,
        alerts: data.alerts || []
      };
    } catch (err) {
      console.error('Error fetching alerts:', err);
      return {
        totalCount: 0,
        highRiskCount: 0,
        warningCount: 0,
        alerts: []
      };
    }
  },

  /**
   * Fetch passenger trip manifests & audit session access logs
   */
  fetchManifestAndAuditLogs: async () => {
    try {
      const res = await fetch(`${API_URL}/manifest`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error fetching manifest logs:', err);
      return { manifests: [], auditSessions: [] };
    }
  },

  /**
   * Create a new passenger ticket record
   */
  createPassengerTicket: async (ticketData) => {
    try {
      const res = await fetch(`${API_URL}/manifest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticketData)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      console.error('Error creating passenger ticket:', err);
      return null;
    }
  }
};
