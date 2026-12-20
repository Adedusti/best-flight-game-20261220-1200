// Emberwing — shared constants. Every module reads tuning from here so the
// flight model, fire simulation, renderer and HUD agree on the same valley.
//
// World coordinates: x runs east, z runs north, y is altitude, all in
// metres-ish units. Heading is radians clockwise from north, so the forward
// vector is (sin h, cos h) in (x, z) and right is (cos h, -sin h).

window.EW = window.EW || {};

EW.CONFIG = (() => {
  const GRID = 168;          // terrain cells per side
  const CELL = 10;           // world units per cell
  const WORLD = GRID * CELL; // 1680 x 1680 valley

  // Landmarks of the valley. The lake sits south-west, the village on a
  // meadow bench north-east of it, and the fire-service dock on the lake's
  // north-east shore — the scoop run and the village are never far apart,
  // but the fire starts upwind of both.
  const LAKE = { x: 430, z: 440, rx: 265, rz: 215 };
  const VILLAGE = { x: 1175, z: 985, radius: 150 };
  const DOCK = { x: 655, z: 625, radius: 85 };

  const PLANE = {
    cruiseSpeed: 64,
    minSpeed: 40,
    boostSpeed: 98,
    accel: 26,            // speed change per second toward target
    turnRate: 0.62,       // radians per second at full bank
    climbRate: 30,        // altitude units per second at full pitch
    maxAltitude: 210,
    tankCapacity: 100,
    scoopRate: 36,        // tank units per second while scooping
    scoopMaxAltitude: 17, // above the water surface
    scoopMaxSpeed: 82,    // faster than this and the scoops tear at the hull
    dropSeconds: 0.95,    // how long a full tank takes to empty
    fuelCapacity: 100,
    fuelCruise: 0.5,      // per second
    fuelBoost: 1.6,
    hullCapacity: 100,
    dockFuelRate: 16,     // per second on a low pass over the dock
    dockRepairRate: 7,
    dockMaxAltitude: 46,
  };

  const FIRE = {
    // A burning cell climbs toward 1, then burns down to scorched earth.
    growRate: 0.16,        // intensity per second while fuel remains
    burnSeconds: 95,       // roughly how long a cell burns unaided
    spreadBase: 0.0062,     // per-second ignition chance scale, per neighbour
    wetSeconds: 26,        // how long doused ground resists re-ignition
    houseIgniteSeconds: 7, // sustained adjacent fire before a house catches
    houseBurnSeconds: 42,
  };

  // Three waves: each is a fresh set of ignitions with a stronger, veering
  // wind. Clearing wave three (every front out, village standing) wins.
  const WAVES = [
    { ignitions: 3, windSpeed: 7,  windFrom: 232, spread: 0.8,  label: 'Wave 1 — first fronts' },
    { ignitions: 4, windSpeed: 11, windFrom: 248, spread: 1.05, label: 'Wave 2 — the wind freshens' },
    { ignitions: 5, windSpeed: 15, windFrom: 264, spread: 1.3,  label: 'Wave 3 — evening blow-up' },
  ];

  const DIFFICULTY = {
    cadet: {
      label: 'Cadet',
      note: 'Gentler spread, a bigger tank margin and a forgiving hull. Learn the scoop run.',
      spreadMul: 0.68, windMul: 0.75, fuelMul: 0.7, hullMul: 1.35,
      housesToLose: 7, scoreMul: 0.8,
    },
    pilot: {
      label: 'Pilot',
      note: 'The valley as it is: honest wind, honest fire. The intended sortie.',
      spreadMul: 1.0, windMul: 1.0, fuelMul: 1.0, hullMul: 1.0,
      housesToLose: 5, scoreMul: 1.0,
    },
    ace: {
      label: 'Ace',
      note: 'Faster fronts, gusting crosswind and no slack in the tanks. For the logbook.',
      spreadMul: 1.32, windMul: 1.3, fuelMul: 1.25, hullMul: 0.8,
      housesToLose: 4, scoreMul: 1.5,
    },
  };

  // Paint schemes for the water bomber: hull, accent stripe, wing top.
  const PAINTS = [
    { id: 'ember',  name: 'Ember Orange', hull: '#f2762a', accent: '#fff3df', wing: '#e8641f', swatch: 'linear-gradient(135deg,#ffb35c,#f2762a 60%,#fff3df)' },
    { id: 'rescue', name: 'Rescue Yellow', hull: '#f4b41f', accent: '#274b63', wing: '#e8a30c', swatch: 'linear-gradient(135deg,#ffd75e,#f4b41f 60%,#274b63)' },
    { id: 'lake',   name: 'Lake Teal', hull: '#1f8a9e', accent: '#ffe9c4', wing: '#177184', swatch: 'linear-gradient(135deg,#57c8e8,#1f8a9e 60%,#ffe9c4)' },
    { id: 'crimson', name: 'Crimson Wing', hull: '#b83a34', accent: '#f6e3c8', wing: '#9e2f2a', swatch: 'linear-gradient(135deg,#e86a5e,#b83a34 60%,#f6e3c8)' },
  ];

  const SCORE = {
    perIntensity: 14,     // points per unit of fire intensity doused
    cellOut: 25,          // bonus when a cell goes fully out by water
    houseSaved: 400,      // per standing house at victory
    waveClear: 600,
    accuracyBonus: 500,   // scaled by share of dropped water that hit fire
  };

  const STEP = 1 / 60;
  const BEST_KEY = 'emberwing-best-score';

  return {
    GRID, CELL, WORLD, LAKE, VILLAGE, DOCK, PLANE, FIRE, WAVES,
    DIFFICULTY, PAINTS, SCORE, STEP, BEST_KEY,
  };
})();
