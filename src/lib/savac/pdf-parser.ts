import { extractText, getDocumentProxy } from 'unpdf';
import { DEFAULT_SAVAC_SCHEDULE } from './schedule';
import type {
  HubId,
  SavacDepartureEntry,
  SavacScheduleData,
  ServicePeriod,
  ShuttleDirection,
} from './types';

export interface ParsedSavacPdfResult {
  schedule: SavacScheduleData;
  warnings: string[];
  stats: {
    pages: number;
    totalDepartures: number;
    byHub: Record<HubId, number>;
    byServicePeriod: Record<ServicePeriod, number>;
  };
}

const TIME_RE = /(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function normalizeTime(hh: string, mm: string): string {
  return `${pad2(Number(hh))}:${pad2(Number(mm))}`;
}

function extractTimesFromLine(line: string): string[] {
  const out: string[] = [];
  let match: RegExpExecArray | null;
  TIME_RE.lastIndex = 0;
  while ((match = TIME_RE.exec(line)) !== null) {
    out.push(normalizeTime(match[1], match[2]));
  }
  return out;
}

function minutesDiff(dep: string, arr: string): number {
  const [dh, dm] = dep.split(':').map(Number);
  const [ah, am] = arr.split(':').map(Number);
  let diff = ah * 60 + am - (dh * 60 + dm);
  if (diff <= 0) diff += 1440;
  return diff;
}

function makeEntryId(
  servicePeriod: ServicePeriod,
  hubId: HubId,
  direction: ShuttleDirection,
  depTime: string
): string {
  const periodPrefix: Record<ServicePeriod, string> = {
    weekday: 'wk',
    saturday: 'sat',
    'sunday-holiday': 'sun',
    'friday-saturday-night': 'ngt',
    special: 'spc',
    'special-night': 'spn',
  };
  const hubPrefix: Record<HubId, string> = {
    'pont-de-sevres': 'pds',
    massy: 'msy',
    'denfert-rochereau': 'dnr',
  };
  const dirPrefix = direction === 'campus-to-hub' ? 'c2h' : 'h2c';
  return `${periodPrefix[servicePeriod]}-${hubPrefix[hubId]}-${dirPrefix}-${depTime.replace(':', '')}`;
}

/**
 * Parse raw text extracted from an HEC Paris SAVAC schedule PDF (same layout as Planning SAVAC-2026.pdf).
 */
export function parseSavacScheduleText(
  pages: string[],
  sourceName = 'Uploaded SAVAC PDF'
): ParsedSavacPdfResult {
  const warnings: string[] = [];
  const rawLines = pages
    .flatMap((page) => page.split(/\r?\n/))
    .map((l) => l.trim())
    .filter(Boolean);

  let currentHub: HubId | null = null;
  let currentPeriod: ServicePeriod = 'weekday';
  let hasArrivalColumns = false;

  const seenIds = new Set<string>();
  const departures: SavacDepartureEntry[] = [];

  for (const line of rawLines) {
    const lower = line.toLowerCase();

    // Section detection: Hub headers (↔ or <->)
    if (lower.includes('pont de sèvres') && (line.includes('↔') || lower.includes('campus hec'))) {
      currentHub = 'pont-de-sevres';
      currentPeriod = 'weekday';
      hasArrivalColumns = false;
      continue;
    }
    if (lower.includes('massy') && (line.includes('↔') || lower.includes('campus hec'))) {
      currentHub = 'massy';
      currentPeriod = 'weekday';
      hasArrivalColumns = false;
      continue;
    }
    if (lower.includes('denfert') && (line.includes('↔') || lower.includes('campus hec'))) {
      currentHub = 'denfert-rochereau';
      hasArrivalColumns = false;
      continue;
    }

    // Service period headers
    if (lower.includes('du lundi au vendredi') || lower.includes('mondays to fridays')) {
      currentPeriod = 'weekday';
      continue;
    }
    if (
      (lower.includes('vendredi soir') || lower.includes('friday night')) &&
      (lower.includes('samedi soir') || lower.includes('saturday night'))
    ) {
      currentPeriod = 'friday-saturday-night';
      hasArrivalColumns = false;
      continue;
    }
    if (
      lower.includes('dimanche') ||
      lower.includes('jours fériés') ||
      lower.includes('sunday and bank holidays')
    ) {
      currentPeriod = 'sunday-holiday';
      hasArrivalColumns = false;
      continue;
    }
    if (
      (lower.startsWith('samedi') || lower.includes('/ saturday')) &&
      !lower.includes('soir') &&
      !lower.includes('night')
    ) {
      currentPeriod = 'saturday';
      hasArrivalColumns = false;
      continue;
    }

    // Table column header detection (whether columns are Dep/Arr pairs or Dep-only)
    if (lower.startsWith('direction')) {
      hasArrivalColumns = lower.includes('arrivée') || lower.includes('arrival');
      continue;
    }

    // Direction + times row parsing
    const arrowMatch = line.match(/→|->/);
    if (!arrowMatch || !currentHub) continue;

    // Determine direction based on whether "Campus" appears before or after the arrow
    const arrowIdx = line.indexOf(arrowMatch[0]);
    const beforeArrow = line.slice(0, arrowIdx).toLowerCase();
    const afterArrow = line.slice(arrowIdx + arrowMatch[0].length).toLowerCase();

    let direction: ShuttleDirection | null = null;
    if (beforeArrow.includes('campus')) {
      direction = 'campus-to-hub';
    } else if (afterArrow.includes('campus')) {
      direction = 'hub-to-campus';
    }

    if (!direction) continue;

    // Extract all HH:MM times on this line (handles PDFs where a time precedes the label)
    const times = extractTimesFromLine(line);
    if (times.length === 0) continue;

    const hubInfo = DEFAULT_SAVAC_SCHEDULE.hubs[currentHub];
    const defaultNominal = Math.round((hubInfo.nominalMinMinutes + hubInfo.nominalMaxMinutes) / 2);

    if (hasArrivalColumns) {
      // Consecutive pairs: (departure, arrival)
      if (times.length % 2 !== 0) {
        warnings.push(`Unpaired departure/arrival times in line: "${line}"`);
      }
      for (let i = 0; i + 1 < times.length; i += 2) {
        const dep = times[i];
        const arr = times[i + 1];
        const id = makeEntryId(currentPeriod, currentHub, direction, dep);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        departures.push({
          id,
          hubId: currentHub,
          servicePeriod: currentPeriod,
          direction,
          departureTime: dep,
          nominalArrivalTime: arr,
          nominalDurationMinutes: minutesDiff(dep, arr),
        });
      }
    } else {
      for (const dep of times) {
        const id = makeEntryId(currentPeriod, currentHub, direction, dep);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        departures.push({
          id,
          hubId: currentHub,
          servicePeriod: currentPeriod,
          direction,
          departureTime: dep,
          nominalDurationMinutes: defaultNominal,
        });
      }
    }
  }

  if (departures.length === 0) {
    throw new Error(
      'No SAVAC shuttle departures could be extracted from this PDF. Please verify it matches the HEC Paris SAVAC schedule format.'
    );
  }

  const byHub: Record<HubId, number> = {
    'pont-de-sevres': 0,
    massy: 0,
    'denfert-rochereau': 0,
  };
  const byServicePeriod: Record<ServicePeriod, number> = {
    weekday: 0,
    saturday: 0,
    'sunday-holiday': 0,
    'friday-saturday-night': 0,
    special: 0,
    'special-night': 0,
  };

  for (const dep of departures) {
    byHub[dep.hubId] += 1;
    byServicePeriod[dep.servicePeriod] += 1;
  }

  const schedule: SavacScheduleData = {
    ...DEFAULT_SAVAC_SCHEDULE,
    version: `parsed-${new Date().toISOString().slice(0, 10)}`,
    sourceName,
    updatedAt: new Date().toISOString(),
    departures,
  };

  return {
    schedule,
    warnings,
    stats: {
      pages: pages.length,
      totalDepartures: departures.length,
      byHub,
      byServicePeriod,
    },
  };
}

/**
 * Parse a binary PDF buffer (Uint8Array) uploaded by the user or loaded from disk.
 */
export async function parseSavacPdfBuffer(
  buffer: Uint8Array,
  sourceName = 'Uploaded SAVAC PDF'
): Promise<ParsedSavacPdfResult> {
  const pdf = await getDocumentProxy(buffer);
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = Array.isArray(text) ? text : [text];
  return parseSavacScheduleText(pages, sourceName);
}
