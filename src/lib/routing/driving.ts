import { DEFAULT_SAVAC_SCHEDULE, getParisDateTimeParts, getServiceDayInfo } from '@/lib/savac/schedule';
import type { GeoPoint, HubId } from '@/lib/savac/types';
import { buildGoogleMapsDrivingUrl } from './citymapper';
import type { DrivingDurationEstimate } from './types';

interface CorridorBaseline {
  hubId: HubId;
  freeFlowSeconds: number;
  distanceMeters: number;
}

/**
 * Calibrated free-flow car driving baselines between HEC Paris Campus and the 3 fixed SAVAC hubs.
 * Avoids hitting public demo routing servers (such as router.project-osrm.org) in production.
 */
const SAVAC_CORRIDOR_BASELINES: CorridorBaseline[] = [
  { hubId: 'pont-de-sevres', freeFlowSeconds: 1140, distanceMeters: 14500 }, // ~19 min free-flow via N118
  { hubId: 'massy', freeFlowSeconds: 1020, distanceMeters: 11200 }, // ~17 min free-flow via D446 / D36
  { hubId: 'denfert-rochereau', freeFlowSeconds: 1560, distanceMeters: 21500 }, // ~26 min free-flow via N118 / A86 / A6a
];

const COORD_MATCH_TOLERANCE_DEG = 0.015; // ~1.5 km

function isNearPoint(a: GeoPoint, b: { lat: number; lon: number }): boolean {
  return (
    Math.abs(a.lat - b.lat) <= COORD_MATCH_TOLERANCE_DEG &&
    Math.abs(a.lon - b.lon) <= COORD_MATCH_TOLERANCE_DEG
  );
}

function findSavacCorridorBaseline(origin: GeoPoint, destination: GeoPoint): CorridorBaseline | null {
  const campus = DEFAULT_SAVAC_SCHEDULE.campus;
  const originIsCampus = isNearPoint(origin, campus);
  const destIsCampus = isNearPoint(destination, campus);
  if (!originIsCampus && !destIsCampus) return null;

  const hubPoint = originIsCampus ? destination : origin;
  for (const baseline of SAVAC_CORRIDOR_BASELINES) {
    const hub = DEFAULT_SAVAC_SCHEDULE.hubs[baseline.hubId];
    if (hub && isNearPoint(hubPoint, hub)) {
      return baseline;
    }
  }
  return null;
}

export function isGoogleMapsLiveConfigured(): boolean {
  return Boolean(process.env.GOOGLE_MAPS_API_KEY && process.env.GOOGLE_MAPS_API_KEY.trim().length > 0);
}

/**
 * Parse Google Routes API duration string like "1842s" into seconds.
 */
export function parseGoogleDurationSeconds(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.match(/^(\d+(?:\.\d+)?)s$/);
  if (!match) return null;
  return Math.round(Number(match[1]));
}

function classifyTraffic(
  durationSeconds: number,
  staticDurationSeconds: number
): 'light' | 'moderate' | 'heavy' | 'unknown' {
  if (staticDurationSeconds <= 0) return 'unknown';
  const ratio = durationSeconds / staticDurationSeconds;
  const delayMin = (durationSeconds - staticDurationSeconds) / 60;
  if (ratio >= 1.4 || delayMin >= 10) return 'heavy';
  if (ratio >= 1.15 || delayMin >= 4) return 'moderate';
  return 'light';
}

/**
 * Calibrated Île-de-France (N118 / A86 / Porte d'Orléans) peak-hour traffic multiplier
 * used when GOOGLE_MAPS_API_KEY is absent or unreachable.
 */
export function getParisTrafficMultiplier(departureDate: Date): number {
  const paris = getParisDateTimeParts(departureDate);
  const serviceDay = getServiceDayInfo(paris.dateStr);
  const hourFloat = paris.hour + paris.minute / 60;

  // Late night (23:00–06:00): virtually free flow
  if (hourFloat >= 23 || hourFloat < 6) {
    return 1.05;
  }

  // Weekend / French public holiday: light to moderate daytime traffic
  const isWeekendOrHoliday =
    serviceDay.dayOfWeek === 0 || serviceDay.dayOfWeek === 6 || serviceDay.holidayName !== null;
  if (isWeekendOrHoliday) {
    if (hourFloat >= 11 && hourFloat <= 20) return 1.18;
    return 1.08;
  }

  // Weekday morning rush (N118 / A86 heavy 07:15–09:30)
  if (hourFloat >= 7.25 && hourFloat <= 9.5) {
    return 1.55;
  }
  // Weekday evening rush (16:45–19:45)
  if (hourFloat >= 16.75 && hourFloat <= 19.75) {
    return 1.65;
  }
  // Shoulder peak
  if ((hourFloat >= 6.5 && hourFloat < 7.25) || (hourFloat > 19.75 && hourFloat <= 21)) {
    return 1.25;
  }
  // Midday weekday
  return 1.2;
}

/**
 * Fetch live traffic-aware driving duration from Google Maps Routes API.
 * Per Google Maps Platform Terms of Service §3.2.3(a) (No Caching) and the Routes API
 * Service Specific Terms, duration and distance values from Google Routes API are NOT cached.
 */
async function fetchGoogleMapsDrivingDuration(
  origin: GeoPoint,
  destination: GeoPoint,
  departureDate: Date,
  apiKey: string,
  googleMapsDirUrl: string
): Promise<DrivingDurationEstimate | null> {
  // Google Routes API TRAFFIC_AWARE requires departureTime to be in the future.
  // If departing right now (or in the past), clamp to now + 60s to capture current live traffic.
  const minFutureMs = Date.now() + 60_000;
  const effectiveDepartureIso = new Date(Math.max(departureDate.getTime(), minFutureMs)).toISOString();

  const body = {
    origin: {
      location: {
        latLng: { latitude: origin.lat, longitude: origin.lon },
      },
    },
    destination: {
      location: {
        latLng: { latitude: destination.lat, longitude: destination.lon },
      },
    },
    travelMode: 'DRIVE',
    routingPreference: 'TRAFFIC_AWARE',
    departureTime: effectiveDepartureIso,
    computeAlternativeRoutes: false,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);

  try {
    const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      cache: 'no-store',
    });

    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as {
      routes?: Array<{
        duration?: string;
        staticDuration?: string;
        distanceMeters?: number;
      }>;
    };

    const route = data.routes?.[0];
    const durationSeconds = parseGoogleDurationSeconds(route?.duration);
    if (!durationSeconds) return null;

    const staticDurationSeconds =
      parseGoogleDurationSeconds(route?.staticDuration) ?? durationSeconds;
    const trafficDelaySeconds = Math.max(0, durationSeconds - staticDurationSeconds);
    const trafficLevel = classifyTraffic(durationSeconds, staticDurationSeconds);

    return {
      durationSeconds,
      staticDurationSeconds,
      trafficDelaySeconds,
      distanceMeters: route?.distanceMeters ?? 0,
      source: 'google-maps-live',
      trafficLevel,
      googleMapsDirUrl,
      sourceLabel: 'Live traffic · Powered by Google',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function estimateLocalParisDrivingDuration(
  origin: GeoPoint,
  destination: GeoPoint,
  departureDate: Date,
  nominalFallbackMinutes: number,
  googleMapsDirUrl: string
): DrivingDurationEstimate {
  const baseline = findSavacCorridorBaseline(origin, destination);
  const multiplier = getParisTrafficMultiplier(departureDate);

  if (baseline) {
    const staticDurationSeconds = baseline.freeFlowSeconds;
    const durationSeconds = Math.round(staticDurationSeconds * multiplier);
    const trafficDelaySeconds = Math.max(0, durationSeconds - staticDurationSeconds);
    const trafficLevel = classifyTraffic(durationSeconds, staticDurationSeconds);

    return {
      durationSeconds,
      staticDurationSeconds,
      trafficDelaySeconds,
      distanceMeters: baseline.distanceMeters,
      source: 'paris-traffic-model',
      trafficLevel,
      googleMapsDirUrl,
      sourceLabel: 'Estimated car drive (Paris peak-hour traffic model)',
    };
  }

  const fallbackStaticSeconds = Math.max(60, Math.round((nominalFallbackMinutes * 60) / 1.25));
  const durationSeconds = Math.round(fallbackStaticSeconds * multiplier);
  const trafficDelaySeconds = Math.max(0, durationSeconds - fallbackStaticSeconds);

  return {
    durationSeconds,
    staticDurationSeconds: fallbackStaticSeconds,
    trafficDelaySeconds,
    distanceMeters: 0,
    source: 'pdf-fallback',
    trafficLevel: classifyTraffic(durationSeconds, fallbackStaticSeconds),
    googleMapsDirUrl,
    sourceLabel: 'SAVAC schedule estimate (Paris traffic model)',
  };
}

/**
 * Get car driving travel time for a SAVAC shuttle leg (HEC ↔ Hub) at the departure instant.
 * 1. Uses Google Maps Routes API (TRAFFIC_AWARE, uncached per Google Maps Platform ToS)
 *    when GOOGLE_MAPS_API_KEY is configured.
 * 2. Falls back to calibrated HEC ↔ Hub free-flow baselines + Paris peak-hour congestion model.
 */
export async function getLiveDrivingDuration(
  origin: GeoPoint,
  destination: GeoPoint,
  departureDate: Date,
  nominalFallbackMinutes: number
): Promise<DrivingDurationEstimate> {
  const googleMapsDirUrl = buildGoogleMapsDrivingUrl(origin, destination);
  const apiKey = process.env.GOOGLE_MAPS_API_KEY?.trim() || '';

  if (apiKey) {
    const liveEstimate = await fetchGoogleMapsDrivingDuration(
      origin,
      destination,
      departureDate,
      apiKey,
      googleMapsDirUrl
    );
    if (liveEstimate) {
      return liveEstimate;
    }
  }

  return estimateLocalParisDrivingDuration(
    origin,
    destination,
    departureDate,
    nominalFallbackMinutes,
    googleMapsDirUrl
  );
}
