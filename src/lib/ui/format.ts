import type { PlaceSuggestion, TransitLeg } from '@/lib/routing/types';
import { getParisDateTimeParts } from '@/lib/savac/schedule';

export const POPULAR_PARIS_PLACES: PlaceSuggestion[] = [
  {
    id: 'preset-chatelet',
    name: 'Châtelet – Les Halles',
    subtitle: 'Paris 1er · Metro 1, 4, 7, 11, 14 · RER A, B, D',
    lat: 48.858353,
    lon: 2.348491,
    kind: 'station',
    source: 'preset',
  },
  {
    id: 'preset-opera',
    name: 'Opéra Garnier',
    subtitle: 'Place de l’Opéra, Paris 9e',
    lat: 48.870667,
    lon: 2.331854,
    kind: 'place',
    source: 'preset',
  },
  {
    id: 'preset-saint-germain',
    name: 'Saint-Germain-des-Prés',
    subtitle: 'Boulevard Saint-Germain, Paris 6e',
    lat: 48.853953,
    lon: 2.333491,
    kind: 'station',
    source: 'preset',
  },
  {
    id: 'preset-eiffel',
    name: 'Tour Eiffel',
    subtitle: 'Champ de Mars, Paris 7e',
    lat: 48.85837,
    lon: 2.294481,
    kind: 'place',
    source: 'preset',
  },
  {
    id: 'preset-gare-du-nord',
    name: 'Gare du Nord',
    subtitle: 'Paris 10e · Eurostar, TGV, RER B, D',
    lat: 48.880948,
    lon: 2.355314,
    kind: 'station',
    source: 'preset',
  },
  {
    id: 'preset-la-defense',
    name: 'La Défense (Grande Arche)',
    subtitle: 'Puteaux · Metro 1, RER A, E, T2',
    lat: 48.89198,
    lon: 2.23851,
    kind: 'station',
    source: 'preset',
  },
  {
    id: 'preset-champs-elysees',
    name: 'Champs-Élysées – Charles de Gaulle',
    subtitle: 'Arc de Triomphe, Paris 8e',
    lat: 48.873792,
    lon: 2.295028,
    kind: 'place',
    source: 'preset',
  },
];

export function formatParisTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return getParisDateTimeParts(date).timeStr;
}

export function formatDuration(seconds: number): string {
  const totalMin = Math.max(0, Math.round(seconds / 60));
  if (totalMin < 60) {
    return `${totalMin} min`;
  }
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatDistanceKm(meters: number): string {
  if (!meters || meters <= 0) return '';
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

// Fallback official Île-de-France Mobilités colors when API omits color
const PARIS_METRO_COLORS: Record<string, { bg: string; fg: string }> = {
  '1': { bg: '#FFCD00', fg: '#111827' },
  '2': { bg: '#003CA6', fg: '#FFFFFF' },
  '3': { bg: '#837902', fg: '#FFFFFF' },
  '4': { bg: '#CF009E', fg: '#FFFFFF' },
  '5': { bg: '#FF7E2E', fg: '#111827' },
  '6': { bg: '#6ECA97', fg: '#111827' },
  '7': { bg: '#FA9ABA', fg: '#111827' },
  '8': { bg: '#E19BDF', fg: '#111827' },
  '9': { bg: '#B6BD00', fg: '#111827' },
  '10': { bg: '#C9910D', fg: '#FFFFFF' },
  '11': { bg: '#704B1C', fg: '#FFFFFF' },
  '12': { bg: '#007852', fg: '#FFFFFF' },
  '13': { bg: '#6EC4E8', fg: '#111827' },
  '14': { bg: '#62259D', fg: '#FFFFFF' },
};

const PARIS_RER_COLORS: Record<string, { bg: string; fg: string }> = {
  A: { bg: '#E2231A', fg: '#FFFFFF' },
  B: { bg: '#5291CE', fg: '#FFFFFF' },
  C: { bg: '#FFCE00', fg: '#111827' },
  D: { bg: '#00814F', fg: '#FFFFFF' },
  E: { bg: '#C04191', fg: '#FFFFFF' },
};

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62;
}

export function getTransitBadgeStyle(leg: TransitLeg): {
  label: string;
  bg: string;
  fg: string;
  prefix: string;
} {
  const short = leg.routeShortName?.trim() || '';

  if (leg.mode === 'SUBWAY') {
    const preset = PARIS_METRO_COLORS[short];
    const bg = leg.routeColor || preset?.bg || '#1e3a8a';
    const fg = leg.routeTextColor || preset?.fg || (isLightHex(bg) ? '#111827' : '#FFFFFF');
    return { prefix: 'M', label: short || 'Metro', bg, fg };
  }

  if (leg.mode === 'REGIONAL_RAIL' || leg.mode === 'RAIL') {
    const preset = PARIS_RER_COLORS[short.toUpperCase()];
    const bg = leg.routeColor || preset?.bg || '#2563eb';
    const fg = leg.routeTextColor || preset?.fg || (isLightHex(bg) ? '#111827' : '#FFFFFF');
    const isRer = /^[A-E]$/i.test(short);
    return { prefix: isRer ? 'RER' : 'Train', label: short || 'Rail', bg, fg };
  }

  if (leg.mode === 'TRAM') {
    const bg = leg.routeColor || '#0d9488';
    const fg = leg.routeTextColor || (isLightHex(bg) ? '#111827' : '#FFFFFF');
    return { prefix: 'T', label: short.replace(/^T/i, '') || 'Tram', bg, fg };
  }

  if (leg.mode === 'BUS') {
    const bg = leg.routeColor || '#475569';
    const fg = leg.routeTextColor || (isLightHex(bg) ? '#111827' : '#FFFFFF');
    return { prefix: 'Bus', label: short || 'Bus', bg, fg };
  }

  return { prefix: '', label: short || leg.mode, bg: '#64748b', fg: '#FFFFFF' };
}
