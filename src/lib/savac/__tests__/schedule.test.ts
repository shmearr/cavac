import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SAVAC_SCHEDULE,
  getParisDateTimeParts,
  getServiceDayInfo,
  getShuttlesForDay,
  parisWallClockToDate,
  selectCandidateShuttles,
} from '../schedule';
import type { DailyScheduleOverride } from '../types';

describe('SAVAC schedule engine', () => {
  it('selects weekday schedule (Pont de Sèvres + Massy) on normal Mon–Fri', () => {
    const info = getServiceDayInfo('2026-06-10'); // Wednesday
    expect(info.serviceType).toBe('weekday');
    expect(info.activeHubs).toEqual(['pont-de-sevres', 'massy']);
    expect(info.holidayName).toBeNull();

    const campusToHub = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-06-10', 'campus-to-hub');
    expect(campusToHub).toHaveLength(11); // 7 Pont de Sèvres + 4 Massy
  });

  it('switches a weekday French bank holiday (Bastille Day Tue 2026-07-14) to Sunday/Holiday schedule', () => {
    const info = getServiceDayInfo('2026-07-14'); // Tuesday, Bastille Day
    expect(info.serviceType).toBe('sunday-holiday');
    expect(info.activeHubs).toEqual(['denfert-rochereau']);
    expect(info.holidayName).toContain('Bastille Day');

    const shuttles = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-07-14', 'campus-to-hub');
    expect(shuttles.map((s) => s.scheduledDepartureTime)).toEqual(['09:30', '11:30', '19:00']);
  });

  it('includes Friday night post-midnight Denfert → Campus shuttles on Friday evening', () => {
    const info = getServiceDayInfo('2026-12-11'); // Friday
    expect(info.serviceType).toBe('weekday');
    expect(info.hasNightServiceTonight).toBe(true);

    const hubToCampus = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-11', 'hub-to-campus');
    const nightShuttles = hubToCampus.filter((s) => s.isNightShuttle);
    expect(nightShuttles).toHaveLength(3);
    expect(nightShuttles.map((s) => s.scheduledDepartureTime)).toEqual(['00:00', '01:30', '03:00']);
    expect(nightShuttles.every((s) => s.departureDate === '2026-12-12')).toBe(true);
  });

  it('handles Saturday daytime + early morning & late night shuttles accurately', () => {
    const info = getServiceDayInfo('2026-12-12'); // Saturday
    expect(info.serviceType).toBe('saturday');
    expect(info.activeHubs).toEqual(['denfert-rochereau']);

    const c2h = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-12', 'campus-to-hub');
    expect(c2h.map((s) => s.scheduledDepartureTime)).toEqual(['09:30', '11:30', '18:00', '21:40']);
  });

  it('converts Europe/Paris wall clock across winter (CET +1) and summer (CEST +2) accurately', () => {
    const winter = parisWallClockToDate('2026-12-12', '18:00');
    expect(winter.toISOString()).toBe('2026-12-12T17:00:00.000Z');
    expect(getParisDateTimeParts(winter).timeStr).toBe('18:00');

    const summer = parisWallClockToDate('2026-07-14', '18:00');
    expect(summer.toISOString()).toBe('2026-07-14T16:00:00.000Z');
    expect(getParisDateTimeParts(summer).timeStr).toBe('18:00');
  });

  it('never throws on empty or partial date/time inputs', () => {
    expect(() => parisWallClockToDate('', '17:30')).not.toThrow();
    expect(() => parisWallClockToDate('2026-12-16', '')).not.toThrow();
    expect(Number.isNaN(parisWallClockToDate('', '').getTime())).toBe(false);
    expect(() => getParisDateTimeParts(new Date('invalid'))).not.toThrow();
  });

  it('applies manual daily overrides (cancel, delay, extra shuttle) cleanly', () => {
    const override: DailyScheduleOverride = {
      date: '2026-06-10',
      modifications: {
        'wk-pds-c2h-1650': { departureId: 'wk-pds-c2h-1650', cancelled: true },
        'wk-msy-c2h-1735': { departureId: 'wk-msy-c2h-1735', delayMinutes: 15 },
      },
      extras: [
        {
          id: 'extra-1',
          hubId: 'pont-de-sevres',
          direction: 'campus-to-hub',
          departureTime: '17:05',
          note: 'Exam week special',
        },
      ],
    };

    const shuttles = getShuttlesForDay(
      DEFAULT_SAVAC_SCHEDULE,
      '2026-06-10',
      'campus-to-hub',
      override
    );

    const cancelled = shuttles.find((s) => s.id === 'wk-pds-c2h-1650');
    expect(cancelled?.cancelled).toBe(true);

    const delayed = shuttles.find((s) => s.id === 'wk-msy-c2h-1735');
    expect(delayed?.effectiveDepartureTime).toBe('17:50');
    expect(delayed?.delayMinutes).toBe(15);

    const candidates = selectCandidateShuttles(
      shuttles,
      parisWallClockToDate('2026-06-10', '16:40').getTime(),
      1
    );
    // Pont de Sèvres next non-cancelled shuttle should now be the 17:05 extra shuttle!
    const pds = candidates.find((c) => c.hubId === 'pont-de-sevres');
    expect(pds?.effectiveDepartureTime).toBe('17:05');
    expect(pds?.isExtra).toBe(true);
  });
});
