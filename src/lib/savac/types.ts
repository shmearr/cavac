export type HubId = 'pont-de-sevres' | 'massy' | 'denfert-rochereau';

export type ShuttleDirection = 'campus-to-hub' | 'hub-to-campus';

export type RouteDirection = 'campus-to-paris' | 'paris-to-campus';

export type ServicePeriod =
  | 'weekday'
  | 'saturday'
  | 'sunday-holiday'
  | 'friday-saturday-night'
  | 'special'
  | 'special-night';

export type SpecialPeriodIcon = 'snowflake' | 'sun' | 'calendar';

export interface SpecialNightOverride {
  /** Europe/Paris calendar date (YYYY-MM-DD) of the evening before post-midnight departures (e.g. '2026-12-31' for Jan 1 early-morning shuttles). */
  nightOfDate: string;
  label: string;
  departures: SavacDepartureEntry[];
}

export interface SpecialSchedulePeriod {
  id: string;
  label: string;
  shortLabel: string;
  icon?: SpecialPeriodIcon;
  startDate: string; // Inclusive YYYY-MM-DD in Europe/Paris
  endDate: string; // Inclusive YYYY-MM-DD in Europe/Paris
  activeHubs: HubId[];
  replacesRegularNightService?: boolean;
  note?: string;
  departures: SavacDepartureEntry[];
  nightOverrides?: SpecialNightOverride[];
}

export interface GeoPoint {
  lat: number;
  lon: number;
  name: string;
  address?: string;
}

export interface SavacHub {
  id: HubId;
  name: string;
  shortName: string;
  address: string;
  stopNote: string;
  lat: number;
  lon: number;
  googleMapsUrl: string;
  transitConnections: string[];
  nominalMinMinutes: number;
  nominalMaxMinutes: number;
}

export interface SavacDepartureEntry {
  id: string;
  hubId: HubId;
  servicePeriod: ServicePeriod;
  direction: ShuttleDirection;
  departureTime: string; // HH:MM in Europe/Paris
  nominalArrivalTime?: string; // HH:MM if explicitly stated in PDF
  nominalDurationMinutes: number; // default/fallback duration in minutes
}

export interface SavacScheduleData {
  version: string;
  sourceName: string;
  updatedAt: string;
  campus: GeoPoint;
  hubs: Record<HubId, SavacHub>;
  departures: SavacDepartureEntry[];
  specialPeriods?: SpecialSchedulePeriod[];
}

export interface DepartureOverride {
  departureId: string;
  cancelled?: boolean;
  delayMinutes?: number;
  note?: string;
}

export interface ExtraShuttleOverride {
  id: string;
  hubId: HubId;
  direction: ShuttleDirection;
  departureTime: string; // HH:MM
  note?: string;
}

export interface DailyScheduleOverride {
  date: string; // YYYY-MM-DD in Europe/Paris
  modifications: Record<string, DepartureOverride>;
  extras: ExtraShuttleOverride[];
}

export type OverridesByDate = Record<string, DailyScheduleOverride>;

export interface ServiceDayInfo {
  parisDate: string; // YYYY-MM-DD
  dayOfWeek: number; // 0 = Sun ... 6 = Sat
  dayName: string;
  serviceType: 'weekday' | 'saturday' | 'sunday-holiday' | 'special';
  serviceLabel: string;
  holidayName: string | null;
  activeHubs: HubId[];
  hasNightServiceTonight: boolean; // Fri night, Sat night, or special night override post-midnight return
  hasEarlyMorningNightService: boolean; // Early-morning post-midnight return from previous night
  specialPeriodId?: string;
  specialPeriodLabel?: string;
  specialPeriodShortLabel?: string;
  specialPeriodIcon?: SpecialPeriodIcon;
  specialPeriodDateRange?: { startDate: string; endDate: string };
  specialPeriodNote?: string;
}

export interface ResolvedShuttle {
  id: string;
  hubId: HubId;
  hubName: string;
  direction: ShuttleDirection;
  servicePeriod: ServicePeriod;
  scheduledDepartureTime: string; // HH:MM
  effectiveDepartureTime: string; // HH:MM (after delay)
  departureDate: string; // YYYY-MM-DD in Europe/Paris (may be +1 day for night shuttles)
  departureIso: string; // UTC ISO string for exact instant
  nominalDurationMinutes: number;
  cancelled: boolean;
  delayMinutes: number;
  isExtra: boolean;
  isNightShuttle: boolean;
  note?: string;
}
