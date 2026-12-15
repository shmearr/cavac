import type { GeoPoint } from '@/lib/savac/types';

export interface CitymapperTiming {
  type: 'depart' | 'arrive';
  timeIso: string;
}

/**
 * Build a universal Citymapper directions deep link.
 * Automatically opens the native Citymapper app on iOS/Android if installed,
 * and falls back cleanly to Citymapper Web on desktop.
 * Passes `departure_time` or `arrival_time` (UTC ISO-8601) when timing is provided.
 */
export function buildCitymapperDirectionsUrl(
  start: GeoPoint,
  end: GeoPoint,
  timing?: CitymapperTiming
): string {
  const params = new URLSearchParams();
  params.set('startcoord', `${start.lat.toFixed(6)},${start.lon.toFixed(6)}`);
  if (start.name) params.set('startname', start.name);
  if (start.address) params.set('startaddress', start.address);

  params.set('endcoord', `${end.lat.toFixed(6)},${end.lon.toFixed(6)}`);
  if (end.name) params.set('endname', end.name);
  if (end.address) params.set('endaddress', end.address);

  if (timing?.timeIso) {
    const ms = Date.parse(timing.timeIso);
    if (!Number.isNaN(ms)) {
      const paramName = timing.type === 'arrive' ? 'arrival_time' : 'departure_time';
      params.set(paramName, new Date(ms).toISOString());
    }
  }

  return `https://citymapper.com/directions?${params.toString()}`;
}

/**
 * Build a Google Maps live car driving directions link for a SAVAC shuttle leg.
 */
export function buildGoogleMapsDrivingUrl(start: GeoPoint, end: GeoPoint): string {
  const params = new URLSearchParams();
  params.set('api', '1');
  params.set('origin', `${start.lat.toFixed(6)},${start.lon.toFixed(6)}`);
  params.set('destination', `${end.lat.toFixed(6)},${end.lon.toFixed(6)}`);
  params.set('travelmode', 'driving');
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
