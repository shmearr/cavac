import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getLiveDrivingDuration,
  getParisTrafficMultiplier,
  parseGoogleDurationSeconds,
} from '../driving';
import { parisWallClockToDate } from '@/lib/savac/schedule';

describe('Live car driving duration estimator', () => {
  const originalKey = process.env.GOOGLE_MAPS_API_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.GOOGLE_MAPS_API_KEY;
    } else {
      process.env.GOOGLE_MAPS_API_KEY = originalKey;
    }
    global.fetch = originalFetch;
  });

  it('parses Google Routes API duration strings accurately', () => {
    expect(parseGoogleDurationSeconds('1842s')).toBe(1842);
    expect(parseGoogleDurationSeconds('900.6s')).toBe(901);
    expect(parseGoogleDurationSeconds(undefined)).toBeNull();
    expect(parseGoogleDurationSeconds('invalid')).toBeNull();
  });

  it('applies higher traffic multiplier during weekday rush hour than late night', () => {
    const rushHour = parisWallClockToDate('2026-06-10', '18:00');
    const lateNight = parisWallClockToDate('2026-06-13', '01:30');
    expect(getParisTrafficMultiplier(rushHour)).toBeGreaterThan(
      getParisTrafficMultiplier(lateNight)
    );
  });

  it('keeps weekday rush-hour traffic on Winter Break weekdays while applying holiday/weekend traffic on Christmas & Sundays', () => {
    const breakMondayRush = parisWallClockToDate('2026-12-21', '17:00'); // Monday during Winter Break
    const christmasAfternoon = parisWallClockToDate('2026-12-25', '17:00'); // Friday, Noël
    const breakSundayAfternoon = parisWallClockToDate('2026-12-20', '17:00'); // Sunday during Winter Break

    expect(getParisTrafficMultiplier(breakMondayRush)).toBe(1.65);
    expect(getParisTrafficMultiplier(christmasAfternoon)).toBe(1.18);
    expect(getParisTrafficMultiplier(breakSundayAfternoon)).toBe(1.18);
  });

  it('uses Google Maps Routes API TRAFFIC_AWARE without caching when GOOGLE_MAPS_API_KEY is configured', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-google-key';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        routes: [
          {
            duration: '1920s',
            staticDuration: '1200s',
            distanceMeters: 16400,
          },
        ],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const dep = new Date(Date.now() + 10 * 60_000);
    const res = await getLiveDrivingDuration(
      { lat: 48.757325, lon: 2.169014, name: 'HEC Paris' },
      { lat: 48.830585, lon: 2.232356, name: 'Pont de Sèvres' },
      dep,
      38
    );

    expect(res.source).toBe('google-maps-live');
    expect(res.sourceLabel).toContain('Powered by Google');
    expect(res.durationSeconds).toBe(1920);
    expect(res.staticDurationSeconds).toBe(1200);
    expect(res.trafficDelaySeconds).toBe(720);
    expect(res.trafficLevel).toBe('heavy');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.cache).toBe('no-store');

    // Second call must NOT serve a cached Google Routes response (Google Maps Platform ToS §3.2.3(a))
    const second = await getLiveDrivingDuration(
      { lat: 48.757325, lon: 2.169014, name: 'HEC Paris' },
      { lat: 48.830585, lon: 2.232356, name: 'Pont de Sèvres' },
      dep,
      38
    );
    expect(second.durationSeconds).toBe(1920);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('uses local calibrated HEC ↔ Hub baseline + Paris traffic model with zero external calls when GOOGLE_MAPS_API_KEY is unset', async () => {
    delete process.env.GOOGLE_MAPS_API_KEY;

    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const dep = parisWallClockToDate('2026-06-10', '18:00');
    const res = await getLiveDrivingDuration(
      { lat: 48.757325, lon: 2.169014, name: 'HEC Paris' },
      { lat: 48.830585, lon: 2.232356, name: 'Pont de Sèvres' },
      dep,
      38
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.source).toBe('paris-traffic-model');
    expect(res.staticDurationSeconds).toBe(1140);
    expect(res.durationSeconds).toBeGreaterThan(1140);
    expect(res.trafficDelaySeconds).toBeGreaterThan(0);
    expect(res.distanceMeters).toBe(14500);
  });

  it('falls back to local Paris traffic model if Google Routes API returns an error', async () => {
    process.env.GOOGLE_MAPS_API_KEY = 'test-google-key';

    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    global.fetch = fetchMock as unknown as typeof fetch;

    const dep = parisWallClockToDate('2026-06-10', '18:00');
    const res = await getLiveDrivingDuration(
      { lat: 48.757325, lon: 2.169014, name: 'HEC Paris' },
      { lat: 48.724795, lon: 2.255922, name: 'Massy Palaiseau' },
      dep,
      30
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('paris-traffic-model');
    expect(res.staticDurationSeconds).toBe(1020);
    expect(res.durationSeconds).toBeGreaterThan(1020);
  });
});
