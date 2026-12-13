import { describe, expect, it } from 'vitest';
import { buildCitymapperDirectionsUrl, buildGoogleMapsDrivingUrl } from '../citymapper';

describe('Citymapper & Google Maps URL builders', () => {
  it('builds a valid universal Citymapper directions deep link', () => {
    const url = buildCitymapperDirectionsUrl(
      {
        lat: 48.830585,
        lon: 2.232356,
        name: 'SAVAC Pont de Sèvres',
        address: '122 Avenue du Général Leclerc, 92100 Boulogne-Billancourt',
      },
      {
        lat: 48.858353,
        lon: 2.348491,
        name: 'Châtelet',
      }
    );

    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://citymapper.com');
    expect(parsed.pathname).toBe('/directions');
    expect(parsed.searchParams.get('startcoord')).toBe('48.830585,2.232356');
    expect(parsed.searchParams.get('startname')).toBe('SAVAC Pont de Sèvres');
    expect(parsed.searchParams.get('endcoord')).toBe('48.858353,2.348491');
    expect(parsed.searchParams.get('endname')).toBe('Châtelet');
  });

  it('builds a Google Maps car driving directions URL', () => {
    const url = buildGoogleMapsDrivingUrl(
      { lat: 48.757325, lon: 2.169014, name: 'HEC Paris' },
      { lat: 48.830585, lon: 2.232356, name: 'Pont de Sèvres' }
    );
    const parsed = new URL(url);
    expect(parsed.searchParams.get('travelmode')).toBe('driving');
    expect(parsed.searchParams.get('origin')).toBe('48.757325,2.169014');
    expect(parsed.searchParams.get('destination')).toBe('48.830585,2.232356');
  });
});
