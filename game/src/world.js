// Emberwing — the valley and the fire. Terrain is a grid of cells, each with
// a height, a biome and a fuel load; fire lives on the same grid as an
// intensity per cell, so spread, dousing and scorching are all cell work.
// Trees and houses are billboard lists the renderer sorts by depth.

window.EW = window.EW || {};

EW.world = (() => {
  const { GRID, CELL, WORLD, LAKE, VILLAGE, DOCK, FIRE } = EW.CONFIG;
  const { clamp, lerp, hash2, makeNoise } = EW.random;

  const BIOME = { WATER: 0, SHORE: 1, MEADOW: 2, FOREST: 3, ROCK: 4, VILLAGE: 5 };
  const WATER_LEVEL = 3;

  function cellIndex(cx, cz) { return cz * GRID + cx; }
  function cellOf(x, z) {
    return {
      cx: clamp(Math.floor(x / CELL), 0, GRID - 1),
      cz: clamp(Math.floor(z / CELL), 0, GRID - 1),
    };
  }

  function createWorld(rng, seed) {
    const noise = makeNoise(seed ^ 0x5eed);
    const detail = makeNoise(seed ^ 0xde7a1);
    const count = GRID * GRID;
    const height = new Float32Array(count);
    const biome = new Uint8Array(count);
    const fuel = new Float32Array(count);       // burnable load, 0..1
    const fire = new Float32Array(count);       // intensity, 0..1
    const wet = new Float32Array(count);        // seconds of doused resistance left
    const scorched = new Uint8Array(count);
    const burnLeft = new Float32Array(count);   // seconds of fuel left while burning

    // ---- terrain shape -------------------------------------------------
    for (let cz = 0; cz < GRID; cz += 1) {
      for (let cx = 0; cx < GRID; cx += 1) {
        const x = (cx + 0.5) * CELL;
        const z = (cz + 0.5) * CELL;
        const i = cellIndex(cx, cz);

        // Rolling valley floor, rising to a mountain rim so the playfield
        // reads as a bowl and the horizon is never empty.
        const rimX = Math.abs(x / WORLD - 0.5) * 2;
        const rimZ = Math.abs(z / WORLD - 0.5) * 2;
        const rim = Math.pow(Math.max(rimX, rimZ), 3.2) * 95;
        let h = 7 + noise.fbm(x / 340, z / 340, 4) * 34 + rim;
        h += detail.fbm(x / 90, z / 90, 3) * 5;

        // Lake basin: an elliptical depression pressed below water level,
        // with a soft shore so the scoop run has a readable edge.
        const lakeD = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz);
        if (lakeD < 1.35) {
          const t = clamp((1.35 - lakeD) / 0.55, 0, 1);
          h = lerp(h, -6 + detail.noise(x / 60, z / 60) * 2, t * t * (3 - 2 * t));
        }

        // Village bench: flatten toward a gentle terrace.
        const villageD = Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
        if (villageD < VILLAGE.radius * 1.5) {
          const t = clamp(1 - villageD / (VILLAGE.radius * 1.5), 0, 1);
          h = lerp(h, 16 + detail.noise(x / 120, z / 120) * 3, t * 0.85);
        }

        // Dock apron on the shore.
        const dockD = Math.hypot(x - DOCK.x, z - DOCK.z);
        if (dockD < 90) {
          const t = clamp(1 - dockD / 90, 0, 1);
          h = lerp(h, Math.max(h, 5.5), t * 0.7);
        }

        height[i] = h;

        // ---- biome & fuel ---------------------------------------------
        const forestDensity = noise.fbm(x / 260 + 40, z / 260 + 40, 3);
        if (h < WATER_LEVEL) {
          biome[i] = BIOME.WATER;
        } else if (h < WATER_LEVEL + 2.2 && lakeD < 1.3) {
          biome[i] = BIOME.SHORE;
        } else if (villageD < VILLAGE.radius) {
          biome[i] = BIOME.VILLAGE;
          fuel[i] = 0.25;
        } else if (h > 58) {
          biome[i] = BIOME.ROCK;
          fuel[i] = 0.12;
        } else if (forestDensity > 0.42) {
          biome[i] = BIOME.FOREST;
          fuel[i] = 0.65 + forestDensity * 0.5;
        } else {
          biome[i] = BIOME.MEADOW;
          fuel[i] = 0.4;
        }
        if (biome[i] === BIOME.WATER || biome[i] === BIOME.SHORE) fuel[i] = 0;
      }
    }

    // ---- trees ----------------------------------------------------------
    // One billboard pine per likely forest cell, jittered off the grid.
    // The renderer culls by distance, so a few thousand is fine.
    const trees = [];
    for (let cz = 1; cz < GRID - 1; cz += 1) {
      for (let cx = 1; cx < GRID - 1; cx += 1) {
        const i = cellIndex(cx, cz);
        if (biome[i] !== BIOME.FOREST) continue;
        const roll = hash2(cx, cz, seed ^ 0x7ee5);
        if (roll > 0.62) continue;
        const x = (cx + 0.15 + hash2(cx, cz, 11) * 0.7) * CELL;
        const z = (cz + 0.15 + hash2(cx, cz, 23) * 0.7) * CELL;
        trees.push({
          x, z,
          y: height[i],
          cell: i,
          scale: 0.75 + hash2(cx, cz, 37) * 0.85,
          shade: hash2(cx, cz, 41),
          phase: hash2(cx, cz, 53) * Math.PI * 2,
        });
      }
    }

    // ---- village --------------------------------------------------------
    const roofColors = ['#a44a38', '#8c5a3c', '#7a4a52', '#96503a', '#6e5a44'];
    const wallColors = ['#e8dcc4', '#dfcfae', '#e3d2b8', '#d8c4a4', '#efe3cc'];
    const houses = [];
    let guard = 0;
    while (houses.length < 16 && guard < 600) {
      guard += 1;
      const angle = rng.next() * Math.PI * 2;
      const dist = 26 + Math.pow(rng.next(), 0.7) * (VILLAGE.radius - 46);
      const x = VILLAGE.x + Math.cos(angle) * dist;
      const z = VILLAGE.z + Math.sin(angle) * dist * 0.82;
      if (houses.some((o) => Math.hypot(o.x - x, o.z - z) < 34)) continue;
      const { cx, cz } = cellOf(x, z);
      houses.push({
        x, z,
        y: height[cellIndex(cx, cz)],
        cell: cellIndex(cx, cz),
        rot: rng.range(-0.5, 0.5) + (rng.chance(0.5) ? 0 : Math.PI / 2),
        w: rng.range(15, 21),
        d: rng.range(13, 18),
        wallH: rng.range(8, 11),
        roof: rng.pick(roofColors),
        wall: rng.pick(wallColors),
        lit: rng.range(0.4, 1),
        state: 'ok',          // ok | burning | burned
        heat: 0,              // seconds of adjacent fire endured
        burnLeft: 0,
        phase: rng.next() * Math.PI * 2,
      });
    }
    // The church tower anchors the village silhouette.
    const towerCell = cellOf(VILLAGE.x - 8, VILLAGE.z + 14);
    houses.push({
      x: VILLAGE.x - 8, z: VILLAGE.z + 14,
      y: height[cellIndex(towerCell.cx, towerCell.cz)],
      cell: cellIndex(towerCell.cx, towerCell.cz),
      rot: 0.2, w: 13, d: 13, wallH: 30,
      roof: '#5d6a72', wall: '#e6dcc6', lit: 1,
      state: 'ok', heat: 0, burnLeft: 0, phase: 1.3, tower: true,
    });

    const world = {
      height, biome, fuel, fire, wet, scorched, burnLeft,
      trees, houses,
      burning: new Set(),     // indices of cells currently alight
      totalIgnited: 0,
      seed,
    };
    return world;
  }

  // Bilinear terrain height for flight and rendering.
  function heightAt(world, x, z) {
    const gx = clamp(x / CELL - 0.5, 0, GRID - 1.001);
    const gz = clamp(z / CELL - 0.5, 0, GRID - 1.001);
    const cx = Math.floor(gx);
    const cz = Math.floor(gz);
    const fx = gx - cx;
    const fz = gz - cz;
    const h = world.height;
    const a = h[cellIndex(cx, cz)];
    const b = h[cellIndex(cx + 1, cz)];
    const c = h[cellIndex(cx, cz + 1)];
    const d = h[cellIndex(cx + 1, cz + 1)];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }

  function biomeAt(world, x, z) {
    const { cx, cz } = cellOf(x, z);
    return world.biome[cellIndex(cx, cz)];
  }

  function isWater(world, x, z) {
    return biomeAt(world, x, z) === BIOME.WATER;
  }

  function igniteCell(world, i, intensity) {
    if (world.fuel[i] <= 0.03 || world.scorched[i]) return false;
    if (world.fire[i] <= 0) {
      world.burning.add(i);
      world.burnLeft[i] = FIRE.burnSeconds * (0.55 + world.fuel[i] * 0.7);
      world.totalIgnited += 1;
    }
    world.fire[i] = Math.max(world.fire[i], intensity);
    world.wet[i] = 0;
    return true;
  }

  // Light a cluster: a ragged disc of cells, hottest at the centre.
  function igniteCluster(world, rng, x, z, radius) {
    let lit = 0;
    const { cx, cz } = cellOf(x, z);
    const r = Math.ceil(radius / CELL);
    for (let dz = -r; dz <= r; dz += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
        const d = Math.hypot(dx, dz) * CELL;
        if (d > radius * (0.65 + rng.next() * 0.5)) continue;
        if (igniteCell(world, cellIndex(nx, nz), 0.45 + rng.next() * 0.4)) lit += 1;
      }
    }
    return lit;
  }

  // Choose ignition points upwind of the village in standing forest, far
  // enough to give the player a run at them, close enough to threaten.
  function pickIgnition(world, rng, windFromDeg, waveIndex) {
    for (let attempt = 0; attempt < 220; attempt += 1) {
      // Wind blows FROM windFromDeg, so fronts start on that side.
      const bearing = (windFromDeg + rng.range(-58, 58)) * Math.PI / 180;
      const dist = rng.range(430, 760) - waveIndex * 55;
      const x = VILLAGE.x + Math.sin(bearing) * dist;
      const z = VILLAGE.z + Math.cos(bearing) * dist;
      if (x < 90 || z < 90 || x > WORLD - 90 || z > WORLD - 90) continue;
      if (Math.hypot(x - LAKE.x, z - LAKE.z) < 330) continue;
      const { cx, cz } = cellOf(x, z);
      const i = cellIndex(cx, cz);
      if (world.biome[i] !== BIOME.FOREST || world.scorched[i]) continue;
      if (world.fire[i] > 0) continue;
      return { x, z };
    }
    return { x: 620, z: 1180 };
  }

  const NEIGHBOURS = [
    [1, 0], [-1, 0], [0, 1], [0, -1],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];

  /**
   * Advance the fire one step. wind is {x, z, speed} blowing TOWARD (x, z).
   * Returns events: {type:'house-ignited'|'house-lost', house}.
   */
  function updateFire(world, rng, dt, wind, spreadMul) {
    const events = [];
    if (world.burning.size === 0 && !world.houses.some((h) => h.state === 'burning')) {
      decayWet(world, dt);
      return events;
    }
    const windLen = Math.hypot(wind.x, wind.z) || 1;
    const wx = wind.x / windLen;
    const wz = wind.z / windLen;
    const newlyLit = [];
    const burnedOut = [];

    for (const i of world.burning) {
      // Grow toward full intensity, then starve as the fuel runs out.
      world.burnLeft[i] -= dt;
      const target = world.burnLeft[i] > 14 ? 1 : Math.max(0, world.burnLeft[i] / 14);
      world.fire[i] = clamp(world.fire[i] + (target - world.fire[i]) * FIRE.growRate * dt * 4, 0, 1);
      if (world.burnLeft[i] <= 0) {
        world.fire[i] = 0;
        world.scorched[i] = 1;
        world.fuel[i] = 0;
        burnedOut.push(i);
        continue;
      }
      if (world.fire[i] < 0.22) continue; // too weak to throw sparks

      const cx = i % GRID;
      const cz = (i / GRID) | 0;
      for (const [dx, dz] of NEIGHBOURS) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
        const ni = cellIndex(nx, nz);
        if (world.fire[ni] > 0 || world.fuel[ni] <= 0.03 || world.scorched[ni]) continue;
        const dist = Math.hypot(dx, dz);
        // Downwind neighbours catch far more readily; uphill too.
        const align = (dx * wx + dz * wz) / dist;
        const windFactor = 0.35 + Math.max(0, align) * (0.9 + wind.speed * 0.11);
        const slope = clamp((world.height[ni] - world.height[i]) * 0.05, -0.25, 0.45);
        let p = FIRE.spreadBase * spreadMul * world.fire[i] * world.fuel[ni]
          * windFactor * (1 + slope) * dt / dist;
        if (world.wet[ni] > 0) p *= 0.06;
        if (rng.next() < p) newlyLit.push(ni);
      }
    }
    for (const i of burnedOut) world.burning.delete(i);
    for (const i of newlyLit) igniteCell(world, i, 0.16);

    // Houses: sustained fire on or beside the plot sets the roof alight.
    for (const house of world.houses) {
      if (house.state === 'ok') {
        let heat = 0;
        const { cx, cz } = cellOf(house.x, house.z);
        for (let dz = -1; dz <= 1; dz += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const nx = cx + dx;
            const nz = cz + dz;
            if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
            heat = Math.max(heat, world.fire[cellIndex(nx, nz)]);
          }
        }
        if (heat > 0.35) {
          house.heat += dt * heat;
          if (house.heat > FIRE.houseIgniteSeconds) {
            house.state = 'burning';
            house.burnLeft = FIRE.houseBurnSeconds;
            events.push({ type: 'house-ignited', house });
          }
        } else {
          house.heat = Math.max(0, house.heat - dt * 0.6);
        }
      } else if (house.state === 'burning') {
        house.burnLeft -= dt;
        // A burning house throws fire into its own plot.
        igniteCell(world, house.cell, 0.8);
        if (house.burnLeft <= 0) {
          house.state = 'burned';
          events.push({ type: 'house-lost', house });
        }
      }
    }

    decayWet(world, dt);
    return events;
  }

  function decayWet(world, dt) {
    // Only cells near recent drops are wet; a full sweep each step is still
    // cheap (28k floats) and keeps the bookkeeping honest.
    const wet = world.wet;
    for (let i = 0; i < wet.length; i += 1) {
      if (wet[i] > 0) wet[i] = Math.max(0, wet[i] - dt);
    }
  }

  /**
   * Water landing at (x, z): douse cells in radius, strongest at the centre.
   * Returns {doused: total intensity removed, cellsOut, housesSaved-ish
   * cooling}. Also cools burning houses under the drop.
   */
  function douse(world, x, z, radius, strength) {
    const { cx, cz } = cellOf(x, z);
    const r = Math.ceil(radius / CELL);
    let doused = 0;
    let cellsOut = 0;
    for (let dz = -r; dz <= r; dz += 1) {
      for (let dx = -r; dx <= r; dx += 1) {
        const nx = cx + dx;
        const nz = cz + dz;
        if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
        const d = Math.hypot((nx + 0.5) * CELL - x, (nz + 0.5) * CELL - z);
        if (d > radius) continue;
        const falloff = 1 - (d / radius) * 0.75;
        const i = cellIndex(nx, nz);
        world.wet[i] = Math.max(world.wet[i], FIRE.wetSeconds * falloff);
        if (world.fire[i] > 0) {
          const before = world.fire[i];
          world.fire[i] = Math.max(0, before - strength * falloff);
          doused += before - world.fire[i];
          if (world.fire[i] <= 0.02) {
            world.fire[i] = 0;
            world.burning.delete(i);
            cellsOut += 1;
          }
        }
      }
    }
    // Direct hits cool a burning house and can save it.
    let housesCooled = 0;
    for (const house of world.houses) {
      if (house.state !== 'burning') continue;
      if (Math.hypot(house.x - x, house.z - z) < radius + 16) {
        house.burnLeft += strength * 26;
        house.heat = Math.max(0, house.heat - strength * 8);
        if (house.burnLeft > FIRE.houseBurnSeconds * 1.15) {
          house.state = 'ok';
          house.heat = 0;
          housesCooled += 1;
        }
      }
    }
    return { doused, cellsOut, housesCooled };
  }

  function fireStats(world) {
    let intensity = 0;
    for (const i of world.burning) intensity += world.fire[i];
    return { cells: world.burning.size, intensity };
  }

  function nearestFire(world, x, z) {
    let best = null;
    let bestD = Infinity;
    for (const i of world.burning) {
      const cx = (i % GRID + 0.5) * CELL;
      const cz = (((i / GRID) | 0) + 0.5) * CELL;
      const d = Math.hypot(cx - x, cz - z);
      if (d < bestD) {
        bestD = d;
        best = { x: cx, z: cz, dist: d, intensity: world.fire[i] };
      }
    }
    for (const house of world.houses) {
      if (house.state !== 'burning') continue;
      const d = Math.hypot(house.x - x, house.z - z);
      if (d < bestD) {
        bestD = d;
        best = { x: house.x, z: house.z, dist: d, intensity: 1, house: true };
      }
    }
    return best;
  }

  function housesStanding(world) {
    return world.houses.filter((h) => h.state !== 'burned').length;
  }
  function housesLost(world) {
    return world.houses.filter((h) => h.state === 'burned').length;
  }

  return {
    BIOME, WATER_LEVEL, createWorld, heightAt, biomeAt, isWater,
    igniteCluster, pickIgnition, updateFire, douse, fireStats,
    nearestFire, housesStanding, housesLost, cellOf, cellIndex,
  };
})();
