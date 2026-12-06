# 鑽石對決 Diamond Duel

A real-time 3D baseball game for the browser: batting duels against physically modelled pitches, a pitching meter,
controllable fielders with dives and wall jumps, base running with force and tag plays, and broadcast cameras. Traditional
Chinese and English (`?lang=zh` / `?lang=en`). Runs on desktops and phones (landscape) with keyboard, mouse, touch or gamepad.

**Play:** <https://ywchen0711.github.io/DiamondDuel/>

## Modes

- **快速比賽 Quick Game** — 3, 6 or 9 innings against the CPU, home or away, or two players on one device.
- **全壘打大賽 Home Run Derby** — as many home runs as you can before ten outs.
- **投手對決挑戰 Pitching Duel** — pitch three innings and get a rating.
- **觀戰模式 Watch** — CPU against CPU with broadcast cameras (hold Space to fast-forward).
- Difficulty Easy / Normal / Hard; quality Low / Medium / High.

## How it is built

No build step: ES modules served statically, three.js r160 vendored in `lib/`.

| File | What it does |
|---|---|
| `js/physics.js` | Ball flight (gravity, drag, Magnus lift, spin decay; RK4), pitch types and aiming, batted-ball bounce/roll, wall, poles |
| `js/batting.js` | Bat-ball contact from timing and aim error |
| `js/game.js` | Rules and simulation: count, outs, innings, fielders, runners, throws, scoring, box score (no DOM, runs in node) |
| `js/ai.js` | CPU pitch selection and command, plate discipline, swing timing |
| `js/rig.js` | Procedural skinned ballplayers, keyframed and IK-driven baseball motions |
| `js/mocap.js` | Motion-captured pitching delivery and swing: release/contact timing, per-pitcher style, mirroring, foot and hand fitting |
| `js/stadium.js` | The ballpark, painted and built in code, instanced crowd |
| `js/render.js` | Scene, ball with spinning seams, overlays, cameras, replay |
| `js/main.js` | Menus, HUD, input routing, sound cues |
| `tools/stamp.mjs` | Content-hash versioning of every module and asset (run before committing) |
| `tools/test.mjs` | Physics, full CPU games, batting and fielding input simulations |
| `tools/shots.mjs` | Headless screenshots into `shots/` |
| `tools/mocap.mjs`, `tools/amc.mjs` | Offline converter: CMU ASF/AMC motion capture retargeted to the rig, into `assets/anim/` |
| `tools/filmstrip.mjs`, `tools/mocapshots.mjs`, `tools/checkswing.mjs` | Frame-by-frame filmstrips and in-game shots of the mocap motions |

```
node tools/stamp.mjs     # re-stamp index.html after any change
node tools/test.mjs      # automated checks
node tools/shots.mjs     # screenshots (needs Chrome and C:/WulinBricks' puppeteer-core)
node tools/mocap.mjs <folder with CMU 124.asf, 124_01.amc, 124_07.amc>   # rebuild assets/anim/*.json
```

Credits and licences: [CREDITS.md](CREDITS.md).
