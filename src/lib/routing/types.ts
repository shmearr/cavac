import type {
  DailyScheduleOverride,
  GeoPoint,
  HubId,
  ResolvedShuttle,
  RouteDirection,
  SavacHub,
  SavacScheduleData,
  ServiceDayInfo,
} from '@/lib/savac/types';

export interface PlaceSuggestion {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
  kind: 'station' | 'address' | 'place';
  source: 'transitous' | 'ban' | 'photon' | 'preset';
  category?: string;
}

export type TransitMode =
  | 'WALK'
  | 'SUBWAY'
  | 'REGIONAL_RAIL'
  | 'RAIL'
  | 'TRAM'
  | 'BUS'
  | 'FERRY'
  | 'OTHER';

export interface TransitLeg {
  mode: TransitMode;
  fromName: string;
  toName: string;
  startTimeIso: string;
  endTimeIso: string;
  durationSeconds: number;
  distanceMeters?: number;
  routeShortName?: string;
  routeLongName?: string;
  headsign?: string;
  routeColor?: string; // hex without # or with #
  routeTextColor?: string;
  agencyName?: string;
  intermediateStopsCount?: number;
}

export interface TransitItinerary {
  startTimeIso: string;
  endTimeIso: string;
  durationSeconds: number;
  walkSeconds: number;
  transfers: number;
  legs: TransitLeg[];
}

export type DrivingDurationSource = 'google-maps-live' | 'paris-traffic-model' | 'pdf-fallback';

export interface DrivingDurationEstimate {
  durationSeconds: number;
  staticDurationSeconds: number;
  trafficDelaySeconds: number;
  distanceMeters: number;
  source: DrivingDurationSource;
  trafficLevel: 'light' | 'moderate' | 'heavy' | 'unknown';
  googleMapsDirUrl: string;
  sourceLabel: string;
}

export type TimeType = 'depart-at' | 'arrive-by';

export interface SavacCombinedItinerary {
  id: string;
  kind: 'savac-combined';
  hub: SavacHub;
  shuttle: ResolvedShuttle;
  driving: DrivingDurationEstimate;
  /** Time spent waiting before boarding (at campus for campus->paris, or at hub before shuttle for paris->campus) */
  waitSeconds: number;
  /** Transfer buffer seconds between shuttle stop and Paris transit */
  transferBufferSeconds: number;
  /** Actual SAVAC ride start/end timestamps based on live car driving duration */
  shuttleStartIso: string;
  shuttleEndIso: string;
  /** The Paris public transit leg (Hub -> Paris or Paris -> Hub) */
  transitLeg: TransitItinerary;
  /** Door-to-door start (actual first departure) and final arrival */
  journeyStartIso: string;
  journeyEndIso: string;
  /** Total elapsed time (depart-at: from requested time to arrival; arrive-by: active travel time from departure to arrival) */
  totalElapsedSeconds: number;
  /** Active travel time excluding initial wait for shuttle */
  activeTravelSeconds: number;
  /** In arrive-by mode, how many minutes before target arrival time this route arrives */
  earlyArrivalMinutes?: number;
  /** Citymapper URL for the Paris public transit portion (Hub ↔ Paris) */
  citymapperUrl: string;
  /** Google Maps live driving URL for the SAVAC leg */
  googleMapsDrivingUrl: string;
}

export interface PureTransitItinerary {
  id: string;
  kind: 'pure-transit';
  itinerary: TransitItinerary;
  journeyStartIso: string;
  journeyEndIso: string;
  /** Total elapsed time (depart-at: from requested time to arrival; arrive-by: active travel time) */
  totalElapsedSeconds: number;
  /** Active transit + walk time */
  activeTravelSeconds: number;
  /** In arrive-by mode, how many minutes before target arrival time this route arrives */
  earlyArrivalMinutes?: number;
  /** Citymapper URL for the full HEC Campus ↔ Paris journey */
  citymapperUrl: string;
}

export interface RouteVerdict {
  winner: 'savac' | 'public-transit' | 'tie' | 'none';
  headline: string;
  subheadline: string;
  timeSavedMinutes: number;
  bestSavacArrivalIso: string | null;
  bestPublicTransitArrivalIso: string | null;
  bestSavacHubId: HubId | null;
}

export interface RoutePlanRequest {
  destination: GeoPoint;
  direction: RouteDirection;
  departureTimeIso: string; // exact instant (UTC ISO): departure time for depart-at, target arrival time for arrive-by
  timeType?: TimeType;
  customSchedule?: SavacScheduleData;
  todayOverride?: DailyScheduleOverride;
}

export interface RoutePlanResponse {
  requestedDepartureIso: string;
  timeType: TimeType;
  direction: RouteDirection;
  destination: GeoPoint;
  campus: GeoPoint;
  serviceDay: ServiceDayInfo;
  googleMapsLiveEnabled: boolean;
  verdict: RouteVerdict;
  savacOptions: SavacCombinedItinerary[];
  savacUnavailableReason: string | null;
  publicTransitOptions: PureTransitItinerary[];
  upcomingShuttlesToday: ResolvedShuttle[];
  allShuttlesToday: ResolvedShuttle[];
  warnings: string[];
}
