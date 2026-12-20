// Emberwing — input. Keyboard and mouse are blended into one
// {bank, pitch, boost, drop} sample per step: A/D and the arrows bank,
// W/S climb and dive, the mouse steers toward the pointer when it has moved
// recently, Shift boosts and Space drops. H/P/M/Enter/Escape are edge
// actions delivered through a callback so overlays can react.

window.EW = window.EW || {};

EW.input = (() => {
  const { clamp } = EW.random;

  function createInput(canvas, onAction) {
    const keys = new Set();
    const mouse = { x: 0, y: 0, active: false, lastMove: -1e9 };
    let dropQueued = false;
    let now = 0;

    const GAME_KEYS = new Set([
      'KeyA', 'KeyD', 'KeyW', 'KeyS',
      'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
      'ShiftLeft', 'ShiftRight', 'Space',
    ]);

    window.addEventListener('keydown', (event) => {
      if (GAME_KEYS.has(event.code)) event.preventDefault();
      if (event.repeat) return;
      keys.add(event.code);
      if (event.code === 'Space') dropQueued = true;
      else if (event.code === 'KeyH') onAction('help');
      else if (event.code === 'KeyP') onAction('pause');
      else if (event.code === 'KeyM') onAction('mute');
      else if (event.code === 'Enter') onAction('confirm');
      else if (event.code === 'Escape') onAction('escape');
    });
    window.addEventListener('keyup', (event) => keys.delete(event.code));
    window.addEventListener('blur', () => keys.clear());

    canvas.addEventListener('pointermove', (event) => {
      mouse.x = event.clientX;
      mouse.y = event.clientY;
      mouse.active = true;
      mouse.lastMove = now;
    });
    canvas.addEventListener('pointerdown', (event) => {
      // Clicking the sky drops too — handy when the other hand is on Shift.
      if (event.button === 0) dropQueued = true;
    });

    // One sample for a simulation step. Mouse steering fades out a few
    // seconds after the pointer stops, so keyboard pilots are never fought.
    function sample(dt, view) {
      now += dt;
      let bank = 0;
      let pitch = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) bank -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) bank += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) pitch += 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) pitch -= 1;

      const mouseFresh = mouse.active && now - mouse.lastMove < 3.5;
      if (mouseFresh && bank === 0 && pitch === 0 && view) {
        const dx = (mouse.x - view.width / 2) / (view.width / 2);
        const dy = (mouse.y - view.height / 2) / (view.height / 2);
        bank = clamp(dx * 1.5, -1, 1);
        pitch = clamp(-dy * 1.35, -1, 1);
        if (Math.abs(bank) < 0.06) bank = 0;
        if (Math.abs(pitch) < 0.06) pitch = 0;
      }

      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
      const drop = dropQueued;
      dropQueued = false;
      return { bank, pitch, boost, drop };
    }

    function clearDrop() { dropQueued = false; }

    return { sample, clearDrop };
  }

  return { createInput };
})();
