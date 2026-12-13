import { afterEach, describe, expect, it } from 'vitest';
import {
  BAN_GEOCODAGE_BASE,
  formatOsmCategory,
  getTransitousUserAgent,
  isStrictlyInParisRegion,
  mapPhotonFeature,
  mergeAndRankPlaceSuggestions,
} from '../transitous';
import type { PlaceSuggestion } from '../types';

describe('Transitous User-Agent policy compliance', () => {
  const originalEmail = process.env.TRANSITOUS_CONTACT_EMAIL;

  afterEach(() => {
    if (originalEmail === undefined) {
      delete process.env.TRANSITOUS_CONTACT_EMAIL;
    } else {
      process.env.TRANSITOUS_CONTACT_EMAIL = originalEmail;
    }
  });

  it('includes app name, version, and public repo URL by default', () => {
    delete process.env.TRANSITOUS_CONTACT_EMAIL;
    const ua = getTransitousUserAgent();
    expect(ua).toBe('CaVac/1.0 (https://github.com/shmearr/cavac)');
  });

  it('appends mailto contact when TRANSITOUS_CONTACT_EMAIL is set', () => {
    process.env.TRANSITOUS_CONTACT_EMAIL = 'contact@example.edu';
    const ua = getTransitousUserAgent();
    expect(ua).toBe('CaVac/1.0 (https://github.com/shmearr/cavac; mailto:contact@example.edu)');
  });

  it('uses the active IGN Géoplateforme BAN geocoding endpoint', () => {
    expect(BAN_GEOCODAGE_BASE).toBe('https://data.geopf.fr/geocodage/search');
  });
});

describe('Photon OSM mapping & category formatting', () => {
  it('maps a Paris restaurant with category and full street address', () => {
    const mapped = mapPhotonFeature({
      geometry: { coordinates: [2.3430137, 48.8719356] },
      properties: {
        osm_type: 'N',
        osm_id: 10804882603,
        osm_key: 'amenity',
        osm_value: 'restaurant',
        type: 'house',
        name: 'Bouillon Chartier',
        housenumber: '7',
        street: 'Rue du Faubourg Montmartre',
        postcode: '75009',
        city: 'Paris',
      },
    });

    expect(mapped).toEqual({
      id: 'ph-N10804882603-48.8719',
      name: 'Bouillon Chartier',
      subtitle: 'Restaurant · 7 Rue du Faubourg Montmartre, 75009 Paris',
      lat: 48.8719356,
      lon: 2.3430137,
      kind: 'place',
      source: 'photon',
      category: 'Restaurant',
    });
  });

  it('filters out noisy OSM features like parcel lockers and info screens', () => {
    const locker = mapPhotonFeature({
      geometry: { coordinates: [2.548, 48.665] },
      properties: {
        osm_key: 'amenity',
        osm_value: 'parcel_locker',
        name: 'Septime',
        city: 'Combs-la-Ville',
      },
    });
    const screen = mapPhotonFeature({
      geometry: { coordinates: [2.294, 48.858] },
      properties: {
        osm_key: 'information',
        osm_value: 'screen',
        name: 'Tour Eiffel',
        city: 'Paris',
      },
    });

    expect(locker).toBeNull();
    expect(screen).toBeNull();
  });

  it('filters out features outside Île-de-France', () => {
    const lyonRestaurant = mapPhotonFeature({
      geometry: { coordinates: [4.8357, 45.764] },
      properties: {
        osm_key: 'amenity',
        osm_value: 'restaurant',
        name: 'Paul Bocuse',
        city: 'Lyon',
      },
    });

    expect(lyonRestaurant).toBeNull();
  });

  it('rejects neighboring non-Île-de-France departments inside the bounding box (e.g. Oise 60, Eure-et-Loir 28)', () => {
    const chantillyOise = mapPhotonFeature({
      geometry: { coordinates: [2.464, 49.193] },
      properties: {
        osm_key: 'place',
        osm_value: 'town',
        name: 'Chantilly',
        postcode: '60500',
        county: 'Oise',
        state: 'Hauts-de-France',
        countrycode: 'FR',
      },
    });
    const chartresEureEtLoir = mapPhotonFeature({
      geometry: { coordinates: [1.488, 48.444] },
      properties: {
        osm_key: 'place',
        osm_value: 'city',
        name: 'Chartres',
        postcode: '28000',
        county: 'Eure-et-Loir',
        state: 'Centre-Val de Loire',
        countrycode: 'FR',
      },
    });

    expect(chantillyOise).toBeNull();
    expect(chartresEureEtLoir).toBeNull();
  });

  it('allows valid Paris Region (Île-de-France) locations across all 8 departments', () => {
    // Jouy-en-Josas (78 - Yvelines, HEC Campus)
    expect(
      isStrictlyInParisRegion({
        lat: 48.7575,
        lon: 2.1695,
        state: 'Île-de-France',
        postcode: '78350',
        department: 'Yvelines',
      })
    ).toBe(true);

    // Disneyland / Marne-la-Vallée (77 - Seine-et-Marne)
    expect(
      isStrictlyInParisRegion({
        lat: 48.8674,
        lon: 2.7836,
        context: '77, Seine-et-Marne, Île-de-France',
        postcode: '77700',
      })
    ).toBe(true);

    // Rejects BAN context in Oise (60) even inside bbox
    expect(
      isStrictlyInParisRegion({
        lat: 49.188,
        lon: 2.462,
        context: '60, Oise, Hauts-de-France',
        postcode: '60500',
      })
    ).toBe(false);

    // Rejects Transitous areas outside Île-de-France even inside bbox
    expect(
      isStrictlyInParisRegion({
        lat: 48.448,
        lon: 1.481,
        countryCode: 'FR',
        postcode: '28000',
        areas: [{ name: 'Centre-Val de Loire', adminLevel: 4 }],
      })
    ).toBe(false);
  });

  it('formats Transitous suffixed categories like restaurant_14', () => {
    expect(formatOsmCategory(undefined, 'restaurant_14')).toBe('Restaurant');
    expect(formatOsmCategory(undefined, 'cafe_16')).toBe('Café');
    expect(formatOsmCategory(undefined, 'bar_16')).toBe('Bar');
  });
});

describe('mergeAndRankPlaceSuggestions', () => {
  it('ranks Photon restaurant above low-score BAN street and deduplicates Transitous duplicate', () => {
    const photonRestaurant: PlaceSuggestion = {
      id: 'ph-1',
      name: 'Bouillon Chartier',
      subtitle: 'Restaurant · 7 Rue du Faubourg Montmartre, 75009 Paris',
      lat: 48.8719,
      lon: 2.343,
      kind: 'place',
      source: 'photon',
      category: 'Restaurant',
    };
    const transitousDup: PlaceSuggestion = {
      id: 'tr-1',
      name: 'Bouillon Chartier',
      subtitle: 'Restaurant · Paris 9e Arrondissement, 75009',
      lat: 48.8719,
      lon: 2.343,
      kind: 'place',
      source: 'transitous',
      category: 'Restaurant',
    };
    const weakBanStreet: PlaceSuggestion = {
      id: 'ban-1',
      name: 'Rue Léon Chartier',
      subtitle: 'Rue Léon Chartier 91160 Saulx-les-Chartreux',
      lat: 48.6879,
      lon: 2.2742,
      kind: 'address',
      source: 'ban',
    };

    const merged = mergeAndRankPlaceSuggestions('Bouillon Chartier', {
      transitous: [transitousDup],
      photon: [photonRestaurant],
      ban: [{ place: weakBanStreet, score: 0.46 }],
    });

    expect(merged[0].id).toBe('ph-1');
    expect(merged.some((p) => p.id === 'tr-1')).toBe(false);
    expect(merged[1].id).toBe('ban-1');
  });

  it('keeps Transitous canonical station ahead of Photon railway stop', () => {
    const transitousStation: PlaceSuggestion = {
      id: 'tr-chatelet',
      name: 'Châtelet',
      subtitle: 'Paris 4e Arrondissement, 75004',
      lat: 48.8584,
      lon: 2.3485,
      kind: 'station',
      source: 'transitous',
    };
    const photonStop: PlaceSuggestion = {
      id: 'ph-chatelet',
      name: 'Châtelet',
      subtitle: 'Rue de Rivoli, 75001 Paris',
      lat: 48.8588,
      lon: 2.3474,
      kind: 'station',
      source: 'photon',
    };

    const merged = mergeAndRankPlaceSuggestions('Chatelet', {
      transitous: [transitousStation],
      photon: [photonStop],
      ban: [],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('tr-chatelet');
  });

  it('prioritizes high-confidence BAN address for street-address queries', () => {
    const banAddress: PlaceSuggestion = {
      id: 'ban-rivoli',
      name: '15 Rue de Rivoli',
      subtitle: '15 Rue de Rivoli 75004 Paris',
      lat: 48.8559,
      lon: 2.3576,
      kind: 'address',
      source: 'ban',
    };
    const photonPoi: PlaceSuggestion = {
      id: 'ph-post',
      name: 'Paris Rivoli',
      subtitle: '15 Rue de Rivoli, 75004 Paris',
      lat: 48.8558,
      lon: 2.3577,
      kind: 'place',
      source: 'photon',
    };

    const merged = mergeAndRankPlaceSuggestions('15 rue de Rivoli', {
      transitous: [],
      photon: [photonPoi],
      ban: [{ place: banAddress, score: 0.92 }],
    });

    expect(merged[0].id).toBe('ban-rivoli');
  });
});
