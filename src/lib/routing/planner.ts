import {
  DEFAULT_SAVAC_SCHEDULE,
  getParisDateTimeParts,
  getServiceDayInfo,
  getShuttlesForDay,
  selectCandidateShuttles,
} from '@/lib/savac/schedule';
import type { GeoPoint, HubId, ResolvedShuttle, ShuttleDirection } from '@/lib/savac/types';
import { buildCitymapperDirectionsUrl } from './citymapper';
import { getLiveDrivingDuration, isGoogleMapsLiveConfigured } from './driving';
import { planTransit } from './transitous';
import type {
  PureTransitItinerary,
  RoutePlanRequest,
  RoutePlanResponse,
  RouteVerdict,
  SavacCombinedItinerary,
  TimeType,
  TransitItinerary,
} from './types';

// Realistic transfer buffers at SAVAC hub stops
const CAMPUS_TO_HUB_TRANSFER_BUFFER_SEC = 4 * 60; // 4 min from SAVAC drop-off to Metro/RER platform
const HUB_TO_CAMPUS_BOARDING_BUFFER_SEC = 5 * 60; // 5 min to reach SAVAC pickup stop before departure

// Sanity thresholds so we never surface absurd 5-hour-wait or 3-hour-early SAVAC shuttles
const MAX_DEPART_AT_WAIT_MIN = 90; // In Leave Now / Leave At: don't show shuttles >90 min away
const MAX_DEPART_AT_SLOWER_THAN_PUBLIC_MIN = 45; // Drop SAVAC options >45 min slower than pure public transit when waiting
const MAX_ARRIVE_BY_LOOKBACK_MIN = 210; // In Arrive By: consider shuttles up to 3.5h before target (covers CDG Airport)
const MAX_ARRIVE_BY_EARLY_MIN = 90; // In Arrive By: don't force arriving >90 min too early
const ARRIVE_BY_GRACE_MIN = 2; // Allow up to 2 min rounding grace on target arrival

function formatMinCompact(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem === 0 ? `${h}h` : `${h}h ${rem}m`;
}

function pickBestTransitItinerary(
  itineraries: TransitItinerary[],
  mode: 'earliest-arrival' | 'latest-departure',
  minDepartureMs?: number,
  maxArrivalMs?: number
): TransitItinerary | null {
  const valid = itineraries.filter((it) => {
    if (typeof minDepartureMs === 'number' && Date.parse(it.startTimeIso) < minDepartureMs - 60_000) {
      return false;
    }
    if (typeof maxArrivalMs === 'number' && Date.parse(it.endTimeIso) > maxArrivalMs + ARRIVE_BY_GRACE_MIN * 60_000) {
      return false;
    }
    return true;
  });

  if (valid.length === 0) return null;

  const sorted = [...valid].sort((a, b) => {
    if (mode === 'earliest-arrival') {
      const arrDiff = Date.parse(a.endTimeIso) - Date.parse(b.endTimeIso);
      if (Math.abs(arrDiff) >= 60_000) return arrDiff;
      if (a.transfers !== b.transfers) return a.transfers - b.transfers;
      return a.walkSeconds - b.walkSeconds;
    }
    // Latest departure (leave as late as possible while arriving on time), then fewer transfers
    const depDiff = Date.parse(b.startTimeIso) - Date.parse(a.startTimeIso);
    if (Math.abs(depDiff) >= 60_000) return depDiff;
    if (a.transfers !== b.transfers) return a.transfers - b.transfers;
    return a.walkSeconds - b.walkSeconds;
  });

  return sorted[0];
}

/**
 * Remove dominated public transit options (e.g., routes that both finish later / leave earlier
 * AND require more transfers than another option).
 */
function prunePublicItineraries(
  options: PureTransitItinerary[],
  timeType: TimeType
): PureTransitItinerary[] {
  const kept: PureTransitItinerary[] = [];
  for (const candidate of options) {
    const isDominated = kept.some((better) => {
      if (timeType === 'depart-at') {
        const arrivesEarlierOrSame =
          Date.parse(better.journeyEndIso) <= Date.parse(candidate.journeyEndIso);
        const fewerOrEqualTransfers =
          better.itinerary.transfers <= candidate.itinerary.transfers;
        const shorterOrSameRide =
          better.activeTravelSeconds <= candidate.activeTravelSeconds + 5 * 60;
        return arrivesEarlierOrSame && fewerOrEqualTransfers && shorterOrSameRide;
      } else {
        // arrive-by: better leaves later (or same) AND has fewer/equal transfers
        const leavesLaterOrSame =
          Date.parse(better.journeyStartIso) >= Date.parse(candidate.journeyStartIso);
        const fewerOrEqualTransfers =
          better.itinerary.transfers <= candidate.itinerary.transfers;
        return leavesLaterOrSame && fewerOrEqualTransfers;
      }
    });
    if (!isDominated) {
      kept.push(candidate);
    }
    if (kept.length >= 3) break;
  }
  return kept;
}

/**
 * Select candidate shuttles before targetTimeMs for "Arrive by" mode (latest N per active hub
 * within MAX_ARRIVE_BY_LOOKBACK_MIN before target arrival).
 */
function selectArriveByCandidateShuttles(
  shuttles: ResolvedShuttle[],
  targetArrivalMs: number,
  maxPerHub = 2
): ResolvedShuttle[] {
  const earliestAllowedMs = targetArrivalMs - MAX_ARRIVE_BY_LOOKBACK_MIN * 60_000;
  const latestAllowedMs = targetArrivalMs - 15 * 60_000; // Must at least depart before arrival

  const eligible = shuttles
    .filter((s) => {
      if (s.cancelled) return false;
      const depMs = Date.parse(s.departureIso);
      return depMs >= earliestAllowedMs && depMs <= latestAllowedMs;
    })
    .sort((a, b) => Date.parse(b.departureIso) - Date.parse(a.departureIso)); // Latest first

  const byHub = new Map<HubId, ResolvedShuttle[]>();
  for (const s of eligible) {
    const list = byHub.get(s.hubId) ?? [];
    if (list.length < maxPerHub) {
      list.push(s);
      byHub.set(s.hubId, list);
    }
  }

  const out: ResolvedShuttle[] = [];
  for (const list of byHub.values()) {
    out.push(...list);
  }
  return out;
}

function buildSavacUnavailableReason(params: {
  timeType: TimeType;
  requestedTimeStr: string;
  directionShuttlesToday: ResolvedShuttle[];
  requestedMs: number;
}): string {
  const { timeType, requestedTimeStr, directionShuttlesToday, requestedMs } = params;
  const activeShuttles = directionShuttlesToday.filter((s) => !s.cancelled);

  if (activeShuttles.length === 0) {
    return 'No SAVAC shuttles scheduled today.';
  }

  const nextAfter = activeShuttles.find((s) => Date.parse(s.departureIso) >= requestedMs);
  const lastBefore = [...activeShuttles]
    .reverse()
    .find((s) => Date.parse(s.departureIso) < requestedMs);

  if (timeType === 'arrive-by') {
    if (!lastBefore) {
      return `First SAVAC today is at ${activeShuttles[0].effectiveDepartureTime} (${activeShuttles[0].hubName}).`;
    }
    return `No SAVAC shuttle fits a ${requestedTimeStr} arrival (last earlier: ${lastBefore.effectiveDepartureTime} via ${lastBefore.hubName}).`;
  }

  // depart-at
  if (!nextAfter) {
    return 'No more SAVAC shuttles today.';
  }

  return `Next SAVAC is at ${nextAfter.effectiveDepartureTime} (${nextAfter.hubName}).`;
}

function buildVerdict(params: {
  timeType: TimeType;
  savacOptions: SavacCombinedItinerary[];
  publicTransitOptions: PureTransitItinerary[];
  savacUnavailableReason: string | null;
  requestedTimeStr: string;
}): RouteVerdict {
  const { timeType, savacOptions, publicTransitOptions, savacUnavailableReason, requestedTimeStr } = params;
  const bestSavac = savacOptions[0] ?? null;
  const bestPublic = publicTransitOptions[0] ?? null;

  if (!bestSavac && !bestPublic) {
    return {
      winner: 'none',
      headline: 'No routes found for this time',
      subheadline: savacUnavailableReason ?? 'Try adjusting your time or destination.',
      timeSavedMinutes: 0,
      bestSavacArrivalIso: null,
      bestPublicTransitArrivalIso: null,
      bestSavacHubId: null,
    };
  }

  if (bestSavac && !bestPublic) {
    const depStr = getParisDateTimeParts(new Date(bestSavac.journeyStartIso)).timeStr;
    const arrStr = getParisDateTimeParts(new Date(bestSavac.journeyEndIso)).timeStr;
    return {
      winner: 'savac',
      headline: `Take SAVAC via ${bestSavac.hub.shortName}`,
      subheadline: `Leave at ${depStr} · arrives ${arrStr} (${formatMinCompact(bestSavac.totalElapsedSeconds / 60)}).`,
      timeSavedMinutes: 0,
      bestSavacArrivalIso: bestSavac.journeyEndIso,
      bestPublicTransitArrivalIso: null,
      bestSavacHubId: bestSavac.hub.id,
    };
  }

  if (!bestSavac && bestPublic) {
    const depStr = getParisDateTimeParts(new Date(bestPublic.journeyStartIso)).timeStr;
    const arrStr = getParisDateTimeParts(new Date(bestPublic.journeyEndIso)).timeStr;
    return {
      winner: 'public-transit',
      headline:
        timeType === 'arrive-by'
          ? `Take Pure Public Transit to arrive by ${requestedTimeStr}`
          : 'Take Pure Public Transit',
      subheadline: `Leave at ${depStr} to arrive at ${arrStr} (${formatMinCompact(bestPublic.activeTravelSeconds / 60)}).`,
      timeSavedMinutes: 0,
      bestSavacArrivalIso: null,
      bestPublicTransitArrivalIso: bestPublic.journeyEndIso,
      bestSavacHubId: null,
    };
  }

  // Both SAVAC and Pure Public Transit have valid, realistic options!
  if (timeType === 'arrive-by') {
    // In arrive-by mode, compare how late you can leave (or shorter active travel time)
    const savacDepMs = Date.parse(bestSavac!.journeyStartIso);
    const publicDepMs = Date.parse(bestPublic!.journeyStartIso);
    const leaveLaterMin = Math.round((savacDepMs - publicDepMs) / 60_000);
    const savacDurMin = Math.round(bestSavac!.activeTravelSeconds / 60);
    const publicDurMin = Math.round(bestPublic!.activeTravelSeconds / 60);
    const fasterRideMin = publicDurMin - savacDurMin;

    if (leaveLaterMin >= 2 || (Math.abs(leaveLaterMin) < 2 && fasterRideMin >= 2)) {
      return {
        winner: 'savac',
        headline:
          leaveLaterMin >= 2
            ? `SAVAC via ${bestSavac!.hub.shortName} lets you leave ${leaveLaterMin} min later`
            : `SAVAC via ${bestSavac!.hub.shortName} is fastest (${fasterRideMin} min shorter ride)`,
        subheadline: `Catch the ${bestSavac!.shuttle.effectiveDepartureTime} shuttle (${Math.round(bestSavac!.driving.durationSeconds / 60)} min drive) to arrive at ${getParisDateTimeParts(new Date(bestSavac!.journeyEndIso)).timeStr}.`,
        timeSavedMinutes: Math.max(leaveLaterMin, fasterRideMin, 0),
        bestSavacArrivalIso: bestSavac!.journeyEndIso,
        bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
        bestSavacHubId: bestSavac!.hub.id,
      };
    }

    if (leaveLaterMin <= -2) {
      const saved = Math.abs(leaveLaterMin);
      return {
        winner: 'public-transit',
        headline: `Pure Public Transit lets you leave ${saved} min later`,
        subheadline: `Leave at ${getParisDateTimeParts(new Date(bestPublic!.journeyStartIso)).timeStr} to arrive at ${getParisDateTimeParts(new Date(bestPublic!.journeyEndIso)).timeStr} (vs. ${bestSavac!.shuttle.effectiveDepartureTime} SAVAC shuttle).`,
        timeSavedMinutes: saved,
        bestSavacArrivalIso: bestSavac!.journeyEndIso,
        bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
        bestSavacHubId: bestSavac!.hub.id,
      };
    }

    return {
      winner: 'tie',
      headline: `Tie! SAVAC via ${bestSavac!.hub.shortName} & Public Transit leave at the same time`,
      subheadline: `Both get you there before ${requestedTimeStr}. SAVAC is free for HEC with fewer transfers.`,
      timeSavedMinutes: 0,
      bestSavacArrivalIso: bestSavac!.journeyEndIso,
      bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
      bestSavacHubId: bestSavac!.hub.id,
    };
  }

  // depart-at mode: compare final arrival times
  const savacArrMs = Date.parse(bestSavac!.journeyEndIso);
  const publicArrMs = Date.parse(bestPublic!.journeyEndIso);
  const diffMin = Math.round((publicArrMs - savacArrMs) / 60_000);

  if (diffMin >= 2) {
    return {
      winner: 'savac',
      headline: `SAVAC via ${bestSavac!.hub.shortName} is fastest (saves ${diffMin} min)`,
      subheadline: `Catch the ${bestSavac!.shuttle.effectiveDepartureTime} shuttle (${Math.round(bestSavac!.driving.durationSeconds / 60)} min drive) + Paris transit to arrive at ${getParisDateTimeParts(new Date(bestSavac!.journeyEndIso)).timeStr}.`,
      timeSavedMinutes: diffMin,
      bestSavacArrivalIso: bestSavac!.journeyEndIso,
      bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
      bestSavacHubId: bestSavac!.hub.id,
    };
  }

  if (diffMin <= -2) {
    const saved = Math.abs(diffMin);
    return {
      winner: 'public-transit',
      headline: `Pure Public Transit is faster right now (saves ${saved} min)`,
      subheadline: `Arrives at ${getParisDateTimeParts(new Date(bestPublic!.journeyEndIso)).timeStr} without waiting for the ${bestSavac!.shuttle.effectiveDepartureTime} SAVAC shuttle.`,
      timeSavedMinutes: saved,
      bestSavacArrivalIso: bestSavac!.journeyEndIso,
      bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
      bestSavacHubId: bestSavac!.hub.id,
    };
  }

  return {
    winner: 'tie',
    headline: `Tie! SAVAC via ${bestSavac!.hub.shortName} & Public Transit arrive at the same time`,
    subheadline: `Both arrive around ${getParisDateTimeParts(new Date(bestSavac!.journeyEndIso)).timeStr}. SAVAC saves a transfer and is free for HEC.`,
    timeSavedMinutes: 0,
    bestSavacArrivalIso: bestSavac!.journeyEndIso,
    bestPublicTransitArrivalIso: bestPublic!.journeyEndIso,
    bestSavacHubId: bestSavac!.hub.id,
  };
}

/**
 * Compute and compare SAVAC + Paris Public Transit routes side-by-side against
 * Pure Public Transit routes directly between HEC Campus and anywhere in Paris.
 * Supports both "depart-at" (Leave Now / Leave At) and "arrive-by" (Reach By) modes,
 * filtering out unrealistic SAVAC shuttles when no shuttle runs near the requested time.
 */
export async function planMultimodalRoutes(req: RoutePlanRequest): Promise<RoutePlanResponse> {
  const schedule = req.customSchedule ?? DEFAULT_SAVAC_SCHEDULE;
  const timeType: TimeType = req.timeType === 'arrive-by' ? 'arrive-by' : 'depart-at';
  const warnings: string[] = [];

  const targetDate = new Date(req.departureTimeIso);
  if (Number.isNaN(targetDate.getTime())) {
    throw new Error('Invalid departureTimeIso');
  }
  const targetMs = targetDate.getTime();
  const parisParts = getParisDateTimeParts(targetDate);
  const serviceDay = getServiceDayInfo(parisParts.dateStr);

  const shuttleDirection: ShuttleDirection =
    req.direction === 'campus-to-paris' ? 'campus-to-hub' : 'hub-to-campus';

  const allShuttlesToday = getShuttlesForDay(
    schedule,
    parisParts.dateStr,
    undefined,
    req.todayOverride
  );

  const directionShuttlesToday = allShuttlesToday.filter(
    (s) => s.direction === shuttleDirection
  );

  const upcomingShuttlesToday = directionShuttlesToday.filter(
    (s) => Date.parse(s.departureIso) >= targetMs
  );

  // Select only realistic candidate shuttles for the requested timeType
  let candidateShuttles: ResolvedShuttle[];
  if (timeType === 'arrive-by') {
    candidateShuttles = selectArriveByCandidateShuttles(directionShuttlesToday, targetMs, 2);
  } else {
    // depart-at: strictly cap shuttle wait window so we don't query/show shuttles 5 hours later!
    const maxWindowMin =
      req.direction === 'paris-to-campus'
        ? MAX_DEPART_AT_WAIT_MIN + 45 // account for Paris -> Hub transit time
        : MAX_DEPART_AT_WAIT_MIN;
    const latestReasonableDepMs = targetMs + maxWindowMin * 60_000;
    const withinWindow = directionShuttlesToday.filter(
      (s) => Date.parse(s.departureIso) <= latestReasonableDepMs
    );
    // For campus-to-paris depart-at, the earliest shuttle per active hub always arrives
    // soonest; for paris-to-campus we check up to 2 in case the earliest is unreachable in time.
    const maxPerHub = req.direction === 'paris-to-campus' ? 2 : 1;
    candidateShuttles = selectCandidateShuttles(withinWindow, targetMs, maxPerHub);
  }

  const campusPoint: GeoPoint = schedule.campus;
  const directFrom = req.direction === 'campus-to-paris' ? campusPoint : req.destination;
  const directTo = req.direction === 'campus-to-paris' ? req.destination : campusPoint;

  // 1. Query Pure Public Transit in parallel with SAVAC combined queries
  const pureTransitPromise = planTransit({
    from: directFrom,
    to: directTo,
    timeIso: targetDate.toISOString(),
    arriveBy: timeType === 'arrive-by',
    numItineraries: 4,
  }).catch((err: unknown) => {
    warnings.push(
      `Public transit direct lookup failed: ${err instanceof Error ? err.message : 'unknown error'}`
    );
    return [] as TransitItinerary[];
  });

  // 2. Evaluate each candidate SAVAC shuttle in parallel
  const savacPromises = candidateShuttles.map(
    async (shuttle): Promise<SavacCombinedItinerary | null> => {
      const hub = schedule.hubs[shuttle.hubId];
      if (!hub) return null;

      const hubPoint: GeoPoint = {
        lat: hub.lat,
        lon: hub.lon,
        name: `SAVAC ${hub.name}`,
        address: hub.address,
      };

      const shuttleDepDate = new Date(shuttle.departureIso);
      const shuttleDepMs = shuttleDepDate.getTime();

      const driveOrigin = shuttle.direction === 'campus-to-hub' ? campusPoint : hubPoint;
      const driveDest = shuttle.direction === 'campus-to-hub' ? hubPoint : campusPoint;

      const driving = await getLiveDrivingDuration(
        driveOrigin,
        driveDest,
        shuttleDepDate,
        shuttle.nominalDurationMinutes
      );

      const shuttleEndMs = shuttleDepMs + driving.durationSeconds * 1000;
      const shuttleEndIso = new Date(shuttleEndMs).toISOString();

      try {
        if (req.direction === 'campus-to-paris') {
          // Campus -> Hub via SAVAC, then Hub -> Paris via public transit
          const transitStartMs = shuttleEndMs + CAMPUS_TO_HUB_TRANSFER_BUFFER_SEC * 1000;
          const transitStartIso = new Date(transitStartMs).toISOString();

          const hubToParisItins = await planTransit({
            from: hubPoint,
            to: req.destination,
            timeIso: transitStartIso,
            arriveBy: false,
            numItineraries: 2,
          });

          const bestTransit = pickBestTransitItinerary(
            hubToParisItins,
            'earliest-arrival',
            undefined,
            timeType === 'arrive-by' ? targetMs : undefined
          );
          if (!bestTransit) return null;

          const finalArrivalMs = Date.parse(bestTransit.endTimeIso);

          if (timeType === 'arrive-by') {
            const earlyMin = Math.round((targetMs - finalArrivalMs) / 60_000);
            if (earlyMin < -ARRIVE_BY_GRACE_MIN || earlyMin > MAX_ARRIVE_BY_EARLY_MIN) {
              return null; // Arrives late or way too early
            }
            const activeTravelSeconds = Math.max(
              0,
              Math.round((finalArrivalMs - shuttleDepMs) / 1000)
            );
            return {
              id: `savac-${shuttle.id}`,
              kind: 'savac-combined',
              hub,
              shuttle,
              driving,
              waitSeconds: 0,
              transferBufferSeconds: CAMPUS_TO_HUB_TRANSFER_BUFFER_SEC,
              shuttleStartIso: shuttle.departureIso,
              shuttleEndIso,
              transitLeg: bestTransit,
              journeyStartIso: shuttle.departureIso,
              journeyEndIso: bestTransit.endTimeIso,
              totalElapsedSeconds: activeTravelSeconds,
              activeTravelSeconds,
              earlyArrivalMinutes: Math.max(0, earlyMin),
              citymapperUrl: buildCitymapperDirectionsUrl(hubPoint, req.destination, {
                type: 'depart',
                timeIso: transitStartIso,
              }),
              googleMapsDrivingUrl: driving.googleMapsDirUrl,
            };
          }

          // depart-at
          const waitSeconds = Math.max(0, Math.round((shuttleDepMs - targetMs) / 1000));
          const totalElapsedSeconds = Math.max(0, Math.round((finalArrivalMs - targetMs) / 1000));
          const activeTravelSeconds = Math.max(
            0,
            Math.round((finalArrivalMs - shuttleDepMs) / 1000)
          );

          return {
            id: `savac-${shuttle.id}`,
            kind: 'savac-combined',
            hub,
            shuttle,
            driving,
            waitSeconds,
            transferBufferSeconds: CAMPUS_TO_HUB_TRANSFER_BUFFER_SEC,
            shuttleStartIso: shuttle.departureIso,
            shuttleEndIso,
            transitLeg: bestTransit,
            journeyStartIso: shuttle.departureIso,
            journeyEndIso: bestTransit.endTimeIso,
            totalElapsedSeconds,
            activeTravelSeconds,
            citymapperUrl: buildCitymapperDirectionsUrl(hubPoint, req.destination, {
              type: 'depart',
              timeIso: transitStartIso,
            }),
            googleMapsDrivingUrl: driving.googleMapsDirUrl,
          };
        } else {
          // Paris -> Hub via public transit (arriveBy before shuttle), then Hub -> Campus via SAVAC
          if (timeType === 'arrive-by') {
            const earlyMin = Math.round((targetMs - shuttleEndMs) / 60_000);
            if (earlyMin < -ARRIVE_BY_GRACE_MIN || earlyMin > MAX_ARRIVE_BY_EARLY_MIN) {
              return null;
            }
          }

          const targetHubArrivalMs = shuttleDepMs - HUB_TO_CAMPUS_BOARDING_BUFFER_SEC * 1000;
          if (timeType === 'depart-at' && targetHubArrivalMs <= targetMs) {
            return null;
          }

          const parisToHubItins = await planTransit({
            from: req.destination,
            to: hubPoint,
            timeIso: new Date(targetHubArrivalMs).toISOString(),
            arriveBy: true,
            numItineraries: 3,
          });

          const bestTransit = pickBestTransitItinerary(
            parisToHubItins,
            'latest-departure',
            timeType === 'depart-at' ? targetMs : undefined,
            targetHubArrivalMs
          );
          if (!bestTransit) return null;

          const transitStartMs = Date.parse(bestTransit.startTimeIso);
          const transitEndMs = Date.parse(bestTransit.endTimeIso);
          const hubWaitSeconds = Math.max(0, Math.round((shuttleDepMs - transitEndMs) / 1000));
          const activeTravelSeconds = Math.max(
            0,
            Math.round((shuttleEndMs - transitStartMs) / 1000)
          );

          if (timeType === 'depart-at') {
            const waitBeforeLeavingMin = (transitStartMs - targetMs) / 60_000;
            if (waitBeforeLeavingMin > MAX_DEPART_AT_WAIT_MIN) {
              return null;
            }
          }

          const totalElapsedSeconds =
            timeType === 'arrive-by'
              ? activeTravelSeconds
              : Math.max(0, Math.round((shuttleEndMs - targetMs) / 1000));

          const earlyMin =
            timeType === 'arrive-by'
              ? Math.max(0, Math.round((targetMs - shuttleEndMs) / 60_000))
              : undefined;

          return {
            id: `savac-${shuttle.id}`,
            kind: 'savac-combined',
            hub,
            shuttle,
            driving,
            waitSeconds: hubWaitSeconds,
            transferBufferSeconds: HUB_TO_CAMPUS_BOARDING_BUFFER_SEC,
            shuttleStartIso: shuttle.departureIso,
            shuttleEndIso,
            transitLeg: bestTransit,
            journeyStartIso: bestTransit.startTimeIso,
            journeyEndIso: shuttleEndIso,
            totalElapsedSeconds,
            activeTravelSeconds,
            earlyArrivalMinutes: earlyMin,
            citymapperUrl: buildCitymapperDirectionsUrl(req.destination, hubPoint, {
              type: 'arrive',
              timeIso: new Date(targetHubArrivalMs).toISOString(),
            }),
            googleMapsDrivingUrl: driving.googleMapsDirUrl,
          };
        }
      } catch {
        return null;
      }
    }
  );

  const [rawPureItins, rawSavacResults] = await Promise.all([
    pureTransitPromise,
    Promise.all(savacPromises),
  ]);

  const directCitymapperUrl = buildCitymapperDirectionsUrl(directFrom, directTo, {
    type: timeType === 'arrive-by' ? 'arrive' : 'depart',
    timeIso: targetDate.toISOString(),
  });

  // Filter & rank Pure Public Transit options
  const unfilteredPublic: PureTransitItinerary[] = rawPureItins
    .filter((it) => {
      if (timeType === 'arrive-by') {
        return Date.parse(it.endTimeIso) <= targetMs + ARRIVE_BY_GRACE_MIN * 60_000;
      }
      return true;
    })
    .map((it, idx) => {
      const endMs = Date.parse(it.endTimeIso);
      const totalElapsedSeconds =
        timeType === 'arrive-by'
          ? it.durationSeconds
          : Math.max(0, Math.round((endMs - targetMs) / 1000));
      const earlyArrivalMinutes =
        timeType === 'arrive-by'
          ? Math.max(0, Math.round((targetMs - endMs) / 60_000))
          : undefined;
      return {
        id: `public-${idx}-${it.startTimeIso}`,
        kind: 'pure-transit' as const,
        itinerary: it,
        journeyStartIso: it.startTimeIso,
        journeyEndIso: it.endTimeIso,
        totalElapsedSeconds,
        activeTravelSeconds: it.durationSeconds,
        earlyArrivalMinutes,
        citymapperUrl: directCitymapperUrl,
      };
    })
    .sort((a, b) => {
      if (timeType === 'arrive-by') {
        const depDiff = Date.parse(b.journeyStartIso) - Date.parse(a.journeyStartIso);
        if (Math.abs(depDiff) >= 60_000) return depDiff;
        return a.itinerary.transfers - b.itinerary.transfers;
      }
      const arrDiff = Date.parse(a.journeyEndIso) - Date.parse(b.journeyEndIso);
      if (Math.abs(arrDiff) >= 60_000) return arrDiff;
      return a.itinerary.transfers - b.itinerary.transfers;
    });

  const publicTransitOptions = prunePublicItineraries(unfilteredPublic, timeType);
  const bestPublic = publicTransitOptions[0] ?? null;

  // Filter & rank SAVAC options (dropping options that are absurdly slower than public transit)
  const savacOptions = rawSavacResults
    .filter((item): item is SavacCombinedItinerary => item !== null)
    .filter((item) => {
      if (!bestPublic) return true;
      if (timeType === 'depart-at') {
        const slowerMin =
          (Date.parse(item.journeyEndIso) - Date.parse(bestPublic.journeyEndIso)) / 60_000;
        const waitMin = item.waitSeconds / 60;
        if (slowerMin > MAX_DEPART_AT_SLOWER_THAN_PUBLIC_MIN && waitMin > 20) {
          return false;
        }
      } else {
        // arrive-by: don't show a SAVAC option that forces leaving >90 min earlier than public transit
        const leaveEarlierMin =
          (Date.parse(bestPublic.journeyStartIso) - Date.parse(item.journeyStartIso)) / 60_000;
        if (leaveEarlierMin > 90) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (timeType === 'arrive-by') {
        const depDiff = Date.parse(b.journeyStartIso) - Date.parse(a.journeyStartIso);
        if (Math.abs(depDiff) >= 60_000) return depDiff;
        return a.transitLeg.transfers - b.transitLeg.transfers;
      }
      const arrDiff = Date.parse(a.journeyEndIso) - Date.parse(b.journeyEndIso);
      if (Math.abs(arrDiff) >= 60_000) return arrDiff;
      return a.transitLeg.transfers - b.transitLeg.transfers;
    });

  const savacUnavailableReason =
    savacOptions.length === 0
      ? buildSavacUnavailableReason({
          timeType,
          requestedTimeStr: parisParts.timeStr,
          directionShuttlesToday,
          requestedMs: targetMs,
        })
      : null;

  const verdict = buildVerdict({
    timeType,
    savacOptions,
    publicTransitOptions,
    savacUnavailableReason,
    requestedTimeStr: parisParts.timeStr,
  });

  return {
    requestedDepartureIso: targetDate.toISOString(),
    timeType,
    direction: req.direction,
    destination: req.destination,
    campus: campusPoint,
    serviceDay,
    googleMapsLiveEnabled: isGoogleMapsLiveConfigured(),
    verdict,
    savacOptions,
    savacUnavailableReason,
    publicTransitOptions,
    upcomingShuttlesToday,
    allShuttlesToday,
    warnings,
  };
}
