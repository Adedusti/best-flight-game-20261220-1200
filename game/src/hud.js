// Emberwing — heads-up display. Canvas-drawn instruments in warm glass
// panels matching the briefing: score and wave top-left, a compass strip
// with fire/village/dock markers top-centre, the valley minimap top-right,
// tank/fuel/hull gauges bottom-left and altitude/speed/wind bottom-right.
// Context prompts teach the scoop and the drop at the moment they matter.

window.EW = window.EW || {};

EW.hud = (() => {
  const { GRID, CELL, WORLD, LAKE, VILLAGE, DOCK, PLANE, WAVES } = EW.CONFIG;
  const { clamp, angleDelta } = EW.random;
  const W = EW.world;

  const PANEL = 'rgba(34,20,18,0.62)';
  const EDGE = 'rgba(255,180,110,0.4)';
  const INK = '#fff3df';
  const DIM = 'rgba(255,238,216,0.72)';
  const EMBER = '#ffb35c';
  const WATER = '#6fd2f2';

  function panel(ctx, x, y, w, h, r) {
    ctx.fillStyle = PANEL;
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r || 12);
    ctx.fill();
    ctx.stroke();
  }

  function createHud() {
    let minimapBase = null;
    let minimapWorld = null;
    let minimapAge = 0;

    function buildMinimapBase(world) {
      const c = document.createElement('canvas');
      c.width = GRID;
      c.height = GRID;
      const g = c.getContext('2d');
      const image = g.createImageData(GRID, GRID);
      const palette = {
        0: [44, 110, 140], 1: [196, 168, 118], 2: [122, 142, 74],
        3: [58, 92, 52], 4: [128, 108, 96], 5: [150, 156, 98],
      };
      for (let cz = 0; cz < GRID; cz += 1) {
        for (let cx = 0; cx < GRID; cx += 1) {
          const i = cz * GRID + cx;
          // Minimap north is up: flip z.
          const px = cx;
          const py = GRID - 1 - cz;
          const o = (py * GRID + px) * 4;
          let rgb = palette[world.biome[i]] || [100, 120, 70];
          if (world.scorched[i]) rgb = [40, 34, 32];
          image.data[o] = rgb[0];
          image.data[o + 1] = rgb[1];
          image.data[o + 2] = rgb[2];
          image.data[o + 3] = 255;
        }
      }
      g.putImageData(image, 0, 0);
      minimapBase = c;
      minimapWorld = world;
      minimapAge = 0;
    }

    function draw(ctx, view, game, muted) {
      const { width, height } = view;
      const plane = game.plane;
      const S = clamp(height / 800, 0.72, 1.25);
      ctx.save();
      ctx.textBaseline = 'alphabetic';

      drawScore(ctx, game, S);
      drawCompass(ctx, view, game, S);
      drawMinimap(ctx, view, game, S);
      drawGauges(ctx, view, game, S);
      drawFlightData(ctx, view, game, S);
      drawPrompts(ctx, view, game, S);
      drawToasts(ctx, view, game, S);
      if (muted) {
        ctx.fillStyle = DIM;
        ctx.font = `600 ${13 * S}px sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText('MUTED (M)', width - 18 * S, height - 14 * S);
      }
      void plane;
      ctx.restore();
    }

    function drawScore(ctx, game, S) {
      const x = 16 * S;
      const y = 16 * S;
      panel(ctx, x, y, 218 * S, 108 * S);
      ctx.textAlign = 'left';
      ctx.fillStyle = DIM;
      ctx.font = `700 ${11 * S}px sans-serif`;
      ctx.fillText('SCORE', x + 14 * S, y + 22 * S);
      ctx.fillStyle = INK;
      ctx.font = `800 ${30 * S}px sans-serif`;
      ctx.fillText(Math.round(game.score).toLocaleString('en-US'), x + 14 * S, y + 54 * S);
      ctx.font = `600 ${13 * S}px sans-serif`;
      ctx.fillStyle = EMBER;
      const waveLabel = game.waveState === 'intermission'
        ? `Wave ${game.wave} clear — next fronts incoming`
        : `Wave ${game.wave} of ${WAVES.length}`;
      ctx.fillText(waveLabel, x + 14 * S, y + 76 * S);
      const lost = W.housesLost(game.world);
      const standing = W.housesStanding(game.world);
      ctx.fillStyle = lost > 0 ? '#ff9a7a' : DIM;
      ctx.font = `600 ${12 * S}px sans-serif`;
      // Houses line sits under the panel so the score stays uncluttered.
      ctx.fillText(`Village: ${standing} standing · ${lost} lost`,
        x + 14 * S, y + 96 * S);
    }

    function drawCompass(ctx, view, game, S) {
      const plane = game.plane;
      const w = 380 * S;
      const h = 54 * S;
      const x = view.width / 2 - w / 2;
      const y = 16 * S;
      panel(ctx, x, y, w, h);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 12);
      ctx.clip();
      const pxPerRad = w / 1.9;
      const centre = view.width / 2;
      const labels = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      ctx.textAlign = 'center';
      for (let deg = 0; deg < 360; deg += 15) {
        const bearing = deg * Math.PI / 180;
        const delta = angleDelta(plane.heading, bearing);
        if (Math.abs(delta) > 1.05) continue;
        const sx = centre + delta * pxPerRad;
        const major = deg % 45 === 0;
        ctx.strokeStyle = major ? INK : DIM;
        ctx.lineWidth = major ? 2 : 1;
        ctx.beginPath();
        ctx.moveTo(sx, y + h - (major ? 14 : 9) * S);
        ctx.lineTo(sx, y + h - 4 * S);
        ctx.stroke();
        if (major) {
          ctx.fillStyle = deg === 0 ? EMBER : INK;
          ctx.font = `800 ${14 * S}px sans-serif`;
          ctx.fillText(labels[deg / 45], sx, y + 20 * S);
        }
      }
      // Markers: nearest fire (ember diamond), village (house), dock (anchor dot).
      const nearest = W.nearestFire(game.world, plane.x, plane.z);
      if (nearest) {
        marker(Math.atan2(nearest.x - plane.x, nearest.z - plane.z),
          '#ff7a2e', 'diamond', nearest.house ? 'HOUSE' : `${Math.round(nearest.dist)}m`);
      }
      marker(Math.atan2(VILLAGE.x - plane.x, VILLAGE.z - plane.z), '#ffd9a0', 'house', '');
      marker(Math.atan2(DOCK.x - plane.x, DOCK.z - plane.z), WATER, 'dot', 'DOCK');
      marker(Math.atan2(LAKE.x - plane.x, LAKE.z - plane.z), WATER, 'wave', '');
      ctx.restore();

      // Centre caret.
      ctx.fillStyle = EMBER;
      ctx.beginPath();
      ctx.moveTo(centre - 6 * S, y + 2 * S);
      ctx.lineTo(centre + 6 * S, y + 2 * S);
      ctx.lineTo(centre, y + 10 * S);
      ctx.closePath();
      ctx.fill();

      function marker(bearing, color, shape, label) {
        const delta = angleDelta(plane.heading, bearing);
        const clamped = clamp(delta, -0.92, 0.92);
        const sx = centre + clamped * pxPerRad;
        const sy = y + 27 * S;
        ctx.fillStyle = color;
        ctx.strokeStyle = color;
        if (shape === 'diamond') {
          const r = (7 + Math.sin(game.time * 6) * 1.2) * S;
          ctx.beginPath();
          ctx.moveTo(sx, sy - r);
          ctx.lineTo(sx + r * 0.72, sy);
          ctx.lineTo(sx, sy + r);
          ctx.lineTo(sx - r * 0.72, sy);
          ctx.closePath();
          ctx.fill();
        } else if (shape === 'house') {
          ctx.beginPath();
          ctx.moveTo(sx - 6 * S, sy + 4 * S);
          ctx.lineTo(sx, sy - 6 * S);
          ctx.lineTo(sx + 6 * S, sy + 4 * S);
          ctx.closePath();
          ctx.fill();
          ctx.fillRect(sx - 4 * S, sy + 3 * S, 8 * S, 5 * S);
        } else if (shape === 'wave') {
          ctx.lineWidth = 2 * S;
          ctx.beginPath();
          ctx.arc(sx - 4 * S, sy + 2 * S, 4 * S, Math.PI, 0);
          ctx.arc(sx + 4 * S, sy + 2 * S, 4 * S, Math.PI, 0);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, 4 * S, 0, Math.PI * 2);
          ctx.fill();
        }
        if (label && Math.abs(delta) < 0.92) {
          ctx.font = `700 ${10 * S}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(label, sx, sy + 17 * S);
        }
        // Off-strip chevron so a marker behind you still points the way.
        if (Math.abs(delta) > 0.92) {
          ctx.font = `800 ${13 * S}px sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(delta > 0 ? '›' : '‹', sx, sy + 5 * S);
        }
      }
    }

    function drawMinimap(ctx, view, game, S) {
      minimapAge += 1 / 60;
      if (minimapWorld !== game.world || minimapAge > 1.2) buildMinimapBase(game.world);
      const size = 168 * S;
      const x = view.width - size - 16 * S;
      const y = 16 * S;
      panel(ctx, x - 6 * S, y - 6 * S, size + 12 * S, size + 30 * S);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, size, size, 8);
      ctx.clip();
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(minimapBase, x, y, size, size);
      const toMap = (wx, wz) => [
        x + (wx / WORLD) * size,
        y + (1 - wz / WORLD) * size,
      ];
      // Fire cells as pulsing ember dots.
      const pulse = 0.75 + Math.sin(game.time * 5) * 0.25;
      for (const i of game.world.burning) {
        const cx = (i % GRID + 0.5) * CELL;
        const cz = (((i / GRID) | 0) + 0.5) * CELL;
        const [mx, my] = toMap(cx, cz);
        ctx.fillStyle = `rgba(255,${84 + Math.floor(game.world.fire[i] * 70)},30,${0.9 * pulse})`;
        ctx.fillRect(mx - 1.3 * S, my - 1.3 * S, 2.6 * S, 2.6 * S);
      }
      // Houses.
      for (const house of game.world.houses) {
        const [mx, my] = toMap(house.x, house.z);
        ctx.fillStyle = house.state === 'burned' ? '#2c2725'
          : house.state === 'burning' ? '#ff5a2e' : '#ffe2b0';
        ctx.fillRect(mx - 2 * S, my - 2 * S, 4 * S, 4 * S);
      }
      // Dock.
      const [dx, dy] = toMap(DOCK.x, DOCK.z);
      ctx.fillStyle = WATER;
      ctx.beginPath();
      ctx.arc(dx, dy, 3.4 * S, 0, Math.PI * 2);
      ctx.fill();
      // Aircraft arrow.
      const plane = game.plane;
      const [ax, ay] = toMap(plane.x, plane.z);
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(plane.heading);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(40,20,16,0.8)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -8 * S);
      ctx.lineTo(5.5 * S, 6 * S);
      ctx.lineTo(0, 3 * S);
      ctx.lineTo(-5.5 * S, 6 * S);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      ctx.restore();
      // Caption with fire count.
      const stats = W.fireStats(game.world);
      ctx.fillStyle = stats.cells > 0 ? '#ffab7a' : '#9fe8b8';
      ctx.font = `700 ${12 * S}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(stats.cells > 0
        ? `${stats.cells} cells alight`
        : 'All fronts out',
      x + size / 2, y + size + 19 * S);
    }

    function gauge(ctx, x, y, w, label, value, max, color, S, warn) {
      ctx.textAlign = 'left';
      ctx.fillStyle = warn ? '#ff9a7a' : DIM;
      ctx.font = `700 ${11 * S}px sans-serif`;
      ctx.fillText(label, x, y);
      ctx.textAlign = 'right';
      ctx.fillStyle = INK;
      ctx.font = `800 ${13 * S}px sans-serif`;
      ctx.fillText(`${Math.round(value)}`, x + w, y);
      const barY = y + 6 * S;
      const barH = 11 * S;
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.beginPath();
      ctx.roundRect(x, barY, w, barH, 5 * S);
      ctx.fill();
      const frac = clamp(value / max, 0, 1);
      if (frac > 0.005) {
        const grad = ctx.createLinearGradient(x, 0, x + w, 0);
        grad.addColorStop(0, color);
        grad.addColorStop(1, warn ? '#ff5a3c' : color);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.roundRect(x + 1.5, barY + 1.5, (w - 3) * frac, barH - 3, 4 * S);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(255,220,180,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, barY, w, barH, 5 * S);
      ctx.stroke();
    }

    function drawGauges(ctx, view, game, S) {
      const plane = game.plane;
      const w = 232 * S;
      const h = 132 * S;
      const x = 16 * S;
      const y = view.height - h - 16 * S;
      panel(ctx, x, y, w, h);
      const gx = x + 16 * S;
      const gw = w - 32 * S;
      gauge(ctx, gx, y + 26 * S, gw, plane.scooping ? 'WATER TANK — SCOOPING' : 'WATER TANK',
        plane.tank, PLANE.tankCapacity, WATER, S, false);
      gauge(ctx, gx, y + 66 * S, gw, 'FUEL', plane.fuel, PLANE.fuelCapacity,
        '#ffb35c', S, plane.fuel < 18);
      gauge(ctx, gx, y + 106 * S, gw, 'HULL', plane.hull, PLANE.hullCapacity,
        '#9fe8b8', S, plane.hull < 30);
      if (plane.servicing) {
        ctx.fillStyle = '#9fe8b8';
        ctx.font = `700 ${11 * S}px sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText('DOCK CREW: REFUELLING + PATCHING', gx, y - 8 * S);
      }
    }

    function drawFlightData(ctx, view, game, S) {
      const plane = game.plane;
      const w = 208 * S;
      const h = 132 * S;
      const x = view.width - w - 16 * S;
      const y = view.height - h - 16 * S;
      panel(ctx, x, y, w, h);
      const agl = Math.max(0, EW.plane.altitudeAboveGround(game.world, plane));
      const rows = [
        ['ALT', `${Math.round(agl)} m`],
        ['SPEED', `${Math.round(plane.speed * 3.6)} km/h`],
        ['HDG', `${String(Math.round(((plane.heading * 180 / Math.PI) % 360 + 360) % 360)).padStart(3, '0')}°`],
      ];
      ctx.textAlign = 'left';
      rows.forEach(([label, value], i) => {
        const ry = y + (30 + i * 30) * S;
        ctx.fillStyle = DIM;
        ctx.font = `700 ${11 * S}px sans-serif`;
        ctx.fillText(label, x + 16 * S, ry);
        ctx.fillStyle = INK;
        ctx.font = `800 ${19 * S}px sans-serif`;
        ctx.textAlign = 'right';
        ctx.fillText(value, x + w - 16 * S, ry + 2 * S);
        ctx.textAlign = 'left';
      });
      // Wind: arrow showing where the wind blows toward, relative to nose.
      const wy = y + 112 * S;
      ctx.fillStyle = DIM;
      ctx.font = `700 ${11 * S}px sans-serif`;
      ctx.fillText('WIND', x + 16 * S, wy);
      const windBearing = Math.atan2(game.wind.x, game.wind.z);
      const rel = angleDelta(plane.heading, windBearing);
      const cx = x + 92 * S;
      const cy = wy - 5 * S;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rel);
      ctx.strokeStyle = WATER;
      ctx.fillStyle = WATER;
      ctx.lineWidth = 2.4 * S;
      ctx.beginPath();
      ctx.moveTo(0, 10 * S);
      ctx.lineTo(0, -10 * S);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -15 * S);
      ctx.lineTo(5 * S, -6 * S);
      ctx.lineTo(-5 * S, -6 * S);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = INK;
      ctx.font = `800 ${15 * S}px sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(`${Math.round(game.wind.speed)} m/s`, x + w - 16 * S, wy);
      ctx.textAlign = 'left';
    }

    function drawPrompts(ctx, view, game, S) {
      const plane = game.plane;
      let text = null;
      let color = INK;
      const overLake = W.isWater(game.world, plane.x, plane.z);
      const agl = EW.plane.altitudeAboveGround(game.world, plane);
      if (plane.scooping) {
        text = plane.tank > 92 ? 'Tank nearly full — climb out' : 'Scooping… hold her low and level';
        color = WATER;
      } else if (plane.tank < 8 && overLake && agl < 34) {
        text = 'Ease down to skim the surface and fill the tank';
        color = WATER;
      } else if (plane.tank < 8) {
        text = 'Tank empty — skim the lake to refill';
        color = WATER;
      } else if (plane.dropping) {
        text = 'Doors open!';
        color = '#9fe8b8';
      } else if (plane.smoke > 0.55) {
        text = 'Smoke! Climb out or turn away';
        color = '#ff9a7a';
      } else if (plane.tank >= 8) {
        const nearest = W.nearestFire(game.world, plane.x, plane.z);
        if (nearest && nearest.dist < 320) {
          text = 'Line the ring up on the flames — SPACE to drop';
          color = '#9fe8b8';
        }
      }
      if (!text) return;
      ctx.font = `700 ${16 * S}px sans-serif`;
      const tw = ctx.measureText(text).width;
      const x = view.width / 2 - tw / 2 - 18 * S;
      const y = view.height - 64 * S;
      panel(ctx, x, y, tw + 36 * S, 36 * S, 18 * S);
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.fillText(text, view.width / 2, y + 24 * S);
    }

    function drawToasts(ctx, view, game, S) {
      let y = 84 * S;
      for (const item of game.toasts) {
        const fadeIn = clamp(item.t / 0.3, 0, 1);
        const fadeOut = clamp((item.ttl - item.t) / 0.6, 0, 1);
        const alpha = Math.min(fadeIn, fadeOut);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = 'center';
        ctx.font = `800 ${24 * S}px sans-serif`;
        const tw = Math.max(
          ctx.measureText(item.text).width,
          item.sub ? ctx.measureText(item.sub).width * 0.72 : 0,
        );
        const w = tw + 52 * S;
        const h = item.sub ? 66 * S : 46 * S;
        panel(ctx, view.width / 2 - w / 2, y, w, h, 14 * S);
        ctx.fillStyle = EMBER;
        ctx.fillText(item.text, view.width / 2, y + 32 * S);
        if (item.sub) {
          ctx.fillStyle = DIM;
          ctx.font = `600 ${14 * S}px sans-serif`;
          ctx.fillText(item.sub, view.width / 2, y + 54 * S);
        }
        ctx.restore();
        y += h + 10 * S;
      }
    }

    return { draw };
  }

  return { createHud };
})();
