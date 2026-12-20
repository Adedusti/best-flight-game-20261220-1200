// Emberwing — renderer. A pseudo-3D chase view on Canvas 2D: the valley is
// a heightfield of coloured cells projected through a banking camera, with
// billboard pines, houses, flames and smoke sorted far-to-near, a
// hand-drawn seaplane in the foreground and a golden-hour sky with sun,
// layered ridges and lit clouds. Sprites for pines, flames, smoke and glow
// are pre-rendered once so a frame is mostly drawImage and polygon fills.

window.EW = window.EW || {};

EW.render = (() => {
  const { GRID, CELL, WORLD, LAKE, VILLAGE, DOCK } = EW.CONFIG;
  const { clamp, lerp, hash2, angleDelta } = EW.random;
  const W = EW.world;
  const BIOME = W.BIOME;

  const SUN_BEARING = 274 * Math.PI / 180;  // low in the west
  const SUN_ELEVATION = 0.145;
  const HORIZON = [252, 183, 128];          // warm haze the distance melts into

  // ---- colour helpers -----------------------------------------------------
  function mixRgb(a, b, t) {
    return [
      Math.round(lerp(a[0], b[0], t)),
      Math.round(lerp(a[1], b[1], t)),
      Math.round(lerp(a[2], b[2], t)),
    ];
  }
  function css(rgb, alpha) {
    return alpha === undefined
      ? `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
      : `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})`;
  }
  function hexRgb(hex) {
    return [
      parseInt(hex.slice(1, 3), 16),
      parseInt(hex.slice(3, 5), 16),
      parseInt(hex.slice(5, 7), 16),
    ];
  }

  // ---- pre-rendered sprites ----------------------------------------------
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function pineSprite(top, mid, low, trunk) {
    const c = makeCanvas(96, 160);
    const g = c.getContext('2d');
    g.fillStyle = trunk;
    g.fillRect(44, 128, 8, 30);
    const tiers = [
      { y: 128, w: 44, h: 52, color: low },
      { y: 96, w: 36, h: 50, color: mid },
      { y: 64, w: 27, h: 46, color: mid },
      { y: 34, w: 17, h: 40, color: top },
    ];
    for (const tier of tiers) {
      g.fillStyle = tier.color;
      g.beginPath();
      g.moveTo(48, tier.y - tier.h);
      // Ragged branch edges instead of a clean triangle.
      const steps = 5;
      for (let s = 1; s <= steps; s += 1) {
        const t = s / steps;
        const wobble = (hash2(s, tier.y, 7) - 0.5) * 7;
        g.lineTo(48 + tier.w * t + wobble, tier.y - tier.h + tier.h * t);
        g.lineTo(48 + tier.w * t * 0.72, tier.y - tier.h + tier.h * t + 5);
      }
      for (let s = steps; s >= 1; s -= 1) {
        const t = s / steps;
        const wobble = (hash2(s, tier.y, 13) - 0.5) * 7;
        g.lineTo(48 - tier.w * t * 0.72, tier.y - tier.h + tier.h * t + 5);
        g.lineTo(48 - tier.w * t + wobble, tier.y - tier.h + tier.h * t);
      }
      g.closePath();
      g.fill();
    }
    // Sunlit edge on the west side.
    g.fillStyle = 'rgba(255,190,110,0.20)';
    g.beginPath();
    g.moveTo(48, 6);
    g.lineTo(30, 128);
    g.lineTo(44, 128);
    g.lineTo(50, 30);
    g.closePath();
    g.fill();
    return c;
  }

  function flameSprite(seed) {
    const c = makeCanvas(96, 144);
    const g = c.getContext('2d');
    const layers = [
      { w: 40, h: 128, color: 'rgba(214,72,16,0.88)' },
      { w: 30, h: 104, color: 'rgba(244,116,24,0.92)' },
      { w: 20, h: 78, color: 'rgba(255,172,52,0.95)' },
      { w: 11, h: 50, color: 'rgba(255,226,150,0.98)' },
    ];
    for (const layer of layers) {
      const lean = (hash2(seed, layer.w, 3) - 0.5) * 16;
      g.fillStyle = layer.color;
      g.beginPath();
      g.moveTo(48 - layer.w, 142);
      g.bezierCurveTo(48 - layer.w * 0.9, 142 - layer.h * 0.45,
        48 - layer.w * 0.25 + lean, 142 - layer.h * 0.8,
        48 + lean, 142 - layer.h);
      g.bezierCurveTo(48 + layer.w * 0.3 + lean, 142 - layer.h * 0.78,
        48 + layer.w * 0.92, 142 - layer.h * 0.42,
        48 + layer.w, 142);
      g.closePath();
      g.fill();
    }
    return c;
  }

  function puffSprite(inner, outer) {
    const c = makeCanvas(128, 128);
    const g = c.getContext('2d');
    for (let n = 0; n < 9; n += 1) {
      const x = 64 + (hash2(n, 1, 5) - 0.5) * 52;
      const y = 64 + (hash2(n, 2, 5) - 0.5) * 44;
      const r = 20 + hash2(n, 3, 5) * 30;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, inner);
      grad.addColorStop(1, outer);
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  function glowSprite() {
    const c = makeCanvas(160, 160);
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(80, 80, 0, 80, 80, 80);
    grad.addColorStop(0, 'rgba(255,150,50,0.55)');
    grad.addColorStop(0.45, 'rgba(255,105,30,0.24)');
    grad.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 160, 160);
    return c;
  }

  function cloudSprite() {
    const c = makeCanvas(280, 120);
    const g = c.getContext('2d');
    const puffs = [
      [70, 78, 46], [120, 62, 58], [178, 70, 50], [222, 84, 36], [96, 88, 40], [158, 90, 44],
    ];
    for (const [x, y, r] of puffs) {
      const grad = g.createRadialGradient(x, y - r * 0.35, r * 0.1, x, y, r);
      grad.addColorStop(0, 'rgba(255,226,196,0.95)');
      grad.addColorStop(0.55, 'rgba(248,196,164,0.82)');
      grad.addColorStop(1, 'rgba(238,168,150,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // Lit underbelly from the setting sun.
    g.fillStyle = 'rgba(255,150,90,0.18)';
    g.beginPath();
    g.ellipse(145, 98, 105, 16, 0, 0, Math.PI * 2);
    g.fill();
    return c;
  }

  function createRenderer(canvas) {
    const ctx = canvas.getContext('2d');
    const view = { width: 1280, height: 800, dpr: 1 };
    const sprites = {
      pines: [
        pineSprite('#3f6b3a', '#33582f', '#274726', '#4a3626'),
        pineSprite('#4a7538', '#3a6130', '#2c4d28', '#503a28'),
        pineSprite('#375f42', '#2c4f36', '#213f2b', '#43301f'),
        pineSprite('#57783a', '#46652f', '#355226', '#4a3626'),
      ],
      pineScorched: pineSprite('#2e2a28', '#262220', '#1d1a18', '#17140f'),
      pineBurning: pineSprite('#7a3c1c', '#8c441c', '#6e3418', '#2a1a10'),
      flames: [flameSprite(1), flameSprite(2), flameSprite(3), flameSprite(4)],
      smoke: puffSprite('rgba(96,84,84,0.55)', 'rgba(96,84,84,0)'),
      smokeDark: puffSprite('rgba(58,50,52,0.62)', 'rgba(58,50,52,0)'),
      steam: puffSprite('rgba(240,246,248,0.6)', 'rgba(240,246,248,0)'),
      glow: glowSprite(),
      cloud: cloudSprite(),
    };
    // Fixed cloud field on a dome around the valley.
    const clouds = [];
    for (let n = 0; n < 30; n += 1) {
      const angle = hash2(n, 21, 9) * Math.PI * 2;
      const dist = 1500 + hash2(n, 22, 9) * 1400;
      clouds.push({
        x: WORLD / 2 + Math.sin(angle) * dist,
        z: WORLD / 2 + Math.cos(angle) * dist,
        y: 250 + hash2(n, 23, 9) * 190,
        scale: 260 + hash2(n, 24, 9) * 420,
        alpha: 0.5 + hash2(n, 25, 9) * 0.5,
      });
    }

    let cellColors = null;
    let cellColorsWorld = null;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      view.dpr = dpr;
      view.width = window.innerWidth;
      view.height = window.innerHeight;
      canvas.width = Math.round(view.width * dpr);
      canvas.height = Math.round(view.height * dpr);
    }
    resize();
    window.addEventListener('resize', resize);

    // Base colour per terrain cell, computed once per world.
    function baseColors(world) {
      if (cellColorsWorld === world) return cellColors;
      cellColors = new Array(GRID * GRID);
      for (let cz = 0; cz < GRID; cz += 1) {
        for (let cx = 0; cx < GRID; cx += 1) {
          const i = cz * GRID + cx;
          const h = world.height[i];
          const vary = hash2(cx, cz, 71) * 0.14 - 0.07;
          let rgb;
          switch (world.biome[i]) {
            case BIOME.WATER: rgb = [38, 96, 122]; break;
            case BIOME.SHORE: rgb = [196, 168, 118]; break;
            case BIOME.MEADOW: rgb = [122, 142, 74]; break;
            case BIOME.FOREST: rgb = [62, 96, 54]; break;
            case BIOME.ROCK: rgb = [128, 108, 96]; break;
            case BIOME.VILLAGE: rgb = [140, 148, 92]; break;
            default: rgb = [100, 120, 70];
          }
          // Warm sun wash on higher ground, cooler in the hollows.
          const lift = clamp((h - 8) / 90, 0, 1);
          rgb = mixRgb(rgb, [232, 178, 118], lift * 0.34);
          const shade = 1 + vary;
          cellColors[i] = [
            clamp(Math.round(rgb[0] * shade), 0, 255),
            clamp(Math.round(rgb[1] * shade), 0, 255),
            clamp(Math.round(rgb[2] * shade), 0, 255),
          ];
        }
      }
      cellColorsWorld = world;
      return cellColors;
    }

    // ---- camera ---------------------------------------------------------
    function makeCamera(game) {
      const plane = game.plane;
      const fwd = EW.plane.forward(plane);
      const shake = plane.shake * 0.5 + (plane.scooping ? 0.22 : 0);
      const t = game.time;
      const cam = {
        x: plane.x - fwd.x * 47,
        y: plane.y + 15.5,
        z: plane.z - fwd.z * 47,
        heading: plane.heading,
        pitch: 0.175 - plane.pitch * 0.055,
        roll: -plane.bank * 0.34,
        focal: view.height * 0.98,
        cx: view.width / 2 + Math.sin(t * 47) * shake * 3.2,
        cy: view.height * 0.52 + Math.cos(t * 53) * shake * 2.6,
      };
      cam.sinH = Math.sin(cam.heading);
      cam.cosH = Math.cos(cam.heading);
      cam.sinP = Math.sin(cam.pitch);
      cam.cosP = Math.cos(cam.pitch);
      cam.sinR = Math.sin(cam.roll);
      cam.cosR = Math.cos(cam.roll);
      return cam;
    }

    // Project a world point; returns null when behind the camera.
    function project(cam, x, y, z) {
      const dx = x - cam.x;
      const dy = y - cam.y;
      const dz = z - cam.z;
      const right = dx * cam.cosH - dz * cam.sinH;
      const fwd = dx * cam.sinH + dz * cam.cosH;
      const up2 = dy * cam.cosP + fwd * cam.sinP;
      const fwd2 = fwd * cam.cosP - dy * cam.sinP;
      if (fwd2 < 3.5) return null;
      const r2 = right * cam.cosR - up2 * cam.sinR;
      const u2 = right * cam.sinR + up2 * cam.cosR;
      return {
        x: cam.cx + (r2 / fwd2) * cam.focal,
        y: cam.cy - (u2 / fwd2) * cam.focal,
        depth: fwd2,
        scale: cam.focal / fwd2,
      };
    }

    function horizonY(cam) {
      return cam.cy - Math.tan(cam.pitch) * cam.focal;
    }

    // ---- sky --------------------------------------------------------------
    function drawSky(game, cam) {
      const { width, height } = view;
      const grad = ctx.createLinearGradient(0, 0, 0, height * 0.72);
      grad.addColorStop(0, '#3d4a7a');
      grad.addColorStop(0.34, '#7a5f8e');
      grad.addColorStop(0.58, '#c9746e');
      grad.addColorStop(0.8, '#f09a5c');
      grad.addColorStop(1, '#ffc98a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      // Sun glow and disc, positioned by bearing.
      const sunDir = {
        x: Math.sin(SUN_BEARING) * Math.cos(SUN_ELEVATION),
        y: Math.sin(SUN_ELEVATION),
        z: Math.cos(SUN_BEARING) * Math.cos(SUN_ELEVATION),
      };
      const sunPoint = project(cam,
        cam.x + sunDir.x * 5000, cam.y + sunDir.y * 5000, cam.z + sunDir.z * 5000);
      if (sunPoint && sunPoint.x > -500 && sunPoint.x < width + 500) {
        const glow = ctx.createRadialGradient(sunPoint.x, sunPoint.y, 0, sunPoint.x, sunPoint.y, height * 0.62);
        glow.addColorStop(0, 'rgba(255,214,150,0.85)');
        glow.addColorStop(0.25, 'rgba(255,170,95,0.42)');
        glow.addColorStop(1, 'rgba(255,150,80,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
        ctx.fillStyle = '#fff0cd';
        ctx.beginPath();
        ctx.arc(sunPoint.x, sunPoint.y, height * 0.032, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,240,205,0.5)';
        ctx.beginPath();
        ctx.arc(sunPoint.x, sunPoint.y, height * 0.052, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clouds on the dome.
      const sorted = clouds
        .map((cloud) => ({ cloud, p: project(cam, cloud.x, cloud.y, cloud.z) }))
        .filter((entry) => entry.p && entry.p.x > -700 && entry.p.x < width + 700)
        .sort((a, b) => b.p.depth - a.p.depth);
      for (const { cloud, p } of sorted) {
        const w = cloud.scale * p.scale;
        const h = w * 0.42;
        ctx.globalAlpha = cloud.alpha * clamp(1.6 - p.depth / 3200, 0.25, 1);
        ctx.drawImage(sprites.cloud, p.x - w / 2, p.y - h / 2, w, h);
      }
      ctx.globalAlpha = 1;

      // Layered ridges beyond the valley rim, a function of bearing so they
      // sweep past correctly as you turn.
      drawRidge(cam, 0.055, 0.16, 'rgba(104,76,102,0.55)', 3.1);
      drawRidge(cam, 0.032, 0.11, 'rgba(84,62,88,0.72)', 7.7);
    }

    function drawRidge(cam, base, amp, color, salt) {
      const { width } = view;
      const hy = horizonY(cam);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-4, hy + 46);
      for (let sx = -4; sx <= width + 16; sx += 16) {
        const bearing = cam.heading + Math.atan((sx - cam.cx) / cam.focal);
        const ridge = base
          + Math.abs(Math.sin(bearing * 3 + salt)) * amp * 0.6
          + Math.abs(Math.sin(bearing * 7.3 + salt * 2)) * amp * 0.4
          + Math.abs(Math.sin(bearing * 15.7 + salt)) * amp * 0.18;
        const y = hy + 30 - ridge * cam.focal
          + Math.sin(bearing - SUN_BEARING) * 4;
        ctx.lineTo(sx, y + (sx - cam.cx) * Math.tan(cam.roll) * 0.9);
      }
      ctx.lineTo(width + 4, hy + 46);
      ctx.closePath();
      ctx.fill();
    }

    // ---- terrain ------------------------------------------------------------
    function drawTerrain(game, cam) {
      const world = game.world;
      const colors = baseColors(world);
      const quads = [];
      const camCellX = clamp(Math.floor(cam.x / CELL), 0, GRID - 1);
      const camCellZ = clamp(Math.floor(cam.z / CELL), 0, GRID - 1);

      // Two LOD passes: full cells near the camera, coarse blocks beyond.
      collectQuads(1, 0, 34);
      collectQuads(3, 30, 96);

      function collectQuads(step, rMin, rMax) {
        const startX = Math.max(0, Math.floor((camCellX - rMax) / step) * step);
        const startZ = Math.max(0, Math.floor((camCellZ - rMax) / step) * step);
        const endX = Math.min(GRID - step, camCellX + rMax);
        const endZ = Math.min(GRID - step, camCellZ + rMax);
        for (let cz = startZ; cz <= endZ; cz += step) {
          for (let cx = startX; cx <= endX; cx += step) {
            const centreX = (cx + step / 2) * CELL;
            const centreZ = (cz + step / 2) * CELL;
            const distCells = Math.hypot(cx + step / 2 - camCellX, cz + step / 2 - camCellZ);
            if (distCells < rMin || distCells > rMax) continue;
            // Frustum cull by bearing before projecting four corners.
            const dx = centreX - cam.x;
            const dz = centreZ - cam.z;
            const fwd = dx * cam.sinH + dz * cam.cosH;
            if (fwd < -30) continue;
            const right = dx * cam.cosH - dz * cam.sinH;
            if (Math.abs(right) > fwd * 1.55 + 90) continue;
            quads.push({ cx, cz, step, dist: Math.hypot(dx, dz) });
          }
        }
      }

      quads.sort((a, b) => b.dist - a.dist);
      const t = game.time;
      for (const quad of quads) {
        const { cx, cz, step } = quad;
        const x0 = cx * CELL;
        const z0 = cz * CELL;
        const x1 = (cx + step) * CELL;
        const z1 = (cz + step) * CELL;
        const centreI = (cz + (step >> 1)) * GRID + cx + (step >> 1);
        const biome = world.biome[centreI];
        const corners = [
          project(cam, x0, cornerHeight(world, cx, cz, biome), z0),
          project(cam, x1, cornerHeight(world, cx + step, cz, biome), z0),
          project(cam, x1, cornerHeight(world, cx + step, cz + step, biome), z1),
          project(cam, x0, cornerHeight(world, cx, cz + step, biome), z1),
        ];
        if (corners.some((c) => !c)) continue;
        let rgb = colors[centreI];
        if (world.scorched[centreI]) rgb = mixRgb(rgb, [34, 30, 28], 0.82);
        else if (world.wet[centreI] > 0) rgb = mixRgb(rgb, [30, 44, 40], 0.42);
        if (biome === BIOME.WATER) rgb = waterColor(game, cam, quad, t);
        const fireHere = world.fire[centreI];
        if (fireHere > 0) rgb = mixRgb(rgb, [255, 110, 30], fireHere * 0.4);
        const fog = 1 - Math.exp(-quad.dist / 1550);
        rgb = mixRgb(rgb, HORIZON, fog * 0.66);
        ctx.fillStyle = css(rgb);
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        ctx.lineTo(corners[1].x, corners[1].y);
        ctx.lineTo(corners[2].x, corners[2].y);
        ctx.lineTo(corners[3].x, corners[3].y);
        ctx.closePath();
        ctx.fill();
        // Stroke in the fill colour to hide hairline seams between quads.
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
    }

    function cornerHeight(world, cx, cz, biome) {
      const i = clamp(cz, 0, GRID - 1) * GRID + clamp(cx, 0, GRID - 1);
      const h = world.height[i];
      return biome === BIOME.WATER ? W.WATER_LEVEL : Math.max(h, W.WATER_LEVEL - 1);
    }

    function waterColor(game, cam, quad, t) {
      const cx = (quad.cx + quad.step / 2) * CELL;
      const cz = (quad.cz + quad.step / 2) * CELL;
      // Rippled teal with a sun glitter path toward the west.
      const ripple = Math.sin(cx * 0.055 + t * 1.7) * Math.sin(cz * 0.047 - t * 1.3);
      let rgb = mixRgb([30, 88, 116], [64, 140, 162], 0.5 + ripple * 0.32);
      const bearing = Math.atan2(cx - cam.x, cz - cam.z);
      const sunAlign = Math.max(0, 1 - Math.abs(angleDelta(bearing, SUN_BEARING)) / 0.5);
      const glitter = hash2(quad.cx, quad.cz, Math.floor(t * 3));
      if (sunAlign > 0.25 && glitter > 0.45) {
        rgb = mixRgb(rgb, [255, 196, 120], sunAlign * (glitter - 0.4) * 0.9);
      }
      return rgb;
    }

    // ---- billboards ---------------------------------------------------------
    function drawBillboards(game, cam) {
      const world = game.world;
      const items = [];
      const plane = game.plane;

      for (const tree of world.trees) {
        const dx = tree.x - cam.x;
        const dz = tree.z - cam.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 470) continue;
        const fwd = dx * cam.sinH + dz * cam.cosH;
        if (fwd < 6) continue;
        const right = dx * cam.cosH - dz * cam.sinH;
        if (Math.abs(right) > fwd * 1.5 + 40) continue;
        items.push({ kind: 'tree', tree, dist });
      }
      for (const house of world.houses) {
        const dist = Math.hypot(house.x - cam.x, house.z - cam.z);
        if (dist > 1100) continue;
        items.push({ kind: 'house', house, dist });
      }
      for (const i of world.burning) {
        const cx = (i % GRID + 0.5) * CELL;
        const cz = (((i / GRID) | 0) + 0.5) * CELL;
        const dist = Math.hypot(cx - cam.x, cz - cam.z);
        if (dist > 820) continue;
        items.push({ kind: 'flame', cell: i, x: cx, z: cz, dist });
      }
      const dockDist = Math.hypot(DOCK.x - cam.x, DOCK.z - cam.z);
      if (dockDist < 1100) items.push({ kind: 'dock', dist: dockDist });

      items.sort((a, b) => b.dist - a.dist);
      for (const item of items) {
        if (item.kind === 'tree') drawTree(game, cam, item.tree);
        else if (item.kind === 'house') drawHouse(game, cam, item.house);
        else if (item.kind === 'flame') drawFlame(game, cam, item);
        else drawDock(game, cam);
      }

      // Particles above the billboards, still depth-sorted among themselves.
      const particles = game.particles
        .map((p) => ({ p, dist: Math.hypot(p.x - cam.x, p.z - cam.z) }))
        .filter((entry) => entry.dist < 950)
        .sort((a, b) => b.dist - a.dist);
      for (const { p } of particles) drawParticle(game, cam, p);

      // Falling water as bright streaks.
      ctx.lineCap = 'round';
      for (const drop of game.water) {
        const head = project(cam, drop.x, drop.y, drop.z);
        if (!head) continue;
        const tail = project(cam, drop.x - drop.vx * 0.055, drop.y - drop.vy * 0.055, drop.z - drop.vz * 0.055);
        if (!tail) continue;
        ctx.strokeStyle = 'rgba(190,232,250,0.78)';
        ctx.lineWidth = clamp(head.scale * 1.5, 1, 5.5);
        ctx.beginPath();
        ctx.moveTo(tail.x, tail.y);
        ctx.lineTo(head.x, head.y);
        ctx.stroke();
      }

      drawPlaneShadow(game, cam);
      if (game.screen === 'playing' || game.screen === 'paused') {
        drawDropMarker(game, cam);
      }
      void plane;
    }

    function drawTree(game, cam, tree) {
      const world = game.world;
      const p = project(cam, tree.x, tree.y, tree.z);
      if (!p) return;
      const h = 21 * tree.scale * p.scale;
      if (h < 3) return;
      const w = h * 0.6;
      let sprite;
      if (world.scorched[tree.cell]) sprite = sprites.pineScorched;
      else if (world.fire[tree.cell] > 0.08) sprite = sprites.pineBurning;
      else sprite = sprites.pines[Math.floor(tree.shade * 4) % 4];
      const sway = Math.sin(game.time * 1.1 + tree.phase) * h * 0.012;
      ctx.drawImage(sprite, p.x - w / 2 + sway, p.y - h, w, h);
    }

    function drawFlame(game, cam, item) {
      const world = game.world;
      const intensity = world.fire[item.cell];
      const groundY = Math.max(W.heightAt(world, item.x, item.z), W.WATER_LEVEL);
      const p = project(cam, item.x, groundY, item.z);
      if (!p) return;
      const flicker = 0.82 + 0.3 * Math.sin(game.time * 11 + hash2(item.cell, 3, 5) * 40)
        + 0.12 * Math.sin(game.time * 23 + item.cell);
      const h = (14 + intensity * 24) * flicker * p.scale;
      if (h < 2.5) return;
      const w = h * 0.72;
      // Glow pool on the ground, then the flame body leaning downwind.
      const glowSize = h * 1.75;
      ctx.globalAlpha = 0.26 + intensity * 0.3;
      ctx.drawImage(sprites.glow, p.x - glowSize / 2, p.y - glowSize * 0.62, glowSize, glowSize);
      ctx.globalAlpha = 1;
      const lean = game.wind.x * p.scale * 0.55;
      const sprite = sprites.flames[Math.floor(hash2(item.cell, 9, 2) * 4) % 4];
      ctx.drawImage(sprite, p.x - w / 2 + lean * 0.4, p.y - h, w, h);
    }

    function drawHouse(game, cam, house) {
      const p = project(cam, house.x, house.y, house.z);
      if (!p) return;
      const s = p.scale;
      const w = house.w * s;
      if (w < 2) return;
      const wallH = house.wallH * s;
      const roofH = (house.tower ? 15 : 6.5) * s;
      const burned = house.state === 'burned';
      const wall = burned ? '#3a3330' : house.wall;
      const roof = burned ? '#241f1d' : house.roof;

      // Walls with a shaded side, pitched roof, lit windows.
      ctx.fillStyle = wall;
      ctx.fillRect(p.x - w / 2, p.y - wallH, w, wallH);
      ctx.fillStyle = 'rgba(90,55,40,0.28)';
      ctx.fillRect(p.x, p.y - wallH, w / 2, wallH);
      ctx.fillStyle = roof;
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - wallH);
      ctx.lineTo(p.x, p.y - wallH - roofH);
      ctx.lineTo(p.x + w * 0.62, p.y - wallH);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(255,205,150,0.35)';
      ctx.beginPath();
      ctx.moveTo(p.x - w * 0.62, p.y - wallH);
      ctx.lineTo(p.x, p.y - wallH - roofH);
      ctx.lineTo(p.x, p.y - wallH);
      ctx.closePath();
      ctx.fill();

      if (!burned && w > 12) {
        const cols = house.tower ? 1 : 3;
        const rows = house.tower ? 4 : 1;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const wx = p.x + (c - (cols - 1) / 2) * w * 0.28;
            const wy = p.y - wallH * (0.32 + r * 0.2);
            const lit = hash2(Math.floor(house.x), r * 7 + c, 31) < house.lit;
            ctx.fillStyle = lit ? 'rgba(255,196,96,0.95)' : 'rgba(52,48,58,0.9)';
            ctx.fillRect(wx - w * 0.055, wy - wallH * 0.09, w * 0.11, wallH * 0.18);
          }
        }
        // Door.
        ctx.fillStyle = 'rgba(70,45,32,0.95)';
        ctx.fillRect(p.x - w * 0.07, p.y - wallH * 0.42, w * 0.14, wallH * 0.42);
      }

      if (house.state === 'burning') {
        const flicker = 0.85 + 0.25 * Math.sin(game.time * 12 + house.phase * 9);
        const fh = (wallH + roofH) * 1.5 * flicker;
        const glowSize = fh * 2.4;
        ctx.globalAlpha = 0.85;
        ctx.drawImage(sprites.glow, p.x - glowSize / 2, p.y - glowSize * 0.7, glowSize, glowSize);
        ctx.globalAlpha = 1;
        ctx.drawImage(sprites.flames[1], p.x - fh * 0.36, p.y - fh, fh * 0.72, fh);
        ctx.drawImage(sprites.flames[3], p.x - fh * 0.1, p.y - fh * 0.8, fh * 0.5, fh * 0.72);
      }
    }

    function drawDock(game, cam) {
      const p = project(cam, DOCK.x, Math.max(W.heightAt(game.world, DOCK.x, DOCK.z), 5), DOCK.z);
      if (!p) return;
      const s = p.scale;
      if (s < 0.05) return;
      // Jetty planks reaching into the lake, a fuel shed and drums, and a
      // windsock that shows the actual wind.
      ctx.fillStyle = '#7a5c40';
      ctx.fillRect(p.x - 34 * s, p.y - 2.4 * s, 68 * s, 3.2 * s);
      ctx.fillStyle = '#5d4630';
      for (let n = -3; n <= 3; n += 1) {
        ctx.fillRect(p.x + n * 10 * s - 1.1 * s, p.y - 1 * s, 2.2 * s, 5 * s);
      }
      // Shed.
      const sw = 26 * s;
      const sh = 13 * s;
      ctx.fillStyle = '#c8b490';
      ctx.fillRect(p.x + 16 * s, p.y - sh, sw, sh);
      ctx.fillStyle = '#8c4a34';
      ctx.beginPath();
      ctx.moveTo(p.x + 13 * s, p.y - sh);
      ctx.lineTo(p.x + 29 * s, p.y - sh - 7 * s);
      ctx.lineTo(p.x + 45 * s, p.y - sh);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff3df';
      ctx.font = `700 ${Math.max(6, 7.5 * s)}px sans-serif`;
      ctx.textAlign = 'center';
      if (s > 0.55) ctx.fillText('FIRE BASE', p.x + 29 * s, p.y - sh * 0.45);
      // Fuel drums.
      for (let n = 0; n < 3; n += 1) {
        ctx.fillStyle = n === 1 ? '#b83a34' : '#38618c';
        ctx.fillRect(p.x + (46 + n * 6) * s, p.y - 6.5 * s, 4.6 * s, 6.5 * s);
      }
      // Windsock pole; the sock streams downwind.
      const poleTop = p.y - 30 * s;
      ctx.strokeStyle = '#e8e2d4';
      ctx.lineWidth = Math.max(1, 1.4 * s);
      ctx.beginPath();
      ctx.moveTo(p.x - 40 * s, p.y);
      ctx.lineTo(p.x - 40 * s, poleTop);
      ctx.stroke();
      const sockLen = (10 + game.wind.speed * 0.9) * s;
      const sockDir = Math.sign(game.wind.x * cam.cosH - game.wind.z * cam.sinH) || 1;
      const droop = clamp(6 - game.wind.speed * 0.32, 0.5, 6) * s;
      for (let n = 0; n < 4; n += 1) {
        ctx.fillStyle = n % 2 ? '#fff3df' : '#f2762a';
        const x0 = p.x - 40 * s + sockDir * sockLen * (n / 4);
        const x1 = p.x - 40 * s + sockDir * sockLen * ((n + 1) / 4);
        const y0 = poleTop + droop * (n / 4) * (n / 4);
        const y1 = poleTop + droop * ((n + 1) / 4) * ((n + 1) / 4);
        const thick = (3.4 - n * 0.65) * s;
        ctx.beginPath();
        ctx.moveTo(x0, y0 - thick / 2);
        ctx.lineTo(x1, y1 - thick / 2.6);
        ctx.lineTo(x1, y1 + thick / 2.6);
        ctx.lineTo(x0, y0 + thick / 2);
        ctx.closePath();
        ctx.fill();
      }
      // Service ring on the water/ground so the zone reads from the air.
      if (game.screen === 'playing') {
        ctx.strokeStyle = game.plane.servicing
          ? 'rgba(120,255,190,0.9)' : 'rgba(255,220,160,0.4)';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 7]);
        ctx.beginPath();
        const ringR = DOCK.radius * s * 0.92;
        ctx.ellipse(p.x, p.y + 2 * s, ringR, ringR * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    function drawParticle(game, cam, p) {
      const proj = project(cam, p.x, p.y, p.z);
      if (!proj) return;
      const life = 1 - p.t / p.ttl;
      if (p.kind === 'smoke') {
        const size = p.size * proj.scale;
        if (size < 2) return;
        ctx.globalAlpha = p.alpha * clamp(life * 1.6, 0, 1) * clamp(p.t * 2.2, 0, 1);
        ctx.drawImage(p.shade < 0.4 ? sprites.smokeDark : sprites.smoke,
          proj.x - size / 2, proj.y - size / 2, size, size);
        ctx.globalAlpha = 1;
      } else if (p.kind === 'steam') {
        const size = p.size * proj.scale;
        if (size < 2) return;
        ctx.globalAlpha = p.alpha * life;
        ctx.drawImage(sprites.steam, proj.x - size / 2, proj.y - size / 2, size, size);
        ctx.globalAlpha = 1;
      } else if (p.kind === 'ember') {
        const size = clamp(p.size * proj.scale, 1, 5);
        ctx.fillStyle = `rgba(255,${150 + Math.floor(p.shade * 80)},60,${0.85 * life})`;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, size, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'spray') {
        const size = clamp(p.size * proj.scale, 1, 7);
        ctx.fillStyle = `rgba(225,244,252,${p.alpha * life})`;
        ctx.beginPath();
        ctx.arc(proj.x, proj.y, size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    function drawPlaneShadow(game, cam) {
      const plane = game.plane;
      const groundY = Math.max(W.heightAt(game.world, plane.x, plane.z), W.WATER_LEVEL);
      const p = project(cam, plane.x, groundY + 0.6, plane.z);
      if (!p) return;
      const agl = plane.y - groundY;
      const alpha = clamp(0.34 - agl * 0.0028, 0.04, 0.34);
      const w = Math.min(27 * p.scale, 190);
      ctx.fillStyle = `rgba(24,20,26,${alpha})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, w, w * 0.3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Where a drop released now would land, simulated with the same gravity
    // and wind drag as the real water. The ring turns green over fire.
    function dropImpact(game) {
      const plane = game.plane;
      const fwd = EW.plane.forward(plane);
      let x = plane.x;
      let y = plane.y - 3.4;
      let z = plane.z;
      let vx = fwd.x * plane.speed * 0.94;
      let vy = plane.vy * 0.55 - 2;
      let vz = fwd.z * plane.speed * 0.94;
      const dt = 1 / 30;
      for (let step = 0; step < 160; step += 1) {
        vy -= 58 * dt;
        const drag = 1 - Math.exp(-0.55 * dt);
        vx += (game.wind.x - vx) * drag;
        vz += (game.wind.z - vz) * drag;
        x += vx * dt; y += vy * dt; z += vz * dt;
        if (y <= Math.max(W.heightAt(game.world, x, z), W.WATER_LEVEL) + 1) break;
      }
      return { x, z };
    }

    function drawDropMarker(game, cam) {
      const plane = game.plane;
      if (plane.tank < 4) return;
      const impact = dropImpact(game);
      const groundY = Math.max(W.heightAt(game.world, impact.x, impact.z), W.WATER_LEVEL);
      const p = project(cam, impact.x, groundY + 1, impact.z);
      if (!p) return;
      // Fire under the ring?
      let hot = false;
      const { cx, cz } = W.cellOf(impact.x, impact.z);
      for (let dz = -2; dz <= 2 && !hot; dz += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue;
          if (game.world.fire[nz * GRID + nx] > 0.05) { hot = true; break; }
        }
      }
      const r = Math.min(27 * p.scale, 105);
      const pulse = 1 + Math.sin(game.time * 5) * 0.05;
      ctx.strokeStyle = hot ? 'rgba(130,255,180,0.95)' : 'rgba(170,225,250,0.75)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r * pulse, r * 0.36 * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - r * 0.32, p.y);
      ctx.lineTo(p.x + r * 0.32, p.y);
      ctx.moveTo(p.x, p.y - r * 0.14);
      ctx.lineTo(p.x, p.y + r * 0.14);
      ctx.stroke();
    }

    // ---- the aircraft ---------------------------------------------------------
    function drawPlane(game, cam) {
      const plane = game.plane;
      const paint = plane.paint;
      const p = project(cam, plane.x, plane.y, plane.z);
      if (!p) return;
      const S = view.height / 800;
      const size = 1.62 * S;
      ctx.save();
      ctx.translate(p.x, p.y + plane.pitch * -7 * S);
      ctx.rotate(plane.bank * 0.52);
      ctx.scale(size, size);

      const hull = paint.hull;
      const hullRgb = hexRgb(hull);
      const hullDark = css(mixRgb(hullRgb, [30, 18, 16], 0.42));
      const hullLight = css(mixRgb(hullRgb, [255, 236, 210], 0.38));
      const accent = paint.accent;

      // Propeller disc, ahead and above the fuselage from this angle.
      ctx.save();
      ctx.translate(0, -34);
      ctx.fillStyle = 'rgba(40,34,40,0.16)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 44, 40, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,240,220,0.28)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 44, 40, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Blades, blurred by rotation.
      ctx.rotate(plane.propAngle % (Math.PI * 2));
      ctx.fillStyle = 'rgba(46,38,42,0.5)';
      for (let b = 0; b < 3; b += 1) {
        ctx.save();
        ctx.rotate(b * Math.PI * 2 / 3);
        ctx.beginPath();
        ctx.ellipse(0, -24, 4.6, 21, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();

      // Wing: a long high wing with dihedral, accent tips, aileron lines.
      const wingY = -26;
      const wingSpan = 118;
      const wingGrad = ctx.createLinearGradient(0, wingY - 9, 0, wingY + 11);
      wingGrad.addColorStop(0, hullLight);
      wingGrad.addColorStop(0.55, paint.wing);
      wingGrad.addColorStop(1, hullDark);
      ctx.fillStyle = wingGrad;
      ctx.beginPath();
      ctx.moveTo(-wingSpan, wingY - 13);
      ctx.lineTo(-30, wingY - 5);
      ctx.lineTo(30, wingY - 5);
      ctx.lineTo(wingSpan, wingY - 13);
      ctx.lineTo(wingSpan - 4, wingY + 2);
      ctx.lineTo(30, wingY + 9);
      ctx.lineTo(-30, wingY + 9);
      ctx.lineTo(-wingSpan + 4, wingY + 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(-wingSpan, wingY - 13, 17, 14);
      ctx.fillRect(wingSpan - 17, wingY - 13, 17, 14);
      ctx.strokeStyle = 'rgba(40,24,20,0.35)';
      ctx.lineWidth = 1.2;
      for (const sx of [-82, -52, 52, 82]) {
        ctx.beginPath();
        ctx.moveTo(sx, wingY - 8);
        ctx.lineTo(sx, wingY + 6);
        ctx.stroke();
      }
      // Wing struts down to the pontons.
      ctx.strokeStyle = hullDark;
      ctx.lineWidth = 3.4;
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(side * 58, wingY + 4);
        ctx.lineTo(side * 40, 34);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(side * 26, wingY + 6);
        ctx.lineTo(side * 40, 34);
        ctx.stroke();
      }

      // Tailplane and fin (nearest the camera, drawn over the fuselage rear).
      ctx.fillStyle = paint.wing;
      ctx.beginPath();
      ctx.moveTo(-46, 26);
      ctx.lineTo(46, 26);
      ctx.lineTo(40, 36);
      ctx.lineTo(-40, 36);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(-46, 26, 10, 10);
      ctx.fillRect(36, 26, 10, 10);

      // Fuselage: rounded hull from nose (top) to tail (bottom of frame).
      const bodyGrad = ctx.createLinearGradient(-24, 0, 24, 0);
      bodyGrad.addColorStop(0, hullDark);
      bodyGrad.addColorStop(0.32, hull);
      bodyGrad.addColorStop(0.52, hullLight);
      bodyGrad.addColorStop(0.78, hull);
      bodyGrad.addColorStop(1, hullDark);
      ctx.fillStyle = bodyGrad;
      ctx.beginPath();
      ctx.moveTo(0, -52);
      ctx.bezierCurveTo(17, -50, 23, -34, 22, -14);
      ctx.bezierCurveTo(21, 8, 15, 30, 7, 44);
      ctx.bezierCurveTo(3, 50, -3, 50, -7, 44);
      ctx.bezierCurveTo(-15, 30, -21, 8, -22, -14);
      ctx.bezierCurveTo(-23, -34, -17, -50, 0, -52);
      ctx.closePath();
      ctx.fill();
      // Accent cheatline.
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-21.5, -2);
      ctx.bezierCurveTo(-8, 3, 8, 3, 21.5, -2);
      ctx.lineTo(20.5, 6);
      ctx.bezierCurveTo(8, 11, -8, 11, -20.5, 6);
      ctx.closePath();
      ctx.fill();
      // Cockpit glazing.
      const glass = ctx.createLinearGradient(0, -44, 0, -22);
      glass.addColorStop(0, '#bfe6f2');
      glass.addColorStop(0.5, '#5d8aa8');
      glass.addColorStop(1, '#33566e');
      ctx.fillStyle = glass;
      ctx.beginPath();
      ctx.moveTo(-13, -24);
      ctx.bezierCurveTo(-13, -40, -6, -46, 0, -46);
      ctx.bezierCurveTo(6, -46, 13, -40, 13, -24);
      ctx.bezierCurveTo(6, -20, -6, -20, -13, -24);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,244,224,0.65)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.lineTo(0, -21);
      ctx.stroke();
      // Engine cowling and exhausts.
      ctx.fillStyle = hullDark;
      ctx.beginPath();
      ctx.ellipse(0, -50, 9, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8c8f96';
      ctx.beginPath();
      ctx.arc(0, -51, 3.6, 0, Math.PI * 2);
      ctx.fill();

      // Vertical fin with registration.
      ctx.fillStyle = hull;
      ctx.beginPath();
      ctx.moveTo(-3, 30);
      ctx.lineTo(-3, 2);
      ctx.bezierCurveTo(-2, -6, 4, -8, 7, -4);
      ctx.lineTo(9, 30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-3, 30);
      ctx.lineTo(-3, 16);
      ctx.lineTo(9, 16);
      ctx.lineTo(9, 30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = hullDark;
      ctx.font = '800 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('EW-01', 3, 26);

      // Pontons: twin floats on struts, the water-bomber signature.
      for (const side of [-1, 1]) {
        const px = side * 40;
        ctx.strokeStyle = hullDark;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(side * 14, 4);
        ctx.lineTo(px, 30);
        ctx.moveTo(side * 12, 24);
        ctx.lineTo(px, 38);
        ctx.stroke();
        const pontonGrad = ctx.createLinearGradient(px - 8, 0, px + 8, 0);
        pontonGrad.addColorStop(0, hullDark);
        pontonGrad.addColorStop(0.45, hullLight);
        pontonGrad.addColorStop(1, hullDark);
        ctx.fillStyle = pontonGrad;
        ctx.beginPath();
        ctx.moveTo(px, 16);
        ctx.bezierCurveTo(px + 8, 22, px + 8, 44, px + 4, 58);
        ctx.bezierCurveTo(px + 1.5, 64, px - 1.5, 64, px - 4, 58);
        ctx.bezierCurveTo(px - 8, 44, px - 8, 22, px, 16);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = accent;
        ctx.fillRect(px - 6.5, 34, 13, 5);
        // Scoop intake on each ponton.
        ctx.fillStyle = 'rgba(30,26,30,0.85)';
        ctx.beginPath();
        ctx.ellipse(px, 52, 4.4, 6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Tank doors and the water stream while dropping.
      if (plane.dropping) {
        ctx.fillStyle = 'rgba(24,30,38,0.9)';
        ctx.fillRect(-11, 18, 22, 9);
        const streamGrad = ctx.createLinearGradient(0, 26, 0, 150);
        streamGrad.addColorStop(0, 'rgba(205,238,252,0.92)');
        streamGrad.addColorStop(1, 'rgba(140,205,240,0.12)');
        ctx.fillStyle = streamGrad;
        ctx.beginPath();
        ctx.moveTo(-10, 26);
        ctx.lineTo(10, 26);
        ctx.lineTo(26, 150);
        ctx.lineTo(-26, 150);
        ctx.closePath();
        ctx.fill();
      }

      // Navigation lights and strobe.
      const blink = (game.time * 1.4) % 1;
      ctx.fillStyle = 'rgba(255,70,60,0.95)';
      ctx.beginPath(); ctx.arc(-wingSpan + 3, wingY - 6, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(70,255,150,0.95)';
      ctx.beginPath(); ctx.arc(wingSpan - 3, wingY - 6, 3, 0, Math.PI * 2); ctx.fill();
      if (blink < 0.07) {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.beginPath(); ctx.arc(3, -6, 3.4, 0, Math.PI * 2); ctx.fill();
      }

      ctx.restore();
      void cam;
    }

    // ---- frame ---------------------------------------------------------------
    function draw(game) {
      ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      const cam = makeCamera(game);
      drawSky(game, cam);
      drawTerrain(game, cam);
      drawBillboards(game, cam);
      drawPlane(game, cam);

      // Smoke whiteout and damage flash close over the lens.
      const plane = game.plane;
      if (plane.smoke > 0.04 && game.screen === 'playing') {
        ctx.fillStyle = `rgba(104,92,90,${plane.smoke * 0.34})`;
        ctx.fillRect(0, 0, view.width, view.height);
      }
      if (plane.damageFlash > 0.03) {
        const grad = ctx.createRadialGradient(
          view.width / 2, view.height / 2, view.height * 0.3,
          view.width / 2, view.height / 2, view.height * 0.85);
        grad.addColorStop(0, 'rgba(200,40,30,0)');
        grad.addColorStop(1, `rgba(200,40,30,${plane.damageFlash * 0.4})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, view.width, view.height);
      }
      // Golden grade + vignette.
      const grade = ctx.createLinearGradient(0, 0, 0, view.height);
      grade.addColorStop(0, 'rgba(70,60,140,0.10)');
      grade.addColorStop(0.55, 'rgba(255,160,80,0.05)');
      grade.addColorStop(1, 'rgba(120,50,30,0.14)');
      ctx.fillStyle = grade;
      ctx.fillRect(0, 0, view.width, view.height);
      const vignette = ctx.createRadialGradient(
        view.width / 2, view.height / 2, view.height * 0.52,
        view.width / 2, view.height / 2, view.height * 1.05);
      vignette.addColorStop(0, 'rgba(20,10,16,0)');
      vignette.addColorStop(1, 'rgba(20,10,16,0.34)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, view.width, view.height);

      return cam;
    }

    return { draw, view, dropImpact };
  }

  return { createRenderer };
})();
