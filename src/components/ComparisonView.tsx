'use client';

import { useEffect, useState } from 'react';
import type { RoutePlanResponse } from '@/lib/routing/types';
import { formatParisTime } from '@/lib/ui/format';
import { PureTransitItineraryCard, SavacItineraryCard } from './ItineraryCard';
import { AlertTriangle, Bus, CheckCircle2, Snowflake, TrainFront } from 'lucide-react';

interface ComparisonViewProps {
  data: RoutePlanResponse;
  onOpenSavacManager: () => void;
}

export function ComparisonView({ data, onOpenSavacManager }: ComparisonViewProps) {
  const bestSavac = data.savacOptions[0] ?? null;
  const bestPublic = data.publicTransitOptions[0] ?? null;
  const isArriveBy = data.timeType === 'arrive-by';

  // On mobile (< lg), auto-select the winning tab so the best routes appear immediately without scrolling
  const defaultMobileTab: 'savac' | 'public' =
    data.verdict.winner === 'public-transit' || data.savacOptions.length === 0
      ? 'public'
      : 'savac';

  const [mobileTab, setMobileTab] = useState<'savac' | 'public'>(defaultMobileTab);

  useEffect(() => {
    setMobileTab(
      data.verdict.winner === 'public-transit' || data.savacOptions.length === 0
        ? 'public'
        : 'savac'
    );
  }, [data.requestedDepartureIso, data.destination.name, data.direction, data.timeType, data.verdict.winner, data.savacOptions.length]);

  const bestSavacMetricMs = bestSavac
    ? Date.parse(isArriveBy ? bestSavac.journeyStartIso : bestSavac.journeyEndIso)
    : null;
  const bestPublicMetricMs = bestPublic
    ? Date.parse(isArriveBy ? bestPublic.journeyStartIso : bestPublic.journeyEndIso)
    : null;

  const verdictStyle =
    data.verdict.winner === 'savac' || data.verdict.winner === 'tie'
      ? 'border-[#003366]/25 bg-gradient-to-r from-[#003366] to-[#0b4b8a] text-white'
      : data.verdict.winner === 'public-transit'
        ? 'border-emerald-700/20 bg-gradient-to-r from-emerald-700 to-teal-700 text-white'
        : 'border-slate-200 bg-white text-slate-900';

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Smart Verdict Banner */}
      <div className={`rounded-2xl border p-4 sm:p-5 shadow-sm ${verdictStyle}`}>
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3.5 sm:gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider opacity-85">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Recommended Route</span>
            </div>
            <h2 className="text-base sm:text-xl font-extrabold tracking-tight leading-snug">
              {data.verdict.headline}
            </h2>
            <p className="text-xs sm:text-sm opacity-90">{data.verdict.subheadline}</p>
          </div>

          {(bestSavac || bestPublic) && (
            <div className="grid grid-cols-2 sm:flex gap-2.5 shrink-0">
              {bestSavac && (
                <div className="rounded-xl bg-white/15 px-3 py-2 text-left sm:text-right">
                  <div className="text-[10px] font-semibold uppercase opacity-80">
                    {isArriveBy ? 'Best SAVAC (Leave)' : 'Best SAVAC (Arr.)'}
                  </div>
                  <div className="text-base sm:text-lg font-extrabold">
                    {formatParisTime(
                      isArriveBy ? bestSavac.journeyStartIso : bestSavac.journeyEndIso
                    )}
                  </div>
                </div>
              )}
              {bestPublic && (
                <div className="rounded-xl bg-white/15 px-3 py-2 text-left sm:text-right">
                  <div className="text-[10px] font-semibold uppercase opacity-80">
                    {isArriveBy ? 'Best Public (Leave)' : 'Best Public (Arr.)'}
                  </div>
                  <div className="text-base sm:text-lg font-extrabold">
                    {formatParisTime(
                      isArriveBy ? bestPublic.journeyStartIso : bestPublic.journeyEndIso
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {data.warnings.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 space-y-1">
          {data.warnings.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      {/* Mobile Tab Switcher (hidden on lg+ where both columns render side-by-side) */}
      <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('savac')}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
            mobileTab === 'savac'
              ? 'bg-[#003366] text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Bus className="h-4 w-4 shrink-0" />
          <span>SAVAC ({data.savacOptions.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('public')}
          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition ${
            mobileTab === 'public'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <TrainFront className="h-4 w-4 shrink-0" />
          <span>Public Transit ({data.publicTransitOptions.length})</span>
        </button>
      </div>

      {/* Side-by-Side Comparison Columns on Desktop / Tabbed on Mobile */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 lg:items-start">
        {/* LEFT COLUMN: SAVAC + Paris Public Transit */}
        <section
          className={`space-y-3.5 ${mobileTab === 'savac' ? 'block' : 'hidden lg:block'}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#003366] text-white">
                <Bus className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900">
                  SAVAC Shuttle + Paris Transit
                </h3>
                <p className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                  {data.serviceDay.serviceType === 'special' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[11px] font-bold text-sky-800 border border-sky-200">
                      {data.serviceDay.specialPeriodIcon === 'snowflake' && (
                        <Snowflake className="h-3 w-3 shrink-0 text-sky-600" />
                      )}
                      {data.serviceDay.specialPeriodShortLabel ?? data.serviceDay.serviceLabel}
                    </span>
                  ) : (
                    <span>
                      {data.serviceDay.serviceType === 'weekday'
                        ? 'Weekday'
                        : data.serviceDay.serviceType === 'saturday'
                          ? 'Saturday'
                          : data.serviceDay.holidayName
                            ? 'Bank holiday'
                            : 'Sunday'}
                    </span>
                  )}
                  <span>·</span>
                  <span>
                    {data.serviceDay.activeHubs
                      .map((h) =>
                        h === 'pont-de-sevres'
                          ? 'Pont de Sèvres'
                          : h === 'massy'
                            ? 'Massy'
                            : 'Denfert'
                      )
                      .join(' & ')}
                  </span>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenSavacManager}
              className="min-h-[38px] shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[#003366] hover:bg-blue-50"
            >
              Timetable
            </button>
          </div>

          {data.savacOptions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-2.5">
              <Bus className="mx-auto h-7 w-7 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">
                No SAVAC shuttle fits this time
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto">
                {data.savacUnavailableReason ??
                  `No SAVAC shuttle matches your requested time on ${data.serviceDay.parisDate}.`}
              </p>
              <button
                type="button"
                onClick={onOpenSavacManager}
                className="mt-1 inline-flex min-h-[42px] items-center rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                View Today’s SAVAC Timetable
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {data.savacOptions.map((option, idx) => {
                const deltaVsPublic =
                  bestPublicMetricMs !== null
                    ? isArriveBy
                      ? Math.round(
                          (bestPublicMetricMs - Date.parse(option.journeyStartIso)) / 60_000
                        )
                      : Math.round(
                          (Date.parse(option.journeyEndIso) - bestPublicMetricMs) / 60_000
                        )
                    : null;
                return (
                  <SavacItineraryCard
                    key={option.id}
                    option={option}
                    direction={data.direction}
                    destinationName={data.destination.name}
                    timeType={data.timeType}
                    isOverallBest={
                      idx === 0 &&
                      (data.verdict.winner === 'savac' || data.verdict.winner === 'tie')
                    }
                    deltaVsBestPublicMin={deltaVsPublic}
                  />
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Pure Public Transit (No SAVAC) */}
        <section
          className={`space-y-3.5 ${mobileTab === 'public' ? 'block' : 'hidden lg:block'}`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                <TrainFront className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Pure Public Transit (No SAVAC)
                </h3>
                <p className="text-xs text-slate-500">
                  Direct from HEC via Bus, RER &amp; Metro
                </p>
              </div>
            </div>
            <span className="min-h-[38px] inline-flex items-center shrink-0 text-xs font-medium text-slate-400">
              {data.publicTransitOptions.length} option
              {data.publicTransitOptions.length === 1 ? '' : 's'}
            </span>
          </div>

          {data.publicTransitOptions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center space-y-2">
              <TrainFront className="mx-auto h-7 w-7 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">
                No direct public transit itineraries returned
              </p>
              <p className="text-xs text-slate-500">
                Try a slightly different time or check Citymapper directly.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {data.publicTransitOptions.map((option, idx) => {
                const deltaVsSavac =
                  bestSavacMetricMs !== null
                    ? isArriveBy
                      ? Math.round(
                          (bestSavacMetricMs - Date.parse(option.journeyStartIso)) / 60_000
                        )
                      : Math.round(
                          (Date.parse(option.journeyEndIso) - bestSavacMetricMs) / 60_000
                        )
                    : null;
                return (
                  <PureTransitItineraryCard
                    key={option.id}
                    option={option}
                    timeType={data.timeType}
                    isOverallBest={idx === 0 && data.verdict.winner === 'public-transit'}
                    deltaVsBestSavacMin={deltaVsSavac}
                  />
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
