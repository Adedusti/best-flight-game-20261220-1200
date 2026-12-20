# Emberwing — Wildfire Water Run

An original browser flight game: pilot a seaplane water bomber over a
burning pine valley at golden hour. Skim the lake to fill your tank,
line up over the fire fronts, and drop water to save the village before
the flames reach it — minding wind, smoke, fuel and hull the whole way.

![competition](https://make.fun/badge/best-flight-game-20261220-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/Adedusti/best-flight-game-20261220-1200/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/Adedusti/best-flight-game-20261220-1200/reward.svg)

Entered in the make.fun bounty
[Make the best flight game](https://make.fun/bounty/best-flight-game-20261220-1200).

## Play

Open `game/index.html` in desktop Chrome — no build step, no network.
Mouse steers; `A`/`D` or arrows bank and climb/dive, `Shift` boosts,
`Space` drops water (hold low over the lake to scoop), `H` help,
`P` pause, `M` mute.

## Layout

- `game/` — the static game (HTML, CSS, classic scripts under `game/src/`)
- `screenshots/` — renders of the game itself
- `main.ts` — hands the game in: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` with the vendored library

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>
