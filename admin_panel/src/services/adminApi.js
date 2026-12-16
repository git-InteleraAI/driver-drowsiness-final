import { config } from '../lib/config';

/**
 * adminApi.js
 * Clean REST API client that interacts strictly with the FastAPI Backend server.
 * Uses cache-busting to ensure real-time telemetry polling bypasses browser caching.
 */

const API_URL = config.API_BASE_URL;

export const adminApi = {
  fetchOverviewStats: async () => {
    try {
      const res = await fetch(`${API_URL}/overview?_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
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
      console.error('API Error [/overview]:', err.message);
      return { totalTrips: 0, activeTrips: 0, completedTrips: 0, cancelledTrips: 0, pendingTrips: 0, totalTelemetry: 0, totalWarnings: 0, totalHighRisks: 0 };
    }
  },

  fetchTrips: async (statusFilter = 'ALL', searchQuery = '') => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.append('status_filter', statusFilter);
      if (searchQuery) params.append('search', searchQuery);
      params.append('_t', Date.now()); // Cache buster

      const res = await fetch(`${API_URL}/trips?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error('API Error [/trips]:', err.message);
      return [];
    }
  },

  createTrip: async (tripData) => {
    try {
      const res = await fetch(`${API_URL}/trips`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tripData)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error('API Error [POST /trips]:', err.message);
      return null;
    }
  },

  fetchTripDetails: async (tripId) => {
    try {
      const res = await fetch(`${API_URL}/trips/${tripId}?_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error(`API Error [/trips/${tripId}]:`, err.message);
      return null;
    }
  },

  updateTripStatus: async (tripId, tripStatus) => {
    try {
      const res = await fetch(`${API_URL}/trips/${tripId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip_status: tripStatus })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error(`API Error [PATCH /trips/${tripId}/status]:`, err.message);
      return null;
    }
  },

  fetchDrivers: async () => {
    try {
      const res = await fetch(`${API_URL}/drivers?_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error('API Error [/drivers]:', err.message);
      return null;
    }
  },

  assignDriverToTrip: async (tripId, driverId) => {
    try {
      const res = await fetch(`${API_URL}/trips/${tripId}/driver`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ driver_id: driverId })
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error(`API Error [PATCH /trips/${tripId}/driver]:`, err.message);
      return null;
    }
  },

  fetchTelemetryEvents: async (limit = 10000) => {
    try {
      const res = await fetch(`${API_URL}/telemetry?limit=${limit}&_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data = await res.json();
      return {
        totalCount: data.total_count || 0,
        highRiskCount: data.high_risk_count || 0,
        warningCount: data.warning_count || 0,
        events: data.events || []
      };
    } catch (err) {
      console.error('API Error [/telemetry]:', err.message);
      return { totalCount: 0, highRiskCount: 0, warningCount: 0, events: [] };
    }
  },

  fetchAlerts: async (severityFilter = 'ALL', searchQuery = '', limit = 10000) => {
    try {
      const params = new URLSearchParams();
      if (severityFilter) params.append('severity_filter', severityFilter);
      if (searchQuery) params.append('search', searchQuery);
      params.append('limit', limit);
      params.append('_t', Date.now()); // Cache buster

      const res = await fetch(`${API_URL}/alerts?${params.toString()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data = await res.json();
      return {
        totalCount: data.total_count || 0,
        highRiskCount: data.high_risk_count || 0,
        warningCount: data.warning_count || 0,
        alerts: data.alerts || []
      };
    } catch (err) {
      console.error('API Error [/alerts]:', err.message);
      return { totalCount: 0, highRiskCount: 0, warningCount: 0, alerts: [] };
    }
  },

  fetchManifestAndAuditLogs: async () => {
    try {
      const res = await fetch(`${API_URL}/manifest?_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error('API Error [/manifest]:', err.message);
      return { manifests: [], auditSessions: [] };
    }
  },

  createPassengerTicket: async (ticketData) => {
    try {
      const res = await fetch(`${API_URL}/manifest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ticketData)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      console.error('API Error [POST /manifest]:', err.message);
      return null;
    }
  }
};