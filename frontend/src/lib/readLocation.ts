export async function readLocation() {
  if (!navigator.geolocation) throw new Error("Open DBARS over HTTPS on a device with location enabled.");
  const fix = await new Promise<GeolocationPosition>((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, error => reject(new Error(
      error.code === 1 ? "Allow location access in your browser to verify your boarding stop."
        : "Could not get a precise location. Move near the boarding stop and retry."
    )), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
  );
  return { latitude: fix.coords.latitude, longitude: fix.coords.longitude,
    accuracy: fix.coords.accuracy, timestamp: fix.timestamp };
}
