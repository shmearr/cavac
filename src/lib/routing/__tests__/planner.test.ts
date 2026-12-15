import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parisWallClockToDate } from '@/lib/savac/schedule';

vi.mock('../driving', () => ({
  isGoogleMapsLiveConfigured: () => false,
  getLiveDrivingDuration: vi.fn(async (_origin, _dest, _dep, nominalMin) => ({
    durationSeconds: nominalMin * 60,
    staticDurationSeconds: nominalMin * 60,
    trafficDelaySeconds: 0,
    distanceMeters: 15000,
    source: 'paris-traffic-model',
    trafficLevel: 'light',
    googleMapsDirUrl: 'https://maps.google.com',
    sourceLabel: 'mock',
  })),
}));

vi.mock('../transitous', () => ({
  planTransit: vi.fn(),
}));

import { planMultimodalRoutes } from '../planner';
import { planTransit } from '../transitous';

const mockedPlanTransit = vi.mocked(planTransit);

const CDG_T1 = {
  name: 'Aéroport CDG (Terminal 1)',
  lat: 49.014004,
  lon: 2.54176,
};

describe('Multimodal planner sanity filters & Arrive By mode', () => {
  beforeEach(() => {
    mockedPlanTransit.mockReset();
  });

  it('returns 0 SAVAC options (no weird 7-hour itineraries) when leaving at 11:30 on Wed Dec 16', async () => {
    // Public transit takes ~1h55m from 11:40 -> 13:35
    mockedPlanTransit.mockResolvedValue([
      {
        startTimeIso: parisWallClockToDate('2026-12-16', '11:40').toISOString(),
        endTimeIso: parisWallClockToDate('2026-12-16', '13:35').toISOString(),
        durationSeconds: 115 * 60,
        walkSeconds: 12 * 60,
        transfers: 2,
        legs: [],
      },
    ]);

    const res = await planMultimodalRoutes({
      destination: CDG_T1,
      direction: 'campus-to-paris',
      timeType: 'depart-at',
      departureTimeIso: parisWallClockToDate('2026-12-16', '11:30').toISOString(),
    });

    expect(res.savacOptions).toEqual([]);
    expect(res.savacUnavailableReason).toContain('16:50');
    expect(res.verdict.winner).toBe('public-transit');
    expect(res.verdict.timeSavedMinutes).toBe(0);
    expect(res.publicTransitOptions).toHaveLength(1);
    // Should NOT have even queried Transitous for the 16:50/17:35 shuttles!
    expect(mockedPlanTransit).toHaveBeenCalledTimes(1);
  });

  it('finds valid morning SAVAC options for Arrive By 11:30 on Wed Dec 16 and excludes late/too-early ones', async () => {
    mockedPlanTransit.mockImplementation(async ({ from, arriveBy }) => {
      if (arriveBy) {
        // Pure Public Transit arrive by 11:30: leave 09:20, arrive 11:15
        return [
          {
            startTimeIso: parisWallClockToDate('2026-12-16', '09:20').toISOString(),
            endTimeIso: parisWallClockToDate('2026-12-16', '11:15').toISOString(),
            durationSeconds: 115 * 60,
            walkSeconds: 10 * 60,
            transfers: 2,
            legs: [],
          },
        ];
      }
      // Hub -> CDG T1
      if (from.name.includes('Massy')) {
        // 08:55 Massy (+30m drive = 09:25 + 4m = 09:29) -> RER B arrives 10:45 (45m early: valid!)
        return [
          {
            startTimeIso: parisWallClockToDate('2026-12-16', '09:32').toISOString(),
            endTimeIso: parisWallClockToDate('2026-12-16', '10:45').toISOString(),
            durationSeconds: 73 * 60,
            walkSeconds: 6 * 60,
            transfers: 0,
            legs: [],
          },
        ];
      }
      // Pont de Sèvres 09:15 (+38m drive = 09:53 + 4m = 09:57) -> arrives 11:45 (LATE! should be rejected!)
      return [
        {
          startTimeIso: parisWallClockToDate('2026-12-16', '10:00').toISOString(),
          endTimeIso: parisWallClockToDate('2026-12-16', '11:45').toISOString(),
          durationSeconds: 105 * 60,
          walkSeconds: 8 * 60,
          transfers: 1,
          legs: [],
        },
      ];
    });

    const res = await planMultimodalRoutes({
      destination: CDG_T1,
      direction: 'campus-to-paris',
      timeType: 'arrive-by',
      departureTimeIso: parisWallClockToDate('2026-12-16', '11:30').toISOString(),
    });

    // Only the on-time Massy 08:55 shuttle should survive; the late Pont de Sèvres one is excluded!
    expect(res.savacOptions.length).toBeGreaterThanOrEqual(1);
    expect(res.savacOptions.every((o) => o.hub.id === 'massy')).toBe(true);
    expect(res.savacOptions[0].earlyArrivalMinutes).toBe(45);
    expect(res.publicTransitOptions).toHaveLength(1);
  });

  it('returns 0 SAVAC options for Arrive By 15:00 on Wed Dec 16 when last morning shuttle is 09:15', async () => {
    mockedPlanTransit.mockResolvedValue([
      {
        startTimeIso: parisWallClockToDate('2026-12-16', '13:00').toISOString(),
        endTimeIso: parisWallClockToDate('2026-12-16', '14:50').toISOString(),
        durationSeconds: 110 * 60,
        walkSeconds: 10 * 60,
        transfers: 2,
        legs: [],
      },
    ]);

    const res = await planMultimodalRoutes({
      destination: CDG_T1,
      direction: 'campus-to-paris',
      timeType: 'arrive-by',
      departureTimeIso: parisWallClockToDate('2026-12-16', '15:00').toISOString(),
    });

    expect(res.savacOptions).toEqual([]);
    expect(res.savacUnavailableReason).toContain('09:15');
    expect(res.verdict.winner).toBe('public-transit');
  });

  it('uses Winter Break Denfert-Rochereau schedule (snowflake) on Mon Dec 21', async () => {
    mockedPlanTransit.mockImplementation(async ({ from }) => {
      if (from.name.includes('Denfert')) {
        // 11:00 shuttle (+50m drive = 11:50 + 4m = 11:54) -> RER B to CDG arrives 12:45
        return [
          {
            startTimeIso: parisWallClockToDate('2026-12-21', '11:56').toISOString(),
            endTimeIso: parisWallClockToDate('2026-12-21', '12:45').toISOString(),
            durationSeconds: 49 * 60,
            walkSeconds: 5 * 60,
            transfers: 0,
            legs: [],
          },
        ];
      }
      // Pure public transit from campus: 10:50 -> 13:05
      return [
        {
          startTimeIso: parisWallClockToDate('2026-12-21', '10:50').toISOString(),
          endTimeIso: parisWallClockToDate('2026-12-21', '13:05').toISOString(),
          durationSeconds: 135 * 60,
          walkSeconds: 12 * 60,
          transfers: 2,
          legs: [],
        },
      ];
    });

    const res = await planMultimodalRoutes({
      destination: CDG_T1,
      direction: 'campus-to-paris',
      timeType: 'depart-at',
      departureTimeIso: parisWallClockToDate('2026-12-21', '10:40').toISOString(),
    });

    expect(res.serviceDay.serviceType).toBe('special');
    expect(res.serviceDay.specialPeriodShortLabel).toBe('Winter Break');
    expect(res.serviceDay.specialPeriodIcon).toBe('snowflake');
    expect(res.serviceDay.activeHubs).toEqual(['denfert-rochereau']);
    expect(res.savacOptions).toHaveLength(1);
    expect(res.savacOptions[0].hub.id).toBe('denfert-rochereau');
    expect(res.savacOptions[0].shuttle.effectiveDepartureTime).toBe('11:00');
    expect(res.verdict.winner).toBe('savac');
  });
});
