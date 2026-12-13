import { NextRequest, NextResponse } from 'next/server';
import { searchParisPlaces } from '@/lib/routing/transitous';

const MAX_QUERY_LENGTH = 120;

export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim();
  if (q.length < 2) {
    return NextResponse.json({ results: [] });
  }
  if (q.length > MAX_QUERY_LENGTH) {
    return NextResponse.json(
      { error: 'Search query is too long.', results: [] },
      { status: 400 }
    );
  }

  try {
    const results = await searchParisPlaces(q);
    return NextResponse.json(
      { results },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      }
    );
  } catch (err) {
    console.error('[api/geocode] error:', err);
    return NextResponse.json(
      { error: 'Failed to search Paris locations', results: [] },
      { status: 500 }
    );
  }
}
