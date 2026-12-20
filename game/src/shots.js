// Emberwing — screenshot staging behind ?shot=title|scoop|drop|victory.
// Each scene is the real engine played forward from a fresh sortie with
// scripted inputs (the same update step the player gets), so the frame is
// what the game genuinely looks like and a given seed always frames alike.

window.EW = window.EW || {};

EW.shots = (() => {
  const { STEP, VILLAGE } = EW.CONFIG;
  const S = EW.state;
  const W = EW.world;

  const LEVEL = { bank: 0, pitch: 0, boost: false, drop: false };

  function run(game, seconds, input) {
    const steps = Math.round(seconds / STEP);
    for (let n = 0; n < steps; n += 1) S.update(game, STEP, input || LEVEL);
  }

  function stageTitle(game) {
    S.resetAttract(game);
    // Let the fronts build smoke columns behind the briefing panel.
    run(game, 7);
    game.plane.tank = 62;
  }

  function stageScoop(game) {
    S.startGame(game);
    const plane = game.plane;
    // Low over the south-west lake, pointed up the valley toward the dock
    // and the smoke beyond, tank half full and scoops biting.
    plane.x = 285;
    plane.z = 315;
    plane.y = W.WATER_LEVEL + 9;
    plane.heading = 0.72;
    plane.speed = 66;
    plane.tank = 48;
    plane.fuel = 88;
    run(game, 1.15, { bank: 0.06, pitch: 0.04, boost: false, drop: false });
    game.toasts = [{
      text: 'Wave 1 — first fronts',
      sub: 'Skim the lake to fill the tank, then drop on the fronts.',
      t: 0.4, ttl: 6,
    }];
  }

  function stageDrop(game) {
    S.startGame(game);
    // Let the fronts grow teeth, then line up on the cluster nearest the
    // village, heading village-ward so houses share the frame.
    run(game, 6.5);
    const nearest = W.nearestFire(game.world, VILLAGE.x, VILLAGE.z)
      || { x: 760, z: 1080 };
    const heading = Math.atan2(VILLAGE.x - nearest.x, VILLAGE.z - nearest.z);
    const plane = game.plane;
    plane.heading = heading;
    plane.x = nearest.x - Math.sin(heading) * 198;
    plane.z = nearest.z - Math.cos(heading) * 198;
    plane.y = Math.max(W.heightAt(game.world, plane.x, plane.z), W.WATER_LEVEL) + 74;
    plane.speed = 68;
    plane.tank = 100;
    plane.fuel = 76;
    plane.hull = 92;
    game.score = 1840;
    run(game, 0.3);
    S.update(game, STEP, { bank: 0.1, pitch: 0, boost: false, drop: true });
    run(game, 0.5, { bank: 0.12, pitch: 0.05, boost: false, drop: false });
    game.toasts = [];
  }

  function stageVictory(game) {
    S.startGame(game);
    run(game, 6);
    // A sortie well flown: fronts out, village intact, report due.
    for (const i of [...game.world.burning]) {
      game.world.fire[i] = 0;
      game.world.scorched[i] = 1;
    }
    game.world.burning.clear();
    game.wave = 3;
    game.stats.wavesCleared = 3;
    game.stats.drops = 11;
    game.stats.waterDropped = 940;
    game.stats.waterOnFire = 782;
    game.stats.cellsOut = 214;
    game.stats.scoopRuns = 12;
    game.stats.time = 512;
    game.score = 9640;
    game.plane.hull = 81;
    game.plane.fuel = 34;
    game.plane.tank = 58;
    S.finishSortie(game, true, 'village-saved');
    // Keep the backdrop alive behind the report, then restore the
    // end-of-sortie numbers the attract flight topped back up.
    run(game, 2.5);
    game.plane.hull = 81;
    game.plane.fuel = 34;
  }

  function stageShot(game, mode) {
    if (mode === 'scoop') stageScoop(game);
    else if (mode === 'drop') stageDrop(game);
    else if (mode === 'victory') stageVictory(game);
    else stageTitle(game);
    game.events = [];
    return game.screen;
  }

  return { stageShot };
})();
