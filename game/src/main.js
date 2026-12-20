// Emberwing — boot and wiring. Owns the canvas, the fixed-step loop, the
// DOM overlays (briefing, flight manual, pause, sortie report) and the
// translation of engine events into sound and screen-reader announcements.
// All gameplay lives in state.js; all drawing in render.js and hud.js.
//
// ?seed=N fixes the valley. ?shot=title|scoop|drop|victory stages that
// scene through the real engine, paints it and sets window.__shotReady.

(() => {
  const { STEP, DIFFICULTY, PAINTS, BEST_KEY } = EW.CONFIG;
  const S = EW.state;

  const params = new URLSearchParams(window.location.search);
  const shotMode = params.get('shot');
  const seedParam = Number.parseInt(params.get('seed') || '', 10);
  const seed = Number.isInteger(seedParam)
    ? seedParam
    : Math.floor(Math.random() * 4294967296);

  const canvas = document.getElementById('game');
  const status = document.getElementById('status');
  const overlays = {
    briefing: document.getElementById('briefing'),
    help: document.getElementById('help'),
    pause: document.getElementById('pause'),
    report: document.getElementById('report'),
  };

  const game = S.createGame(seed);
  const renderer = EW.render.createRenderer(canvas);
  const hud = EW.hud.createHud();
  const sound = EW.sound.createSound();
  let helpOpen = false;
  let best = readBest();

  function readBest() {
    try {
      return Number.parseInt(window.localStorage.getItem(BEST_KEY) || '0', 10) || 0;
    } catch (e) {
      return 0;
    }
  }
  function saveBest(value) {
    try {
      window.localStorage.setItem(BEST_KEY, String(value));
    } catch (e) {
      // Storage can be off (private windows): the best lasts this visit only.
    }
  }

  // ---- briefing choices -----------------------------------------------------
  const difficultyNote = document.getElementById('difficulty-note');
  const paintNote = document.getElementById('paint-note');
  const paintRow = document.getElementById('paint');

  PAINTS.forEach((paint, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.style.background = paint.swatch;
    button.title = paint.name;
    button.setAttribute('aria-label', paint.name);
    if (index === game.paintIndex) button.classList.add('selected');
    button.addEventListener('click', () => {
      sound.ensure();
      sound.play('click');
      game.paintIndex = index;
      game.plane.paint = paint;
      paintRow.querySelectorAll('button').forEach((b, i) => {
        b.classList.toggle('selected', i === index);
      });
      paintNote.textContent = paint.name;
    });
    paintRow.appendChild(button);
  });
  paintNote.textContent = PAINTS[game.paintIndex].name;

  const difficultyRow = document.getElementById('difficulty');
  difficultyRow.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => {
      sound.ensure();
      sound.play('click');
      game.difficultyId = button.dataset.diff;
      difficultyRow.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('selected', b === button);
      });
      difficultyNote.textContent = DIFFICULTY[game.difficultyId].note;
    });
  });
  difficultyNote.textContent = DIFFICULTY[game.difficultyId].note;

  // ---- overlay flow -----------------------------------------------------------
  function showOverlay(name) {
    for (const [key, el] of Object.entries(overlays)) {
      el.classList.toggle('hidden', key !== name);
    }
  }

  function announce(text) {
    status.textContent = text;
  }

  function startSortie() {
    sound.ensure();
    helpOpen = false;
    S.startGame(game);
    showOverlay(null);
    announce('Sortie started. Skim the lake to fill the tank, then drop water on the fire fronts.');
  }

  function toBriefing() {
    helpOpen = false;
    S.resetAttract(game);
    showOverlay('briefing');
    announce('Briefing. Choose difficulty and paint, then take off.');
  }

  function togglePause() {
    if (game.screen === S.SCREEN.PLAYING) {
      game.screen = S.SCREEN.PAUSED;
      showOverlay('pause');
      announce('Paused.');
    } else if (game.screen === S.SCREEN.PAUSED) {
      game.screen = S.SCREEN.PLAYING;
      showOverlay(null);
      announce('Resumed.');
    }
  }

  function toggleHelp(force) {
    helpOpen = force !== undefined ? force : !helpOpen;
    if (helpOpen) {
      showOverlay('help');
    } else if (game.screen === S.SCREEN.BRIEFING) {
      showOverlay('briefing');
    } else if (game.screen === S.SCREEN.PAUSED) {
      showOverlay('pause');
    } else if (game.screen === S.SCREEN.REPORT) {
      showOverlay('report');
    } else {
      showOverlay(null);
    }
  }

  const REPORT_COPY = {
    'village-saved': {
      title: 'The village stands',
      text: 'Every front is out and the lamps are coming on below. The valley keeps its homes tonight because one seaplane would not quit.',
    },
    village: {
      title: 'The village is lost',
      text: 'Too many roofs caught before the water arrived. The fronts reached the meadow bench and the valley will remember this evening.',
    },
    hull: {
      title: 'The Emberwing is down',
      text: 'The hull gave out under the punishment. She settled hard, and the fire flew on without her.',
    },
    fuel: {
      title: 'Out of fuel, out of sky',
      text: 'The engine starved and the glide ran out. The dock was close — but close is not fuel.',
    },
  };

  function fillReport() {
    const result = game.result;
    const copy = REPORT_COPY[result.reason] || REPORT_COPY['village-saved'];
    document.getElementById('report-eyebrow').textContent =
      `${DIFFICULTY[game.difficultyId].label} · ${PAINTS[game.paintIndex].name}`;
    document.getElementById('report-title').textContent = copy.title;
    document.getElementById('report-text').textContent = copy.text;
    const gradeEl = document.getElementById('report-grade');
    gradeEl.textContent = result.grade;
    gradeEl.classList.toggle('fail', !result.won);
    const stats = game.stats;
    const accuracy = stats.waterDropped > 0
      ? Math.round((stats.waterOnFire / stats.waterDropped) * 100) : 0;
    const minutes = Math.floor(stats.time / 60);
    const seconds = Math.floor(stats.time % 60);
    const isBest = game.score > best;
    if (isBest) {
      best = game.score;
      saveBest(best);
    }
    const rows = [
      ['Score', game.score.toLocaleString('en-US') + (isBest ? ' · new best' : '')],
      ['Waves cleared', `${stats.wavesCleared} of 3`],
      ['Houses standing', `${stats.housesSaved} · ${stats.housesLost} lost`],
      ['Fire cells doused', `${stats.cellsOut}`],
      ['Drops', `${stats.drops} · ${accuracy}% on fire`],
      ['Scoop runs', `${stats.scoopRuns}`],
      ['Sortie time', `${minutes}:${String(seconds).padStart(2, '0')}`],
      ['Hull / fuel left', `${Math.round(game.plane.hull)}% / ${Math.round(game.plane.fuel)}%`],
    ];
    document.getElementById('report-stats').innerHTML = rows
      .map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`)
      .join('');
    announce(`${copy.title}. Grade ${result.grade}. Score ${game.score}.`);
  }

  document.getElementById('start').addEventListener('click', startSortie);
  document.getElementById('help-close').addEventListener('click', () => toggleHelp(false));
  document.getElementById('resume').addEventListener('click', togglePause);
  document.getElementById('pause-restart').addEventListener('click', startSortie);
  document.getElementById('pause-briefing').addEventListener('click', toBriefing);
  document.getElementById('report-retry').addEventListener('click', startSortie);
  document.getElementById('report-briefing').addEventListener('click', toBriefing);

  const input = EW.input.createInput(canvas, (action) => {
    sound.ensure();
    if (action === 'help') toggleHelp();
    else if (action === 'pause') {
      if (!helpOpen) togglePause();
    } else if (action === 'mute') {
      const muted = sound.toggleMute();
      announce(muted ? 'Sound muted.' : 'Sound on.');
    } else if (action === 'confirm') {
      if (helpOpen) toggleHelp(false);
      else if (game.screen === S.SCREEN.BRIEFING) startSortie();
      else if (game.screen === S.SCREEN.REPORT) startSortie();
      else if (game.screen === S.SCREEN.PAUSED) togglePause();
    } else if (action === 'escape') {
      if (helpOpen) toggleHelp(false);
      else togglePause();
    }
  });
  window.addEventListener('pointerdown', () => sound.ensure(), { once: true });

  // ---- events -------------------------------------------------------------------
  function drainEvents() {
    for (const event of game.events) {
      sound.play(event);
      if (event === 'house-lost') announce('A house has burned down.');
      else if (event === 'alarm') announce('A house is on fire. Drop water on its roof.');
      else if (event === 'tank-full') announce('Tank full.');
      else if (event === 'fuel-low') announce('Fuel low. Refuel at the lake dock.');
    }
    game.events = [];
  }

  // ---- frame loop ------------------------------------------------------------------
  function draw() {
    renderer.draw(game);
    if (game.screen === S.SCREEN.PLAYING || game.screen === S.SCREEN.PAUSED) {
      const ctx = canvas.getContext('2d');
      ctx.setTransform(renderer.view.dpr, 0, 0, renderer.view.dpr, 0, 0);
      hud.draw(ctx, renderer.view, game, sound.muted);
    }
  }

  let reportShown = false;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - frame.last) / 1000 || STEP);
    frame.last = now;
    if (!helpOpen && game.screen !== S.SCREEN.PAUSED) {
      frame.accumulator = (frame.accumulator || 0) + dt;
      let steps = 0;
      while (frame.accumulator >= STEP && steps < 8) {
        const sample = input.sample(STEP, renderer.view);
        S.update(game, STEP, sample);
        frame.accumulator -= STEP;
        steps += 1;
      }
      if (steps === 8) frame.accumulator = 0;
    } else {
      input.clearDrop();
    }
    drainEvents();
    if (game.screen === S.SCREEN.REPORT && !reportShown) {
      reportShown = true;
      fillReport();
      showOverlay('report');
    }
    if (game.screen !== S.SCREEN.REPORT) reportShown = false;
    sound.updateEngine(game.plane.speed, false, game.screen === S.SCREEN.PLAYING);
    sound.setScooping(game.screen === S.SCREEN.PLAYING && game.plane.scooping);
    draw();
  }
  frame.last = performance.now();

  // Exposed for the play-test harness; harmless in normal play.
  window.__emberwing = { game, startSortie, toBriefing, togglePause, toggleHelp };

  if (shotMode) {
    const screen = EW.shots.stageShot(game, shotMode);
    if (screen === S.SCREEN.BRIEFING) showOverlay('briefing');
    else if (screen === S.SCREEN.REPORT) {
      fillReport();
      showOverlay('report');
    } else {
      showOverlay(null);
    }
    draw();
    draw();
    window.__shotReady = true;
  } else {
    showOverlay('briefing');
    requestAnimationFrame(frame);
  }
})();
