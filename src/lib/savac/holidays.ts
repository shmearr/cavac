/**
 * French metropolitan public holidays (jours fériés) computed algorithmically for any year.
 * Used to apply the SAVAC "Dimanche et jours fériés" schedule automatically.
 */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

function addDaysUtc(year: number, month: number, day: number, offsetDays: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return formatUtcDate(d);
}

/**
 * Anonymous Gregorian algorithm (Meeus/Jones/Butcher) for Easter Sunday.
 */
export function getEasterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

export function getFrenchPublicHolidays(year: number): Record<string, string> {
  const easter = getEasterSunday(year);

  return {
    [`${year}-01-01`]: "Jour de l'An (New Year's Day)",
    [addDaysUtc(year, easter.month, easter.day, 1)]: 'Lundi de Pâques (Easter Monday)',
    [`${year}-05-01`]: 'Fête du Travail (Labour Day)',
    [`${year}-05-08`]: 'Victoire 1945 (VE Day)',
    [addDaysUtc(year, easter.month, easter.day, 39)]: 'Ascension (Ascension Day)',
    [addDaysUtc(year, easter.month, easter.day, 50)]: 'Lundi de Pentecôte (Whit Monday)',
    [`${year}-07-14`]: 'Fête Nationale (Bastille Day)',
    [`${year}-08-15`]: 'Assomption (Assumption Day)',
    [`${year}-11-01`]: "Toussaint (All Saints' Day)",
    [`${year}-11-11`]: 'Armistice 1918 (Armistice Day)',
    [`${year}-12-25`]: 'Noël (Christmas Day)',
  };
}

/**
 * Returns the holiday name if `parisDateStr` (YYYY-MM-DD) is a French public holiday, otherwise null.
 */
export function getFrenchHolidayName(parisDateStr: string): string | null {
  const year = Number(parisDateStr.slice(0, 4));
  if (!Number.isFinite(year)) return null;
  const holidays = getFrenchPublicHolidays(year);
  return holidays[parisDateStr] ?? null;
}
