export class LocationError extends Error {
  constructor(message: string, readonly code?: number) { super(message); }
}

export async function readLocation() {
  if (!navigator.geolocation) throw new LocationError("Open DBARS over HTTPS on a device with location enabled.");
  const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, error => reject(new LocationError(
      error.code === 1 ? "Location access denied. Allow location for DBARS in your browser’s site settings, then try again."
        : error.code === 3 ? "Location check timed out. Move into an open area and try again."
        : "Could not get a precise location. Move near the boarding stop and retry.",
      error.code)), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
  );
  return { latitude: fix.coords.latitude, longitude: fix.coords.longitude,
    accuracy: fix.coords.accuracy, timestamp: fix.timestamp };
}
