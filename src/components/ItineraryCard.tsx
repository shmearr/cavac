'use client';

import { useState } from 'react';
import type {
  PureTransitItinerary,
  SavacCombinedItinerary,
  TimeType,
  TransitLeg,
} from '@/lib/routing/types';
import type { RouteDirection } from '@/lib/savac/types';
import {
  formatDistanceKm,
  formatDuration,
  formatParisTime,
} from '@/lib/ui/format';
import { SavacShuttlePill, TransitLinePill } from './TransitLinePill';
import {
  ArrowRight,
  Bus,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Footprints,
  MapPin,
  Sparkles,
} from 'lucide-react';

function renderLegTimeline(legs: TransitLeg[]) {
  return (
    <div className="space-y-2.5">
      {legs.map((leg, i) => {
        const isWalk = leg.mode === 'WALK';
        return (
          <div key={`${leg.startTimeIso}-${i}`} className="flex items-start gap-3 text-xs">
            <div className="w-12 shrink-0 pt-0.5 text-right font-mono font-semibold text-slate-600">
              {formatParisTime(leg.startTimeIso)}
            </div>
            <div className="relative flex flex-col items-center self-stretch">
              <span
                className={`mt-1 h-2.5 w-2.5 rounded-full border-2 ${
                  isWalk
                    ? 'border-slate-400 bg-white'
                    : 'border-[#003366] bg-[#003366]'
                }`}
              />
              {i < legs.length - 1 && (
                <span className="my-0.5 w-0.5 flex-1 bg-slate-200" />
              )}
            </div>
            <div className="min-w-0 flex-1 pb-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <TransitLinePill leg={leg} compact />
                <span className="font-semibold text-slate-800 truncate">
                  {isWalk
                    ? `Walk to ${leg.toName}`
                    : `${leg.fromName} → ${leg.toName}`}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                <span>{formatDuration(leg.durationSeconds)}</span>
                {leg.headsign && <span>· Dir. {leg.headsign}</span>}
                {typeof leg.intermediateStopsCount === 'number' &&
                  leg.intermediateStopsCount > 0 && (
                    <span>· {leg.intermediateStopsCount + 1} stops</span>
                  )}
                {leg.distanceMeters && isWalk && (
                  <span>· {formatDistanceKm(leg.distanceMeters)}</span>
                )}
                <span className="font-mono text-slate-400">
                  arr. {formatParisTime(leg.endTimeIso)}
                </span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

interface SavacCardProps {
  option: SavacCombinedItinerary;
  direction: RouteDirection;
  destinationName: string;
  timeType: TimeType;
  isOverallBest: boolean;
  deltaVsBestPublicMin: number | null;
}

export function SavacItineraryCard({
  option,
  direction,
  destinationName,
  timeType,
  isOverallBest,
  deltaVsBestPublicMin,
}: SavacCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isArriveBy = timeType === 'arrive-by';
  const shortDest = destinationName.split(' – ')[0];

  const nonWalkLegs = option.transitLeg.legs.filter((l) => l.mode !== 'WALK');
  const driveMin = Math.round(option.driving.durationSeconds / 60);
  const trafficDelayMin = Math.round(option.driving.trafficDelaySeconds / 60);
  const waitMin = Math.round(option.waitSeconds / 60);

  const trafficDotClass =
    option.driving.trafficLevel === 'heavy'
      ? 'bg-rose-500'
      : option.driving.trafficLevel === 'moderate'
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const trafficTextClass =
    option.driving.trafficLevel === 'heavy'
      ? 'text-rose-700'
      : option.driving.trafficLevel === 'moderate'
        ? 'text-amber-700'
        : 'text-emerald-700';

  return (
    <div
      className={`rounded-2xl border bg-white transition shadow-xs hover:shadow-md ${
        isOverallBest
          ? 'border-[#003366] ring-2 ring-[#003366]/10'
          : 'border-slate-200'
      }`}
    >
      <div className="p-4 sm:p-5">
        {/* Top Row: Transit Line Badges (left) + Duration & Arrival (right) */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            {/* Optional single status line (plain text, only Best gets a subtle pill) */}
            {(isOverallBest ||
              option.shuttle.isNightShuttle ||
              (deltaVsBestPublicMin !== null && Math.abs(deltaVsBestPublicMin) >= 2)) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {isOverallBest && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#003366] px-2 py-0.5 text-[11px] font-bold text-white">
                    <Sparkles className="h-3 w-3 text-amber-300" />
                    Best
                  </span>
                )}
                {option.shuttle.isNightShuttle && (
                  <span className="font-semibold text-indigo-700">Night shuttle</span>
                )}
                {deltaVsBestPublicMin !== null && deltaVsBestPublicMin <= -2 && (
                  <span className="font-semibold text-emerald-700">
                    {isArriveBy
                      ? `Leave ${Math.abs(deltaVsBestPublicMin)}m later`
                      : `${Math.abs(deltaVsBestPublicMin)}m faster`}
                  </span>
                )}
                {deltaVsBestPublicMin !== null && deltaVsBestPublicMin >= 2 && (
                  <span className="font-medium text-slate-500">
                    {isArriveBy
                      ? `Leave ${deltaVsBestPublicMin}m earlier`
                      : `+${deltaVsBestPublicMin}m vs. public`}
                  </span>
                )}
              </div>
            )}

            {/* Route Line Badges (attach arrows to the start of following badges so arrows never dangle) */}
            <div className="flex flex-wrap items-center gap-1.5">
              {direction === 'campus-to-paris' ? (
                <>
                  <SavacShuttlePill hubShortName={option.hub.shortName} />
                  {nonWalkLegs.map((leg, idx) => (
                    <span
                      key={`${leg.startTimeIso}-${idx}`}
                      className="inline-flex items-center gap-1.5"
                    >
                      <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                      <TransitLinePill leg={leg} />
                    </span>
                  ))}
                </>
              ) : (
                <>
                  {nonWalkLegs.map((leg, idx) => (
                    <span
                      key={`${leg.startTimeIso}-${idx}`}
                      className="inline-flex items-center gap-1.5"
                    >
                      {idx > 0 && <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />}
                      <TransitLinePill leg={leg} />
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1.5">
                    {nonWalkLegs.length > 0 && (
                      <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />
                    )}
                    <SavacShuttlePill hubShortName={option.hub.shortName} />
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="text-xl font-extrabold tracking-tight text-slate-900">
              {formatDuration(option.totalElapsedSeconds)}
            </div>
            <div className="text-xs font-medium text-slate-500">
              {isArriveBy ? (
                <>
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyStartIso)}
                  </span>{' '}
                  →{' '}
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyEndIso)}
                  </span>
                </>
              ) : (
                <>
                  Arrives{' '}
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyEndIso)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Clean SAVAC Shuttle Ride Box (no pills, plain typography + subtle traffic dot) */}
        <div className="mt-3.5 rounded-xl bg-slate-50 px-3 py-2.5 border border-slate-100 space-y-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 min-w-0">
              <Bus className="h-3.5 w-3.5 text-[#003366] shrink-0" />
              <span className="font-bold text-slate-900 shrink-0">
                {option.shuttle.effectiveDepartureTime} → {formatParisTime(option.shuttleEndIso)}
              </span>
              <span className="text-slate-500 truncate">
                {direction === 'campus-to-paris'
                  ? `HEC → ${option.hub.shortName}`
                  : `${option.hub.shortName} → HEC`}
              </span>
            </div>
            {waitMin > 0 && direction === 'campus-to-paris' && (
              <span className="shrink-0 text-[11px] font-medium text-slate-500">
                {waitMin}m wait
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${trafficDotClass}`} />
              <span className={`font-semibold ${trafficTextClass}`}>
                {driveMin} min drive
                {trafficDelayMin >= 3 ? ` (+${trafficDelayMin}m traffic)` : ''}
              </span>
              <span className="whitespace-nowrap text-slate-500">
                ·{' '}
                {option.driving.source === 'google-maps-live'
                  ? 'Live · Powered by Google'
                  : 'Est. traffic'}
              </span>
            </div>
            <a
              href={option.googleMapsDrivingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[30px] items-center gap-1 font-semibold text-blue-700 hover:underline"
            >
              Google Maps traffic
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {/* Secondary stats row */}
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <span className="whitespace-nowrap">
              Leave{' '}
              <strong className="text-slate-700">
                {direction === 'campus-to-paris'
                  ? option.shuttle.effectiveDepartureTime
                  : formatParisTime(option.transitLeg.startTimeIso)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Footprints className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              {formatDuration(option.transitLeg.walkSeconds)}
            </span>
            <span className="whitespace-nowrap">
              {option.transitLeg.transfers === 0
                ? 'Direct'
                : `${option.transitLeg.transfers} transfer${option.transitLeg.transfers > 1 ? 's' : ''}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-semibold text-[#003366] hover:bg-blue-50"
          >
            {expanded ? 'Hide' : 'Steps'}
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Expandable Step-by-Step Timeline */}
        {expanded && (
          <div className="mt-3.5 border-t border-slate-100 pt-3.5 space-y-4">
            {direction === 'campus-to-paris' && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#003366]">
                  <span>
                    1. Board SAVAC at HEC Campus ({option.shuttle.effectiveDepartureTime})
                  </span>
                  <span>{driveMin} min</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Drop-off at <strong>{option.hub.name}</strong> ({option.hub.stopNote}, est. arrival{' '}
                  {formatParisTime(option.shuttleEndIso)}).
                </p>
              </div>
            )}

            <div>
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {direction === 'campus-to-paris'
                  ? `2. Transit (${option.hub.shortName} → ${shortDest})`
                  : `1. Transit (${shortDest} → ${option.hub.shortName})`}
              </div>
              {renderLegTimeline(option.transitLeg.legs)}
            </div>

            {direction === 'paris-to-campus' && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#003366]">
                  <span>
                    2. Board SAVAC at {option.hub.name} ({option.shuttle.effectiveDepartureTime})
                  </span>
                  <span>{driveMin} min</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600">
                  Pickup: {option.hub.stopNote}. Arrives HEC Campus around{' '}
                  <strong>{formatParisTime(option.shuttleEndIso)}</strong>.
                </p>
              </div>
            )}
          </div>
        )}

        {/* Action Buttons: Citymapper + SAVAC Stop Pin */}
        <div className="mt-3.5 flex items-stretch gap-2 pt-3 border-t border-slate-100">
          <a
            href={option.citymapperUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#00B140] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#009435] active:bg-[#007c2c]"
          >
            <span className="truncate">
              Open{' '}
              {direction === 'campus-to-paris'
                ? `${option.hub.shortName} → ${shortDest}`
                : `${shortDest} → ${option.hub.shortName}`}{' '}
              in Citymapper
            </span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
          <a
            href={option.hub.googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 active:bg-slate-100"
            title={option.hub.address}
          >
            <MapPin className="h-3.5 w-3.5 text-[#003366]" />
            <span>Stop</span>
          </a>
        </div>
      </div>
    </div>
  );
}

interface PureTransitCardProps {
  option: PureTransitItinerary;
  timeType: TimeType;
  isOverallBest: boolean;
  deltaVsBestSavacMin: number | null;
}

export function PureTransitItineraryCard({
  option,
  timeType,
  isOverallBest,
  deltaVsBestSavacMin,
}: PureTransitCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isArriveBy = timeType === 'arrive-by';
  const nonWalkLegs = option.itinerary.legs.filter((l) => l.mode !== 'WALK');

  return (
    <div
      className={`rounded-2xl border bg-white transition shadow-xs hover:shadow-md ${
        isOverallBest
          ? 'border-emerald-600 ring-2 ring-emerald-500/15'
          : 'border-slate-200'
      }`}
    >
      <div className="p-4 sm:p-5">
        {/* Top Row: Transit Line Badges (left) + Duration & Arrival (right) */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            {(isOverallBest ||
              (deltaVsBestSavacMin !== null && Math.abs(deltaVsBestSavacMin) >= 2)) && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {isOverallBest && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                    <Sparkles className="h-3 w-3 text-amber-200" />
                    Fastest
                  </span>
                )}
                {deltaVsBestSavacMin !== null && deltaVsBestSavacMin <= -2 && (
                  <span className="font-semibold text-emerald-700">
                    {isArriveBy
                      ? `Leave ${Math.abs(deltaVsBestSavacMin)}m later`
                      : `${Math.abs(deltaVsBestSavacMin)}m faster than SAVAC`}
                  </span>
                )}
                {deltaVsBestSavacMin !== null && deltaVsBestSavacMin >= 2 && (
                  <span className="font-medium text-rose-600">
                    {isArriveBy
                      ? `Leave ${deltaVsBestSavacMin}m earlier`
                      : `+${deltaVsBestSavacMin}m slower`}
                  </span>
                )}
              </div>
            )}

            {/* Route Line Badges */}
            <div className="flex flex-wrap items-center gap-1.5">
              {nonWalkLegs.length === 0 ? (
                <TransitLinePill leg={option.itinerary.legs[0]} />
              ) : (
                nonWalkLegs.map((leg, idx) => (
                  <span
                    key={`${leg.startTimeIso}-${idx}`}
                    className="inline-flex items-center gap-1.5"
                  >
                    {idx > 0 && <ArrowRight className="h-3 w-3 shrink-0 text-slate-300" />}
                    <TransitLinePill leg={leg} />
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div className="text-xl font-extrabold tracking-tight text-slate-900">
              {formatDuration(option.totalElapsedSeconds)}
            </div>
            <div className="text-xs font-medium text-slate-500">
              {isArriveBy ? (
                <>
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyStartIso)}
                  </span>{' '}
                  →{' '}
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyEndIso)}
                  </span>
                </>
              ) : (
                <>
                  Arrives{' '}
                  <span className="font-bold text-slate-800">
                    {formatParisTime(option.journeyEndIso)}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Stats row */}
        <div className="mt-3 flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
            <span className="whitespace-nowrap">
              Leave{' '}
              <strong className="text-slate-700">
                {formatParisTime(option.journeyStartIso)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <Footprints className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
              {formatDuration(option.itinerary.walkSeconds)}
            </span>
            <span className="whitespace-nowrap">
              {option.itinerary.transfers} transfer
              {option.itinerary.transfers === 1 ? '' : 's'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 py-1 font-semibold text-slate-700 hover:bg-slate-100"
          >
            {expanded ? 'Hide' : 'Steps'}
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {expanded && (
          <div className="mt-3.5 border-t border-slate-100 pt-3.5">
            {renderLegTimeline(option.itinerary.legs)}
          </div>
        )}

        <div className="mt-3.5 pt-3 border-t border-slate-100">
          <a
            href={option.citymapperUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#00B140] px-3.5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#009435] active:bg-[#007c2c]"
          >
            <span>Open Full Route in Citymapper</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        </div>
      </div>
    </div>
  );
}
