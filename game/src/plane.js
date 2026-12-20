// Emberwing — the water bomber. A forgiving arcade flight model with the
// three things that matter for the job modelled honestly: bank turns you,
// pitch trades speed for altitude, and the scoop only bites low, level and
// not-too-fast over the lake. Hull damage comes from terrain, trees, smoke
// and abusing the scoops; the dock on the shore refuels and patches up.

window.EW = window.EW || {};

EW.plane = (() => {
  const { PLANE, DOCK, WORLD } = EW.CONFIG;
  const { clamp, damp } = EW.random;
  const { heightAt, isWater, biomeAt, BIOME, WATER_LEVEL } = EW.world;

  function createPlane(paint) {
    return {
      // Start on a downwind leg over the lake, pointed at the valley.
      x: 430, y: 86, z: 250,
      heading: 0.5,          // radians clockwise from north
      bank: 0,               // -1..1, visual and turn input
      pitch: 0,              // -1..1 visual pitch
      speed: PLANE.cruiseSpeed,
      vy: 0,
      tank: 0,
      fuel: PLANE.fuelCapacity,
      hull: PLANE.hullCapacity,
      scooping: false,
      scoopQuality: 0,       // 0..1 how cleanly the scoops are biting
      dropping: false,
      dropT: 0,
      servicing: false,
      smoke: 0,              // 0..1 smoke density around the aircraft
      shake: 0,              // turbulence / damage shake, decays
      propAngle: 0,
      paint,
      damageFlash: 0,
      lowFuelWarned: false,
    };
  }

  function forward(plane) {
    return { x: Math.sin(plane.heading), z: Math.cos(plane.heading) };
  }

  function altitudeAboveGround(world, plane) {
    return plane.y - Math.max(heightAt(world, plane.x, plane.z), WATER_LEVEL);
  }

  /**
   * Advance the aircraft. input is {bank, pitch, boost} with bank/pitch in
   * -1..1 (pitch +1 climbs). env carries difficulty multipliers and the
   * smoke density at the plane. Returns event strings for sound and toasts:
   * 'scoop-start', 'tank-full', 'hull-hit', 'tree-scrape', 'dock-service',
   * 'fuel-empty', 'hull-critical'.
   */
  function updatePlane(world, plane, input, dt, env) {
    const events = [];
    const diff = env.difficulty;

    // --- attitude -------------------------------------------------------
    const bankTarget = clamp(input.bank, -1, 1);
    plane.bank = damp(plane.bank, bankTarget, 3.4, dt);
    const turnAuthority = clamp(plane.speed / PLANE.cruiseSpeed, 0.55, 1.25);
    plane.heading += plane.bank * PLANE.turnRate * turnAuthority * dt;

    const pitchTarget = clamp(input.pitch, -1, 1);
    plane.pitch = damp(plane.pitch, pitchTarget, 3.0, dt);

    // --- speed & climb ----------------------------------------------------
    let speedTarget = input.boost ? PLANE.boostSpeed : PLANE.cruiseSpeed;
    // Climbing bleeds speed, diving gains it; a full tank is heavier.
    speedTarget -= plane.pitch * 13;
    speedTarget -= (plane.tank / PLANE.tankCapacity) * 5;
    if (plane.scooping) speedTarget -= 9;              // scoop drag
    if (plane.smoke > 0.55) speedTarget -= 12;         // fouled engine
    if (plane.fuel <= 0) speedTarget = PLANE.minSpeed - 6;
    plane.speed = damp(plane.speed, speedTarget, 0.55, dt);

    let vyTarget = plane.pitch * PLANE.climbRate;
    if (plane.speed < PLANE.minSpeed) {
      // Slow flight mushes downward; the valley floor is not forgiving.
      vyTarget -= (PLANE.minSpeed - plane.speed) * 0.85;
    }
    if (plane.fuel <= 0) vyTarget = Math.min(vyTarget, -7);
    plane.vy = damp(plane.vy, vyTarget, 2.2, dt);

    const fwd = forward(plane);
    plane.x += fwd.x * plane.speed * dt;
    plane.z += fwd.z * plane.speed * dt;
    plane.y += plane.vy * dt;
    plane.propAngle += dt * (26 + plane.speed * 0.55);
    plane.shake = Math.max(0, plane.shake - dt * 1.8);
    plane.damageFlash = Math.max(0, plane.damageFlash - dt * 2.4);

    // Valley walls: gentle push back toward the bowl rather than a hard stop.
    const margin = 60;
    if (plane.x < margin || plane.x > WORLD - margin
      || plane.z < margin || plane.z > WORLD - margin) {
      plane.x = clamp(plane.x, margin, WORLD - margin);
      plane.z = clamp(plane.z, margin, WORLD - margin);
    }
    plane.y = Math.min(plane.y, PLANE.maxAltitude);

    // --- fuel -------------------------------------------------------------
    if (plane.fuel > 0) {
      const burn = (input.boost ? PLANE.fuelBoost : PLANE.fuelCruise) * diff.fuelMul;
      plane.fuel = Math.max(0, plane.fuel - burn * dt);
      if (plane.fuel <= 0) events.push('fuel-empty');
      else if (plane.fuel < 18 && !plane.lowFuelWarned) {
        plane.lowFuelWarned = true;
        events.push('fuel-low');
      }
      if (plane.fuel > 30) plane.lowFuelWarned = false;
    }

    // --- ground, water and trees -----------------------------------------
    const ground = heightAt(world, plane.x, plane.z);
    const overWater = isWater(world, plane.x, plane.z);
    const surface = overWater ? WATER_LEVEL : ground;
    const agl = plane.y - surface;

    const wasScooping = plane.scooping;
    plane.scooping = false;
    plane.scoopQuality = 0;

    if (overWater && agl < PLANE.scoopMaxAltitude && plane.vy < 9) {
      // The scoop run: low, roughly level, moderate speed.
      const level = 1 - Math.abs(plane.bank) * 0.85;
      const speedOk = plane.speed <= PLANE.scoopMaxSpeed
        ? 1
        : clamp(1 - (plane.speed - PLANE.scoopMaxSpeed) / 26, 0, 1);
      const heightOk = clamp(1 - Math.max(0, agl - 5) / (PLANE.scoopMaxAltitude - 5), 0, 1);
      plane.scoopQuality = clamp(level * speedOk * (0.35 + heightOk * 0.65), 0, 1);
      if (plane.scoopQuality > 0.12 && plane.tank < PLANE.tankCapacity) {
        plane.scooping = true;
        if (!wasScooping) events.push('scoop-start');
        plane.tank = Math.min(
          PLANE.tankCapacity,
          plane.tank + PLANE.scoopRate * plane.scoopQuality * dt,
        );
        if (plane.tank >= PLANE.tankCapacity) events.push('tank-full');
        // Skimming drags the nose toward the surface; hold her up.
        plane.y = Math.max(plane.y, WATER_LEVEL + 4.5);
        plane.shake = Math.max(plane.shake, 0.25);
        if (plane.speed > PLANE.scoopMaxSpeed + 6) {
          damage(plane, dt * 5.5 / diff.hullMul, events, 'scoop-abuse');
        }
      }
    }

    if (!overWater && agl < 5) {
      // Terrain strike: bounce off with damage scaled by sink and speed.
      const severity = clamp((-plane.vy) * 0.55 + (plane.speed - 55) * 0.16, 2, 26);
      damage(plane, severity / diff.hullMul, events, 'hull-hit');
      plane.y = surface + 6;
      plane.vy = Math.max(plane.vy, 9);
      plane.shake = 1;
    } else if (overWater && agl < 3.2 && plane.vy < -6) {
      // Pancaking onto the lake.
      damage(plane, clamp(-plane.vy * 0.7, 2, 18) / diff.hullMul, events, 'hull-hit');
      plane.y = WATER_LEVEL + 4.5;
      plane.vy = Math.max(plane.vy, 5);
      plane.shake = 0.9;
    }

    // Tree tops: scraping the canopy over forest.
    if (!overWater && biomeAt(world, plane.x, plane.z) === BIOME.FOREST
      && agl >= 5 && agl < 14.5) {
      damage(plane, dt * 6.5 / diff.hullMul, events, 'tree-scrape');
      plane.shake = Math.max(plane.shake, 0.55);
    }

    // --- smoke ------------------------------------------------------------
    plane.smoke = damp(plane.smoke, env.smoke, 1.6, dt);
    if (plane.smoke > 0.62) {
      damage(plane, dt * 2.1 / diff.hullMul, events, 'smoke');
      plane.shake = Math.max(plane.shake, 0.4);
    }

    // --- dock service -------------------------------------------------------
    const dockDist = Math.hypot(plane.x - DOCK.x, plane.z - DOCK.z);
    const wasServicing = plane.servicing;
    plane.servicing = dockDist < DOCK.radius
      && plane.y - surface < PLANE.dockMaxAltitude
      && plane.speed < 84;
    if (plane.servicing) {
      if (!wasServicing) events.push('dock-service');
      plane.fuel = Math.min(PLANE.fuelCapacity, plane.fuel + PLANE.dockFuelRate * dt);
      plane.hull = Math.min(PLANE.hullCapacity, plane.hull + PLANE.dockRepairRate * dt);
    }

    return events;
  }

  function damage(plane, amount, events, kind) {
    if (amount <= 0) return;
    const before = plane.hull;
    plane.hull = Math.max(0, plane.hull - amount);
    plane.damageFlash = Math.min(1, plane.damageFlash + amount * 0.09);
    if (before > 26 && plane.hull <= 26) events.push('hull-critical');
    if (amount > 1.6) events.push(kind);
  }

  // Begin a drop if there is water to drop. The state module owns the
  // falling water; this just runs the doors.
  function startDrop(plane) {
    if (plane.tank < 4 || plane.dropping) return false;
    plane.dropping = true;
    plane.dropT = 0;
    return true;
  }

  // Fraction of the tank released this step while the doors are open.
  function updateDrop(plane, dt) {
    if (!plane.dropping) return 0;
    plane.dropT += dt;
    const rate = PLANE.tankCapacity / PLANE.dropSeconds;
    const released = Math.min(plane.tank, rate * dt);
    plane.tank -= released;
    if (plane.tank <= 0.01 || plane.dropT > PLANE.dropSeconds * 1.4) {
      plane.tank = Math.max(0, plane.tank);
      plane.dropping = false;
    }
    return released;
  }

  return { createPlane, updatePlane, startDrop, updateDrop, forward, altitudeAboveGround };
})();
