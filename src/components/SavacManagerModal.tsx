'use client';

import { useMemo, useState } from 'react';
import { getServiceDayInfo, getShuttlesForDay } from '@/lib/savac/schedule';
import type { SavacScheduleData, ShuttleDirection } from '@/lib/savac/types';
import { Bus, ExternalLink, MapPin, Snowflake, X } from 'lucide-react';

interface SavacScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  parisDate: string;
  referenceTimeIso: string;
  schedule: SavacScheduleData;
}

export function SavacManagerModal({
  isOpen,
  onClose,
  parisDate,
  referenceTimeIso,
  schedule,
}: SavacScheduleModalProps) {
  const [dirFilter, setDirFilter] = useState<'all' | ShuttleDirection>('all');

  const serviceDay = useMemo(() => getServiceDayInfo(parisDate, schedule), [parisDate, schedule]);
  const shuttles = useMemo(
    () =>
      getShuttlesForDay(
        schedule,
        parisDate,
        dirFilter === 'all' ? undefined : dirFilter
      ),
    [schedule, parisDate, dirFilter]
  );

  if (!isOpen) return null;

  const refMs = Date.parse(referenceTimeIso);
  const nextUpcomingId = shuttles.find((s) => Date.parse(s.departureIso) >= refMs)?.id;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Today's SAVAC Schedule"
    >
      <div className="flex max-h-[88vh] sm:max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#003366] px-4 sm:px-5 py-3.5 sm:py-4 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bus className="h-5 w-5 shrink-0 text-sky-300" />
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold">Today’s SAVAC Schedule</h2>
              <p className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-sky-200 leading-snug">
                <span>
                  {serviceDay.dayName.slice(0, 3)}, {parisDate} ·
                </span>
                {serviceDay.serviceType === 'special' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-cyan-400/25 px-2 py-0.5 text-[11px] font-bold text-cyan-100 ring-1 ring-cyan-300/40">
                    {serviceDay.specialPeriodIcon === 'snowflake' && (
                      <Snowflake className="h-3 w-3 shrink-0 text-cyan-200" />
                    )}
                    {serviceDay.specialPeriodShortLabel ?? serviceDay.serviceLabel}
                  </span>
                ) : (
                  <span>
                    {serviceDay.serviceType === 'weekday'
                      ? 'Weekday'
                      : serviceDay.serviceType === 'saturday'
                        ? 'Saturday'
                        : serviceDay.holidayName ?? 'Sunday'}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sky-200 hover:bg-white/10 hover:text-white active:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Special Period Notice Banner (e.g., Winter Break) */}
          {serviceDay.serviceType === 'special' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/90 px-3.5 py-3 text-xs text-sky-950">
              {serviceDay.specialPeriodIcon === 'snowflake' && (
                <Snowflake className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
              )}
              <div className="space-y-0.5">
                <p className="font-bold text-sky-900">
                  {serviceDay.specialPeriodLabel ?? serviceDay.serviceLabel}
                  {serviceDay.specialPeriodDateRange && (
                    <span className="ml-1.5 font-semibold text-sky-700">
                      ({serviceDay.specialPeriodDateRange.startDate} → {serviceDay.specialPeriodDateRange.endDate})
                    </span>
                  )}
                </p>
                {serviceDay.specialPeriodNote && (
                  <p className="text-[11px] text-sky-800/90 leading-relaxed">
                    {serviceDay.specialPeriodNote}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Active Hubs Stop Details */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {serviceDay.activeHubs.map((hubId) => {
              const hub = schedule.hubs[hubId];
              if (!hub) return null;
              return (
                <div
                  key={hub.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#003366]">{hub.name}</span>
                    <a
                      href={hub.googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Map
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <p className="text-[11px] text-slate-600">{hub.stopNote}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {hub.transitConnections.map((c) => (
                      <span
                        key={c}
                        className="rounded bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-700 border border-slate-200"
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Direction Filter */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs">
              {(
                [
                  ['all', `All (${shuttles.length})`],
                  ['campus-to-hub', 'HEC → Paris'],
                  ['hub-to-campus', 'Paris → HEC'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setDirFilter(val)}
                  className={`min-h-[38px] rounded-lg px-2.5 py-1.5 font-semibold transition ${
                    dirFilter === val
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">All times in Europe/Paris</span>
          </div>

          {/* Read-only Shuttle Timetable */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
            {shuttles.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No shuttles scheduled for this filter.
              </div>
            ) : (
              shuttles.map((s) => {
                const departed = Date.parse(s.departureIso) < refMs;
                const isNext = s.id === nextUpcomingId;
                return (
                  <div
                    key={s.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs ${
                      isNext
                        ? 'bg-blue-50/70 text-slate-900'
                        : departed
                          ? 'bg-slate-50/70 text-slate-400'
                          : 'bg-white text-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono text-sm font-extrabold">
                        {s.effectiveDepartureTime}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold">
                        <span>
                          {s.direction === 'campus-to-hub'
                            ? `HEC → ${s.hubName}`
                            : `${s.hubName} → HEC`}
                        </span>
                        {s.isNightShuttle && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                            {s.note ? `${s.note} Night` : 'Night'} ({s.departureDate.slice(5)})
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      {isNext ? (
                        <span className="rounded-full bg-[#003366] px-2 py-0.5 text-[10px] font-bold text-white">
                          Next shuttle
                        </span>
                      ) : departed ? (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Departed
                        </span>
                      ) : (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 border border-emerald-200">
                          Upcoming
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 sm:px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <p className="text-[11px] text-slate-500">
            Based on HEC / SAVAC 2026 schedule (v{schedule.version}) · Unofficial — confirm with official campus notices.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 active:bg-slate-700"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
