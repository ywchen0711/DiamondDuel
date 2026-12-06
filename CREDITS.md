# Credits

*鑽石對決 Diamond Duel* is an original game. Its code, players, teams, league, stadium, character models and animation,
flight model, UI and organ music are made for this game. All teams and players are fictional; no real league, club,
logo or player is used. The third-party pieces are listed below, each licence checked on its source page.

## Code

| Piece | Version | Author | Licence | Source |
|---|---|---|---|---|
| three.js (`lib/three.module.min.js`, `lib/addons/BufferGeometryUtils.js`) | r160 | three.js authors | [MIT](https://github.com/mrdoob/three.js/blob/dev/LICENSE) | <https://github.com/mrdoob/three.js> |
| puppeteer-core (screenshots only, not shipped) | 22 | Google | Apache-2.0 | <https://github.com/puppeteer/puppeteer> |

## Textures (`assets/tex/`)

Downscaled to 512×512 colour maps; the field itself is painted in code on top of them.

| File | Asset | Author | Licence | Source |
|---|---|---|---|---|
| `grass.jpg` | Grass004 | ambientCG (Lennart Demes) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | <https://ambientcg.com/view?id=Grass004> |
| `dirt.jpg` | Ground054 | ambientCG (Lennart Demes) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | <https://ambientcg.com/view?id=Ground054> |

## Sounds (`assets/sfx/`)

All from Freesound, all **CC0 1.0** (licence shown on each page). Cut, faded and loudness-normalised to mono 64 kbps MP3.
CC0 needs no attribution; they are credited anyway.

| File | Title | Author | Source |
|---|---|---|---|
| `bat1.mp3` | Bat_hit2 | hashtagsmcgee | <https://freesound.org/s/851452/> |
| `bat2.mp3` | Softball/Baseball Hit | bowlingballout | <https://freesound.org/s/860786/> |
| `tap.mp3` | Hit a ball | Breviceps | <https://freesound.org/s/457039/> |
| `glove1.mp3`, `glove2.mp3` | Baseball Into Glove.aif | keus92 | <https://freesound.org/s/432502/> |
| `glove3.mp3` | Glove Catch 12 FF003.aif | martinimeniscus | <https://freesound.org/s/164536/> |
| `crowd.mp3` | BaseballGame.wav | eeease | <https://freesound.org/s/354052/> |
| `cheer1.mp3` | Crowd Cheer | FoolBoyMedia | <https://freesound.org/s/397434/> |
| `cheer2.mp3` | Cheer 1 short.wav | jayfrosting | <https://freesound.org/s/333405/> |
| `groan.mp3` | Group Groan 1 | CHallSmith | <https://freesound.org/s/870630/> |
| `sigh.mp3` | CRWDReac_Crowd Sigh In Disappointment | ShangusBurger | <https://freesound.org/s/763880/> |
| `ooh.mp3` | Crowd Ooohs and Ahhhs in Excitement | noah0189 | <https://freesound.org/s/264499/> |

The umpire's calls use the browser's built-in speech synthesis (no voice recordings ship with the game); the organ stings
are synthesised in `js/audio.js` from original motifs.

## Fonts

Noto Sans TC and Oswald, loaded from Google Fonts — SIL Open Font License 1.1.

## References

The flight model follows Alan M. Nathan's published baseball aerodynamics: the drag fit
`Cd = 0.3008 + 0.0292 × (spin / 1000 rpm)` and lift fit `CL = 1.12 S / (0.583 + 2.333 S)` from his trajectory calculator,
spin decay with a 25 s time constant, and the bat-ball collision relation `BBS = q·v_pitch + (1+q)·v_bat`.
(<https://baseball.physics.illinois.edu/>)
