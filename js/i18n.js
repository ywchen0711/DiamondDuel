// Traditional Chinese and English. The lobby passes ?lang=zh|en; otherwise the last choice, otherwise the browser.
let lang = null;
try { lang = new URLSearchParams(location.search).get('lang'); } catch (e) { /* not in a browser */ }
if (lang !== 'en' && lang !== 'zh') { try { lang = localStorage.getItem('dd.lang'); } catch (e) { /* storage blocked */ } }
if (lang !== 'en' && lang !== 'zh') lang = typeof navigator !== 'undefined' && !/^zh/i.test(navigator.language || 'zh') ? 'en' : 'zh';
try { localStorage.setItem('dd.lang', lang); } catch (e) { /* storage blocked */ }
export let EN = lang === 'en';
if (typeof document !== 'undefined') document.documentElement.lang = EN ? 'en' : 'zh-Hant';

const S = {
  title: ['鑽石對決', 'Diamond Duel'],
  subtitle: ['3D 擬真棒球．即時打擊對決', 'Real-time 3D baseball'],
  quick: ['快速比賽', 'Quick Game'], derby: ['全壘打大賽', 'Home Run Derby'], duel: ['投手對決挑戰', 'Pitching Duel'], watch: ['觀戰模式', 'Watch CPU vs CPU'],
  quickD: ['選隊伍與局數，和電腦一決勝負', 'Pick teams and innings, play the CPU'],
  derbyD: ['十個出局數內打出最多全壘打', 'Most home runs before ten outs'],
  duelD: ['你來投三局，失分越少分數越高', 'Pitch three innings, allow as few runs as you can'],
  watchD: ['兩隊電腦對戰，可看轉播鏡頭', 'Two CPU clubs, broadcast cameras'],
  away: ['客隊', 'Away'], home: ['主隊', 'Home'], you: ['你', 'You'], cpu: ['電腦', 'CPU'], p2: ['玩家2', 'Player 2'],
  innings: ['局數', 'Innings'], difficulty: ['難度', 'Difficulty'], easy: ['簡單', 'Easy'], normal: ['普通', 'Normal'], hard: ['困難', 'Hard'],
  quality: ['畫質', 'Quality'], low: ['低', 'Low'], med: ['中', 'Medium'], high: ['高', 'High'],
  play: ['開始比賽', 'Play Ball!'], back: ['返回', 'Back'], resume: ['繼續', 'Resume'], quit: ['離開比賽', 'Quit Game'], controls: ['操作說明', 'Controls'], credits: ['素材來源', 'Credits'],
  yourTeam: ['你的球隊', 'Your team'], opponent: ['對手', 'Opponent'], control: ['操控', 'Control'], twoP: ['雙人同機', '2 players, 1 device'],
  sound: ['音效', 'Sound'], on: ['開', 'On'], off: ['關', 'Off'], lang: ['English', '中文'],
  // calls
  strike: ['好球', 'STRIKE'], ball: ['壞球', 'BALL'], foul: ['界外球', 'FOUL BALL'], strikeout: ['三振出局！', 'STRIKEOUT!'], walk: ['四壞球保送', 'WALK'], hbp: ['觸身球', 'HIT BY PITCH'],
  homer: ['全壘打！', 'HOME RUN!'], grandslam: ['滿貫全壘打！', 'GRAND SLAM!'], flyout: ['接殺出局', 'FLY OUT'], divingcatch: ['飛撲接殺！', 'DIVING CATCH!'], robbed: ['沒收全壘打！', 'HOME RUN ROBBED!'],
  forceout: ['封殺出局', 'FORCE OUT'], tagout: ['觸殺出局', 'TAGGED OUT'], doubledoff: ['來不及回壘，出局', 'DOUBLED OFF'], doubleplay: ['雙殺！', 'DOUBLE PLAY!'], safe: ['安全上壘', 'SAFE!'],
  single: ['一壘安打', 'SINGLE'], double: ['二壘安打', 'DOUBLE'], triple: ['三壘安打', 'TRIPLE'], inside: ['場內全壘打！', 'INSIDE-THE-PARK HR!'], roe: ['失誤上壘', 'ON BY ERROR'], fc: ['野手選擇', "FIELDER'S CHOICE"],
  out: ['出局', 'OUT'], run: ['得分！', 'RUN SCORES!'], grd: ['場地規則二壘安打', 'GROUND-RULE DOUBLE'], newpitcher: ['更換投手', 'PITCHING CHANGE'], derby_out: ['出局', 'OUT'], take: ['不出棒', 'TAKE'],
  steal_on: ['跑者準備盜壘', 'Runner will steal'], steal_off: ['取消盜壘', 'Steal called off'], tagup: ['跑者回壘觸壘起跑！', 'Tagging up!'], error: ['失誤！', 'ERROR!'],
  sideRetired: ['三出局，攻守交換', 'Three outs — switch sides'], top: ['上', 'Top'], bot: ['下', 'Bot'],
  final: ['比賽結束', 'FINAL'], boxscore: ['比賽紀錄', 'Box Score'], again: ['再來一場', 'Play Again'], menu: ['主選單', 'Main Menu'],
  batting: ['打擊', 'Batting'], pitching: ['投球', 'Pitching'], fielding: ['守備', 'Fielding'],
  choosePitch: ['選球種、瞄準位置，按下開始投球計量', 'Pick a pitch, aim, then press to start the meter'],
  meterPower: ['再按一次：決定力道', 'Press again: set power'], meterAcc: ['再按一次：對準白線決定精準度', 'Press again on the white line: accuracy'],
  stamina: ['體力', 'Stamina'], pitches: ['用球數', 'Pitches'],
  hr: ['全壘打', 'Home runs'], outsLeft: ['剩餘出局數', 'Outs left'], longest: ['最遠', 'Longest'], total: ['總距離', 'Total'],
  derbyEnd: ['大賽結束', 'Derby over'], duelEnd: ['挑戰結束', 'Challenge over'], runsAllowed: ['失分', 'Runs allowed'], ks: ['三振', 'Strikeouts'], rating: ['評價', 'Rating'],
  replay: ['重播', 'REPLAY'], exitVelo: ['擊球初速', 'Exit velo'], launch: ['仰角', 'Launch'], dist: ['飛行距離', 'Distance'],
  winner: ['勝', 'wins'], tie: ['和局', 'Tie game'],
  pause: ['暫停', 'Paused'], tapStart: ['點一下開始', 'Tap to start'],
  swing: ['揮棒', 'SWING'], bunt: ['短打', 'BUNT'], steal: ['盜壘', 'STEAL'], advance: ['推進', 'GO'], retreat: ['回壘', 'BACK'], dive: ['飛撲', 'DIVE'], jump: ['跳接', 'JUMP'], throwT: ['傳球', 'THROW'], pitchBtn: ['投球', 'PITCH'], sw: ['換人', 'SWITCH'],
  helpBat: ['滑鼠/方向鍵瞄準．空白鍵或左鍵揮棒（快速放開＝收棒）．B 短打．R 盜壘', 'Mouse/arrows aim · Space or click to swing (quick release = check) · B bunt · R steal'],
  helpPitch: ['1-6 選球種．滑鼠/方向鍵瞄準．空白鍵或左鍵：開始→力道→精準', '1-6 pitch type · mouse/arrows aim · Space/click: start → power → accuracy'],
  helpField: ['WASD/方向鍵移動．空白鍵飛撲．Shift 跳接．傳球：L 一壘、I 二壘、J 三壘、K 本壘（或 1-4）．Tab 換人', 'WASD/arrows move · Space dive · Shift jump · Throw: L 1B, I 2B, J 3B, K home (or 1-4) · Tab switch'],
  helpRun: ['E 全員推進．Q 全員回壘', 'E advance runners · Q send them back'],
  helpWatch: ['C 切換鏡頭．空白鍵加速', 'C camera · Space fast-forward'],
};
export function T(k) { const v = S[k]; return v ? v[EN ? 1 : 0] : k; }
export function setLang(l) {
  try { localStorage.setItem('dd.lang', l); } catch (e) { /* storage blocked */ }
  const u = new URL(location.href); u.searchParams.set('lang', l); location.href = u.toString();
}
export const nm = (o) => (o ? (EN ? o.en : o.zh) : '');
