import type { VercelRequest, VercelResponse } from '@vercel/node';

interface OsrmStep {
  distance: number;
  duration: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    instruction?: string;
    location?: [number, number]; // [lng, lat]
  };
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry: { coordinates: [number, number][] }; // [lng, lat] pairs
  legs: Array<{ steps: OsrmStep[] }>;
}

interface OsrmResponse {
  code?: string;
  routes?: OsrmRoute[];
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') return res.status(405).end();

  const { fromLat, fromLng, toLat, toLng } = req.query as Record<string, string>;
  if (!fromLat || !fromLng || !toLat || !toLng) {
    return res.status(400).json({ error: 'fromLat, fromLng, toLat, toLng required.' });
  }

  // Reject null/NaN coordinates (rider has no location yet)
  const coords = [fromLat, fromLng, toLat, toLng].map(Number);
  if (coords.some((n) => !Number.isFinite(n))) {
    return res.status(400).json({ error: 'Invalid coordinates.' });
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson&steps=true`;
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const data = (await response.json()) as OsrmResponse;

    if (data.code !== 'Ok' || !data.routes?.length) {
      return res.status(503).json({ error: 'No route found.' });
    }

    const osrmRoute = data.routes[0];

    // Transform to RouteData shape (OSRM uses [lng, lat], we use [lat, lng])
    const coordinates: [number, number][] = osrmRoute.geometry.coordinates.map(
      ([lng, lat]) => [lat, lng]
    );

    const steps = (osrmRoute.legs[0]?.steps ?? []).map((step) => ({
      instruction: step.maneuver?.instruction ?? '',
      roadName: step.name ?? '',
      distanceM: step.distance,
      durationS: step.duration,
      maneuverType: step.maneuver?.type ?? 'turn',
      maneuverModifier: step.maneuver?.modifier,
      location: {
        lat: step.maneuver?.location?.[1] ?? 0,
        lng: step.maneuver?.location?.[0] ?? 0,
      },
    }));

    return res.status(200).json({
      coordinates,
      distanceM: osrmRoute.distance,
      durationS: osrmRoute.duration,
      steps,
      source: 'osrm',
      fetchedAt: new Date().toISOString(),
    });
  } catch {
    return res.status(503).json({ error: 'Route service unavailable.' });
  }
}
