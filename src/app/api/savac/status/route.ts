import { NextResponse } from 'next/server';
import { isGoogleMapsLiveConfigured } from '@/lib/routing/driving';
import { getParisDateTimeParts, getServiceDayInfo } from '@/lib/savac/schedule';

export async function GET() {
  const now = new Date();
  const paris = getParisDateTimeParts(now);
  const serviceDay = getServiceDayInfo(paris.dateStr);

  return NextResponse.json({
    serverTimeIso: now.toISOString(),
    parisDate: paris.dateStr,
    parisTime: paris.timeStr,
    serviceDay,
    googleMapsLiveEnabled: isGoogleMapsLiveConfigured(),
  });
}
