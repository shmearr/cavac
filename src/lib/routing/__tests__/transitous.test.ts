import { afterEach, describe, expect, it } from 'vitest';
import {
  BAN_GEOCODAGE_BASE,
  formatOsmCategory,
  getTransitousUserAgent,
  isLongDistanceOrIntercityLeg,
  isStrictlyInParisRegion,
  LOCAL_TRANSIT_MODES,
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
  it('ranks Photon restaurant first, deduplicates Transitous duplicate, and prunes off-topic weak BAN street', () => {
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

    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('ph-1');
  });

  it('matches across name + subtitle so "Idam Versailles" puts Idam in Versailles #1 and drops unrelated Versailles stations', () => {
    const idamVersailles: PlaceSuggestion = {
      id: 'ph-idam-versailles',
      name: 'Idam',
      subtitle: 'Restaurant · Rue au Pain, 78000 Versailles',
      lat: 48.8061,
      lon: 2.1312,
      kind: 'place',
      source: 'photon',
      category: 'Restaurant',
    };
    const porteDeVersailles: PlaceSuggestion = {
      id: 'tr-porte-versailles',
      name: 'Porte de Versailles',
      subtitle: 'Paris 15e Arrondissement, 75015',
      lat: 48.8325,
      lon: 2.2878,
      kind: 'station',
      source: 'transitous',
    };
    const versaillesChantiers: PlaceSuggestion = {
      id: 'tr-versailles-chantiers',
      name: 'Versailles Chantiers',
      subtitle: 'Chantiers, Versailles, 78000',
      lat: 48.7958,
      lon: 2.1359,
      kind: 'station',
      source: 'transitous',
    };

    const merged = mergeAndRankPlaceSuggestions('Idam Versailles', {
      transitous: [
        { place: porteDeVersailles, modes: ['SUBWAY', 'TRAM'], importance: 6 },
        { place: versaillesChantiers, modes: ['REGIONAL_RAIL'], importance: 6 },
      ],
      photon: [idamVersailles],
      ban: [],
    });

    expect(merged).toHaveLength(1);
    expect(merged[0].id).toBe('ph-idam-versailles');
  });

  it('prunes fuzzy typo noise (Idem, idzm, IDM) when exact matches exist for "idam"', () => {
    const idamParis: PlaceSuggestion = {
      id: 'ph-idam-paris',
      name: 'IDAM',
      subtitle: 'Restaurant · Rue Beaugrenelle, 75015 Paris',
      lat: 48.8475,
      lon: 2.2855,
      kind: 'place',
      source: 'photon',
      category: 'Restaurant',
    };
    const idamVersailles: PlaceSuggestion = {
      id: 'ph-idam-versailles',
      name: 'Idam',
      subtitle: 'Restaurant · Rue au Pain, 78000 Versailles',
      lat: 48.8061,
      lon: 2.1312,
      kind: 'place',
      source: 'photon',
      category: 'Restaurant',
    };
    const fuzzyIdem: PlaceSuggestion = {
      id: 'ph-idem',
      name: 'Idem',
      subtitle: "Rue d'Assas, 75006 Paris",
      lat: 48.8418,
      lon: 2.3352,
      kind: 'place',
      source: 'photon',
    };
    const fuzzyIdm: PlaceSuggestion = {
      id: 'ph-idm',
      name: 'IDM',
      subtitle: 'Shop · 8 Rue Française, 75001 Paris',
      lat: 48.8644,
      lon: 2.3478,
      kind: 'place',
      source: 'photon',
      category: 'Shop',
    };

    const merged = mergeAndRankPlaceSuggestions('idam', {
      transitous: [],
      photon: [idamParis, idamVersailles, fuzzyIdem, fuzzyIdm],
      ban: [],
    });

    expect(merged.map((p) => p.id)).toEqual(['ph-idam-paris', 'ph-idam-versailles']);
  });

  it('ranks rail/metro hubs above far-out rural bus stops and rural BAN hamlets', () => {
    const chateletMetro: PlaceSuggestion = {
      id: 'tr-chatelet-metro',
      name: 'Châtelet - Les Halles',
      subtitle: 'Paris 1er Arrondissement, 75001',
      lat: 48.8617,
      lon: 2.347,
      kind: 'station',
      source: 'transitous',
    };
    const ruralBusStop: PlaceSuggestion = {
      id: 'tr-rural-bus',
      name: 'Châtelet',
      subtitle: 'Montereau-Fault-Yonne, Provins, 77130',
      lat: 48.3837,
      lon: 2.9441,
      kind: 'station',
      source: 'transitous',
    };

    const merged = mergeAndRankPlaceSuggestions('Chatelet', {
      transitous: [
        { place: ruralBusStop, modes: ['BUS'], importance: 0 },
        { place: chateletMetro, modes: ['SUBWAY', 'REGIONAL_RAIL'], importance: 6 },
      ],
      photon: [],
      ban: [],
    });

    expect(merged[0].id).toBe('tr-chatelet-metro');
  });

  it('filters out OSM boundary/political cantons like Versailles-2 in mapPhotonFeature', () => {
    const canton = mapPhotonFeature({
      geometry: { coordinates: [2.1701, 48.7796] },
      properties: {
        osm_key: 'boundary',
        osm_value: 'political',
        type: 'other',
        name: 'Versailles-2',
        city: 'Jouy-en-Josas',
        postcode: '78350',
        state: 'Île-de-France',
        countrycode: 'FR',
      },
    });
    const adminDup = mapPhotonFeature({
      geometry: { coordinates: [2.0932, 48.7954] },
      properties: {
        osm_key: 'boundary',
        osm_value: 'administrative',
        type: 'city',
        name: 'Versailles',
        county: 'Yvelines',
        state: 'Île-de-France',
        countrycode: 'FR',
      },
    });

    expect(canton).toBeNull();
    expect(adminDup).toBeNull();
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
      ban: [{ place: banAddress, score: 0.92, banType: 'housenumber' }],
    });

    expect(merged[0].id).toBe('ban-rivoli');
  });

  it('ignores English stopwords like "the" so "The Moose Paris" does not surface "Rose Thé"', () => {
    const theMoose: PlaceSuggestion = {
      id: 'tr-moose',
      name: 'The Moose Bar',
      subtitle: "Bar · Quartier de l'Odéon, Paris 6e Arrondissement",
      lat: 48.8515,
      lon: 2.3379,
      kind: 'place',
      source: 'transitous',
      category: 'Bar',
    };
    const roseThe: PlaceSuggestion = {
      id: 'tr-rose-the',
      name: 'Rose Thé',
      subtitle: 'Café · Quartier Sainte-Marguerite, Paris 11e Arrondissement, 75011',
      lat: 48.852,
      lon: 2.382,
      kind: 'place',
      source: 'transitous',
      category: 'Café',
    };

    const merged = mergeAndRankPlaceSuggestions('The Moose Paris', {
      transitous: [theMoose, roseThe],
      photon: [],
      ban: [],
    });

    expect(merged.map((p) => p.id)).toEqual(['tr-moose']);
  });

  it('prefers primary venue name match on partial multi-word queries ("Corcoran\'s Clichy")', () => {
    const corcorans: PlaceSuggestion = {
      id: 'tr-corcorans',
      name: "Corcoran's Irish Pub",
      subtitle: 'Bar · Quartier des Grandes-Carrières, Paris 18e Arrondissement, 75018',
      lat: 48.8842,
      lon: 2.3274,
      kind: 'place',
      source: 'transitous',
      category: 'Bar',
    };
    const porteDeClichy: PlaceSuggestion = {
      id: 'tr-porte-clichy',
      name: 'Porte de Clichy',
      subtitle: 'Quartier des Épinettes, Paris 17e Arrondissement',
      lat: 48.8944,
      lon: 2.3133,
      kind: 'station',
      source: 'transitous',
    };

    const merged = mergeAndRankPlaceSuggestions("Corcoran's Clichy", {
      transitous: [
        { place: porteDeClichy, modes: ['SUBWAY', 'REGIONAL_RAIL'], importance: 6 },
        { place: corcorans },
      ],
      photon: [],
      ban: [],
    });

    expect(merged[0].id).toBe('tr-corcorans');
  });

  it('prefers exact whole-word venue match ("Olympia Bruno Coquatrix") over prefix-only match ("Olympiades")', () => {
    const olympia: PlaceSuggestion = {
      id: 'tr-olympia',
      name: 'Olympia Bruno Coquatrix',
      subtitle: "Venue · Quartier de la Chaussée-d'Antin, Paris 9e Arrondissement, 75009",
      lat: 48.8702,
      lon: 2.3284,
      kind: 'place',
      source: 'transitous',
      category: 'Venue',
    };
    const olympiades: PlaceSuggestion = {
      id: 'tr-olympiades',
      name: 'Olympiades',
      subtitle: 'Quartier de la Gare, Paris 13e Arrondissement, 75013',
      lat: 48.8269,
      lon: 2.3672,
      kind: 'station',
      source: 'transitous',
    };

    const merged = mergeAndRankPlaceSuggestions('Olympia Paris', {
      transitous: [
        { place: olympiades, modes: ['SUBWAY'], importance: 4 },
        { place: olympia },
      ],
      photon: [],
      ban: [],
    });

    expect(merged[0].id).toBe('tr-olympia');
  });
});

describe('Local transit mode filtering (excludes TGV / long-distance rail)', () => {
  it('excludes HIGHSPEED_RAIL and LONG_DISTANCE from LOCAL_TRANSIT_MODES while keeping RER/Transilien/Metro/Tram/Bus', () => {
    const modes = LOCAL_TRANSIT_MODES.split(',');
    expect(modes).toContain('SUBWAY');
    expect(modes).toContain('REGIONAL_RAIL');
    expect(modes).toContain('SUBURBAN');
    expect(modes).toContain('TRAM');
    expect(modes).toContain('BUS');
    expect(modes).not.toContain('HIGHSPEED_RAIL');
    expect(modes).not.toContain('LONG_DISTANCE');
    expect(modes).not.toContain('COACH');
  });

  it('flags TGV INOUI, OUIGO, Intercités, and high-speed rail legs as long-distance', () => {
    expect(
      isLongDistanceOrIntercityLeg({ mode: 'HIGHSPEED_RAIL', routeShortName: 'TGV INOUI 8404' })
    ).toBe(true);
    expect(
      isLongDistanceOrIntercityLeg({ mode: 'REGIONAL_RAIL', routeShortName: 'OUIGO 7612' })
    ).toBe(true);
    expect(
      isLongDistanceOrIntercityLeg({ mode: 'LONG_DISTANCE', routeShortName: 'IC 3604' })
    ).toBe(true);
  });

  it('allows normal Île-de-France commuter lines (RER B, Transilien N, Metro 4, Tram T12, Bus 6132)', () => {
    expect(isLongDistanceOrIntercityLeg({ mode: 'REGIONAL_RAIL', routeShortName: 'B' })).toBe(false);
    expect(isLongDistanceOrIntercityLeg({ mode: 'REGIONAL_RAIL', routeShortName: 'N' })).toBe(false);
    expect(isLongDistanceOrIntercityLeg({ mode: 'SUBWAY', routeShortName: '4' })).toBe(false);
    expect(isLongDistanceOrIntercityLeg({ mode: 'TRAM', routeShortName: 'T12' })).toBe(false);
    expect(isLongDistanceOrIntercityLeg({ mode: 'BUS', routeShortName: '6132' })).toBe(false);
  });
});
