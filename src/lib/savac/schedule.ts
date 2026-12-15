import defaultScheduleJson from '@/data/savac-2026.json';
import { getFrenchHolidayName } from './holidays';
import type {
  DailyScheduleOverride,
  HubId,
  ResolvedShuttle,
  SavacScheduleData,
  ServiceDayInfo,
  ShuttleDirection,
  SpecialNightOverride,
  SpecialSchedulePeriod,
} from './types';

export const PARIS_TZ = 'Europe/Paris';

export const DEFAULT_SAVAC_SCHEDULE = defaultScheduleJson as SavacScheduleData;

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface ParisDateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:MM
}

/**
 * Extract wall-clock date/time components in Europe/Paris for any Date instant.
 */
export function getParisDateTimeParts(date: Date): ParisDateTimeParts {
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: PARIS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(safeDate);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  // Some runtimes emit "24" for midnight when hour12: false
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const second = Number(map.second);

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr: `${year}-${pad2(month)}-${pad2(day)}`,
    timeStr: `${pad2(hour)}:${pad2(minute)}`,
  };
}

/**
 * Convert a Europe/Paris wall-clock date (YYYY-MM-DD) and time (HH:MM) to an exact UTC Date,
 * accurately respecting CET (+01:00) and CEST (+02:00) daylight saving transitions.
 */
export function parisWallClockToDate(parisDateStr: string, timeStr: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parisDateStr) || !/^\d{2}:\d{2}$/.test(timeStr)) {
    return new Date();
  }
  const [y, m, d] = parisDateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm)
  ) {
    return new Date();
  }

  // Initial guess treating the wall clock as UTC
  const utcGuessMs = Date.UTC(y, m - 1, d, hh, mm, 0);
  if (Number.isNaN(utcGuessMs)) {
    return new Date();
  }

  // Compute the offset at the guess, then refine once (handles DST boundaries)
  const getOffsetMinutes = (instantMs: number): number => {
    const p = getParisDateTimeParts(new Date(instantMs));
    const asUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return Math.round((asUtcMs - instantMs) / 60000);
  };

  const offset1 = getOffsetMinutes(utcGuessMs);
  const refinedMs = utcGuessMs - offset1 * 60000;
  const offset2 = getOffsetMinutes(refinedMs);
  return new Date(utcGuessMs - offset2 * 60000);
}

/**
 * Add calendar days to a YYYY-MM-DD date string.
 */
export function addCalendarDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Add minutes to a HH:MM time string, returning wrapped HH:MM and day overflow (0 or 1).
 */
export function addMinutesToTime(timeStr: string, deltaMinutes: number): { time: string; dayOffset: number } {
  const [hh, mm] = timeStr.split(':').map(Number);
  const total = hh * 60 + mm + deltaMinutes;
  const dayOffset = Math.floor(total / 1440);
  const wrapped = ((total % 1440) + 1440) % 1440;
  const newH = Math.floor(wrapped / 60);
  const newM = wrapped % 60;
  return { time: `${pad2(newH)}:${pad2(newM)}`, dayOffset };
}

/**
 * Get the day of week (0 = Sunday ... 6 = Saturday) for a YYYY-MM-DD date string.
 */
export function getDayOfWeek(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Find the active special schedule period (e.g., Winter Break) for a given Europe/Paris date, if any.
 */
export function findSpecialPeriod(
  parisDateStr: string,
  schedule: SavacScheduleData = DEFAULT_SAVAC_SCHEDULE
): SpecialSchedulePeriod | null {
  const periods = schedule.specialPeriods;
  if (!periods?.length) return null;
  return periods.find((p) => parisDateStr >= p.startDate && parisDateStr <= p.endDate) ?? null;
}

/**
 * Find a date-specific special post-midnight night override (e.g., New Year's Eve) by the evening date.
 */
function findSpecialNightOverride(
  nightOfDate: string,
  schedule: SavacScheduleData = DEFAULT_SAVAC_SCHEDULE
): SpecialNightOverride | null {
  const periods = schedule.specialPeriods;
  if (!periods?.length) return null;
  for (const period of periods) {
    const match = period.nightOverrides?.find((o) => o.nightOfDate === nightOfDate);
    if (match) return match;
  }
  return null;
}

/**
 * Whether regular Friday/Saturday post-midnight night shuttles operate for the night starting on `nightOfDate`.
 */
function hasRegularNightServiceForNightOf(
  nightOfDate: string,
  schedule: SavacScheduleData = DEFAULT_SAVAC_SCHEDULE
): boolean {
  const special = findSpecialPeriod(nightOfDate, schedule);
  if (special?.replacesRegularNightService) {
    return false;
  }
  const dow = getDayOfWeek(nightOfDate);
  const holiday = getFrenchHolidayName(nightOfDate);
  if (dow === 0 || holiday !== null) {
    return false;
  }
  return dow === 5 || dow === 6;
}

/**
 * Determine which SAVAC service schedule applies on a given Europe/Paris date (YYYY-MM-DD).
 */
export function getServiceDayInfo(
  parisDateStr: string,
  schedule: SavacScheduleData = DEFAULT_SAVAC_SCHEDULE
): ServiceDayInfo {
  const dayOfWeek = getDayOfWeek(parisDateStr);
  const dayName = DAY_NAMES[dayOfWeek];
  const holidayName = getFrenchHolidayName(parisDateStr);
  const prevDate = addCalendarDays(parisDateStr, -1);

  const tonightSpecialNight = findSpecialNightOverride(parisDateStr, schedule);
  const earlyMorningSpecialNight = findSpecialNightOverride(prevDate, schedule);
  const hasNightServiceTonight =
    Boolean(tonightSpecialNight) || hasRegularNightServiceForNightOf(parisDateStr, schedule);
  const hasEarlyMorningNightService =
    Boolean(earlyMorningSpecialNight) || hasRegularNightServiceForNightOf(prevDate, schedule);

  const specialPeriod = findSpecialPeriod(parisDateStr, schedule);
  if (specialPeriod) {
    return {
      parisDate: parisDateStr,
      dayOfWeek,
      dayName,
      serviceType: 'special',
      serviceLabel: specialPeriod.label,
      holidayName,
      activeHubs: [...specialPeriod.activeHubs],
      hasNightServiceTonight,
      hasEarlyMorningNightService,
      specialPeriodId: specialPeriod.id,
      specialPeriodLabel: specialPeriod.label,
      specialPeriodShortLabel: specialPeriod.shortLabel,
      specialPeriodIcon: specialPeriod.icon,
      specialPeriodDateRange: {
        startDate: specialPeriod.startDate,
        endDate: specialPeriod.endDate,
      },
      specialPeriodNote: specialPeriod.note,
    };
  }

  // Sunday OR French public holiday => "Dimanche et jours fériés"
  if (dayOfWeek === 0 || holidayName !== null) {
    return {
      parisDate: parisDateStr,
      dayOfWeek,
      dayName,
      serviceType: 'sunday-holiday',
      serviceLabel: holidayName ? `Bank Holiday (${holidayName})` : 'Sunday Schedule',
      holidayName,
      activeHubs: ['denfert-rochereau'],
      hasNightServiceTonight,
      hasEarlyMorningNightService,
    };
  }

  if (dayOfWeek === 6) {
    return {
      parisDate: parisDateStr,
      dayOfWeek,
      dayName,
      serviceType: 'saturday',
      serviceLabel: 'Saturday Schedule',
      holidayName: null,
      activeHubs: ['denfert-rochereau'],
      hasNightServiceTonight,
      hasEarlyMorningNightService,
    };
  }

  // Monday–Friday (non-holiday)
  return {
    parisDate: parisDateStr,
    dayOfWeek,
    dayName,
    serviceType: 'weekday',
    serviceLabel: 'Weekday Schedule (Mon–Fri)',
    holidayName: null,
    activeHubs: ['pont-de-sevres', 'massy'],
    hasNightServiceTonight,
    hasEarlyMorningNightService,
  };
}

/**
 * Build all SAVAC shuttle departures relevant to a given Europe/Paris date and optional direction,
 * merging any manual daily overrides (cancellations, delays, added shuttles), special periods, and night shuttles.
 */
export function getShuttlesForDay(
  schedule: SavacScheduleData,
  parisDateStr: string,
  direction?: ShuttleDirection,
  override?: DailyScheduleOverride
): ResolvedShuttle[] {
  const serviceInfo = getServiceDayInfo(parisDateStr, schedule);
  const prevDate = addCalendarDays(parisDateStr, -1);
  const specialPeriod = findSpecialPeriod(parisDateStr, schedule);
  const earlyMorningSpecialNight = findSpecialNightOverride(prevDate, schedule);
  const tonightSpecialNight = findSpecialNightOverride(parisDateStr, schedule);
  const results: ResolvedShuttle[] = [];

  const pushEntry = (
    entry: {
      id: string;
      hubId: HubId;
      direction: ShuttleDirection;
      servicePeriod: ResolvedShuttle['servicePeriod'];
      departureTime: string;
      nominalDurationMinutes: number;
    },
    targetDate: string,
    isNightShuttle: boolean,
    isExtra = false,
    extraNote?: string
  ) => {
    if (direction && entry.direction !== direction) return;

    const mod = override?.modifications?.[entry.id];
    const delayMinutes = mod?.delayMinutes ?? 0;
    const cancelled = mod?.cancelled ?? false;
    const { time: effectiveTime, dayOffset } = addMinutesToTime(entry.departureTime, delayMinutes);
    const effectiveDate = dayOffset !== 0 ? addCalendarDays(targetDate, dayOffset) : targetDate;
    const exactDate = parisWallClockToDate(effectiveDate, effectiveTime);

    results.push({
      id: entry.id,
      hubId: entry.hubId,
      hubName: schedule.hubs[entry.hubId]?.name ?? entry.hubId,
      direction: entry.direction,
      servicePeriod: entry.servicePeriod,
      scheduledDepartureTime: entry.departureTime,
      effectiveDepartureTime: effectiveTime,
      departureDate: effectiveDate,
      departureIso: exactDate.toISOString(),
      nominalDurationMinutes: entry.nominalDurationMinutes,
      cancelled,
      delayMinutes,
      isExtra,
      isNightShuttle,
      note: mod?.note ?? extraNote,
    });
  };

  // 1. Early-morning post-midnight shuttles from previous night (special night override OR regular Fri/Sat night)
  if (earlyMorningSpecialNight) {
    for (const entry of earlyMorningSpecialNight.departures) {
      pushEntry(entry, parisDateStr, true, false, earlyMorningSpecialNight.label);
    }
  } else if (hasRegularNightServiceForNightOf(prevDate, schedule)) {
    const nightEntries = schedule.departures.filter(
      (d) => d.servicePeriod === 'friday-saturday-night'
    );
    for (const entry of nightEntries) {
      pushEntry(entry, parisDateStr, true);
    }
  }

  // 2. Main daytime service for today (special period OR weekday / saturday / sunday-holiday)
  const mainEntries = specialPeriod
    ? specialPeriod.departures
    : schedule.departures.filter((d) => d.servicePeriod === serviceInfo.serviceType);
  for (const entry of mainEntries) {
    pushEntry(entry, parisDateStr, false);
  }

  // 3. Tonight's post-midnight night shuttles (special night override OR regular Fri/Sat night)
  if (tonightSpecialNight) {
    const nextDate = addCalendarDays(parisDateStr, 1);
    for (const entry of tonightSpecialNight.departures) {
      pushEntry(
        { ...entry, id: `${entry.id}-tonight` },
        nextDate,
        true,
        false,
        tonightSpecialNight.label
      );
    }
  } else if (hasRegularNightServiceForNightOf(parisDateStr, schedule)) {
    const nextDate = addCalendarDays(parisDateStr, 1);
    const nightEntries = schedule.departures.filter(
      (d) => d.servicePeriod === 'friday-saturday-night'
    );
    for (const entry of nightEntries) {
      pushEntry(
        { ...entry, id: `${entry.id}-tonight` },
        nextDate,
        true
      );
    }
  }

  // 4. User-added extra shuttles for today
  if (override?.extras?.length) {
    for (const extra of override.extras) {
      const hub = schedule.hubs[extra.hubId];
      const nominal = hub ? Math.round((hub.nominalMinMinutes + hub.nominalMaxMinutes) / 2) : 35;
      pushEntry(
        {
          id: extra.id,
          hubId: extra.hubId,
          direction: extra.direction,
          servicePeriod: serviceInfo.serviceType,
          departureTime: extra.departureTime,
          nominalDurationMinutes: nominal,
        },
        parisDateStr,
        false,
        true,
        extra.note
      );
    }
  }

  // Sort chronologically by exact departure instant
  results.sort((a, b) => Date.parse(a.departureIso) - Date.parse(b.departureIso));
  return results;
}

/**
 * Select the next N feasible (non-cancelled) shuttles per hub departing at or after
 * `earliestDepartureMs` (e.g., requestedTime + boardingBuffer).
 */
export function selectCandidateShuttles(
  shuttles: ResolvedShuttle[],
  earliestDepartureMs: number,
  maxPerHub = 2
): ResolvedShuttle[] {
  const byHub = new Map<HubId, ResolvedShuttle[]>();

  for (const s of shuttles) {
    if (s.cancelled) continue;
    const depMs = Date.parse(s.departureIso);
    if (depMs < earliestDepartureMs) continue;

    const list = byHub.get(s.hubId) ?? [];
    if (list.length < maxPerHub) {
      list.push(s);
      byHub.set(s.hubId, list);
    }
  }

  const selected: ResolvedShuttle[] = [];
  for (const list of byHub.values()) {
    selected.push(...list);
  }
  selected.sort((a, b) => Date.parse(a.departureIso) - Date.parse(b.departureIso));
  return selected;
}
