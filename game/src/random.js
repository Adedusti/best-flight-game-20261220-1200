// Emberwing — deterministic randomness. A seeded generator drives terrain,
// tree placement, ignition points and fire spread, so a given ?seed= always
// produces the same valley and the same sortie (the screenshot staging and
// the play-test rely on that). Cosmetic flicker uses a cheap hash instead,
// so it never perturbs the simulation stream.

window.EW = window.EW || {};

EW.random = (() => {
  // mulberry32: small, fast, good enough distribution for a valley.
  function createRandom(seed) {
    let state = (seed >>> 0) || 1;
    function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    return {
      next,
      range(min, max) { return min + next() * (max - min); },
      int(min, max) { return Math.floor(min + next() * (max - min + 1)); },
      pick(list) { return list[Math.floor(next() * list.length)]; },
      chance(p) { return next() < p; },
    };
  }

  // Integer hash to [0, 1): stable per (x, z, salt), used for tree jitter,
  // flame flicker phases and water glitter without touching the RNG stream.
  function hash2(x, z, salt) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263) + Math.imul(salt | 0, 2246822519);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Value noise with smooth interpolation, plus a fractal stack. Terrain
  // heights and forest density both come from this.
  function makeNoise(seed) {
    const lattice = new Map();
    function corner(ix, iz) {
      const key = ix * 4096 + iz;
      let v = lattice.get(key);
      if (v === undefined) {
        v = hash2(ix, iz, seed);
        lattice.set(key, v);
      }
      return v;
    }
    function smooth(t) { return t * t * (3 - 2 * t); }
    function noise(x, z) {
      const ix = Math.floor(x);
      const iz = Math.floor(z);
      const fx = x - ix;
      const fz = z - iz;
      const a = corner(ix, iz);
      const b = corner(ix + 1, iz);
      const c = corner(ix, iz + 1);
      const d = corner(ix + 1, iz + 1);
      const ux = smooth(fx);
      const uz = smooth(fz);
      return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
    }
    function fbm(x, z, octaves) {
      let sum = 0;
      let amp = 0.5;
      let freq = 1;
      let norm = 0;
      for (let i = 0; i < octaves; i += 1) {
        sum += amp * noise(x * freq, z * freq);
        norm += amp;
        amp *= 0.5;
        freq *= 2.03;
      }
      return sum / norm;
    }
    return { noise, fbm };
  }

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  // Frame-rate independent approach toward a target.
  function damp(current, target, rate, dt) {
    return lerp(current, target, 1 - Math.exp(-rate * dt));
  }
  // Shortest signed angle from a to b, in (-PI, PI].
  function angleDelta(a, b) {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  return { createRandom, hash2, makeNoise, clamp, lerp, damp, angleDelta };
})();
