import { NextRequest, NextResponse } from 'next/server';
import { planMultimodalRoutes } from '@/lib/routing/planner';
import { isInIleDeFrance } from '@/lib/routing/transitous';
import type { RoutePlanRequest } from '@/lib/routing/types';

const MAX_NAME_LENGTH = 200;
const MAX_ADDRESS_LENGTH = 300;
const MAX_DATE_OFFSET_MS = 366 * 24 * 60 * 60 * 1000; // ±1 year

export async function POST(request: NextRequest) {
  let body: Partial<RoutePlanRequest>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 });
    }
    body = parsed as Partial<RoutePlanRequest>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const dest = body.destination;
  if (
    !dest ||
    typeof dest !== 'object' ||
    typeof dest.lat !== 'number' ||
    typeof dest.lon !== 'number' ||
    !Number.isFinite(dest.lat) ||
    !Number.isFinite(dest.lon) ||
    typeof dest.name !== 'string' ||
    dest.name.trim().length === 0 ||
    dest.name.length > MAX_NAME_LENGTH ||
    (dest.address !== undefined &&
      (typeof dest.address !== 'string' || dest.address.length > MAX_ADDRESS_LENGTH))
  ) {
    return NextResponse.json(
      { error: 'Missing valid destination coordinates and name.' },
      { status: 400 }
    );
  }

  if (!isInIleDeFrance(dest.lat, dest.lon)) {
    return NextResponse.json(
      { error: 'Destination must be within Paris / Île-de-France.' },
      { status: 400 }
    );
  }

  const rawTimeIso = body.departureTimeIso;
  let departureDate: Date;
  if (rawTimeIso === undefined || rawTimeIso === '') {
    departureDate = new Date();
  } else if (typeof rawTimeIso !== 'string' || rawTimeIso.length > 40) {
    return NextResponse.json({ error: 'Invalid departure time.' }, { status: 400 });
  } else {
    departureDate = new Date(rawTimeIso);
    if (
      Number.isNaN(departureDate.getTime()) ||
      Math.abs(departureDate.getTime() - Date.now()) > MAX_DATE_OFFSET_MS
    ) {
      return NextResponse.json(
        { error: 'Departure time must be a valid date within one year of today.' },
        { status: 400 }
      );
    }
  }

  const direction =
    body.direction === 'paris-to-campus' ? 'paris-to-campus' : 'campus-to-paris';
  const timeType = body.timeType === 'arrive-by' ? 'arrive-by' : 'depart-at';

  try {
    const result = await planMultimodalRoutes({
      destination: {
        lat: dest.lat,
        lon: dest.lon,
        name: dest.name.trim(),
        address: dest.address?.trim(),
      },
      direction,
      timeType,
      departureTimeIso: departureDate.toISOString(),
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error('[api/routes] error:', err);
    return NextResponse.json(
      { error: 'Unable to calculate routes right now. Please try again.' },
      { status: 500 }
    );
  }
}
