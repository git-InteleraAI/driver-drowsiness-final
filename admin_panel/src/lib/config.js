/**
 * config.js
 * 
 * Central API configuration endpoint for the Admin Panel.
 * All database operations are securely handled server-side by the FastAPI backend.
 */

export const config = {
  API_BASE_URL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/admin',
};
