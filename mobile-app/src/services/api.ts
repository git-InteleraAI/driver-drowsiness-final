/**
 * api.ts
 * 
 * Client service layer for interacting with the FastAPI Backend.
 * Handles storage of Authorization JWT tokens, authentication, session
 * lifecycle events, and telemetry ingestion.
 */

import { NativeModules } from 'react-native';

// Local development fallback IP
let API_BASE_URL = "http://192.168.1.51:8000/api";

// Dynamically fetch the local IP of the machine running the Expo server
if (__DEV__ && NativeModules.SourceCode && NativeModules.SourceCode.scriptURL) {
  const scriptURL = NativeModules.SourceCode.scriptURL;
  // scriptURL looks like: "http://192.168.1.51:8081/index.bundle..."
  const match = scriptURL.match(/^https?:\/\/([^:]+)/);
  if (match && match[1]) {
    const localIp = match[1];
    API_BASE_URL = `http://${localIp}:8000/api`;
  }
}
let jwtToken: string | null = null;

export const setApiBaseUrl = (url: string) => {
  API_BASE_URL = url;
};

export const getApiBaseUrl = () => {
  return API_BASE_URL;
};

export const setAuthToken = (token: string | null) => {
  jwtToken = token;
};

export const getAuthToken = () => {
  return jwtToken;
};

// Generic request helper
async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  const headers = new Headers(options.headers || {});
  headers.set("Content-Type", "application/json");
  if (jwtToken) {
    headers.set("Authorization", `Bearer ${jwtToken}`);
  }

  const config = {
    ...options,
    headers,
  };

  try {
    const response = await fetch(url, config);

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = "Request failed";
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.detail || errorMessage;
      } catch {
        errorMessage = errorText || errorMessage;
      }
      throw new Error(errorMessage);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return (await response.json()) as T;
  } catch (error: any) {
    console.error(`API Error [${endpoint}]:`, error.message || error);
    throw error;
  }
}

// -------------------------------------------------------------
// Auth Endpoints
// -------------------------------------------------------------

export interface AuthResponse {
  access_token: string;
  token_type: string;
  passenger_id: string;
  name: string;
}

export const authApi = {
  register: async (email: string, password_hash: string, name: string) => {
    return request<any>("/auth/passenger/register", {
      method: "POST",
      body: JSON.stringify({ email, password: password_hash, name }),
    });
  },

  login: async (email: string, password_hash: string): Promise<AuthResponse> => {
    const response = await request<AuthResponse>("/auth/passenger/login", {
      method: "POST",
      body: JSON.stringify({ email, password: password_hash }),
    });
    // Set token globally
    setAuthToken(response.access_token);
    return response;
  },

  getProfile: async () => {
    return request<any>("/auth/passenger/me", {
      method: "GET",
    });
  },

  logout: () => {
    setAuthToken(null);
  }
};

// -------------------------------------------------------------
// Session Endpoints
// -------------------------------------------------------------

export interface SessionResponse {
  id: string;
  driver_id: string;
  vehicle_id: string;
  started_at: string;
  ended_at?: string;
  total_alerts: number;
  safety_score?: number;
  safety_grade?: string;
  alert_rate?: number;
}

export interface SafetyGradeDistribution {
  excellent: number;
  good: number;
  needs_attention: number;
  high_risk: number;
}

export interface DriverSummary {
  total_trips: number;
  total_driving_hours: number;
  average_safety_score: number;
  best_safety_score: number;
  worst_safety_score: number;
  average_trip_duration_minutes: number;
  average_alert_rate: number;
  total_warnings: number;
  total_high_risks: number;
  grade_distribution: SafetyGradeDistribution;
}

export interface SessionReportItem {
  id: string;
  vehicle_id: string;
  route_name?: string;
  started_at: string;
  ended_at?: string;
  duration_seconds: number;
  safety_score: number;
  safety_grade: string;
  alert_rate: number;
  warning_count: number;
  high_risk_count: number;
  total_alerts: number;
}

export interface DriverReportResponse {
  summary: DriverSummary;
  sessions: SessionReportItem[];
}

export interface TelemetryEventResponse {
  id: string;
  session_id: string;
  status: string;
  reason: string;
  ear?: number;
  mar?: number;
  perclos?: number;
  posture_state?: string;
  risk_score?: number;
  latitude?: number;
  longitude?: number;
  timestamp: string;
  safety_score?: number;
  safety_grade?: string;
  warning_count?: number;
  high_risk_count?: number;
}

export const sessionsApi = {
  start: async (vehicle_id: string): Promise<SessionResponse> => {
    return request<SessionResponse>("/sessions/start", {
      method: "POST",
      body: JSON.stringify({ vehicle_id }),
    });
  },

  end: async (session_id: string): Promise<SessionResponse> => {
    return request<SessionResponse>("/sessions/end", {
      method: "POST",
      body: JSON.stringify({ session_id }),
    });
  },

  logEvent: async (params: {
    session_id: string;
    status: string;
    reason: string;
    ear?: number;
    mar?: number;
    perclos?: number;
    posture_state?: string;
    risk_score?: number;
    latitude?: number;
    longitude?: number;
  }): Promise<TelemetryEventResponse> => {
    return request<TelemetryEventResponse>("/sessions/event", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },

  getHistory: async (): Promise<SessionResponse[]> => {
    return request<SessionResponse[]>("/trips/history", {
      method: "GET",
    });
  },

  getSessionEvents: async (session_id: string): Promise<TelemetryEventResponse[]> => {
    return request<TelemetryEventResponse[]>(`/trips/session/${session_id}/events`, {
      method: "GET",
    });
  },

  getLatestEvent: async (session_id: string): Promise<TelemetryEventResponse | null> => {
    return request<TelemetryEventResponse | null>(`/sessions/${session_id}/latest-event`, {
      method: "GET",
    });
  },

  updateSessionLocation: async (session_id: string, latitude: number, longitude: number): Promise<any> => {
    return request<any>(`/sessions/${session_id}/location`, {
      method: "POST",
      body: JSON.stringify({ latitude, longitude }),
    });
  },

  getReports: async (days?: number): Promise<DriverReportResponse> => {
    const queryParam = days !== undefined ? `?days=${days}` : "";
    return request<DriverReportResponse>(`/trips/reports${queryParam}`, {
      method: "GET",
    });
  }
};

// -------------------------------------------------------------
// Trips & Verification Endpoints
// -------------------------------------------------------------

export interface VerifiedTripResponse {
  trip_id: string;
  vehicle_id: string;
  route_name: string;
  trip_status: string;
}

export interface PassengerDashboardResponse {
  vehicle_id: string;
  route_name: string;
  trip_status: string;
  driver_safety_status: string;
  latest_alert: string;
  current_speed: number;
  location_name?: string;
  map_supported: boolean;
  last_updated: string;
  passenger_name?: string;
}

export const tripsApi = {
  verify: async (reference_number: string): Promise<VerifiedTripResponse> => {
    return request<VerifiedTripResponse>("/trips/verify", {
      method: "POST",
      body: JSON.stringify({ reference_number }),
    });
  },

  getDashboard: async (trip_id: string): Promise<PassengerDashboardResponse> => {
    return request<PassengerDashboardResponse>(`/trips/${trip_id}/passenger-dashboard`, {
      method: "GET",
    });
  }
};
