import type { GeoPoint } from '@/lib/savac/types';
import type { PlaceSuggestion, TransitItinerary, TransitLeg, TransitMode } from './types';

const TRANSITOUS_BASE = 'https://api.transitous.org/api/v1';
const REPO_URL = 'https://github.com/shmearr/cavac';
const APP_USER_AGENT = `CaVac/1.0 (${REPO_URL})`;

/**
 * Transitous API requires a User-Agent with app name, version, and contact info.
 * Reads TRANSITOUS_CONTACT_EMAIL from env so the email is sent only to Transitous
 * and is never hardcoded in the public repository or sent to third-party APIs.
 */
export function getTransitousUserAgent(): string {
  const email = process.env.TRANSITOUS_CONTACT_EMAIL?.trim();
  if (email) {
    return `CaVac/1.0 (${REPO_URL}; mailto:${email})`;
  }
  return APP_USER_AGENT;
}

// Île-de-France (Paris Region) bounding box (strictly reinforced by administrative region/department checks)
const IDF_BOUNDS = {
  minLat: 48.12,
  maxLat: 49.25,
  minLon: 1.44,
  maxLon: 3.56,
};

// Inner rectangle guaranteed 100% inside Île-de-France (used only when an item has no region/postcode metadata)
const IDF_CORE_BOUNDS = {
  minLat: 48.62,
  maxLat: 49.05,
  minLon: 1.9,
  maxLon: 2.85,
};

// The 8 official departments of Île-de-France (Paris Region)
const IDF_DEPARTMENT_CODES = new Set(['75', '77', '78', '91', '92', '93', '94', '95']);
const IDF_DEPARTMENT_NAMES = new Set([
  'paris',
  'seine et marne',
  'yvelines',
  'essonne',
  'hauts de seine',
  'seine saint denis',
  'val de marne',
  'val d oise',
  'val doise',
]);

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const MAX_CACHE_ENTRIES = 500;
const planCache = new Map<string, CacheEntry<TransitItinerary[]>>();
const inFlightPlans = new Map<string, Promise<TransitItinerary[]>>();
const PLAN_CACHE_TTL_MS = 3 * 60 * 1000;

const geocodeCache = new Map<string, CacheEntry<PlaceSuggestion[]>>();
const GEOCODE_CACHE_TTL_MS = 10 * 60 * 1000;

function setBoundedCache<T>(map: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { expiresAt: Date.now() + ttlMs, value });
}

function quantizeIsoToMinute(timeIso: string): string {
  const ms = Date.parse(timeIso);
  if (Number.isNaN(ms)) return timeIso;
  const floored = Math.floor(ms / 60_000) * 60_000;
  return new Date(floored).toISOString();
}

export function isInIleDeFrance(lat: number, lon: number): boolean {
  return (
    lat >= IDF_BOUNDS.minLat &&
    lat <= IDF_BOUNDS.maxLat &&
    lon >= IDF_BOUNDS.minLon &&
    lon <= IDF_BOUNDS.maxLon
  );
}

function isInIleDeFranceCore(lat: number, lon: number): boolean {
  return (
    lat >= IDF_CORE_BOUNDS.minLat &&
    lat <= IDF_CORE_BOUNDS.maxLat &&
    lon >= IDF_CORE_BOUNDS.minLon &&
    lon <= IDF_CORE_BOUNDS.maxLon
  );
}

function normalizeAdminLabel(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function isIleDeFrancePostcode(postcode?: string): boolean | null {
  if (!postcode) return null;
  const codes = postcode
    .split(/[;,\s]+/)
    .map((s) => s.trim())
    .filter((s) => /^\d{5}$/.test(s));
  if (codes.length === 0) return null;
  return codes.every((code) => IDF_DEPARTMENT_CODES.has(code.slice(0, 2)));
}

export function isStrictlyInParisRegion(meta: {
  lat: number;
  lon: number;
  countryCode?: string;
  state?: string;
  postcode?: string;
  department?: string;
  context?: string;
  areas?: Array<{ name?: string; adminLevel?: number }>;
}): boolean {
  if (!Number.isFinite(meta.lat) || !Number.isFinite(meta.lon)) return false;
  if (!isInIleDeFrance(meta.lat, meta.lon)) return false;

  if (meta.countryCode && meta.countryCode.trim().toUpperCase() !== 'FR') {
    return false;
  }

  let confirmedIdf = false;

  // 1. Explicit region/state check (Photon `state` or Transitous `areas` adminLevel 4)
  if (meta.state) {
    const normState = normalizeAdminLabel(meta.state);
    if (normState !== 'ile de france' && normState !== 'iledefrance') {
      return false;
    }
    confirmedIdf = true;
  }

  if (meta.areas && meta.areas.length > 0) {
    const regionAreas = meta.areas.filter((a) => a.adminLevel === 4 && a.name);
    if (regionAreas.length > 0) {
      const hasIdf = regionAreas.some((a) => {
        const norm = normalizeAdminLabel(a.name!);
        return norm === 'ile de france' || norm === 'iledefrance';
      });
      if (!hasIdf) return false;
      confirmedIdf = true;
    }
  }

  // 2. Explicit BAN context check (e.g. "75, Paris, Île-de-France" or "60, Oise, Hauts-de-France")
  if (meta.context) {
    const parts = meta.context.split(',').map((p) => p.trim());
    const depCode = parts[0];
    const normContext = normalizeAdminLabel(meta.context);
    const hasIdfContext =
      normContext.includes('ile de france') ||
      (Boolean(depCode) && IDF_DEPARTMENT_CODES.has(depCode));
    if (!hasIdfContext) return false;
    confirmedIdf = true;
  }

  // 3. Postcode department prefix check (strictly 75, 77, 78, 91, 92, 93, 94, 95)
  const postcodeCheck = isIleDeFrancePostcode(meta.postcode);
  if (postcodeCheck === false) return false;
  if (postcodeCheck === true) confirmedIdf = true;

  // 4. Department/county name check (rejects Oise, Eure-et-Loir, Loiret, etc.)
  if (meta.department) {
    const normDept = normalizeAdminLabel(meta.department);
    if (!IDF_DEPARTMENT_NAMES.has(normDept)) {
      return false;
    }
    confirmedIdf = true;
  }

  if (confirmedIdf) return true;

  // No administrative metadata available: allow only inside the inner Île-de-France core
  return isInIleDeFranceCore(meta.lat, meta.lon);
}

function normalizeMode(raw?: string): TransitMode {
  switch (raw?.toUpperCase()) {
    case 'WALK':
      return 'WALK';
    case 'SUBWAY':
    case 'METRO':
      return 'SUBWAY';
    case 'REGIONAL_RAIL':
    case 'REGIONAL_FAST_RAIL':
    case 'SUBURBAN':
      return 'REGIONAL_RAIL';
    case 'RAIL':
    case 'LONG_DISTANCE':
    case 'HIGHSPEED_RAIL':
      return 'RAIL';
    case 'TRAM':
      return 'TRAM';
    case 'BUS':
    case 'COACH':
      return 'BUS';
    case 'FERRY':
      return 'FERRY';
    default:
      return 'OTHER';
  }
}

function normalizeColor(hex?: string): string | undefined {
  if (!hex) return undefined;
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean}`;
  return undefined;
}

interface RawTransitousLeg {
  mode?: string;
  from?: { name?: string };
  to?: { name?: string };
  startTime?: string;
  endTime?: string;
  duration?: number;
  distance?: number;
  routeShortName?: string;
  routeLongName?: string;
  headsign?: string;
  routeColor?: string;
  routeTextColor?: string;
  agencyName?: string;
  intermediateStops?: unknown[];
}

interface RawTransitousItinerary {
  startTime: string;
  endTime: string;
  duration: number;
  transfers?: number;
  legs?: RawTransitousLeg[];
}

/**
 * Query Transitous (MOTIS 2) for public transport itineraries in Paris / Île-de-France.
 */
export async function planTransit(options: {
  from: GeoPoint;
  to: GeoPoint;
  timeIso: string;
  arriveBy?: boolean;
  numItineraries?: number;
}): Promise<TransitItinerary[]> {
  const { from, to, timeIso, arriveBy = false, numItineraries = 3 } = options;
  const quantizedTimeIso = quantizeIsoToMinute(timeIso);
  const timeBucket = Math.floor(Date.parse(quantizedTimeIso) / 120_000);
  const cacheKey = `${from.lat.toFixed(4)},${from.lon.toFixed(4)}->${to.lat.toFixed(4)},${to.lon.toFixed(4)}@${timeBucket}:${arriveBy}:${numItineraries}`;

  const cached = planCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const existingInFlight = inFlightPlans.get(cacheKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const params = new URLSearchParams({
    fromPlace: `${from.lat.toFixed(5)},${from.lon.toFixed(5)}`,
    toPlace: `${to.lat.toFixed(5)},${to.lon.toFixed(5)}`,
    time: quantizedTimeIso,
    arriveBy: String(arriveBy),
    numItineraries: String(numItineraries),
  });

  const userAgent = getTransitousUserAgent();

  const requestPromise = (async (): Promise<TransitItinerary[]> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      let res = await fetch(`${TRANSITOUS_BASE}/plan?${params.toString()}`, {
        headers: { 'User-Agent': userAgent },
        signal: controller.signal,
        next: { revalidate: 180 },
      });
      if (res.status === 429) {
        await new Promise((r) => setTimeout(r, 750));
        res = await fetch(`${TRANSITOUS_BASE}/plan?${params.toString()}`, {
          headers: { 'User-Agent': userAgent },
          signal: controller.signal,
          cache: 'no-store',
        });
      }
      if (!res.ok) {
        throw new Error(`Transitous API error (${res.status})`);
      }

      const data = (await res.json()) as { itineraries?: RawTransitousItinerary[] };
      const rawList = data.itineraries ?? [];

      const itineraries: TransitItinerary[] = rawList
        .filter((it) => it.startTime && it.endTime && Array.isArray(it.legs) && it.legs.length > 0)
        .map((it) => {
          const legs: TransitLeg[] = (it.legs ?? []).map((l) => {
            const mode = normalizeMode(l.mode);
            const dur =
              typeof l.duration === 'number' && l.duration >= 0
                ? Math.round(l.duration)
                : l.startTime && l.endTime
                  ? Math.max(0, Math.round((Date.parse(l.endTime) - Date.parse(l.startTime)) / 1000))
                  : 0;
            return {
              mode,
              fromName: l.from?.name === 'START' ? from.name : l.from?.name === 'END' ? to.name : (l.from?.name ?? 'Stop'),
              toName: l.to?.name === 'END' ? to.name : l.to?.name === 'START' ? from.name : (l.to?.name ?? 'Stop'),
              startTimeIso: l.startTime ?? it.startTime,
              endTimeIso: l.endTime ?? it.endTime,
              durationSeconds: dur,
              distanceMeters: typeof l.distance === 'number' ? Math.round(l.distance) : undefined,
              routeShortName: l.routeShortName || undefined,
              routeLongName: l.routeLongName || undefined,
              headsign: l.headsign || undefined,
              routeColor: normalizeColor(l.routeColor),
              routeTextColor: normalizeColor(l.routeTextColor),
              agencyName: l.agencyName || undefined,
              intermediateStopsCount: Array.isArray(l.intermediateStops)
                ? l.intermediateStops.length
                : undefined,
            };
          });

          const walkSeconds = legs
            .filter((l) => l.mode === 'WALK')
            .reduce((acc, l) => acc + l.durationSeconds, 0);

          const transitLegsCount = legs.filter((l) => l.mode !== 'WALK').length;
          const transfers =
            typeof it.transfers === 'number'
              ? it.transfers
              : Math.max(0, transitLegsCount - 1);

          return {
            startTimeIso: it.startTime,
            endTimeIso: it.endTime,
            durationSeconds: Math.round(it.duration),
            walkSeconds,
            transfers,
            legs,
          };
        });

      setBoundedCache(planCache, cacheKey, itineraries, PLAN_CACHE_TTL_MS);

      return itineraries;
    } finally {
      clearTimeout(timeout);
      inFlightPlans.delete(cacheKey);
    }
  })();

  inFlightPlans.set(cacheKey, requestPromise);
  return requestPromise;
}

interface RawTransitousGeocode {
  type?: string;
  category?: string;
  name?: string;
  id?: string;
  country?: string;
  lat: number;
  lon: number;
  street?: string;
  houseNumber?: string;
  zip?: string;
  areas?: Array<{ name?: string; adminLevel?: number }>;
}

interface RawBanFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    id: string;
    label: string;
    name: string;
    score?: number;
    postcode?: string;
    city?: string;
    context?: string;
    type?: string;
  };
}

export interface RawPhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    type?: string;
    name?: string;
    housenumber?: string;
    street?: string;
    postcode?: string;
    city?: string;
    district?: string;
    locality?: string;
    county?: string;
    state?: string;
    countrycode?: string;
  };
}

const PARIS_CENTER = { lat: 48.8566, lon: 2.3522 };
const PHOTON_BASE = 'https://photon.komoot.io/api/';
export const BAN_GEOCODAGE_BASE = 'https://data.geopf.fr/geocodage/search';

const NOISY_OSM_KEYS = new Set(['information', 'barrier', 'highway_furniture', 'manhole']);
const NOISY_OSM_VALUES = new Set([
  'parcel_locker',
  'post_box',
  'waste_basket',
  'waste_disposal',
  'bench',
  'vending_machine',
  'recycling',
  'bicycle_parking',
  'motorcycle_parking',
  'charging_station',
  'toilets',
  'atm',
  'bollard',
  'gate',
  'screen',
  'board',
  'guidepost',
  'map',
  'clock',
  'drinking_water',
  'telephone',
  'parking_entrance',
]);

export function isNoisyOsmFeature(osmKey?: string, osmValue?: string): boolean {
  if (osmKey && NOISY_OSM_KEYS.has(osmKey)) return true;
  if (osmValue && NOISY_OSM_VALUES.has(osmValue)) return true;
  return false;
}

export function formatOsmCategory(osmKey?: string, osmValue?: string): string | undefined {
  const val = osmValue?.toLowerCase().replace(/_\d+$/, '');
  const key = osmKey?.toLowerCase();

  switch (val) {
    case 'restaurant':
      return 'Restaurant';
    case 'cafe':
      return 'Café';
    case 'bar':
    case 'pub':
    case 'biergarten':
      return 'Bar';
    case 'fast_food':
      return 'Fast Food';
    case 'bakery':
    case 'pastry':
    case 'patisserie':
    case 'confectionery':
      return 'Bakery';
    case 'ice_cream':
      return 'Ice Cream';
    case 'hotel':
    case 'hostel':
    case 'guest_house':
    case 'motel':
      return 'Hotel';
    case 'museum':
    case 'gallery':
      return 'Museum';
    case 'attraction':
    case 'monument':
    case 'memorial':
    case 'viewpoint':
    case 'castle':
    case 'tower':
      return 'Landmark';
    case 'theatre':
    case 'cinema':
    case 'arts_centre':
    case 'concert_hall':
      return 'Venue';
    case 'nightclub':
      return 'Nightclub';
    case 'park':
    case 'garden':
      return 'Park';
    case 'university':
    case 'college':
    case 'school':
    case 'library':
      return 'Campus';
    case 'hospital':
    case 'clinic':
      return 'Hospital';
    case 'supermarket':
    case 'mall':
    case 'department_store':
      return 'Shop';
    case 'stadium':
    case 'sports_centre':
      return 'Sports';
    default:
      if (key === 'shop') return 'Shop';
      if (key === 'tourism') return 'Landmark';
      return undefined;
  }
}

export function mapPhotonFeature(feature: RawPhotonFeature, fallbackIdx = 0): PlaceSuggestion | null {
  const coords = feature.geometry?.coordinates;
  const props = feature.properties;
  if (!coords || coords.length < 2 || !props) return null;

  const [lon, lat] = coords;
  if (
    !isStrictlyInParisRegion({
      lat,
      lon,
      countryCode: props.countrycode,
      state: props.state,
      postcode: props.postcode,
      department: props.county,
    })
  ) {
    return null;
  }

  if (isNoisyOsmFeature(props.osm_key, props.osm_value)) {
    return null;
  }

  const streetFull = props.street
    ? `${props.housenumber ? `${props.housenumber} ` : ''}${props.street}`
    : undefined;
  const name = props.name?.trim() || streetFull;
  if (!name) return null;

  const isStation =
    props.osm_key === 'railway' ||
    props.osm_key === 'public_transport' ||
    (props.osm_key === 'highway' && props.osm_value === 'bus_stop') ||
    props.osm_value === 'station' ||
    props.osm_value === 'halt' ||
    props.osm_value === 'tram_stop';

  const isAddress =
    !isStation &&
    ((props.osm_key === 'place' && props.osm_value === 'house') ||
      !props.name?.trim() ||
      props.type === 'street');

  const kind: PlaceSuggestion['kind'] = isStation ? 'station' : isAddress ? 'address' : 'place';
  const category = kind === 'place' ? formatOsmCategory(props.osm_key, props.osm_value) : undefined;

  const cityName = props.city || props.district || props.county;
  const cityPart = [props.postcode, cityName].filter(Boolean).join(' ');
  const addressPart = [
    streetFull && streetFull !== name ? streetFull : null,
    cityPart || null,
  ]
    .filter(Boolean)
    .join(', ');

  const subtitle =
    [category, addressPart].filter(Boolean).join(' · ') || 'Paris, Île-de-France';

  const osmIdPart = props.osm_id !== undefined ? `${props.osm_type ?? 'X'}${props.osm_id}` : `idx${fallbackIdx}`;
  return {
    id: `ph-${osmIdPart}-${lat.toFixed(4)}`,
    name,
    subtitle,
    lat,
    lon,
    kind,
    source: 'photon',
    ...(category ? { category } : {}),
  };
}

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`\-]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function looksLikeStreetAddress(normQuery: string): boolean {
  return (
    /^\d+\s/.test(normQuery) ||
    /\b(rue|avenue|ave|av|boulevard|bd|blvd|place|impasse|allee|quai|passage|cours|chemin|route|square|cite|villa)\b/.test(
      normQuery
    )
  );
}

function computeNameMatchScore(normQuery: string, normName: string): number {
  if (!normQuery || !normName) return 0;
  if (normName === normQuery) return 50;
  if (normName.startsWith(normQuery)) return 36;
  if (normName.includes(normQuery)) return 24;

  const tokens = normQuery.split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return 0;
  const matched = tokens.filter((t) => normName.includes(t)).length;
  if (matched === tokens.length) return 22;
  return Math.round((matched / tokens.length) * 12);
}

function computeParisProximityBonus(lat: number, lon: number): number {
  const dLat = lat - PARIS_CENTER.lat;
  const dLon = (lon - PARIS_CENTER.lon) * Math.cos((PARIS_CENTER.lat * Math.PI) / 180);
  const approxKm = Math.sqrt(dLat * dLat + dLon * dLon) * 111;
  if (approxKm <= 8) return 6;
  if (approxKm <= 18) return 3;
  if (approxKm <= 30) return 1;
  return 0;
}

export function mergeAndRankPlaceSuggestions(
  query: string,
  sources: {
    transitous: PlaceSuggestion[];
    photon: PlaceSuggestion[];
    ban: Array<{ place: PlaceSuggestion; score: number }>;
  },
  limit = 8
): PlaceSuggestion[] {
  const normQuery = normalizeSearchText(query);
  const isAddressQuery = looksLikeStreetAddress(normQuery);

  const scored: Array<{ place: PlaceSuggestion; score: number; order: number }> = [];
  let order = 0;

  for (const place of sources.transitous) {
    const nameScore = computeNameMatchScore(normQuery, normalizeSearchText(place.name));
    const sourceBonus = place.kind === 'station' ? 24 : 14;
    const prox = computeParisProximityBonus(place.lat, place.lon);
    scored.push({ place, score: nameScore + sourceBonus + prox, order: order++ });
  }

  for (const place of sources.photon) {
    const nameScore = computeNameMatchScore(normQuery, normalizeSearchText(place.name));
    const sourceBonus =
      place.kind === 'place' ? 22 : place.kind === 'station' ? 10 : 8;
    const prox = computeParisProximityBonus(place.lat, place.lon);
    scored.push({ place, score: nameScore + sourceBonus + prox, order: order++ });
  }

  for (const { place, score: banScore } of sources.ban) {
    const nameScore = computeNameMatchScore(normQuery, normalizeSearchText(place.name));
    let sourceBonus: number;
    if (isAddressQuery && banScore >= 0.5) {
      sourceBonus = 30;
    } else if (banScore >= 0.65) {
      sourceBonus = 14;
    } else if (banScore >= 0.5) {
      sourceBonus = 4;
    } else {
      sourceBonus = -18;
    }
    const prox = computeParisProximityBonus(place.lat, place.lon);
    scored.push({ place, score: nameScore + sourceBonus + prox, order: order++ });
  }

  scored.sort((a, b) => b.score - a.score || a.order - b.order);

  // Deduplicate nearby results with matching normalized names (keeps higher-ranked entry first)
  const deduped: PlaceSuggestion[] = [];
  const dedupedNormNames: string[] = [];

  for (const { place } of scored) {
    const normName = normalizeSearchText(place.name);
    const duplicate = deduped.some((existing, idx) => {
      const closeEnough =
        Math.abs(existing.lat - place.lat) < 0.004 &&
        Math.abs(existing.lon - place.lon) < 0.004;
      if (!closeEnough) return false;
      const existingNorm = dedupedNormNames[idx];
      if (existingNorm === normName) return true;
      const veryClose =
        Math.abs(existing.lat - place.lat) < 0.0008 &&
        Math.abs(existing.lon - place.lon) < 0.0008;
      return (
        veryClose &&
        existing.kind === place.kind &&
        (existingNorm.includes(normName) || normName.includes(existingNorm))
      );
    });

    if (!duplicate) {
      deduped.push(place);
      dedupedNormNames.push(normName);
    }
    if (deduped.length >= limit) break;
  }

  return deduped;
}

/**
 * Autocomplete Paris & Île-de-France stations, restaurants/POIs, landmarks, and street addresses
 * by combining Transitous geocode (Metro/RER stops), Photon/OSM (restaurants, venues, POIs),
 * and France's official Base Adresse Nationale via IGN Géoplateforme (Licence Ouverte 2.0).
 */
export async function searchParisPlaces(query: string): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const cacheKey = trimmed.toLowerCase();
  const cached = geocodeCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  const transitousUserAgent = getTransitousUserAgent();

  const transitousPromise = (async (): Promise<PlaceSuggestion[]> => {
    try {
      const params = new URLSearchParams({
        text: trimmed,
        place: `${PARIS_CENTER.lat},${PARIS_CENTER.lon}`,
      });
      const res = await fetch(`${TRANSITOUS_BASE}/geocode?${params.toString()}`, {
        headers: { 'User-Agent': transitousUserAgent },
        signal: controller.signal,
        next: { revalidate: 3600 },
      });
      if (!res.ok) return [];
      const items = (await res.json()) as RawTransitousGeocode[];
      return items
        .filter(
          (item) =>
            Boolean(item.name) &&
            isStrictlyInParisRegion({
              lat: item.lat,
              lon: item.lon,
              countryCode: item.country,
              postcode: item.zip,
              areas: item.areas,
            })
        )
        .filter((item) => !isNoisyOsmFeature(undefined, item.category?.replace(/_\d+$/, '')))
        .slice(0, 6)
        .map((item, idx) => {
          const specificAreas = (item.areas ?? [])
            .filter(
              (a) =>
                a.name &&
                a.name !== 'France' &&
                a.name !== 'France métropolitaine' &&
                a.name !== 'Île-de-France' &&
                (a.adminLevel === undefined || a.adminLevel >= 6)
            )
            .sort((a, b) => (b.adminLevel ?? 0) - (a.adminLevel ?? 0))
            .map((a) => a.name as string);

          const uniqueAreas: string[] = [];
          for (const area of specificAreas) {
            if (!uniqueAreas.includes(area)) uniqueAreas.push(area);
            if (uniqueAreas.length >= 2) break;
          }

          const kind: PlaceSuggestion['kind'] =
            item.type === 'STOP' ? 'station' : item.type === 'ADDRESS' ? 'address' : 'place';
          const category =
            kind === 'place' ? formatOsmCategory(undefined, item.category) : undefined;

          const cleanZip = item.zip && /^\d{5}$/.test(item.zip.trim()) ? item.zip.trim() : null;
          const locationText = [
            item.street ? `${item.houseNumber ? item.houseNumber + ' ' : ''}${item.street}` : null,
            ...uniqueAreas,
            cleanZip,
          ]
            .filter(Boolean)
            .join(', ');

          const subtitle =
            [category, locationText].filter(Boolean).join(' · ') || 'Paris, Île-de-France';

          return {
            id: `tr-${item.id ?? idx}-${item.lat.toFixed(4)}`,
            name: item.name!,
            subtitle,
            lat: item.lat,
            lon: item.lon,
            kind,
            source: 'transitous',
            ...(category ? { category } : {}),
          };
        });
    } catch {
      return [];
    }
  })();

  const photonPromise = (async (): Promise<PlaceSuggestion[]> => {
    try {
      const params = new URLSearchParams({
        q: trimmed,
        lat: String(PARIS_CENTER.lat),
        lon: String(PARIS_CENTER.lon),
        bbox: `${IDF_BOUNDS.minLon},${IDF_BOUNDS.minLat},${IDF_BOUNDS.maxLon},${IDF_BOUNDS.maxLat}`,
        limit: '12',
      });
      const res = await fetch(`${PHOTON_BASE}?${params.toString()}`, {
        headers: { 'User-Agent': APP_USER_AGENT },
        signal: controller.signal,
        next: { revalidate: 3600 },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { features?: RawPhotonFeature[] };
      return (data.features ?? [])
        .map((f, idx) => mapPhotonFeature(f, idx))
        .filter((item): item is PlaceSuggestion => item !== null);
    } catch {
      return [];
    }
  })();

  const banPromise = (async (): Promise<Array<{ place: PlaceSuggestion; score: number }>> => {
    try {
      const params = new URLSearchParams({
        q: trimmed,
        index: 'address',
        lat: String(PARIS_CENTER.lat),
        lon: String(PARIS_CENTER.lon),
        limit: '5',
      });
      const res = await fetch(`${BAN_GEOCODAGE_BASE}?${params.toString()}`, {
        headers: { 'User-Agent': APP_USER_AGENT },
        signal: controller.signal,
        next: { revalidate: 3600 },
      });
      if (!res.ok) return [];
      const data = (await res.json()) as { features?: RawBanFeature[] };
      return (data.features ?? [])
        .filter((f) => {
          const [lon, lat] = f.geometry.coordinates;
          return isStrictlyInParisRegion({
            lat,
            lon,
            postcode: f.properties.postcode,
            context: f.properties.context,
          });
        })
        .map((f) => {
          const [lon, lat] = f.geometry.coordinates;
          return {
            score: typeof f.properties.score === 'number' ? f.properties.score : 0.5,
            place: {
              id: `ban-${f.properties.id}`,
              name: f.properties.name || f.properties.label,
              subtitle: f.properties.label,
              lat,
              lon,
              kind: 'address' as const,
              source: 'ban' as const,
            },
          };
        });
    } catch {
      return [];
    }
  })();

  try {
    const [transitousResults, photonResults, banResults] = await Promise.all([
      transitousPromise,
      photonPromise,
      banPromise,
    ]);

    const deduped = mergeAndRankPlaceSuggestions(trimmed, {
      transitous: transitousResults,
      photon: photonResults,
      ban: banResults,
    });

    if (deduped.length > 0) {
      setBoundedCache(geocodeCache, cacheKey, deduped, GEOCODE_CACHE_TTL_MS);
    }

    return deduped;
  } finally {
    clearTimeout(timeout);
  }
}
