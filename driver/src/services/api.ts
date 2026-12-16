/**
 * api.ts - Driver Service Layer
 */

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';

const getDynamicBaseUrl = () => {
  if (__DEV__) {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      return `http://${hostUri.split(':')[0]}:8000/api`;
    }
    if (Platform.OS === 'android') {
      return 'http://10.0.2.2:8000/api';
    }
    return 'http://localhost:8000/api';
  }
  return 'https://api.drivko-production.com/api';
};

let API_BASE_URL = getDynamicBaseUrl();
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

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;

  // Automatically restore token from AsyncStorage if memory reset
  if (!jwtToken) {
    try {
      jwtToken = await AsyncStorage.getItem('jwt_token');
    } catch (e) {
      console.warn('Could not read jwt_token from storage', e);
    }
  }

  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');
  if (jwtToken) {
    headers.set('Authorization', `Bearer ${jwtToken}`);
  }

  const config = {
    ...options,
    headers,
  };

  try {
    const response = await fetch(url, config);

    if (!response.ok) {
      const errorText = await response.text();
      let errorMessage = 'Request failed';
      try {
        const errorJson = JSON.parse(errorText);
        errorMessage = errorJson.detail || errorMessage;
      } catch {
        errorMessage = errorText || errorMessage;
      }

      if (response.status === 401) {
        jwtToken = null;
        await AsyncStorage.removeItem('jwt_token');
      }

      throw new Error(errorMessage);
    }

    if (response.status === 204) {
      return {} as T;
    }

    return (await response.json()) as T;
  } catch (error: any) {
    console.log(`API Error [${endpoint}]:`, error.message || error);
    throw error;
  }
}

// --- Auth Endpoints ---

export interface AuthResponse {
  access_token: string;
  token_type: string;
  driver_id: string;
  full_name: string;
}

export const authApi = {
  register: async (email: string, password_hash: string, name: string) => {
    return request<any>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password: password_hash, full_name: name }),
    });
  },

  login: async (email: string, password_hash: string): Promise<AuthResponse> => {
    const response = await request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: password_hash }),
    });
    setAuthToken(response.access_token);
    return response;
  },

  getProfile: async () => {
    return request<any>('/auth/me', {
      method: 'GET',
    });
  },

  logout: () => {
    setAuthToken(null);
  },
};

// --- Session Endpoints ---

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

export interface DriverReportResponse {
  summary: any;
  sessions: any[];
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
  speed?: number;
  timestamp: string;
  safety_score?: number;
  safety_grade?: string;
}

export const sessionsApi = {
  start: async (vehicle_id: string): Promise<SessionResponse> => {
    return request<SessionResponse>('/sessions/start', {
      method: 'POST',
      body: JSON.stringify({ vehicle_id }),
    });
  },

  end: async (session_id: string): Promise<SessionResponse> => {
    return request<SessionResponse>('/sessions/end', {
      method: 'POST',
      body: JSON.stringify({ session_id }),
    });
  },

  getHistory: async (): Promise<SessionResponse[]> => {
    return request<SessionResponse[]>('/sessions/history', {
      method: 'GET',
    });
  },

  getSessionEvents: async (session_id: string): Promise<TelemetryEventResponse[]> => {
    return request<TelemetryEventResponse[]>(`/sessions/${session_id}/events`, {
      method: 'GET',
    });
  },

  getLatestEvent: async (session_id: string): Promise<TelemetryEventResponse | null> => {
    return request<TelemetryEventResponse | null>(`/sessions/${session_id}/latest-event`, {
      method: 'GET',
    });
  },

  getReports: async (days?: number): Promise<DriverReportResponse> => {
    const queryParam = days !== undefined ? `?days=${days}` : '';
    return request<DriverReportResponse>(`/sessions/reports${queryParam}`, {
      method: 'GET',
    });
  },

  getPassengers: async (session_id: string): Promise<any[]> => {
    return request<any[]>(`/sessions/${session_id}/passengers`, {
      method: 'GET',
    });
  },
};

// --- Trips & Assignment Endpoints ---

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
  getAssignedTrip: async (): Promise<any> => {
    return request<any>('/trips/assigned', {
      method: 'GET',
    });
  },

  getTripPassengers: async (trip_id: string): Promise<any[]> => {
    return request<any[]>(`/trips/${trip_id}/passengers`, {
      method: 'GET',
    });
  },

  verify: async (reference_number: string): Promise<VerifiedTripResponse> => {
    return request<VerifiedTripResponse>('/trips/verify', {
      method: 'POST',
      body: JSON.stringify({ reference_number }),
    });
  },

  getDashboard: async (trip_id: string): Promise<PassengerDashboardResponse> => {
    return request<PassengerDashboardResponse>(`/trips/${trip_id}/passenger-dashboard`, {
      method: 'GET',
    });
  },
};