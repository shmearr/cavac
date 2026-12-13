'use client';

import type { TransitLeg } from '@/lib/routing/types';
import { getTransitBadgeStyle } from '@/lib/ui/format';
import { Bus, Footprints } from 'lucide-react';

interface TransitLinePillProps {
  leg: TransitLeg;
  compact?: boolean;
}

export function TransitLinePill({ leg, compact = false }: TransitLinePillProps) {
  if (leg.mode === 'WALK') {
    const mins = Math.max(1, Math.round(leg.durationSeconds / 60));
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 border border-slate-200">
        <Footprints className="w-3 h-3" />
        {mins}m
      </span>
    );
  }

  const style = getTransitBadgeStyle(leg);

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md font-bold tracking-tight shadow-xs ${
        compact ? 'px-1.5 py-0.5 text-[11px]' : 'px-2 py-0.5 text-xs'
      }`}
      style={{ backgroundColor: style.bg, color: style.fg }}
      title={leg.routeLongName || `${style.prefix} ${style.label}`}
    >
      {style.prefix === 'M' ? (
        <>
          <span className="opacity-85 font-semibold">M</span>
          <span>{style.label}</span>
        </>
      ) : style.prefix === 'T' ? (
        <>
          <span>T{style.label}</span>
        </>
      ) : style.prefix ? (
        <>
          <span className="opacity-90 font-semibold">{style.prefix}</span>
          <span>{style.label}</span>
        </>
      ) : (
        <span>{style.label}</span>
      )}
    </span>
  );
}

export function SavacShuttlePill({ hubShortName }: { hubShortName: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-[#003366] px-2 py-0.5 text-xs font-bold text-white shadow-xs">
      <Bus className="w-3 h-3 text-sky-300" />
      <span>SAVAC</span>
      <span className="font-medium text-sky-200">· {hubShortName}</span>
    </span>
  );
}
