import { describe, expect, it } from 'vitest';
import { getEasterSunday, getFrenchHolidayName, getFrenchPublicHolidays } from '../holidays';

describe('French public holidays calculator', () => {
  it('computes accurate Easter Sunday dates for 2026 and 2027', () => {
    expect(getEasterSunday(2026)).toEqual({ month: 4, day: 5 });
    expect(getEasterSunday(2027)).toEqual({ month: 3, day: 28 });
  });

  it('returns all 11 official French public holidays for 2026', () => {
    const holidays = getFrenchPublicHolidays(2026);
    expect(Object.keys(holidays)).toHaveLength(11);
    expect(holidays['2026-01-01']).toContain("New Year's Day");
    expect(holidays['2026-04-06']).toContain('Easter Monday');
    expect(holidays['2026-05-14']).toContain('Ascension');
    expect(holidays['2026-05-25']).toContain('Whit Monday');
    expect(holidays['2026-07-14']).toContain('Bastille Day');
    expect(holidays['2026-12-25']).toContain('Christmas');
  });

  it('returns null for normal non-holiday weekdays', () => {
    expect(getFrenchHolidayName('2026-06-10')).toBeNull();
    expect(getFrenchHolidayName('2026-12-12')).toBeNull();
  });
});
