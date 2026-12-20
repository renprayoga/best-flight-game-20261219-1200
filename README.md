# Emberwing — Valley Ring Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/renprayoga/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/renprayoga/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

An original arcade flight game for the make.fun flight-game bounty.
Take off from the home strip, thread twelve glowing rings down a river
valley — over wheat fields, a hillside village and pine slopes — then
land back on the runway. Chase and cockpit cameras, a full lit
instrument HUD (altitude, airspeed, heading tape, attitude, throttle,
valley chart), stall and terrain warnings, generated engine/wind audio,
and a score that rewards speed. Pure canvas, no assets, no network:
open `game/index.html` in a desktop browser and fly.

Controls: mouse steers, W/S throttle, arrow keys pitch and roll,
Shift boost, C camera, P pause, M mute.

`main.ts` (Node 22) hands the game in: it copies `game/` and
`screenshots/` to `/output` and writes `dossier.json` with
`buildDossier` from `vendor/makefun-game.ts`.

License: MIT (see `LICENSE`).
