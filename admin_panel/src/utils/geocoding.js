/**
 * geocoding.js
 * On-demand reverse geocoding utility using OpenStreetMap Nominatim API with caching.
 */

const geoCache = new Map();

export async function getLocationName(lat, lon) {
  if (lat == null || lon == null || isNaN(lat) || isNaN(lon)) {
    return null;
  }

  const key = `${Number(lat).toFixed(3)},${Number(lon).toFixed(3)}`;
  if (geoCache.has(key)) {
    return geoCache.get(key);
  }

  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18`,
      {
        headers: {
          'Accept-Language': 'en',
          'User-Agent': 'DrivkoAdminPortalApp/2.0'
        }
      }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const full = data.display_name || `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}`;
    geoCache.set(key, full);
    return full;
  } catch (err) {
    const fallback = `${Number(lat).toFixed(4)}, ${Number(lon).toFixed(4)}`;
    geoCache.set(key, fallback);
    return fallback;
  }
}
