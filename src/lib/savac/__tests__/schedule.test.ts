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

  describe('Winter Break special schedule (2026-12-19 to 2027-01-03)', () => {
    it('keeps normal weekday schedule on current date Tue 2026-12-15 (before break)', () => {
      const info = getServiceDayInfo('2026-12-15');
      expect(info.serviceType).toBe('weekday');
      expect(info.activeHubs).toEqual(['pont-de-sevres', 'massy']);
      expect(info.specialPeriodId).toBeUndefined();
      expect(info.hasNightServiceTonight).toBe(false);
    });

    it('keeps normal Friday weekday + Fri night schedule on 2026-12-18 (day before break)', () => {
      const info = getServiceDayInfo('2026-12-18');
      expect(info.serviceType).toBe('weekday');
      expect(info.activeHubs).toEqual(['pont-de-sevres', 'massy']);
      expect(info.hasNightServiceTonight).toBe(true);
    });

    it('switches to Winter Break Denfert schedule on 2026-12-19 while preserving Fri Dec 18 post-midnight returns', () => {
      const info = getServiceDayInfo('2026-12-19'); // Saturday, first day of Winter Break
      expect(info.serviceType).toBe('special');
      expect(info.specialPeriodId).toBe('winter-break-2026');
      expect(info.specialPeriodShortLabel).toBe('Winter Break');
      expect(info.specialPeriodIcon).toBe('snowflake');
      expect(info.activeHubs).toEqual(['denfert-rochereau']);
      expect(info.hasEarlyMorningNightService).toBe(true); // From Fri Dec 18 night
      expect(info.hasNightServiceTonight).toBe(false); // Sat night suspended during Winter Break

      const c2h = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-19', 'campus-to-hub');
      expect(c2h.map((s) => s.scheduledDepartureTime)).toEqual(['11:00', '17:00', '22:30']);
      expect(c2h.map((s) => s.nominalDurationMinutes)).toEqual([50, 50, 40]);

      const h2c = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-19', 'hub-to-campus');
      const daytime = h2c.filter((s) => !s.isNightShuttle);
      const earlyMorning = h2c.filter((s) => s.isNightShuttle);
      expect(daytime.map((s) => s.scheduledDepartureTime)).toEqual(['12:00', '18:00', '23:15']);
      expect(earlyMorning.map((s) => s.scheduledDepartureTime)).toEqual(['00:00', '01:30', '03:00']);
    });

    it('applies Winter Break schedule on weekdays and Christmas Day during the break without regular night shuttles', () => {
      const monday = getServiceDayInfo('2026-12-21');
      expect(monday.serviceType).toBe('special');
      expect(monday.activeHubs).toEqual(['denfert-rochereau']);
      expect(monday.hasNightServiceTonight).toBe(false);

      const christmas = getServiceDayInfo('2026-12-25'); // Friday, Noël
      expect(christmas.serviceType).toBe('special');
      expect(christmas.holidayName).toContain('Christmas');
      expect(christmas.hasNightServiceTonight).toBe(false);

      const shuttles = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-25');
      expect(shuttles).toHaveLength(6); // 3 each way, no regular Fri night shuttles
    });

    it('keeps regular Sat/Sun early-morning and late-night shuttles disabled on mid-break weekends', () => {
      for (const date of ['2026-12-20', '2026-12-26', '2026-12-27']) {
        const info = getServiceDayInfo(date);
        expect(info.serviceType).toBe('special');
        expect(info.hasEarlyMorningNightService).toBe(false);
        expect(info.hasNightServiceTonight).toBe(false);

        const shuttles = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, date);
        expect(shuttles.filter((s) => s.isNightShuttle)).toHaveLength(0);
        expect(shuttles).toHaveLength(6);
      }
    });

    it('includes special New Year\'s Eve post-midnight shuttles (01:30 & 03:30) on Dec 31 evening and Jan 1 early morning', () => {
      const nye = getServiceDayInfo('2026-12-31');
      expect(nye.serviceType).toBe('special');
      expect(nye.hasNightServiceTonight).toBe(true);

      const nyeH2c = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2026-12-31', 'hub-to-campus');
      const nyeNight = nyeH2c.filter((s) => s.isNightShuttle);
      expect(nyeNight.map((s) => s.scheduledDepartureTime)).toEqual(['01:30', '03:30']);
      expect(nyeNight.every((s) => s.departureDate === '2027-01-01')).toBe(true);
      expect(nyeNight.every((s) => s.nominalDurationMinutes === 40)).toBe(true);

      const jan1 = getServiceDayInfo('2027-01-01');
      expect(jan1.serviceType).toBe('special');
      expect(jan1.hasEarlyMorningNightService).toBe(true);
      expect(jan1.hasNightServiceTonight).toBe(false);

      const jan1H2c = getShuttlesForDay(DEFAULT_SAVAC_SCHEDULE, '2027-01-01', 'hub-to-campus');
      expect(jan1H2c.map((s) => s.scheduledDepartureTime)).toEqual([
        '01:30',
        '03:30',
        '12:00',
        '18:00',
        '23:15',
      ]);
    });

    it('ends Winter Break after 2027-01-03 and restores normal weekday schedule on 2027-01-04', () => {
      const lastDay = getServiceDayInfo('2027-01-03');
      expect(lastDay.serviceType).toBe('special');

      const backToNormal = getServiceDayInfo('2027-01-04'); // Monday
      expect(backToNormal.serviceType).toBe('weekday');
      expect(backToNormal.activeHubs).toEqual(['pont-de-sevres', 'massy']);
      expect(backToNormal.specialPeriodId).toBeUndefined();
    });
  });
});
