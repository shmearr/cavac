'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaceSuggestion, RoutePlanResponse, TimeType } from '@/lib/routing/types';
import {
  DEFAULT_SAVAC_SCHEDULE,
  getParisDateTimeParts,
  getServiceDayInfo,
  getShuttlesForDay,
  parisWallClockToDate,
} from '@/lib/savac/schedule';
import type { RouteDirection } from '@/lib/savac/types';
import { POPULAR_PARIS_PLACES } from '@/lib/ui/format';
import { CaVacLogo } from './CaVacLogo';
import { ComparisonView } from './ComparisonView';
import { DestinationSearch } from './DestinationSearch';
import { SavacManagerModal } from './SavacManagerModal';
import {
  ArrowLeftRight,
  ArrowUpDown,
  Calendar,
  Clock,
  Loader2,
  MapPin,
  RefreshCw,
  Snowflake,
  Sparkles,
} from 'lucide-react';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{2}:\d{2}$/;

interface RoutePlannerAppProps {
  initialTimeIso: string;
}

export function RoutePlannerApp({ initialTimeIso }: RoutePlannerAppProps) {
  const [direction, setDirection] = useState<RouteDirection>('campus-to-paris');
  const [selectedPlace, setSelectedPlace] = useState<PlaceSuggestion | null>(null);

  // Seed initial state from server-rendered ISO string so SSR and client hydration match 100%
  const initialDateObj = useMemo(() => new Date(initialTimeIso), [initialTimeIso]);
  const initialParis = useMemo(() => getParisDateTimeParts(initialDateObj), [initialDateObj]);

  const [timeMode, setTimeMode] = useState<'now' | 'depart-at' | 'arrive-by'>('now');
  const [nowDate, setNowDate] = useState<Date>(initialDateObj);
  const [customDate, setCustomDate] = useState<string>(initialParis.dateStr);
  const [customTime, setCustomTime] = useState<string>(initialParis.timeStr);

  const apiTimeType: TimeType = timeMode === 'arrive-by' ? 'arrive-by' : 'depart-at';

  // Keep last valid custom date/time so clearing an input field never crashes the UI
  const [lastValidCustom, setLastValidCustom] = useState<{ date: string; time: string }>({
    date: initialParis.dateStr,
    time: initialParis.timeStr,
  });

  const [scheduleOpen, setScheduleOpen] = useState(false);

  // Route results
  const [routeData, setRouteData] = useState<RoutePlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeFetchRef = useRef<AbortController | null>(null);

  // Keep "now" clock fresh every 30s
  useEffect(() => {
    if (timeMode !== 'now') return;
    const id = setInterval(() => setNowDate(new Date()), 30_000);
    return () => clearInterval(id);
  }, [timeMode]);

  useEffect(() => {
    if (DATE_RE.test(customDate) && TIME_RE.test(customTime)) {
      setLastValidCustom({ date: customDate, time: customTime });
    }
  }, [customDate, customTime]);

  const effectiveDepartureDate = useMemo(() => {
    if (timeMode === 'now') return nowDate;
    const safeDate = DATE_RE.test(customDate) ? customDate : lastValidCustom.date;
    const safeTime = TIME_RE.test(customTime) ? customTime : lastValidCustom.time;
    return parisWallClockToDate(safeDate, safeTime);
  }, [timeMode, nowDate, customDate, customTime, lastValidCustom]);

  const todayParisParts = useMemo(() => getParisDateTimeParts(nowDate), [nowDate]);
  const todayServiceDay = useMemo(
    () => getServiceDayInfo(todayParisParts.dateStr),
    [todayParisParts.dateStr]
  );

  const nextShuttleNow = useMemo(() => {
    const dir = direction === 'campus-to-paris' ? 'campus-to-hub' : 'hub-to-campus';
    const shuttles = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, todayParisParts.dateStr, dir);
    const refMs = nowDate.getTime();
    return shuttles.find((s) => !s.cancelled && Date.parse(s.departureIso) >= refMs) ?? null;
  }, [todayParisParts.dateStr, nowDate, direction]);

  const fetchRoutes = useCallback(
    async (place: PlaceSuggestion, depDate: Date) => {
      activeFetchRef.current?.abort();
      const ctrl = new AbortController();
      activeFetchRef.current = ctrl;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/routes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            destination: {
              lat: place.lat,
              lon: place.lon,
              name: place.name,
              address: place.subtitle,
            },
            direction,
            timeType: apiTimeType,
            departureTimeIso: depDate.toISOString(),
          }),
          signal: ctrl.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not compute routes');
        }
        setRouteData(data as RoutePlanResponse);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Something went wrong');
      } finally {
        if (activeFetchRef.current === ctrl) {
          setLoading(false);
        }
      }
    },
    [direction, apiTimeType]
  );

  // Debounced route search whenever place, direction, or valid date/time changes
  useEffect(() => {
    if (!selectedPlace) return;
    if (timeMode !== 'now' && (!DATE_RE.test(customDate) || !TIME_RE.test(customTime))) {
      return;
    }

    const delayMs = timeMode !== 'now' ? 380 : 0;
    const timer = setTimeout(() => {
      const dep =
        timeMode === 'now'
          ? new Date()
          : parisWallClockToDate(customDate, customTime);
      fetchRoutes(selectedPlace, dep);
    }, delayMs);

    return () => clearTimeout(timer);
  }, [selectedPlace, direction, timeMode, customDate, customTime, fetchRoutes]);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top HEC Navy Header + Today's SAVAC Status Strip */}
      <header className="bg-[#003366] text-white shadow-md">
        <div className="mx-auto max-w-6xl px-3.5 sm:px-6 py-3 sm:py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <CaVacLogo className="h-9 w-9 sm:h-10 sm:w-10 shrink-0 mt-0.5 rounded-xl shadow-sm ring-1 ring-white/25" />
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight leading-tight">
                  Ça Vac?
                </h1>
                <p className="text-[11px] sm:text-xs text-sky-200 leading-snug">
                  SAVAC or transit? Your HEC ↔ Paris planner
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setScheduleOpen(true)}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold text-white ring-1 ring-white/25 transition hover:bg-white/25 active:bg-white/30"
            >
              <Calendar className="h-4 w-4 text-sky-200" />
              <span className="sm:hidden">Times</span>
              <span className="hidden sm:inline">Today’s SAVAC Timetable</span>
            </button>
          </div>

          {/* Today's SAVAC Live Status Bar (always anchored to today in Europe/Paris) */}
          <div className="mt-2.5 sm:mt-3.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs text-sky-100">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Calendar className="h-3.5 w-3.5 text-sky-300" />
                Today · {todayServiceDay.dayName.slice(0, 3)}, {todayParisParts.dateStr}
              </span>
              {todayServiceDay.serviceType === 'special' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-cyan-400/25 px-2 py-0.5 text-[11px] font-bold text-cyan-100 ring-1 ring-cyan-300/40">
                  {todayServiceDay.specialPeriodIcon === 'snowflake' && (
                    <Snowflake className="h-3 w-3 shrink-0 text-cyan-200" />
                  )}
                  {todayServiceDay.specialPeriodShortLabel ?? todayServiceDay.serviceLabel}
                </span>
              )}
              <span className="inline-flex items-center rounded-full bg-sky-400/20 px-2 py-0.5 text-[11px] font-bold text-sky-100">
                {todayServiceDay.activeHubs
                  .map((h) =>
                    h === 'pont-de-sevres'
                      ? 'Pont de Sèvres'
                      : h === 'massy'
                        ? 'Massy'
                        : 'Denfert'
                  )
                  .join(' & ')}
              </span>
            </div>
            <span className="font-semibold text-sky-100">
              {nextShuttleNow ? (
                <>
                  Next SAVAC:{' '}
                  <strong className="text-white">
                    {nextShuttleNow.effectiveDepartureTime}
                  </strong>{' '}
                  <span className="text-sky-200">
                    ({DEFAULT_SAVAC_SCHEDULE.hubs[nextShuttleNow.hubId]?.shortName ?? nextShuttleNow.hubName})
                  </span>
                </>
              ) : (
                <span className="text-sky-200">No more SAVAC today</span>
              )}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-3.5 sm:px-6 py-4 sm:py-6 space-y-4 sm:space-y-6">
        {/* Search & Time Controls Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-xs space-y-3.5 sm:space-y-4">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-[1fr_auto_1fr] md:items-end">
            {/* Origin / Campus side */}
            {direction === 'campus-to-paris' ? (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  From
                </label>
                <div className="flex min-h-[46px] items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-[#003366]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#003366]" />
                  <span className="truncate">HEC Paris Campus (Jouy-en-Josas)</span>
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  From (Anywhere in Paris)
                </label>
                <DestinationSearch
                  value={selectedPlace}
                  placeholder="Enter Paris restaurant, address, Metro, or landmark..."
                  onSelect={(p) => setSelectedPlace(p)}
                  onClear={() => {
                    setSelectedPlace(null);
                    setRouteData(null);
                    setError(null);
                  }}
                />
              </div>
            )}

            {/* Swap Button */}
            <div className="flex justify-center -my-1 md:my-0 md:pb-0.5">
              <button
                type="button"
                onClick={() =>
                  setDirection((d) =>
                    d === 'campus-to-paris' ? 'paris-to-campus' : 'campus-to-paris'
                  )
                }
                title="Swap Campus ↔ Paris"
                aria-label="Swap direction"
                className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-xs transition hover:border-[#003366] hover:text-[#003366] active:bg-slate-50"
              >
                <ArrowUpDown className="h-4 w-4 md:hidden" />
                <ArrowLeftRight className="hidden h-4 w-4 md:block" />
              </button>
            </div>

            {/* Destination side */}
            {direction === 'campus-to-paris' ? (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  To (Anywhere in Paris)
                </label>
                <DestinationSearch
                  value={selectedPlace}
                  placeholder="Search Paris restaurant, Metro, or landmark (e.g. Opéra, Bouillon Chartier)..."
                  onSelect={(p) => setSelectedPlace(p)}
                  onClear={() => {
                    setSelectedPlace(null);
                    setRouteData(null);
                    setError(null);
                  }}
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  To
                </label>
                <div className="flex min-h-[46px] items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-bold text-[#003366]">
                  <MapPin className="h-4 w-4 shrink-0 text-[#003366]" />
                  <span className="truncate">HEC Paris Campus (Jouy-en-Josas)</span>
                </div>
              </div>
            )}
          </div>

          {/* Quick-pick Paris chips (horizontal swipe row on phone, wrap cleanly on tablet/desktop) + Time selector */}
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between border-t border-slate-100 pt-3">
            {/* Popular Paris quick picks */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5 -mx-1 px-1 md:flex-wrap md:overflow-visible md:pb-0 md:mx-0 md:px-0">
              <span className="hidden sm:inline shrink-0 text-[11px] font-semibold text-slate-400 mr-1">
                Quick pick:
              </span>
              {POPULAR_PARIS_PLACES.slice(0, 6).map((place) => {
                const isSelected = selectedPlace?.id === place.id;
                const chipLabel = place.name.split(' – ')[0].replace(/\s*\([^)]*\)$/, '');
                return (
                  <button
                    key={place.id}
                    type="button"
                    onClick={() => setSelectedPlace(place)}
                    className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                      isSelected
                        ? 'bg-[#003366] text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 active:bg-slate-300'
                    }`}
                  >
                    {chipLabel}
                  </button>
                );
              })}
            </div>

            {/* Departure / Arrival Time Selector */}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:flex-col lg:items-end shrink-0">
              <div className="grid grid-cols-3 sm:inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setTimeMode('now');
                    setNowDate(new Date());
                  }}
                  className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    timeMode === 'now'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span className="sm:hidden">Now</span>
                  <span className="hidden sm:inline">
                    Now ({getParisDateTimeParts(nowDate).timeStr})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (timeMode === 'now') {
                      const p = getParisDateTimeParts(new Date());
                      setCustomDate(p.dateStr);
                      setCustomTime(p.timeStr);
                    }
                    setTimeMode('depart-at');
                  }}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    timeMode === 'depart-at'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Leave at
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (timeMode === 'now') {
                      const p = getParisDateTimeParts(new Date());
                      setCustomDate(p.dateStr);
                      setCustomTime(p.timeStr);
                    }
                    setTimeMode('arrive-by');
                  }}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    timeMode === 'arrive-by'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Arrive by
                </button>
              </div>

              <div className="flex items-center justify-end gap-2">
                {timeMode !== 'now' && (
                  <>
                    <input
                      type="date"
                      aria-label={timeMode === 'arrive-by' ? 'Arrival date (Paris)' : 'Departure date (Paris)'}
                      value={customDate}
                      onChange={(e) => setCustomDate(e.target.value)}
                      className="min-h-[42px] flex-1 sm:flex-none rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-base sm:text-xs font-semibold text-slate-800"
                    />
                    <input
                      type="time"
                      aria-label={timeMode === 'arrive-by' ? 'Arrival time (Paris)' : 'Departure time (Paris)'}
                      value={customTime}
                      onChange={(e) => setCustomTime(e.target.value)}
                      className="min-h-[42px] w-28 sm:w-auto rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-base sm:text-xs font-semibold text-slate-800"
                    />
                  </>
                )}

                {selectedPlace && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      const dep =
                        timeMode === 'now'
                          ? new Date()
                          : parisWallClockToDate(
                              DATE_RE.test(customDate) ? customDate : lastValidCustom.date,
                              TIME_RE.test(customTime) ? customTime : lastValidCustom.time
                            );
                      if (timeMode === 'now') setNowDate(dep);
                      fetchRoutes(selectedPlace, dep);
                    }}
                    title="Refresh live routes"
                    className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 active:bg-slate-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                    <span className={timeMode !== 'now' ? 'hidden sm:inline' : ''}>Refresh</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Loading / Error / Comparison Results */}
        {loading && !routeData && (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-3">
            <Loader2 className="mx-auto h-8 w-8 animate-spin text-[#003366]" />
            <p className="text-sm font-bold text-slate-800">
              Comparing today’s SAVAC shuttles + live traffic vs. Paris public transit…
            </p>
            <p className="text-xs text-slate-500">
              Checking active SAVAC hubs, car driving duration, and real-time Paris Metro/RER schedules.
            </p>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">
            <strong>Unable to calculate routes:</strong> {error}
          </div>
        )}

        {routeData && (
          <div className={loading ? 'opacity-60 pointer-events-none transition' : 'transition'}>
            <ComparisonView
              data={routeData}
              onOpenSavacManager={() => setScheduleOpen(true)}
            />
          </div>
        )}

        {!selectedPlace && !loading && (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 sm:p-12 text-center space-y-2.5">
            <Sparkles className="mx-auto h-7 w-7 text-[#003366]" />
            <h2 className="text-base font-bold text-slate-800">
              {direction === 'campus-to-paris'
                ? 'Where in Paris are you heading?'
                : 'Where in Paris are you leaving from?'}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Search any Paris address, Metro station, or landmark, or tap a Quick Pick above, to compare today’s SAVAC shuttles against direct public transit.
            </p>
          </div>
        )}
      </main>

      {/* Persistent Footer & Required Data Attribution */}
      <footer className="mx-auto w-full max-w-6xl border-t border-slate-200 px-3.5 sm:px-6 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center text-[11px] leading-relaxed text-slate-500 space-y-1">
        <p>
          Paris transit via{' '}
          <a
            href="https://transitous.org/sources/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-700"
          >
            Transitous
          </a>{' '}
          (incl. Île-de-France Mobilités) ·{' '}
          <a
            href="https://transitous.org/donate/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-700"
          >
            Support Transitous
          </a>
        </p>
        <p>
          Places &amp; addresses:{' '}
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-700"
          >
            © OpenStreetMap contributors
          </a>
          ,{' '}
          <a
            href="https://photon.komoot.io/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-700"
          >
            Photon (Komoot)
          </a>
          , &amp;{' '}
          <a
            href="https://www.etalab.gouv.fr/licence-ouverte-open-licence"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-700"
          >
            Base Adresse Nationale (IGN Géoplateforme, Licence Ouverte 2.0)
          </a>
          .
        </p>
        <p className="text-slate-400">
          Turn-by-turn navigation opens in Citymapper
          {routeData?.googleMapsLiveEnabled ? ' · Live car traffic powered by Google' : ''} ·
          Built by Sameer Bhagwat · Unofficial HEC tool ·{' '}
          <a
            href="https://github.com/shmearr/cavac"
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-slate-600"
          >
            Open source (MIT)
          </a>
        </p>
      </footer>

      {/* Read-only Today's SAVAC Timetable Modal */}
      <SavacManagerModal
        isOpen={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        parisDate={getParisDateTimeParts(effectiveDepartureDate).dateStr}
        referenceTimeIso={effectiveDepartureDate.toISOString()}
        schedule={DEFAULT_SAVAC_SCHEDULE}
      />
    </div>
  );
}
