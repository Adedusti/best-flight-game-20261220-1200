// Emberwing — game state and rules. Owns the screen flow (briefing attract
// mode, playing, paused, report), the three fire waves, wind and gusts, the
// falling water, ambient particles (smoke, embers, steam, scoop spray),
// score and the win/lose judgement. Rendering and sound only read this.

window.EW = window.EW || {};

EW.state = (() => {
  const { PLANE, WAVES, DIFFICULTY, SCORE, VILLAGE } = EW.CONFIG;
  const { clamp, lerp, angleDelta } = EW.random;
  const W = EW.world;
  const P = EW.plane;

  const SCREEN = { BRIEFING: 'briefing', PLAYING: 'playing', PAUSED: 'paused', REPORT: 'report' };

  function createGame(seed) {
    const game = {
      seed,
      screen: SCREEN.BRIEFING,
      difficultyId: 'pilot',
      paintIndex: 0,
      world: null,
      plane: null,
      rng: null,
      time: 0,
      wave: 0,               // 1-based once playing
      waveState: 'idle',     // idle | active | intermission
      intermissionT: 0,
      wind: { x: 0, z: 0, speed: 0, fromDeg: 232, gust: 0 },
      water: [],             // falling drop particles
      particles: [],         // smoke / ember / steam / spray
      toasts: [],
      events: [],            // sound + announcement events for main.js
      score: 0,
      stats: freshStats(),
      result: null,          // {won, reason, grade, lines}
      glideT: 0,
      gustToastCooldown: 0,
      attractAngle: 0,
      shake: 0,
    };
    resetAttract(game);
    return game;
  }

  function freshStats() {
    return {
      drops: 0, waterDropped: 0, waterOnFire: 0, cellsOut: 0,
      intensityDoused: 0, housesSaved: 0, housesLost: 0,
      wavesCleared: 0, scoopRuns: 0, time: 0,
    };
  }

  function difficulty(game) { return DIFFICULTY[game.difficultyId]; }
  function paint(game) { return EW.CONFIG.PAINTS[game.paintIndex]; }

  // The briefing backdrop: the real valley with the first fronts already
  // burning, flown by a gentle autopilot circuit.
  function resetAttract(game) {
    game.rng = EW.random.createRandom(game.seed);
    game.world = W.createWorld(game.rng, game.seed);
    game.plane = P.createPlane(paint(game));
    game.plane.x = 760; game.plane.y = 104; game.plane.z = 420;
    game.plane.heading = 0.9;
    game.water = [];
    game.particles = [];
    game.toasts = [];
    game.wave = 0;
    game.waveState = 'idle';
    setWind(game, WAVES[0]);
    igniteWave(game, 0, true);
    game.screen = SCREEN.BRIEFING;
  }

  function startGame(game) {
    game.rng = EW.random.createRandom(game.seed);
    game.world = W.createWorld(game.rng, game.seed);
    game.plane = P.createPlane(paint(game));
    game.water = [];
    game.particles = [];
    game.toasts = [];
    game.events = [];
    game.score = 0;
    game.stats = freshStats();
    game.result = null;
    game.time = 0;
    game.glideT = 0;
    game.wave = 1;
    setWind(game, WAVES[0]);
    igniteWave(game, 0, false);
    game.waveState = 'active';
    game.screen = SCREEN.PLAYING;
    toast(game, WAVES[0].label, 'Skim the lake to fill the tank, then drop on the fronts.', 5.2);
    game.events.push('takeoff');
  }

  function setWind(game, waveDef) {
    const diff = difficulty(game);
    game.wind.fromDeg = waveDef.windFrom;
    game.wind.baseSpeed = waveDef.windSpeed * diff.windMul;
    updateWindVector(game, 0);
  }

  function updateWindVector(game, dt) {
    // Wind blows FROM fromDeg (compass) toward the opposite bearing, with a
    // slow veer and gusting that strengthens in later waves.
    const t = game.time;
    const veer = Math.sin(t * 0.045 + game.wave * 1.7) * 14;
    const gustWave = Math.sin(t * 0.55) * 0.5 + Math.sin(t * 1.31 + 2.1) * 0.32
      + Math.sin(t * 2.7 + 0.6) * 0.18;
    const gustAmp = 0.16 + game.wave * 0.07;
    game.wind.gust = gustWave;
    game.wind.speed = Math.max(1.5, game.wind.baseSpeed * (1 + gustWave * gustAmp));
    const toward = (game.wind.fromDeg + veer + 180) * Math.PI / 180;
    game.wind.x = Math.sin(toward) * game.wind.speed;
    game.wind.z = Math.cos(toward) * game.wind.speed;
    game.wind.towardDeg = ((game.wind.fromDeg + veer + 180) % 360 + 360) % 360;
    if (dt > 0 && game.screen === SCREEN.PLAYING) {
      game.gustToastCooldown -= dt;
      if (gustWave > 0.92 && game.gustToastCooldown <= 0 && game.wave >= 2) {
        game.gustToastCooldown = 26;
        toast(game, 'Gust front', 'The wind is surging — drops will drift further downwind.', 3.4);
        game.events.push('gust');
      }
    }
  }

  function igniteWave(game, waveIndex, preview) {
    const def = WAVES[waveIndex];
    for (let n = 0; n < def.ignitions; n += 1) {
      const spot = W.pickIgnition(game.world, game.rng, def.windFrom, waveIndex);
      W.igniteCluster(game.world, game.rng, spot.x, spot.z, 16 + game.rng.next() * 9);
    }
    if (!preview) game.events.push('wave-start');
  }

  function toast(game, text, sub, ttl) {
    game.toasts.push({ text, sub: sub || '', t: 0, ttl: ttl || 3.6 });
    if (game.toasts.length > 3) game.toasts.shift();
  }

  // Smoke density at the aircraft: burning cells throw a column that leans
  // downwind; flying through the lean is what blinds and fouls you.
  function smokeAt(game) {
    const plane = game.plane;
    let density = 0;
    for (const i of game.world.burning) {
      const cx = (i % EW.CONFIG.GRID + 0.5) * EW.CONFIG.CELL;
      const cz = (((i / EW.CONFIG.GRID) | 0) + 0.5) * EW.CONFIG.CELL;
      const intensity = game.world.fire[i];
      const lean = 46 * intensity;
      const sx = cx + game.wind.x * lean * 0.055;
      const sz = cz + game.wind.z * lean * 0.055;
      const d = Math.hypot(sx - plane.x, sz - plane.z);
      if (d > 120) continue;
      const columnTop = W.heightAt(game.world, cx, cz) + 34 + intensity * 78;
      const heightFactor = plane.y < columnTop
        ? clamp(1 - Math.max(0, plane.y - columnTop + 46) / 46, 0.25, 1)
        : clamp(1 - (plane.y - columnTop) / 40, 0, 0.4);
      density += (1 - d / 120) * intensity * heightFactor * 0.55;
      if (density > 1.2) break;
    }
    return clamp(density, 0, 1);
  }

  function spawnParticle(game, p) {
    if (game.particles.length > 900) return;
    game.particles.push(p);
  }

  function updateParticles(game, dt) {
    const list = game.particles;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const p = list[i];
      p.t += dt;
      if (p.t >= p.ttl) { list.splice(i, 1); continue; }
      if (p.kind === 'smoke') {
        p.x += (game.wind.x * 0.82 + p.vx) * dt;
        p.z += (game.wind.z * 0.82 + p.vz) * dt;
        p.y += p.vy * dt;
        p.vy = Math.max(3.2, p.vy - dt * 2.4);
        p.size += dt * 7.5;
      } else if (p.kind === 'ember') {
        p.x += (game.wind.x * 0.9 + p.vx) * dt;
        p.z += (game.wind.z * 0.9 + p.vz) * dt;
        p.y += p.vy * dt;
        p.vy -= dt * 3.5;
      } else if (p.kind === 'steam') {
        p.x += (game.wind.x * 0.4 + p.vx) * dt;
        p.z += (game.wind.z * 0.4 + p.vz) * dt;
        p.y += p.vy * dt;
        p.size += dt * 9;
      } else if (p.kind === 'spray') {
        p.vy -= 62 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
      }
    }
  }

  // Ambient emission: smoke columns and embers from the fronts, spray off
  // the scoops. Sampled so the particle budget stays bounded however big
  // the fire gets.
  function emitAmbient(game, dt) {
    const world = game.world;
    const burning = [...world.burning];
    if (burning.length > 0) {
      const smokeBudget = Math.min(15, 3 + burning.length * 0.035) * dt * 8;
      let toSpawn = smokeBudget;
      while (toSpawn > 0) {
        if (game.rng.next() > toSpawn) break;
        toSpawn -= 1;
        const i = burning[Math.floor(game.rng.next() * burning.length)];
        const cx = (i % EW.CONFIG.GRID + game.rng.next()) * EW.CONFIG.CELL;
        const cz = (((i / EW.CONFIG.GRID) | 0) + game.rng.next()) * EW.CONFIG.CELL;
        const intensity = world.fire[i];
        spawnParticle(game, {
          kind: 'smoke', x: cx, z: cz,
          y: W.heightAt(world, cx, cz) + 9 + intensity * 12,
          vx: game.rng.range(-1.6, 1.6), vz: game.rng.range(-1.6, 1.6),
          vy: 9 + intensity * 13,
          size: 7 + intensity * 9, t: 0, ttl: game.rng.range(4.5, 8),
          shade: game.rng.next(), alpha: 0.11 + intensity * 0.14,
        });
        if (game.rng.chance(0.4)) {
          spawnParticle(game, {
            kind: 'ember', x: cx, z: cz,
            y: W.heightAt(world, cx, cz) + 6,
            vx: game.rng.range(-3, 3), vz: game.rng.range(-3, 3),
            vy: game.rng.range(7, 17),
            size: game.rng.range(0.7, 1.7), t: 0, ttl: game.rng.range(1.2, 2.6),
            shade: game.rng.next(), alpha: 0.9,
          });
        }
      }
    }
    // House fires smoke too.
    for (const house of world.houses) {
      if (house.state !== 'burning') continue;
      if (game.rng.chance(dt * 7)) {
        spawnParticle(game, {
          kind: 'smoke', x: house.x + game.rng.range(-4, 4), z: house.z + game.rng.range(-4, 4),
          y: house.y + house.wallH + 8,
          vx: 0, vz: 0, vy: 11, size: 8, t: 0, ttl: 6,
          shade: 0.15, alpha: 0.34,
        });
      }
    }
    // Scoop spray: a rooster tail off both pontons.
    const plane = game.plane;
    if (plane.scooping) {
      const fwd = P.forward(plane);
      const right = { x: fwd.z, z: -fwd.x };
      for (let n = 0; n < 9; n += 1) {
        const side = n % 2 === 0 ? -1 : 1;
        spawnParticle(game, {
          kind: 'spray',
          x: plane.x + right.x * side * 3.4 - fwd.x * 4,
          y: W.WATER_LEVEL + 1.5,
          z: plane.z + right.z * side * 3.4 - fwd.z * 4,
          vx: -fwd.x * plane.speed * 0.32 + right.x * side * game.rng.range(2, 7),
          vy: game.rng.range(6, 15),
          vz: -fwd.z * plane.speed * 0.32 + right.z * side * game.rng.range(2, 7),
          size: game.rng.range(1.5, 3.4), t: 0, ttl: game.rng.range(0.5, 1.05),
          shade: game.rng.next(), alpha: 0.75,
        });
      }
    }
  }

  // Falling water: keeps the aircraft's velocity, falls under gravity and
  // is dragged toward the wind, then douses where it lands.
  function updateWater(game, dt) {
    const list = game.water;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      const d = list[i];
      d.vy -= 58 * dt;
      const drag = 1 - Math.exp(-0.55 * dt);
      d.vx += (game.wind.x - d.vx) * drag;
      d.vz += (game.wind.z - d.vz) * drag;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      const ground = Math.max(W.heightAt(game.world, d.x, d.z), W.WATER_LEVEL);
      if (d.y <= ground + 1) {
        list.splice(i, 1);
        landWater(game, d);
      }
    }
  }

  function landWater(game, drop) {
    const result = W.douse(game.world, drop.x, drop.z, 30, drop.amount * 0.3);
    if (result.doused > 0.004) {
      game.stats.waterOnFire += drop.amount;
      game.stats.intensityDoused += result.doused;
      game.stats.cellsOut += result.cellsOut;
      const gained = (result.doused * SCORE.perIntensity
        + result.cellsOut * SCORE.cellOut) * difficulty(game).scoreMul;
      game.score += gained;
      if (result.doused > 0.32) game.events.push('douse-big');
      else if (game.rng.chance(0.3)) game.events.push('douse');
      for (let n = 0; n < 3; n += 1) {
        spawnParticle(game, {
          kind: 'steam',
          x: drop.x + game.rng.range(-9, 9), z: drop.z + game.rng.range(-9, 9),
          y: W.heightAt(game.world, drop.x, drop.z) + 7,
          vx: game.rng.range(-2, 2), vz: game.rng.range(-2, 2),
          vy: game.rng.range(7, 13), size: game.rng.range(6, 11),
          t: 0, ttl: game.rng.range(1.6, 3), shade: game.rng.next(), alpha: 0.4,
        });
      }
    }
    if (result.housesCooled > 0) {
      toast(game, 'House saved', 'You knocked the roof fire down in time.', 3.6);
      game.events.push('house-saved');
      game.score += 250 * difficulty(game).scoreMul;
    }
  }

  function releaseWater(game, released) {
    if (released <= 0) return;
    const plane = game.plane;
    const fwd = P.forward(plane);
    const drops = Math.max(1, Math.round(released * 1.15));
    const per = released / drops;
    for (let n = 0; n < drops; n += 1) {
      const side = game.rng.range(-3.6, 3.6);
      game.water.push({
        x: plane.x + fwd.z * side - fwd.x * 2,
        y: plane.y - 3.4,
        z: plane.z - fwd.x * side - fwd.z * 2,
        vx: fwd.x * plane.speed * 0.94 + game.rng.range(-2.4, 2.4),
        vy: plane.vy * 0.55 - 2,
        vz: fwd.z * plane.speed * 0.94 + game.rng.range(-2.4, 2.4),
        amount: per,
      });
    }
    game.stats.waterDropped += released;
  }

  function handlePlaneEvents(game, events) {
    for (const ev of events) {
      game.events.push(ev);
      if (ev === 'scoop-start') game.stats.scoopRuns += 1;
      else if (ev === 'tank-full') toast(game, 'Tank full', 'Climb out and line up on the nearest front.', 2.6);
      else if (ev === 'fuel-low') toast(game, 'Fuel low', 'A low pass over the lake dock refuels and patches the hull.', 4.2);
      else if (ev === 'fuel-empty') toast(game, 'Engine starved', 'Glide for the dock — or the lake.', 4.2);
      else if (ev === 'hull-critical') toast(game, 'Hull critical', 'One more hard knock ends the sortie. The dock repairs you.', 4.2);
      else if (ev === 'dock-service') toast(game, 'Dock crew at work', 'Fuel and patches going on while you hold the pass.', 2.8);
    }
  }

  function finishSortie(game, won, reason) {
    const stats = game.stats;
    stats.housesLost = W.housesLost(game.world);
    stats.housesSaved = W.housesStanding(game.world);
    if (won) {
      const accuracy = stats.waterDropped > 0 ? stats.waterOnFire / stats.waterDropped : 0;
      game.score += (stats.housesSaved * SCORE.houseSaved
        + accuracy * SCORE.accuracyBonus
        + game.plane.hull * 4 + game.plane.fuel * 2) * difficulty(game).scoreMul;
    }
    game.score = Math.round(game.score);
    const grade = gradeFor(game, won);
    game.result = { won, reason, grade };
    game.screen = SCREEN.REPORT;
    game.events.push(won ? 'victory' : 'defeat');
  }

  function gradeFor(game, won) {
    if (!won) return game.stats.wavesCleared >= 2 ? 'D' : 'F';
    const lost = W.housesLost(game.world);
    const accuracy = game.stats.waterDropped > 0
      ? game.stats.waterOnFire / game.stats.waterDropped : 0;
    let points = 100 - lost * 13 - (1 - accuracy) * 22
      - (100 - game.plane.hull) * 0.16;
    if (game.difficultyId === 'ace') points += 6;
    if (points >= 88) return 'S';
    if (points >= 76) return 'A';
    if (points >= 62) return 'B';
    if (points >= 48) return 'C';
    return 'D';
  }

  function checkEndConditions(game, dt) {
    const plane = game.plane;
    const lost = W.housesLost(game.world);
    if (lost >= difficulty(game).housesToLose) {
      finishSortie(game, false, 'village');
      return true;
    }
    if (plane.hull <= 0) {
      finishSortie(game, false, 'hull');
      return true;
    }
    if (plane.fuel <= 0) {
      game.glideT += dt;
      const agl = P.altitudeAboveGround(game.world, plane);
      if (game.glideT > 24 || agl < 7) {
        finishSortie(game, false, 'fuel');
        return true;
      }
    } else {
      game.glideT = 0;
    }
    return false;
  }

  function checkWaveClear(game) {
    if (game.waveState !== 'active') return;
    const stats = W.fireStats(game.world);
    const houseBurning = game.world.houses.some((h) => h.state === 'burning');
    if (stats.cells > 0 || houseBurning) return;
    game.stats.wavesCleared = game.wave;
    game.score += SCORE.waveClear * difficulty(game).scoreMul;
    if (game.wave >= WAVES.length) {
      finishSortie(game, true, 'village-saved');
      return;
    }
    game.waveState = 'intermission';
    game.intermissionT = 6;
    toast(game, 'Fronts knocked down', 'New ignitions reported. Top up the tank while you can.', 4.6);
    game.events.push('wave-clear');
  }

  /**
   * One fixed step. input is {bank, pitch, boost, drop} — drop is an edge
   * (true only on the press step).
   */
  function update(game, dt, input) {
    game.time += dt;
    updateWindVector(game, dt);
    for (const toastItem of game.toasts) toastItem.t += dt;
    game.toasts = game.toasts.filter((t) => t.t < t.ttl);

    if (game.screen === SCREEN.BRIEFING || game.screen === SCREEN.REPORT) {
      updateAttract(game, dt);
      return;
    }
    if (game.screen !== SCREEN.PLAYING) return;

    game.stats.time += dt;
    const plane = game.plane;

    if (input.drop && P.startDrop(plane)) {
      game.stats.drops += 1;
      game.events.push('drop');
    }
    const released = P.updateDrop(plane, dt);
    releaseWater(game, released);

    const env = { difficulty: difficulty(game), smoke: smokeAt(game) };
    const planeEvents = P.updatePlane(game.world, plane, input, dt, env);
    handlePlaneEvents(game, planeEvents);

    const spreadMul = WAVES[game.wave - 1].spread * difficulty(game).spreadMul;
    const fireEvents = W.updateFire(game.world, game.rng, dt, game.wind, spreadMul);
    for (const ev of fireEvents) {
      if (ev.type === 'house-ignited') {
        toast(game, 'A house is alight', 'Drop directly on the roof to save it.', 4);
        game.events.push('alarm');
      } else if (ev.type === 'house-lost') {
        const lost = W.housesLost(game.world);
        toast(game, 'House lost', `${lost} of ${difficulty(game).housesToLose} the valley can bear.`, 4);
        game.events.push('house-lost');
      }
    }

    updateWater(game, dt);
    emitAmbient(game, dt);
    updateParticles(game, dt);

    if (game.waveState === 'intermission') {
      game.intermissionT -= dt;
      if (game.intermissionT <= 0) {
        game.wave += 1;
        setWind(game, WAVES[game.wave - 1]);
        igniteWave(game, game.wave - 1, false);
        game.waveState = 'active';
        toast(game, WAVES[game.wave - 1].label,
          `Wind from ${WAVES[game.wave - 1].windFrom} degrees, freshening.`, 4.6);
      }
    }

    if (!checkEndConditions(game, dt)) checkWaveClear(game);
  }

  // Briefing / report backdrop flight: a lazy circuit of the valley with
  // the fire still burning below. No fuel, no damage, no score.
  function updateAttract(game, dt) {
    game.attractAngle += dt * 0.055;
    const cx = 840 + Math.cos(game.attractAngle) * 430;
    const cz = 840 + Math.sin(game.attractAngle) * 430;
    const plane = game.plane;
    const desired = Math.atan2(cx - plane.x, cz - plane.z);
    const delta = angleDelta(plane.heading, desired);
    const input = {
      bank: clamp(delta * 1.6, -0.75, 0.75),
      pitch: clamp((104 - plane.y) * 0.03, -0.5, 0.5),
      boost: false,
    };
    plane.fuel = PLANE.fuelCapacity;
    plane.hull = PLANE.hullCapacity;
    P.updatePlane(game.world, plane, input, dt,
      { difficulty: difficulty(game), smoke: 0 });
    plane.tank = Math.min(PLANE.tankCapacity, plane.tank + dt * 2);
    W.updateFire(game.world, game.rng, dt, game.wind, 0.55);
    emitAmbient(game, dt);
    updateParticles(game, dt);
    updateWater(game, dt);
  }

  return {
    SCREEN, createGame, startGame, resetAttract, update, toast,
    difficulty, paint, smokeAt, finishSortie,
  };
})();
