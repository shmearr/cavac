import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { parseSavacPdfBuffer, parseSavacScheduleText } from '../pdf-parser';
import { DEFAULT_SAVAC_SCHEDULE } from '../schedule';

const localPdfPath = path.resolve(process.cwd(), 'Planning SAVAC-2026.pdf');
const hasLocalPdf = fs.existsSync(localPdfPath);

describe('SAVAC PDF parser', () => {
  it('parses structured SAVAC timetable text for weekday hubs', () => {
    const samplePage = [
      'Pont de Sèvres ↔ Campus HEC',
      'Du lundi au vendredi',
      'Direction Départs',
      'Pont de Sèvres → Campus 07:15 17:40',
      'Campus → Pont de Sèvres 07:50 16:50',
      'Massy ↔ Campus HEC',
      'Du lundi au vendredi',
      'Direction Départ Arrivée',
      'Massy → Campus 07:10 07:40',
      'Campus → Massy 07:45 08:15',
    ].join('\n');

    const parsed = parseSavacScheduleText([samplePage], 'Synthetic SAVAC fixture');
    expect(parsed.warnings).toEqual([]);
    expect(parsed.stats.byHub['pont-de-sevres']).toBe(4);
    expect(parsed.stats.byHub.massy).toBe(2);
    expect(parsed.schedule.departures.some((d) => d.id === 'wk-pds-c2h-0750')).toBe(true);
    expect(parsed.schedule.departures.some((d) => d.id === 'wk-msy-h2c-0710')).toBe(true);
  });

  it.skipIf(!hasLocalPdf)(
    'extracts every hub, service period, and departure identically to savac-2026.json when local PDF is present',
    async () => {
      const buffer = new Uint8Array(fs.readFileSync(localPdfPath));

      const parsed = await parseSavacPdfBuffer(buffer, 'Planning SAVAC-2026.pdf');

      expect(parsed.stats.pages).toBe(2);
      expect(parsed.warnings).toEqual([]);
      expect(parsed.stats.totalDepartures).toBe(DEFAULT_SAVAC_SCHEDULE.departures.length);
      expect(parsed.stats.byHub['pont-de-sevres']).toBe(14);
      expect(parsed.stats.byHub.massy).toBe(8);
      expect(parsed.stats.byHub['denfert-rochereau']).toBe(20);

      // Verify exact set of departure IDs & times match bundled JSON 100%
      const expectedIds = DEFAULT_SAVAC_SCHEDULE.departures.map((d) => d.id).sort();
      const parsedIds = parsed.schedule.departures.map((d) => d.id).sort();
      expect(parsedIds).toEqual(expectedIds);
    }
  );
});
