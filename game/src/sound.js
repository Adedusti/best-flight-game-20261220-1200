// Emberwing — synthesized sound. No audio files: the engine is a pair of
// detuned oscillators through a low-pass filter, scoop and drop are shaped
// noise, dousing hisses, alarms beep and the victory report gets a small
// arpeggio. Everything is created lazily on the first user gesture, and M
// mutes the master gain.

window.EW = window.EW || {};

EW.sound = (() => {
  function createSound() {
    let ctx = null;
    let master = null;
    let engine = null;      // {oscA, oscB, filter, gain, noiseGain}
    let scoopNode = null;   // looping shaped noise while scooping
    let muted = false;

    function ensure() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume();
        return true;
      }
      const AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return false;
      ctx = new AudioCtor();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      startEngine();
      return true;
    }

    function noiseBuffer(seconds) {
      const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      return buffer;
    }

    function startEngine() {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      filter.Q.value = 2.2;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      filter.connect(gain);
      gain.connect(master);

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 58;
      const oscB = ctx.createOscillator();
      oscB.type = 'square';
      oscB.frequency.value = 29;
      const gainB = ctx.createGain();
      gainB.gain.value = 0.55;
      oscA.connect(filter);
      oscB.connect(gainB);
      gainB.connect(filter);
      oscA.start();
      oscB.start();

      // Prop wash: band-passed noise riding on top of the exhaust note.
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer(2);
      noise.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 640;
      band.Q.value = 0.7;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = 0;
      noise.connect(band);
      band.connect(noiseGain);
      noiseGain.connect(master);
      noise.start();

      engine = { oscA, oscB, filter, gain, noiseGain };
    }

    // Called every frame while flying; quiet on the briefing screen.
    function updateEngine(speed, boost, flying) {
      if (!ctx || !engine) return;
      const t = ctx.currentTime;
      const load = flying ? 1 : 0;
      const rpm = 46 + speed * 0.85 + (boost ? 16 : 0);
      engine.oscA.frequency.setTargetAtTime(rpm, t, 0.09);
      engine.oscB.frequency.setTargetAtTime(rpm / 2, t, 0.09);
      engine.filter.frequency.setTargetAtTime(300 + speed * 5.2 + (boost ? 260 : 0), t, 0.12);
      engine.gain.gain.setTargetAtTime(load * 0.055, t, 0.16);
      engine.noiseGain.gain.setTargetAtTime(load * (0.012 + speed * 0.00035), t, 0.16);
    }

    function setScooping(on) {
      if (!ctx) return;
      if (on && !scoopNode) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer(2);
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1500;
        filter.Q.value = 0.5;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        gain.gain.setTargetAtTime(0.11, ctx.currentTime, 0.08);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(master);
        src.start();
        scoopNode = { src, gain };
      } else if (!on && scoopNode) {
        const node = scoopNode;
        scoopNode = null;
        node.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.07);
        window.setTimeout(() => { try { node.src.stop(); } catch (e) { /* already stopped */ } }, 320);
      }
    }

    // One-shot shaped noise: drop whoosh, douse hiss, hull thud.
    function burst({ seconds, type, from, to, gain, q }) {
      if (!ensure()) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(seconds + 0.1);
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q || 0.8;
      filter.frequency.setValueAtTime(from, t);
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), t + seconds);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain, t + seconds * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      src.connect(filter);
      filter.connect(g);
      g.connect(master);
      src.start();
      src.stop(t + seconds + 0.05);
    }

    function tone({ freq, seconds, type, gain, delay, slideTo }) {
      if (!ensure()) return;
      const t = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      osc.type = type || 'sine';
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + seconds);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain || 0.08, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
    }

    function play(event) {
      switch (event) {
        case 'takeoff':
          tone({ freq: 392, seconds: 0.35, type: 'triangle', gain: 0.07 });
          tone({ freq: 587, seconds: 0.5, type: 'triangle', gain: 0.07, delay: 0.14 });
          break;
        case 'drop':
          burst({ seconds: 0.85, type: 'bandpass', from: 900, to: 320, gain: 0.16, q: 0.6 });
          break;
        case 'douse':
          burst({ seconds: 0.55, type: 'highpass', from: 2400, to: 3800, gain: 0.05 });
          break;
        case 'douse-big':
          burst({ seconds: 1.1, type: 'highpass', from: 1800, to: 4200, gain: 0.11 });
          tone({ freq: 523, seconds: 0.3, type: 'triangle', gain: 0.05, delay: 0.08 });
          break;
        case 'tank-full':
          tone({ freq: 880, seconds: 0.18, type: 'sine', gain: 0.07 });
          tone({ freq: 1175, seconds: 0.3, type: 'sine', gain: 0.07, delay: 0.11 });
          break;
        case 'hull-hit':
        case 'scoop-abuse':
          burst({ seconds: 0.4, type: 'lowpass', from: 500, to: 90, gain: 0.3 });
          break;
        case 'tree-scrape':
          burst({ seconds: 0.3, type: 'bandpass', from: 700, to: 240, gain: 0.12, q: 1.4 });
          break;
        case 'alarm':
        case 'house-lost':
          tone({ freq: 784, seconds: 0.22, type: 'square', gain: 0.045 });
          tone({ freq: 587, seconds: 0.3, type: 'square', gain: 0.045, delay: 0.24 });
          break;
        case 'fuel-low':
        case 'hull-critical':
          tone({ freq: 988, seconds: 0.16, type: 'sine', gain: 0.07 });
          tone({ freq: 988, seconds: 0.16, type: 'sine', gain: 0.07, delay: 0.22 });
          break;
        case 'house-saved':
        case 'wave-clear':
          [523, 659, 784].forEach((freq, i) => {
            tone({ freq, seconds: 0.34, type: 'triangle', gain: 0.07, delay: i * 0.12 });
          });
          break;
        case 'wave-start':
        case 'gust':
          burst({ seconds: 1.4, type: 'bandpass', from: 300, to: 900, gain: 0.07, q: 0.5 });
          break;
        case 'dock-service':
          tone({ freq: 440, seconds: 0.2, type: 'triangle', gain: 0.06 });
          tone({ freq: 554, seconds: 0.32, type: 'triangle', gain: 0.06, delay: 0.12 });
          break;
        case 'victory':
          [392, 523, 659, 784, 1047].forEach((freq, i) => {
            tone({ freq, seconds: 0.62, type: 'triangle', gain: 0.085, delay: i * 0.16 });
          });
          break;
        case 'defeat':
          [392, 370, 330, 262].forEach((freq, i) => {
            tone({ freq, seconds: 0.7, type: 'triangle', gain: 0.08, delay: i * 0.22 });
          });
          break;
        case 'click':
          tone({ freq: 660, seconds: 0.09, type: 'sine', gain: 0.05 });
          break;
        default:
          break;
      }
    }

    function toggleMute() {
      muted = !muted;
      if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.03);
      return muted;
    }

    return {
      ensure, play, updateEngine, setScooping, toggleMute,
      get muted() { return muted; },
    };
  }

  return { createSound };
})();
