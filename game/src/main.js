// GANG SEMPIT: 22.47
// Jam 22.47. Bu Tini mengunci gerbang kos jam 23.00, kunci cadangan ketinggalan
// di pos ronda, dan hujan makin deras menggenangi gang. Ambil kunci, tembus
// gerbang, sampai warung Bu Lastri sebelum basah kuyup.
// A complete original maze game: 3 procedural kampung mazes (recursive
// backtracker, braided so dead ends become loops), a locked gate that splits
// every map in two, a key detour, slippery puddles that spread as the rain
// rises, a fog-of-war minimap that fills as you explore, wet footprints,
// bakwan worth risking a detour for, a timed and counted run, star ratings.
// Static files, canvas 2D, no network, no build step. WASD / arrows / swipe.

const W = 1280, H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

// Palette (design-ultimate: one identity, spent in one place - the warm warung
// against a cold indigo night; the yellow raincoat is the only other accent).
const COL = {
  night: '#22345c', floor: '#4a5f8c', floorLine: '#35496e',
  brick: '#b06044', brickHi: '#d98a63', mortar: '#7a4436', outline: '#1b1220',
  lamp: '#ffc46b', coat: '#ffd23f', pack: '#e94f4f', boots: '#2ec4b6',
  warung: '#ffe29a', teal: '#2ec4b6', puddle: '#5ec8e6',
  ink: '#fff6e5', danger: '#ff5a5a', fog: '#0e1628', panel: '#101a30',
};

// Three levels, each with one new rule (brainstorm rule: a level is a twist,
// not just a bigger grid). rainRate = percent of downpour per second.
const LEVELS = [
  { name: 'Gang Melati RT 05', cols: 17, rows: 11, seconds: 55, rainRate: 1.15, bakwan: 3, lampsOut: 0, startPuddles: 0, dogs: 0, narrow: 0, seed: 1212 },
  { name: 'Gang Belakang Pasar', cols: 19, rows: 13, seconds: 65, rainRate: 1.45, bakwan: 5, lampsOut: 0.45, startPuddles: 14, dogs: 2, narrow: 3, seed: 2347 },
  { name: 'Gang Buntu 3', cols: 21, rows: 13, seconds: 75, rainRate: 1.9, bakwan: 5, lampsOut: 0.25, startPuddles: 22, dogs: 3, narrow: 4, seed: 3911 },
];
// Story beats (Gemini brainstorm, audited): a note at the pos ronda warns
// "jangan ikuti jejak basahmu sendiri", pale false footprints appear in
// level 3, and reaching home the clock reads 22.47 again - the gang was
// only ever turning you around. Light folklore, told in two lines a level.
const LEVEL_CHAT = [
  ['Bu Tini · kos', 'gerbang tak kunci jam 11 ya, jangan telat'],
  ['Kertas di pos ronda', 'lewat 22.45 jangan ikuti jejak basahmu sendiri'],
  ['Gang Buntu 3', 'ada jejak kaki basah lain... bukan punyaku'],
];

// Deterministic RNG so a seed always builds the same gang ("gang malam ini").
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Maze generation -------------------------------------------------------
// Tile grid is (2*cols+1) x (2*rows+1); odd tiles are cells, even tiles walls.
// generateMazeRecursiveBacktracker carves a perfect maze, braidMaze opens
// 15% of dead ends into loops (backtracking a perfect maze is frustration;
// loops make a clever route home feel earned), then placeKeyAndLockedGate
// seals every crossing of the middle boundary except one gated passage, so
// the key detour is real. verifySolvableFloodFill proves the run can finish.
function generateMazeRecursiveBacktracker(cols, rows, rng) {
  const tw = cols * 2 + 1, th = rows * 2 + 1;
  const tiles = new Uint8Array(tw * th).fill(1); // 1 wall, 0 floor
  const seen = new Uint8Array(cols * rows);
  const stack = [[0, rows - 1]];
  seen[(rows - 1) * cols] = 1;
  tiles[(rows * 2 - 1) * tw + 1] = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = dirs.filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !seen[ny * cols + nx];
    });
    if (!options.length) { stack.pop(); continue; }
    const [dx, dy] = options[(rng() * options.length) | 0];
    const nx = cx + dx, ny = cy + dy;
    tiles[(cy * 2 + 1 + dy) * tw + (cx * 2 + 1 + dx)] = 0; // knock the wall between
    tiles[(ny * 2 + 1) * tw + (nx * 2 + 1)] = 0;
    seen[ny * cols + nx] = 1;
    stack.push([nx, ny]);
  }
  return { tiles, tw, th };
}

function braidMaze(maze, cols, rows, rng, amount = 0.15) {
  const { tiles, tw } = maze;
  const shortcuts = [];
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const tx = cx * 2 + 1, ty = cy * 2 + 1;
    const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => tiles[(ty + dy) * tw + tx + dx]);
    if (walls.length === 3 && rng() < amount) {
      const [dx, dy] = walls[(rng() * walls.length) | 0];
      const nx = tx + dx * 2, ny = ty + dy * 2;
      if (nx > 0 && ny > 0 && nx < maze.tw - 1 && ny < maze.th - 1) { tiles[(ty + dy) * tw + tx + dx] = 0; shortcuts.push({ x: tx + dx, y: ty + dy }); }
    }
  }
  return shortcuts;
}

// Flood fill over floor tiles; gateTile counts as floor only when gateOpen.
function floodFill(maze, sx, sy, gateTile, gateOpen) {
  const { tiles, tw, th } = maze;
  const dist = new Int32Array(tw * th).fill(-1);
  const queue = [sy * tw + sx];
  dist[sy * tw + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], x = cur % tw, y = (cur / tw) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
      const n = ny * tw + nx;
      if (dist[n] >= 0) continue;
      if (tiles[n] === 1 && !(gateOpen && n === gateTile)) continue;
      dist[n] = dist[cur] + 1;
      queue.push(n);
    }
  }
  return dist;
}

function verifySolvableFloodFill(maze, spawn, key, gate, exit) {
  const shut = floodFill(maze, spawn.x, spawn.y, gate.y * maze.tw + gate.x, false);
  if (shut[key.y * maze.tw + key.x] < 0) return false;      // key reachable without gate
  if (shut[exit.y * maze.tw + exit.x] >= 0) return false;   // gate really splits the map
  const open = floodFill(maze, spawn.x, spawn.y, gate.y * maze.tw + gate.x, true);
  return open[exit.y * maze.tw + exit.x] >= 0;              // and home is reachable with it
}

// Seal the middle boundary, leave exactly one gated crossing.
function placeKeyAndLockedGate(maze, cols, rows, rng) {
  const { tiles, tw } = maze;
  const midCell = (cols / 2) | 0;                 // boundary between midCell-1 and midCell
  const bx = midCell * 2;                          // tile column of that boundary
  const gateRow = 1 + ((rng() * (rows - 2)) | 0);
  const gate = { x: bx, y: gateRow * 2 + 1 };
  for (let cy = 0; cy < rows; cy++) tiles[(cy * 2 + 1) * tw + bx] = 1;
  tiles[gate.y * tw + gate.x] = 1;                 // gate tile stays solid until unlocked
  const spawn = { x: 1, y: rows * 2 - 1 };
  const exit = { x: cols * 2 - 1, y: 1 };
  // Key: farthest reachable left-zone cell from spawn (the pos ronda detour).
  const dist = floodFill(maze, spawn.x, spawn.y, gate.y * tw + gate.x, false);
  let key = { x: 1, y: 1 }, best = -1;
  for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < midCell; cx++) {
    const tx = cx * 2 + 1, ty = cy * 2 + 1, d = dist[ty * tw + tx];
    if (d > best && !(tx === spawn.x && ty === spawn.y)) { best = d; key = { x: tx, y: ty }; }
  }
  return { spawn, key, gate, exit };
}

function buildLevel(index, seedOverride) {
  const cfg = LEVELS[index];
  for (let attempt = 0; attempt < 60; attempt++) {
    const rng = mulberry32((seedOverride ?? cfg.seed) + attempt * 7919);
    const maze = generateMazeRecursiveBacktracker(cfg.cols, cfg.rows, rng);
    const shortcuts = braidMaze(maze, cfg.cols, cfg.rows, rng);
    const placed = placeKeyAndLockedGate(maze, cfg.cols, cfg.rows, rng);
    if (!verifySolvableFloodFill(maze, placed.spawn, placed.key, placed.gate, placed.exit)) continue;
    // Bakwan in dead ends: a risk decision, never a chore. Farthest first.
    const dist = floodFill(maze, placed.spawn.x, placed.spawn.y, placed.gate.y * maze.tw + placed.gate.x, true);
    const deadEnds = [];
    for (let y = 1; y < maze.th - 1; y++) for (let x = 1; x < maze.tw - 1; x++) {
      if (maze.tiles[y * maze.tw + x]) continue;
      const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => maze.tiles[(y + dy) * maze.tw + x + dx]).length;
      if (walls === 3 && dist[y * maze.tw + x] > 6) deadEnds.push({ x, y, d: dist[y * maze.tw + x] });
    }
    deadEnds.sort((a, b) => b.d - a.d);
    const bakwan = deadEnds.filter((_, i) => i % 2 === 0).slice(0, cfg.bakwan)
      .map(({ x, y }) => ({ x, y, taken: false }));
    // Gang lamps at some junctions; level 2 has half of them dead.
    const lamps = [];
    for (let y = 1; y < maze.th - 1; y += 2) for (let x = 1; x < maze.tw - 1; x += 2) {
      if (maze.tiles[y * maze.tw + x]) continue;
      const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !maze.tiles[(y + dy) * maze.tw + x + dx]).length;
      if (open >= 3 && rng() < 0.4) lamps.push({ x, y, lit: rng() >= cfg.lampsOut });
    }
    // Narrow gaps (tile 2): braided shortcuts squeezed past a parked motor
    // or bakso cart. Open umbrella cannot pass; fold it and get wet, or
    // take the long way round. Shortcuts are loops, never the only route.
    const narrow = shortcuts.filter((c) => Math.abs(c.x - placed.gate.x) > 2)
      .sort(() => rng() - 0.5).slice(0, cfg.narrow);
    for (const c of narrow) maze.tiles[c.y * maze.tw + c.x] = 2;
    // Umbrella left on a teras near spawn: grab it, Space opens/folds it.
    let umbrella = null;
    for (let y = 1; y < maze.th - 1 && !umbrella; y++) for (let x = 1; x < maze.tw - 1; x++) {
      const d = dist[y * maze.tw + x];
      if (!maze.tiles[y * maze.tw + x] && d >= 5 && d <= 9 && x < placed.gate.x) { umbrella = { x, y }; break; }
    }
    // Sleeping kampung dogs at junctions, away from spawn/key/gate/exit.
    const dogs = [];
    for (let y = 3; y < maze.th - 3 && dogs.length < cfg.dogs; y += 2) for (let x = 3; x < maze.tw - 3 && dogs.length < cfg.dogs; x += 2) {
      if (maze.tiles[y * maze.tw + x]) continue;
      const far = [placed.spawn, placed.key, placed.gate, placed.exit, ...dogs].every((q) => Math.abs(q.x - x) + Math.abs(q.y - y) > 6);
      if (far && rng() < 0.3) dogs.push({ x, y, awakeUntil: 0, cooldownUntil: 0 });
    }
    // False wet footprints (level 3): a pale trail into a dead end that is
    // not yours. Pure story; following it costs only your own time.
    const falsePrints = [];
    if (index === 2) {
      for (const de of deadEnds.slice(0, 2)) {
        let cx = de.x, cy = de.y;
        for (let i = 0; i < 7; i++) {
          falsePrints.push({ x: cx + 0.5, y: cy + 0.5 });
          const opts = [[1,0],[-1,0],[0,1],[0,-1]].filter(([dx,dy]) => !maze.tiles[(cy+dy)*maze.tw+cx+dx] && dist[(cy+dy)*maze.tw+cx+dx] < dist[cy*maze.tw+cx]);
          if (!opts.length) break;
          cx += opts[0][0]; cy += opts[0][1];
        }
      }
    }
    // Props live on wall tops only, never in the lane (visual rule).
    const props = [];
    const kinds = ['jemuran', 'pot', 'motor', 'gerobak', 'kucing', 'tong', 'spanduk', 'kabel', 'papan', 'kentongan'];
    for (let y = 1; y < maze.th - 1; y++) for (let x = 1; x < maze.tw - 1; x++) {
      if (!maze.tiles[y * maze.tw + x]) continue;
      if (rng() < 0.028) props.push({ x, y, kind: kinds[(rng() * kinds.length) | 0], hue: rng() });
    }
    return { cfg, maze, ...placed, bakwan, lamps, props, narrow, umbrella, dogs, falsePrints, rng };
  }
  throw new Error('no solvable maze');
}

// ---- Game state ------------------------------------------------------------
const game = {
  screen: 'title', // title | play | levelclear | win
  level: 0, totalScore: 0, totalBakwan: 0, best: Number(localStorage.getItem('gang-sempit-best') || 0),
  toast: '', toastUntil: 0, chatUntil: 0, lightningAt: 0, startedAt: 0,
};
let L = null; // current level runtime

function startLevel(index, seedOverride) {
  const built = buildLevel(index, seedOverride);
  const { maze } = built;
  const geo = buildGeometry(maze);
  // Par: shortest honest route spawn -> key -> gate -> warung (BFS tiles).
  const dSpawn = floodFill(maze, built.spawn.x, built.spawn.y, built.gate.y * maze.tw + built.gate.x, false);
  const dKey = floodFill(maze, built.key.x, built.key.y, built.gate.y * maze.tw + built.gate.x, true);
  const dGate = floodFill(maze, built.gate.x, built.gate.y, built.gate.y * maze.tw + built.gate.x, true);
  const par = dSpawn[built.key.y * maze.tw + built.key.x]
    + dKey[built.gate.y * maze.tw + built.gate.x]
    + dGate[built.exit.y * maze.tw + built.exit.x];
  L = {
    ...built, index, geo, tile: geo.tile, par,
    px: built.spawn.x + 0.5, py: built.spawn.y + 0.5, face: 1, moving: false,
    hasKey: false, gateOpen: false, steps: 0, lastTile: '',
    timeLeft: built.cfg.seconds, elapsed: 0, rain: 8, stamina: 1,
    explored: new Uint8Array(maze.tw * maze.th),
    puddles: new Set(), footprints: [], splashes: [], drops: [],
    bakwanGot: 0, score: 0, finished: false, overtime: false,
    hasUmbrella: false, umbrellaOpen: false, dogsWoken: 0, shakeUntil: 0,
    nextLightning: 9 + Math.random() * 4,
  };
  // Puddles that are already there when the level starts (level 2 and 3 twist).
  let guard = 0;
  while (L.puddles.size < built.cfg.startPuddles && guard++ < 400) {
    const x = 1 + ((built.rng() * (maze.tw - 2)) | 0), y = 1 + ((built.rng() * (maze.th - 2)) | 0);
    if (!maze.tiles[y * maze.tw + x]) L.puddles.add(y * maze.tw + x);
  }
  revealAroundPlayer();
  game.screen = 'play';
  game.chatUntil = performance.now() + 5200;
  say(`Level ${index + 1}: ${built.cfg.name}. Ambil kunci di pos ronda, tembus gerbang, sampai warung Bu Lastri.`);
}

function say(text) { statusEl.textContent = text; }
function toast(text, ms = 2600) { game.toast = text; game.toastUntil = performance.now() + ms; }

// Fog of war: the minimap (and the dimming on the main view) fills as you go.
function revealAroundPlayer() {
  const { maze } = L;
  const cx = Math.floor(L.px), cy = Math.floor(L.py), r = 4;
  for (let y = Math.max(0, cy - r); y <= Math.min(maze.th - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(maze.tw - 1, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + 2) L.explored[y * maze.tw + x] = 1;
}

function solidAt(tx, ty) {
  const { maze, gate } = L;
  if (tx < 0 || ty < 0 || tx >= maze.tw || ty >= maze.th) return true;
  if (tx === gate.x && ty === gate.y) return !L.gateOpen;
  const t = maze.tiles[ty * maze.tw + tx];
  if (t === 2) return L.umbrellaOpen; // narrow gap: fold the umbrella first
  return t === 1;
}

// Smooth pixel movement, axis separated, forgiving corners (never snag).
function movePlayer(dx, dy, dt) {
  const inPuddle = L.puddles.has(Math.floor(L.py) * L.maze.tw + Math.floor(L.px));
  const wetnessSlowdown = inPuddle && !L.umbrellaOpen ? 0.55 : 1; // umbrella keeps your pace in puddles // puddles slow you, never block: no softlock
  const running = keys.has('shift') && L.stamina > 0.02 && (dx || dy);
  if (running) L.stamina = Math.max(0, L.stamina - dt * 0.45);
  else L.stamina = Math.min(1, L.stamina + dt * 0.3);
  const speed = 5.4 * wetnessSlowdown * (running ? 1.55 : 1); // tiles per second
  const len = Math.hypot(dx, dy) || 1;
  const vx = (dx / len) * speed * dt, vy = (dy / len) * speed * dt;
  const r = 0.3;
  const blocked = (x, y) => solidAt(Math.floor(x - r), Math.floor(y - r)) || solidAt(Math.floor(x + r), Math.floor(y - r))
    || solidAt(Math.floor(x - r), Math.floor(y + r)) || solidAt(Math.floor(x + r), Math.floor(y + r));
  if (!blocked(L.px + vx, L.py)) L.px += vx;
  else if (vx) L.py += Math.sign(Math.floor(L.py) + 0.5 - L.py) * Math.min(Math.abs(Math.floor(L.py) + 0.5 - L.py), speed * dt * 0.8); // corner slide, never snag
  if (!blocked(L.px, L.py + vy)) L.py += vy;
  else if (vy) L.px += Math.sign(Math.floor(L.px) + 0.5 - L.px) * Math.min(Math.abs(Math.floor(L.px) + 0.5 - L.px), speed * dt * 0.8);
  L.moving = Boolean(dx || dy);
  if (dx) L.face = dx > 0 ? 1 : -1;
  const tileKey = `${Math.floor(L.px)},${Math.floor(L.py)}`;
  if (tileKey !== L.lastTile) {
    L.lastTile = tileKey;
    if (L.moving) {
      L.steps++;
      L.footprints.push({ x: L.px, y: L.py, at: performance.now() });
      if (inPuddle && running) wakeDogsNearSplash();
      if (inPuddle) for (let i = 0; i < 5; i++) L.splashes.push({ x: L.px, y: L.py, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 2, at: performance.now() });
      stepSound(inPuddle);
    }
    revealAroundPlayer();
  }
}

// Splashing through a puddle at a run wakes the kampung dog: bark, shake,
// Bu Tini hears the fuss and the clock loses 3 seconds. Walk, or detour.
function wakeDogsNearSplash() {
  const now = performance.now();
  for (const dog of L.dogs) {
    if (now < dog.cooldownUntil) continue;
    if (Math.hypot(dog.x + 0.5 - L.px, dog.y + 0.5 - L.py) < 2.4) {
      dog.awakeUntil = now + 2200; dog.cooldownUntil = now + 6000;
      L.dogsWoken++; L.timeLeft -= 3; L.shakeUntil = now + 350;
      barkSound(); toast('Anjing kampung bangun! Bu Tini dengar, waktu -3 dtk.');
    }
  }
}
function toggleUmbrella() {
  if (!L.hasUmbrella || game.screen !== 'play') return;
  if (!L.umbrellaOpen && solidAt(Math.floor(L.px), Math.floor(L.py))) return;
  L.umbrellaOpen = !L.umbrellaOpen;
  toast(L.umbrellaOpen ? 'Payung dibuka. Genangan ga ngelambatin, tp celah sempit ga muat.' : 'Payung dilipat. Bisa nyelip, siap basah.');
}

// Rain is physical, not a number: it spreads puddles, shrinks your view,
// and at 50% lightning flashes the whole gang for a heartbeat.
function rainFrontAdvance(dt) {
  const before = L.rain;
  L.rain = Math.min(100, L.rain + L.cfg.rainRate * dt);
  L.nextLightning -= dt;
  if (L.nextLightning <= 0) { // flash memory: whole gang lit ~0.7s, minimap stays dark
    L.nextLightning = 8 + Math.random() * 5;
    game.lightningAt = performance.now();
    setTimeout(thunderSound, 180);
    if (before < 50) toast('Petir! Ingat-ingat belokannya, sebentar aja kelihatan.');
  }
  if (before < 80 && L.rain >= 80) toast('Warung Bu Lastri mau tutup! Cepat!');
  const target = Math.floor(L.rain * 0.9);
  let guard = 0;
  while (L.puddles.size < target && guard++ < 30) {
    const x = 1 + ((Math.random() * (L.maze.tw - 2)) | 0), y = 1 + ((Math.random() * (L.maze.th - 2)) | 0);
    if (!L.maze.tiles[y * L.maze.tw + x]) L.puddles.add(y * L.maze.tw + x);
  }
  for (let i = 0; i < L.rain / 7; i++) L.drops.push({ x: 16 + Math.random() * 960, y: 96, v: 520 + Math.random() * 300, front: Math.random() < 0.3 });
}

function checkPickups() {
  const tx = Math.floor(L.px), ty = Math.floor(L.py);
  if (!L.hasUmbrella && L.umbrella && tx === L.umbrella.x && ty === L.umbrella.y) {
    L.hasUmbrella = true; L.umbrellaOpen = true; keySound();
    toast('Payung teras warga! Space buka/lipat. Celah sempit ga muat payung.');
  }
  if (!L.hasKey && tx === L.key.x && ty === L.key.y) {
    L.hasKey = true; keySound();
    toast('Kunci gerbang ketemu di pos ronda!'); say('Kunci didapat. Sekarang tembus gerbangnya.');
  }
  if (L.hasKey && !L.gateOpen && Math.abs(tx - L.gate.x) + Math.abs(ty - L.gate.y) <= 1) {
    L.gateOpen = true; gateSound();
    toast('Gerbang kebuka. Warung Bu Lastri di ujung gang!'); say('Gerbang terbuka. Lari ke warung.');
  }
  for (const b of L.bakwan) {
    if (!b.taken && tx === b.x && ty === b.y) {
      b.taken = true; L.bakwanGot++; L.score += 100; bakwanSound();
      toast(`Bakwan ${L.bakwanGot}/${L.cfg.bakwan} (+100)`);
    }
  }
  if (tx === L.exit.x && ty === L.exit.y && !L.finished) finishLevel();
}

function starRating() {
  const timeBonus = Math.max(0, Math.round(L.timeLeft)) * 10;
  const total = L.score + timeBonus - Math.floor(L.steps / 4) - L.dogsWoken * 60;
  if (total >= 700) return { stars: 3, total, cap: 'Pulang Kering' };
  if (total >= 420) return { stars: 2, total, cap: 'Agak Basah' };
  return { stars: 1, total: Math.max(50, total), cap: L.overtime ? 'Tidur di Warung' : 'Basah Kuyup' };
}

function finishLevel() {
  L.finished = true;
  const result = starRating();
  L.result = result;
  game.totalScore += result.total;
  game.totalBakwan += L.bakwanGot;
  winSound();
  if (L.index >= LEVELS.length - 1) {
    game.screen = 'win';
    if (game.totalScore > game.best) { game.best = game.totalScore; localStorage.setItem('gang-sempit-best', String(game.best)); }
    say(`Sampai rumah. Skor akhir ${game.totalScore}.`);
  } else {
    game.screen = 'levelclear';
    say(`Level selesai, ${result.stars} bintang. Tekan Enter buat lanjut.`);
  }
}

function update(dt) {
  if (game.screen !== 'play' || !L) return;
  L.elapsed += dt;
  L.timeLeft -= dt;
  if (L.timeLeft < 0 && !L.overtime) { L.overtime = true; toast('Jam 23.00 lewat. Ketok pintu Bu Tini, skor kena potong.'); }
  rainFrontAdvance(dt);
  let dx = 0, dy = 0;
  if (keys.has('left')) dx -= 1;
  if (keys.has('right')) dx += 1;
  if (keys.has('up')) dy -= 1;
  if (keys.has('down')) dy += 1;
  if (swipeDir) { dx = swipeDir.x; dy = swipeDir.y; }
  movePlayer(dx, dy, dt);
  checkPickups();
  const now = performance.now();
  L.footprints = L.footprints.filter((f) => now - f.at < 8000);
  L.splashes = L.splashes.filter((s) => now - s.at < 420);
  L.drops = L.drops.filter((d) => (d.y += d.v * dt) < 772);
}

// ---- Drawing (rombak UI total, spec Gemini 13 Des) ------------------------
// Prinsip: dinding gelap tenang, lorong aspal basah terang bersih, lorong
// render >=3x tebal dinding (asimetris, logika grid tidak berubah), nol pola
// bata, nol balon menutupi maze, HUD panel angka satu sumber skor.
const UI = {
  bg: '#090E1A', panel: '#101829', kpi: '#162136', border: '#24344F',
  wall: '#141D2F', bevel: '#243450', wallSide: '#0D1422', floor: '#2C4359',
  got: '#1D2E40', gold: '#F6C453', umbrella: '#FACC15', warm: '#F59E0B',
  key: '#FBBF24', dog: '#FB923C', text: '#F1F5F9', sub: '#94A3B8',
  green: '#22C55E', red: '#F43F5E', sky: '#38BDF8',
};
const MAZE_RECT = { x: 16, y: 96, w: 960, h: 656 };
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function text(str, x, y, size, color = UI.text, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function serif(str, x, y, size, color = UI.gold, align = 'left') {
  ctx.font = `700 ${size}px Fraunces, Georgia, serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function mono(str, x, y, size, color = UI.text, align = 'left') {
  ctx.font = `700 ${size}px "JetBrains Mono", ui-monospace, monospace`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
function label(str, x, y, color = UI.sub, align = 'left') {
  ctx.font = '700 11px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str.split('').join(' '), x, y);
}
// Asymmetric geometry: odd index = lane (wide), even = wall (thin).
function buildGeometry(maze) {
  const pad = 10, availW = MAZE_RECT.w - pad * 2, availH = MAZE_RECT.h - pad * 2;
  const cols = (maze.tw - 1) / 2, rows = (maze.th - 1) / 2;
  const laneW = availW / (cols + (cols + 1) / 3.2), wallW = laneW / 3.2;
  const laneH = availH / (rows + (rows + 1) / 3.2), wallH = laneH / 3.2;
  const colX = [], colW = [], rowY = [], rowH = [];
  let x = MAZE_RECT.x + pad;
  for (let i = 0; i < maze.tw; i++) { const w = i % 2 ? laneW : wallW; colX.push(x); colW.push(w); x += w; }
  let y = MAZE_RECT.y + pad;
  for (let i = 0; i < maze.th; i++) { const h = i % 2 ? laneH : wallH; rowY.push(y); rowH.push(h); y += h; }
  return { colX, colW, rowY, rowH, laneW, laneH, wallW, wallH, tile: laneW };
}
const tileRect = (tx, ty) => [L.geo.colX[tx], L.geo.rowY[ty], L.geo.colW[tx], L.geo.rowH[ty]];
const tileCenter = (tx, ty) => { const [x, y, w, h] = tileRect(tx, ty); return [x + w / 2, y + h / 2]; };
function posPx(px, py) {
  const tx = Math.min(L.maze.tw - 1, Math.max(0, Math.floor(px)));
  const ty = Math.min(L.maze.th - 1, Math.max(0, Math.floor(py)));
  return [L.geo.colX[tx] + (px - tx) * L.geo.colW[tx], L.geo.rowY[ty] + (py - ty) * L.geo.rowH[ty]];
}
const displayScore = () => (game.screen === 'win' || game.screen === 'levelclear') ? game.totalScore : game.totalScore + L.score;
function clockStr() {
  const m = 22 * 60 + 47 + L.elapsed * (13 / L.cfg.seconds);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
}
function exploredPct() {
  let n = 0; for (const v of L.explored) n += v;
  return Math.round(100 * n / L.explored.length);
}
function badge(str, cx, cy, color) {
  ctx.font = '800 11px "Plus Jakarta Sans", system-ui, sans-serif';
  const w = ctx.measureText(str).width + 18;
  ctx.fillStyle = 'rgba(16,24,41,0.94)'; rr(cx - w / 2, cy - 11, w, 22, 11); ctx.fill();
  ctx.strokeStyle = color; ctx.lineWidth = 1.5; rr(cx - w / 2, cy - 11, w, 22, 11); ctx.stroke();
  text(str, cx, cy + 0.5, 11, color, 'center', 800);
}

// Tembok = atap rumah kampung, di-bake sekali per level ke offscreen canvas
// (lantai dan atap terpisah supaya jejak/genangan di antara keduanya).
const ROOFS = [['#A8472F', '#D9694A', '#7A3022'], ['#4F7C86', '#7FB2BB', '#35575F'], ['#8A6A45', '#BC9763', '#63492E']];
const hash2 = (x, y, k) => { let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1442695041); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
function bakeStatic() {
  const { maze } = L;
  const mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
  const [floorC, f] = mk(); const [roofC, g] = mk();
  f.fillStyle = '#27344D'; f.fillRect(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h);
  // Wet-asphalt sheen: sparse deterministic streaks, no tile grid.
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    if (maze.tiles[y * maze.tw + x]) continue;
    const [px, py, pw, ph] = tileRect(x, y);
    if (hash2(x, y, 3) < 0.4) { f.fillStyle = 'rgba(190,220,255,0.07)'; f.fillRect(px + pw * hash2(x, y, 4) * 0.7, py + ph * 0.3, pw * 0.3, 2); }
    if (hash2(x, y, 5) < 0.16) { f.fillStyle = 'rgba(10,16,30,0.35)'; f.beginPath(); f.ellipse(px + pw / 2, py + ph / 2, pw * 0.3, ph * 0.18, 0, 0, Math.PI * 2); f.fill(); }
  }
  // Roof shadows first, one pass.
  g.fillStyle = 'rgba(0,0,0,0.45)';
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    if (!maze.tiles[y * maze.tw + x]) continue;
    const [px, py, pw, ph] = tileRect(x, y);
    g.fillRect(px + 4, py + 6, pw + 1, ph + 1);
  }
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    if (!maze.tiles[y * maze.tw + x]) continue;
    const [px, py, pw, ph] = tileRect(x, y);
    const horiz = pw >= ph;
    const [base, hi, dark] = ROOFS[(hash2((x / 3) | 0, (y / 3) | 0, horiz ? 1 : 2) * 3) | 0];
    g.fillStyle = base; g.fillRect(px, py, pw + 1, ph + 1);
    g.fillStyle = dark; // far side of the ridge
    if (horiz) g.fillRect(px, py + ph / 2, pw + 1, ph / 2 + 1); else g.fillRect(px + pw / 2, py, pw / 2 + 1, ph + 1);
    g.fillStyle = 'rgba(0,0,0,0.12)'; // roof grooves, sparse
    const len = horiz ? pw : ph;
    for (let i = 4; i < len; i += 9) { if (horiz) g.fillRect(px + i, py, 1, ph); else g.fillRect(px, py + i, pw, 1); }
    g.fillStyle = hi; // ridge highlight
    if (horiz) g.fillRect(px, py, pw + 1, 2.5); else g.fillRect(px, py, 2.5, ph + 1);
    // Facade detail on house fronts facing a lane below: 15% only.
    if (horiz && x % 2 === 1 && y + 1 < maze.th && !maze.tiles[(y + 1) * maze.tw + x]) {
      const v = hash2(x, y, 9), cx = px + pw / 2;
      if (v < 0.07) { g.fillStyle = '#FFC766'; g.fillRect(cx - 6, py + ph - 3, 12, 5); }
      else if (v < 0.12) { g.fillStyle = '#5A3A22'; g.fillRect(cx - 5, py + ph - 6, 10, 8); }
      else if (v < 0.15) {
        g.fillStyle = '#DDE6F0'; g.fillRect(cx - 12, py + ph - 2, 24, 1.5);
        ['#E77F67', '#DDE6F0', '#7BC8A4'].forEach((c, i) => { g.fillStyle = c; g.fillRect(cx - 10 + i * 8, py + ph - 1, 6, 7); });
      }
    }
  }
  L.baked = { floorC, roofC };
}
function drawFloorAndWalls(now) {
  const { maze } = L;
  if (!L.baked) bakeStatic();
  ctx.fillStyle = UI.bg; ctx.fillRect(0, 0, W, H);
  ctx.save();
  rr(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h, 10); ctx.clip();
  ctx.drawImage(L.baked.floorC, 0, 0);
  for (const idx of L.puddles) {
    const x = idx % maze.tw, y = (idx / maze.tw) | 0;
    const [cx, cy] = tileCenter(x, y);
    const rx = L.geo.colW[x] * 0.48, ry = L.geo.rowH[y] * 0.36;
    ctx.fillStyle = 'rgba(62,127,184,0.55)';
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(168,216,255,0.85)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    const ripple = ((now / 700 + x * 0.37 + y * 0.61) % 1);
    ctx.strokeStyle = `rgba(186,230,253,${0.65 * (1 - ripple)})`;
    ctx.beginPath(); ctx.ellipse(cx, cy, rx * ripple, ry * ripple * 0.6, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.fillStyle = 'rgba(201,182,255,0.8)';
  for (const fp of L.falsePrints) {
    const [fx, fy] = posPx(fp.x, fp.y);
    ctx.beginPath(); ctx.ellipse(fx - 3, fy + 3, 3, 5, 0.3, 0, Math.PI * 2);
    ctx.ellipse(fx + 3, fy + 8, 3, 5, -0.3, 0, Math.PI * 2); ctx.fill();
  }
  for (const fp of L.footprints.slice(-70)) {
    const a = 0.38 * (1 - (now - fp.at) / 8000);
    const [fx, fy] = posPx(fp.x, fp.y);
    ctx.fillStyle = `rgba(191,227,255,${a})`;
    ctx.beginPath(); ctx.ellipse(fx - 2.5, fy + 4, 2.2, 4, 0.3, 0, Math.PI * 2);
    ctx.ellipse(fx + 2.5, fy + 8, 2.2, 4, -0.3, 0, Math.PI * 2); ctx.fill();
  }
  ctx.drawImage(L.baked.roofC, 0, 0);
  // Narrow gaps: striped posts + parked motor, unmistakable.
  for (const c of L.narrow) {
    let [px, py, pw, ph] = tileRect(c.x, c.y);
    if (pw < L.geo.laneW * 0.85) { px -= (L.geo.laneW * 0.85 - pw) / 2; pw = L.geo.laneW * 0.85; }
    if (ph < L.geo.laneH * 0.85) { py -= (L.geo.laneH * 0.85 - ph) / 2; ph = L.geo.laneH * 0.85; }
    ctx.fillStyle = '#1E293B'; ctx.fillRect(px, py, pw, ph);
    ctx.save(); ctx.beginPath(); ctx.rect(px, py, pw, ph); ctx.clip();
    ctx.strokeStyle = '#FFD23F'; ctx.lineWidth = 6;
    for (let i = -2; i < 7; i++) { ctx.beginPath(); ctx.moveTo(px + i * 15, py + ph + 4); ctx.lineTo(px + i * 15 + ph, py - 4); ctx.stroke(); }
    ctx.restore();
    const [cx, cy] = tileCenter(c.x, c.y);
    ctx.fillStyle = '#0B1020'; ctx.strokeStyle = '#0B1020';
    rr(cx - 17, cy - 6, 34, 11, 5); ctx.fill();
    ctx.beginPath(); ctx.arc(cx - 12, cy + 8, 5.5, 0, Math.PI * 2); ctx.arc(cx + 12, cy + 8, 5.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  ctx.strokeStyle = UI.border; ctx.lineWidth = 1;
  rr(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h, 10); ctx.stroke();
}

function drawProps(now) {
  // Gang lamps: warm pools at junctions (props on walls were clutter; gone).
  for (const lamp of L.lamps) {
    const [cx, cy] = tileCenter(lamp.x, lamp.y);
    if (lamp.lit) {
      const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, L.geo.laneW * 2.6);
      glow.addColorStop(0, 'rgba(253,230,138,0.34)');
      glow.addColorStop(1, 'rgba(253,230,138,0)');
      ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(cx, cy, L.geo.laneW * 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = lamp.lit ? '#FDE68A' : '#475569';
    ctx.beginPath(); ctx.arc(cx, cy - L.geo.laneH * 0.32, 4, 0, Math.PI * 2); ctx.fill();
  }
}

function drawGateKeyWarung(now) {
  const lane = L.geo.laneW;
  // Umbrella waiting on a teras.
  if (!L.hasUmbrella && L.umbrella) {
    const [cx, cy0] = tileCenter(L.umbrella.x, L.umbrella.y);
    const cy = cy0 + Math.sin(now / 300) * 2;
    ctx.fillStyle = UI.umbrella;
    ctx.beginPath(); ctx.arc(cx, cy, lane * 0.4, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = UI.text; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + lane * 0.38); ctx.stroke();
    badge('PAYUNG', cx, cy0 + lane * 0.62, UI.umbrella);
  }
  // Sleeping dogs with red dashed sound ring: readable in 1 second.
  for (const dog of L.dogs) {
    const [cx, cy] = tileCenter(dog.x, dog.y);
    const awake = now < dog.awakeUntil;
    ctx.strokeStyle = 'rgba(239,68,68,0.55)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.arc(cx, cy, lane * 1.05, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = UI.dog; ctx.strokeStyle = '#0B1020'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(cx, cy + 4, lane * 0.36, lane * 0.22, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(cx + lane * 0.32, cy - lane * (awake ? 0.22 : 0.06), lane * 0.19, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#B45F22';
    ctx.beginPath(); ctx.ellipse(cx + lane * 0.26, cy - lane * (awake ? 0.34 : 0.18), lane * 0.07, lane * 0.13, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = UI.dog; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(cx - lane * 0.38, cy + 2, lane * 0.13, Math.PI * 0.4, Math.PI * 1.5); ctx.stroke();
    if (awake) text('GUK!', cx + lane * 0.3, cy - lane * 0.55, 15, UI.red, 'center', 900);
    else text('z Z', cx + lane * 0.5, cy - lane * 0.45 + Math.sin(now / 600 + dog.x) * 2, 17, '#FFFFFF', 'center', 900);
  }
  // Locked gate across the thin wall column, green frame + gold padlock.
  const [gx, gy, gw, gh] = tileRect(L.gate.x, L.gate.y);
  const gcx = gx + gw / 2, gcy = gy + gh / 2;
  if (!L.gateOpen) {
    ctx.fillStyle = '#1E293B'; ctx.fillRect(gcx - lane * 0.42, gy - 4, lane * 0.84, gh + 8);
    ctx.strokeStyle = UI.green; ctx.lineWidth = 3;
    ctx.strokeRect(gcx - lane * 0.42, gy - 4, lane * 0.84, gh + 8);
    ctx.strokeStyle = '#9FB4D8'; ctx.lineWidth = 3;
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath(); ctx.moveTo(gcx + i * lane * 0.24, gy); ctx.lineTo(gcx + i * lane * 0.24, gy + gh); ctx.stroke();
    }
    ctx.fillStyle = UI.key; rr(gcx - 8, gcy - 4, 16, 14, 3); ctx.fill();
    ctx.strokeStyle = UI.key; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(gcx, gcy - 4, 6, Math.PI, 0); ctx.stroke();
  } else {
    ctx.strokeStyle = UI.green; ctx.lineWidth = 3;
    ctx.strokeRect(gcx - lane * 0.42, gy - 4, lane * 0.84, gh + 8);
  }
  badge('GERBANG', gcx, gy - 18, UI.green);
  // Pos ronda + spare key with pulse ring.
  const [kx, ky] = tileCenter(L.key.x, L.key.y);
  ctx.fillStyle = '#5A4632'; ctx.fillRect(kx - lane * 0.42, ky + lane * 0.08, lane * 0.84, lane * 0.34);
  ctx.fillStyle = '#8A4A3A';
  ctx.beginPath(); ctx.moveTo(kx - lane * 0.5, ky + lane * 0.1); ctx.lineTo(kx, ky - lane * 0.34); ctx.lineTo(kx + lane * 0.5, ky + lane * 0.1); ctx.fill();
  badge('POS RONDA', kx, ky + lane * 0.72, UI.key);
  if (!L.hasKey) {
    const bob = Math.sin(now / 280) * 3;
    const pulse = 14 + Math.sin(now / 300) * 4;
    ctx.strokeStyle = 'rgba(254,240,138,0.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(kx, ky - lane * 0.42 + bob, pulse, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = UI.key; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(kx - 6, ky - lane * 0.42 + bob, 6, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(kx, ky - lane * 0.42 + bob); ctx.lineTo(kx + 14, ky - lane * 0.42 + bob);
    ctx.moveTo(kx + 10, ky - lane * 0.42 + bob); ctx.lineTo(kx + 10, ky - lane * 0.42 + bob + 6);
    ctx.stroke();
  }
  // Bakwan in dead ends.
  for (const b of L.bakwan) {
    if (b.taken) continue;
    const [cx, cy0] = tileCenter(b.x, b.y);
    const cy = cy0 + Math.sin(now / 320 + b.x) * 2;
    ctx.fillStyle = '#E8A33D';
    ctx.beginPath(); ctx.ellipse(cx, cy, lane * 0.27, lane * 0.2, 0.4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3F9E5F'; ctx.fillRect(cx - 1.5, cy - lane * 0.28, 3, 6);
  }
  // Warung Bu Lastri: warmest light on screen, badge, never clipped.
  const [ecx, ecy] = tileCenter(L.exit.x, L.exit.y);
  const flicker = L.rain > 80 && Math.sin(now / 90) > 0.55 ? 0.55 : 1;
  const glow = ctx.createRadialGradient(ecx, ecy, 6, ecx, ecy, lane * 3.6);
  glow.addColorStop(0, `rgba(245,158,11,${0.42 * flicker})`);
  glow.addColorStop(1, 'rgba(245,158,11,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(ecx, ecy, lane * 3.6, 0, Math.PI * 2); ctx.fill();
  const sw = 168, sx = Math.min(Math.max(MAZE_RECT.x + 8, ecx - sw * 0.78), MAZE_RECT.x + MAZE_RECT.w - sw - 8);
  const sy = Math.max(MAZE_RECT.y + 34, ecy - 58);
  ctx.fillStyle = '#6B4630'; ctx.fillRect(sx, sy + 34, sw, 40);
  ctx.fillStyle = '#0F766E';
  ctx.beginPath(); ctx.moveTo(sx - 10, sy + 26); ctx.lineTo(sx + sw / 2, sy - 16); ctx.lineTo(sx + sw + 10, sy + 26); ctx.fill();
  ctx.fillStyle = '#FFF3D6'; rr(sx + 8, sy + 2, sw - 16, 30, 5); ctx.fill();
  text('WARUNG BU LASTRI', sx + sw / 2, sy + 17, 13.5, '#8A3B2E', 'center', 900);
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    rr(sx + 18 + i * 48, sy + 42, 34, 26, 4); ctx.fill();
    ctx.fillStyle = '#E8A33D';
    ctx.beginPath(); ctx.arc(sx + 35 + i * 48, sy + 55, 9, 0, Math.PI * 2); ctx.fill();
  }
}

function drawPlayer(now) {
  const [x, y] = posPx(L.px, L.py);
  const s = Math.max(1.05, L.geo.laneW / 36); // hero scale, thumbnail-readable
  const bob = L.moving ? Math.abs(Math.sin(now / 95)) * 3 * s : Math.sin(now / 600) * 1.2 * s;
  const halo = ctx.createRadialGradient(x, y, 4, x, y, 40 * s);
  halo.addColorStop(0, 'rgba(250,204,21,0.40)'); halo.addColorStop(1, 'rgba(250,204,21,0)');
  ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(x, y, 40 * s, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(x, y + 17 * s, 15 * s, 6 * s, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#E94F4F'; rr(x - L.face * 15 * s - 7 * s, y - 9 * s - bob, 14 * s, 18 * s, 6 * s); ctx.fill();
  ctx.fillStyle = UI.umbrella;
  ctx.beginPath();
  ctx.moveTo(x - 13 * s, y + 15 * s - bob);
  ctx.quadraticCurveTo(x - 15 * s, y - 14 * s - bob, x, y - 16 * s - bob);
  ctx.quadraticCurveTo(x + 15 * s, y - 14 * s - bob, x + 13 * s, y + 15 * s - bob);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#0B1120'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath(); ctx.arc(x + L.face * 2 * s, y - 15 * s - bob, 10 * s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#0B1120'; ctx.stroke();
  ctx.fillStyle = UI.umbrella;
  ctx.beginPath(); ctx.arc(x + L.face * 1 * s, y - 17 * s - bob, 11.5 * s, Math.PI * 0.95, Math.PI * 2.05); ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#26202A';
  ctx.beginPath(); ctx.arc(x + L.face * 6 * s, y - 15 * s - bob, 2 * s, 0, Math.PI * 2); ctx.fill();
  const stepPhase = L.moving ? Math.sin(now / 95) * 7 * s : 0;
  ctx.fillStyle = '#14B8A6';
  rr(x - 10 * s + stepPhase, y + 14 * s, 9 * s, 7 * s, 2 * s); ctx.fill();
  rr(x + 2 * s - stepPhase, y + 14 * s, 9 * s, 7 * s, 2 * s); ctx.fill();
  if (L.umbrellaOpen) {
    ctx.fillStyle = UI.umbrella;
    ctx.beginPath(); ctx.arc(x, y - 18 * s - bob, L.geo.laneW * 0.62, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#B45309'; ctx.lineWidth = 1.5;
    for (const a of [0.25, 0.5, 0.75]) { ctx.beginPath(); ctx.moveTo(x, y - 18 * s - bob); ctx.lineTo(x + Math.cos(Math.PI + a * Math.PI) * L.geo.laneW * 0.62, y - 18 * s - bob + Math.sin(Math.PI + a * Math.PI) * L.geo.laneW * 0.62); ctx.stroke(); }
    ctx.strokeStyle = '#0B1120'; ctx.lineWidth = 2; ctx.stroke();
    ctx.strokeStyle = UI.text; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x, y - 18 * s - bob - L.geo.laneW * 0.62); ctx.lineTo(x, y - 6 * s - bob); ctx.stroke();
  }
  if (L.hasKey) {
    ctx.strokeStyle = UI.key; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x + L.face * 14 * s, y + 2 * s - bob, 4 * s, 0, Math.PI * 2); ctx.stroke();
  }
  for (const sp of L.splashes) {
    const age = (now - sp.at) / 420;
    const [sx, sy] = posPx(sp.x + sp.vx * age * 0.4, sp.y + sp.vy * age * 0.4 + age * age);
    ctx.fillStyle = `rgba(186,230,253,${0.85 * (1 - age)})`;
    ctx.beginPath(); ctx.arc(sx, sy, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  // Callout mekanik, maks 2, prioritas celah > anjing > gerbang.
  if (game.screen === 'play') {
    const callouts = [];
    const nearGap = L.narrow.find((c) => Math.abs(c.x + 0.5 - L.px) + Math.abs(c.y + 0.5 - L.py) <= 3.4);
    if (nearGap && L.hasUmbrella) callouts.push([L.umbrellaOpen ? 'Payung kelebaran. SPACE: lipat, tapi kehujanan' : 'Celah sempit lolos. Payung lipat, siap basah', nearGap.x, nearGap.y, '#FFD166']);
    const nearDog = L.dogs.find((d) => Math.hypot(d.x + 0.5 - L.px, d.y + 0.5 - L.py) <= 3.4 && now >= d.awakeUntil);
    if (nearDog) callouts.push(['Jalan pelan. Lari = anjing bangun, -3 dtk', nearDog.x, nearDog.y, '#FF5A6E']);
    if (callouts.length < 2 && L.hasKey && !L.gateOpen && Math.abs(L.gate.x + 0.5 - L.px) + Math.abs(L.gate.y + 0.5 - L.py) <= 3.4)
      callouts.push(['Gerbang kos: buka pakai kunci pos ronda', L.gate.x, L.gate.y, '#2BD4A0']);
    callouts.slice(0, 2).forEach(([msg, tx, ty, color], i) => {
      const [nx, ny] = tileCenter(tx, ty);
      ctx.font = '800 17px "Plus Jakarta Sans", system-ui, sans-serif';
      const w = ctx.measureText(msg).width + 28;
      const bx = Math.min(Math.max(MAZE_RECT.x + 8, nx - w / 2), MAZE_RECT.x + MAZE_RECT.w - w - 8);
      const [ppx, ppy] = posPx(L.px, L.py);
      let by = ny - 70 - i * 44;
      if (by + 47 > ppy - 46 && by < ppy + 30) by = ny + 34 + i * 44;
      by = Math.max(MAZE_RECT.y + 8, Math.min(by, MAZE_RECT.y + MAZE_RECT.h - 48));
      ctx.fillStyle = 'rgba(17,26,46,0.96)'; rr(bx, by, w, 36, 9); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 2; rr(bx, by, w, 36, 9); ctx.stroke();
      const below = by > ny;
      ctx.beginPath();
      if (below) { ctx.moveTo(nx - 7, by); ctx.lineTo(nx + 7, by); ctx.lineTo(nx, by - 11); }
      else { ctx.moveTo(nx - 7, by + 36); ctx.lineTo(nx + 7, by + 36); ctx.lineTo(nx, by + 47); }
      ctx.closePath();
      ctx.fillStyle = 'rgba(17,26,46,0.96)'; ctx.fill(); ctx.stroke();
      text(msg, bx + w / 2, by + 18, 17, color, 'center', 800);
    });
  }
}

function card(x, y, w, h) {
  ctx.fillStyle = UI.panel; rr(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = UI.border; ctx.lineWidth = 1; rr(x, y, w, h, 10); ctx.stroke();
}
function drawSidebar(now) {
  const px = 992, pw = 272;
  card(px, 96, pw, 220);
  label('PETA GANG', px + 16, 116);
  mono(`${exploredPct()}% TERPETA`, px + pw - 16, 116, 15, UI.gold, 'right');
  const { maze } = L;
  const cell = Math.min(240 / maze.tw, 168 / maze.th);
  const mx = px + (pw - cell * maze.tw) / 2, my = 132 + (168 - cell * maze.th) / 2;
  ctx.fillStyle = '#0A1120'; ctx.fillRect(mx - 4, my - 4, cell * maze.tw + 8, cell * maze.th + 8);
  for (let y = 0; y < maze.th; y++) for (let x = 0; x < maze.tw; x++) {
    if (!L.explored[y * maze.tw + x] || maze.tiles[y * maze.tw + x]) continue;
    ctx.fillStyle = '#6F86B5';
    ctx.fillRect(mx + x * cell, my + y * cell, Math.ceil(cell), Math.ceil(cell));
  }
  const dot = (tx, ty, color, r) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(mx + (tx + 0.5) * cell, my + (ty + 0.5) * cell, r, 0, Math.PI * 2); ctx.fill(); };
  if (!L.hasKey) dot(L.key.x, L.key.y, UI.key, 5);
  dot(L.gate.x, L.gate.y, UI.green, 5);
  for (const dog of L.dogs) if (L.explored[dog.y * maze.tw + dog.x]) dot(dog.x, dog.y, UI.dog, 4);
  dot(L.exit.x, L.exit.y, UI.warm, 6);
  dot(Math.floor(L.px), Math.floor(L.py), UI.umbrella, 5.5);
  ctx.strokeStyle = '#0B1120'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(mx + L.px * cell, my + L.py * cell, 5.5, 0, Math.PI * 2); ctx.stroke();
  // Misi + chat cerita
  card(px, 328, pw, 168);
  label('MISI PULANG', px + 16, 348);
  const chat = LEVEL_CHAT[L.index];
  text(`[${chat[0]}]`, px + 16, 370, 13, UI.gold, 'left', 800);
  const words = chat[1].split(' '); let line1 = '', line2 = '';
  for (const w of words) { if ((line1 + ' ' + w).trim().length <= 32) line1 = (line1 + ' ' + w).trim(); else line2 = (line2 + ' ' + w).trim(); }
  text(line1, px + 16, 388, 13, '#C9D6F2', 'left', 600);
  if (line2) text(line2, px + 16, 405, 13, '#C9D6F2', 'left', 600);
  const rows = [[L.hasKey, 'Ambil kunci di pos ronda'], [L.gateOpen, 'Tembus gerbang kos'], [L.finished, 'Sampai warung Bu Lastri']];
  rows.forEach(([done, lbl], i) => {
    const y = 432 + i * 24;
    ctx.strokeStyle = done ? UI.green : '#5A6D94'; ctx.lineWidth = 2;
    rr(px + 16, y - 9, 18, 18, 5); ctx.stroke();
    if (done) { ctx.strokeStyle = UI.green; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(px + 20, y); ctx.lineTo(px + 24, y + 4); ctx.lineTo(px + 31, y - 5); ctx.stroke(); }
    text(lbl, px + 44, y, 15, done ? '#86EFAC' : UI.text, 'left', done ? 600 : 800);
  });
  // Alat & cuaca
  card(px, 508, pw, 188);
  label('ALAT', px + 16, 528);
  const slot = (x, title, value, color) => {
    ctx.fillStyle = UI.kpi; rr(x, 540, 116, 48, 8); ctx.fill();
    ctx.strokeStyle = '#2A3C5A'; rr(x, 540, 116, 48, 8); ctx.stroke();
    label(title, x + 12, 554); mono(value, x + 12, 574, 16, color);
  };
  slot(px + 16, 'KUNCI', L.hasKey ? 'ADA' : 'BELUM', L.hasKey ? UI.key : UI.sub);
  slot(px + 140, 'PAYUNG [SPACE]', !L.hasUmbrella ? 'BELUM' : L.umbrellaOpen ? 'BUKA' : 'LIPAT', L.hasUmbrella ? UI.umbrella : UI.sub);
  const bar = (y, name, frac, color, val) => {
    label(name, px + 16, y); mono(val, px + pw - 16, y, 13, color, 'right');
    ctx.fillStyle = '#22304F'; rr(px + 16, y + 10, pw - 32, 8, 4); ctx.fill();
    ctx.fillStyle = color; rr(px + 16, y + 10, Math.max(8, (pw - 32) * frac), 8, 4); ctx.fill();
  };
  bar(612, 'LARI [SHIFT]', L.stamina, '#22D3EE', `${Math.round(L.stamina * 100)}%`);
  bar(642, 'HUJAN', L.rain / 100, L.rain > 75 ? UI.red : UI.sky, `${Math.round(L.rain)}%`);
  mono(`BAKWAN ${L.bakwanGot}/${L.cfg.bakwan}  +100/biji`, px + 16, 678, 15, '#F2C063');
  [['PAUSE [P]', 0], ['ULANG [R]', 1], ['SUARA [M]', 2]].forEach(([lbl, i]) => {
    const x = px + i * 93;
    ctx.fillStyle = UI.kpi; rr(x, 708, 86, 44, 8); ctx.fill();
    ctx.strokeStyle = '#2A3C5A'; rr(x, 708, 86, 44, 8); ctx.stroke();
    text(lbl, x + 43, 730, 12, UI.sub, 'center', 800);
  });
}

function drawHud(now) {
  ctx.fillStyle = '#0D1422'; ctx.fillRect(0, 0, W, 88);
  ctx.fillStyle = UI.border; ctx.fillRect(0, 88, W, 1);
  serif('GANG SEMPIT: 22.47', 16, 30, 34, UI.gold);
  text('Lipat payungmu. Jangan bangunkan anjing. Jangan percaya jejak kaki.', 16, 66, 14, '#C9D6F2', 'left', 700);
  const danger = L.timeLeft < 12;
  const kpi = (x, w, name, value, sub, color, size = 28) => {
    ctx.fillStyle = UI.kpi; rr(x, 14, w, 60, 9); ctx.fill();
    ctx.strokeStyle = '#2A3C5A'; rr(x, 14, w, 60, 9); ctx.stroke();
    label(name, x + 12, 28); text(sub, x + w - 10, 28, 11, UI.sub, 'right', 600);
    mono(value, x + 12, 56, size, color);
  };
  kpi(560, 196, 'JAM', clockStr(), L.overtime ? 'TELAT!' : `kunci 23.00 -${Math.max(0, Math.ceil(L.timeLeft))}d`,
    danger && Math.sin(now / 160) > 0 ? '#FF5A6E' : '#FFD166', 38);
  kpi(768, 158, 'LANGKAH', String(L.steps), `par ${L.par}`, UI.text);
  kpi(938, 158, 'SKOR', displayScore().toLocaleString('id-ID'), '★'.repeat(L.result ? L.result.stars : 0), UI.gold);
  kpi(1108, 156, 'GANG', `${L.index + 1}/3`, L.cfg.name.split(' ').slice(-2).join(' '), '#2DD4BF');
  // Strip objektif bawah: toast/objektif + skala, nol teks nutupin maze.
  ctx.fillStyle = UI.panel; rr(16, 756, 1248, 36, 8); ctx.fill();
  ctx.strokeStyle = UI.border; rr(16, 756, 1248, 36, 8); ctx.stroke();
  const tactical = now < game.toastUntil && game.toast ? game.toast
    : !L.hasKey ? 'Ambil kunci di pos ronda, lalu tembus gerbang kos.'
    : !L.gateOpen ? 'Kunci di tangan. Tembus gerbang kos sebelum 23.00.'
    : 'Gerbang terbuka. Lari ke warung Bu Lastri!';
  text(tactical, 32, 774, 16, UI.gold, 'left', 800);
  mono(`3 gang prosedural • 13 menit ke 23.00 • petir ${Math.max(0, Math.ceil(L.nextLightning))} dtk`, 1248, 774, 13, UI.sub, 'right');
}

let lightCanvas = null;
function drawRainAndDark(now) {
  // Cahaya: overlay gelap dilubangi radial di pemain/warung/pos/lampu,
  // lalu tint hangat mode lighter. Petir 700ms: 2 kilatan, amb naik turun.
  if (!lightCanvas) { lightCanvas = document.createElement('canvas'); lightCanvas.width = W; lightCanvas.height = H; }
  const lc = lightCanvas.getContext('2d');
  const age = game.lightningAt ? now - game.lightningAt : 9999;
  let amb = 0.42, flash = 0;
  if (age < 60) { amb = 0.10; flash = 0.18; }
  else if (age < 120) amb = 0.30;
  else if (age < 180) { amb = 0.10; flash = 0.12; }
  else if (age < 700) amb = 0.10 + 0.32 * (age - 180) / 520;
  const lane = L.geo.laneW;
  const [pxx, pyy] = posPx(L.px, L.py);
  const [wx, wy] = tileCenter(L.exit.x, L.exit.y);
  const [kx, ky] = tileCenter(L.key.x, L.key.y);
  const [gx, gy] = tileCenter(L.gate.x, L.gate.y);
  const lights = [
    [pxx, pyy, lane * 3.4, 1.0, '255,217,160', 0.08],
    [wx, wy, lane * 4.4, 1.0, '255,180,84', 0.22],
    [kx, ky, lane * 2.6 * (1 + 0.03 * Math.sin(now / 140)), 0.85, '255,154,60', 0.20],
    [gx, gy, lane * 1.6, 0.55, '43,212,160', 0.16],
  ];
  for (const lamp of L.lamps.filter((l) => l.lit).slice(0, 8)) {
    const [lx, ly] = tileCenter(lamp.x, lamp.y);
    lights.push([lx, ly, lane * 1.8, 0.7, '255,199,102', 0.08]);
  }
  const spot = (g, x, y, r, rgb, a) => {
    const q = g.createRadialGradient(x, y, 0, x, y, r);
    q.addColorStop(0, `rgba(${rgb},${a})`); q.addColorStop(0.55, `rgba(${rgb},${a * 0.75})`); q.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  ctx.save(); rr(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h, 10); ctx.clip();
  lc.globalCompositeOperation = 'source-over';
  lc.clearRect(0, 0, W, H);
  lc.fillStyle = `rgba(6,10,22,${amb})`; lc.fillRect(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h);
  lc.globalCompositeOperation = 'destination-out';
  for (const [x, y, r, cut] of lights) spot(lc, x, y, r, '0,0,0', cut);
  ctx.drawImage(lightCanvas, 0, 0);
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, r, , rgb, tint] of lights) spot(ctx, x, y, r, rgb, tint);
  ctx.globalCompositeOperation = 'source-over';
  if (flash) { ctx.fillStyle = `rgba(220,235,255,${flash})`; ctx.fillRect(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h); }
  // Hujan 2 layer: belakang tipis, depan lebih terang, miring 12 derajat.
  for (const front of [false, true]) {
    ctx.strokeStyle = front ? `rgba(190,215,255,${0.20 + L.rain / 300})` : 'rgba(190,215,255,0.16)';
    ctx.lineWidth = front ? 1.6 : 1;
    ctx.beginPath();
    for (const d of L.drops) {
      if (Boolean(d.front) !== front) continue;
      const len = front ? 18 : 10;
      ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - len * 0.21, d.y + len);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawTitle(now) {
  drawFloorAndWalls(now); drawProps(now); drawGateKeyWarung(now); drawPlayer(now);
  drawRainAndDark(now); drawSidebar(now); drawHud(now);
  ctx.fillStyle = 'rgba(9,14,26,0.62)';
  ctx.fillRect(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h);
  serif('GANG SEMPIT: 22.47', 496, 300, 64, UI.gold, 'center');
  text('Lipat payungmu. Jangan bangunkan anjing.', 496, 362, 22, UI.text, 'center', 700);
  text('Jangan percaya jejak kaki. Gerbang digembok 23.00.', 496, 392, 22, UI.text, 'center', 700);
  text('Ambil kunci → tembus gerbang → warung Bu Lastri', 496, 442, 20, '#2DD4BF', 'center', 800);
  const pulse = 1 + Math.sin(now / 280) * 0.03;
  ctx.save(); ctx.translate(496, 522); ctx.scale(pulse, pulse);
  ctx.fillStyle = UI.gold; rr(-170, -32, 340, 64, 16); ctx.fill();
  text('TEKAN ENTER • MULAI PULANG', 0, 1, 21, '#090E1A', 'center', 900);
  ctx.restore();
  text('WASD / panah • Shift lari • Space payung • swipe di layar sentuh', 496, 586, 15, '#C9D6F2', 'center', 600);
}

function drawEndPanel(now) {
  drawFloorAndWalls(now); drawProps(now); drawGateKeyWarung(now); drawPlayer(now);
  drawRainAndDark(now); drawSidebar(now); drawHud(now);
  const win = game.screen === 'win';
  const r = L.result;
  ctx.fillStyle = 'rgba(9,14,26,0.72)';
  ctx.fillRect(MAZE_RECT.x, MAZE_RECT.y, MAZE_RECT.w, MAZE_RECT.h);
  card(256, 190, 480, 440);
  ctx.strokeStyle = UI.gold; ctx.lineWidth = 2; rr(256, 190, 480, 440, 10); ctx.stroke();
  serif(win ? 'SAMPAI DI WARUNG!' : `GANG ${L.index + 1} BERES`, 496, 242, 38, UI.text, 'center');
  text(win ? 'HP-mu 22.57. Jam dinding warung: masih 22.47.' : r.cap, 496, 280, 17, UI.gold, 'center', 700);
  if (win) text('Gangnya cuma muter-muterin kamu. Indomie telur satu.', 496, 306, 15, '#C9D6F2', 'center', 600);
  for (let i = 0; i < 3; i++) {
    const x = 416 + i * 80, y = 362, filled = i < r.stars;
    ctx.fillStyle = filled ? UI.gold : '#33415E';
    ctx.beginPath();
    for (let p = 0; p < 10; p++) {
      const ang = -Math.PI / 2 + p * Math.PI / 5, rad = p % 2 ? 17 : 38;
      const sx = x + Math.cos(ang) * rad, sy = y + Math.sin(ang) * rad;
      if (p === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath(); ctx.fill();
  }
  const metric = (x, y, name, value) => {
    ctx.fillStyle = UI.kpi; rr(x, y, 200, 62, 8); ctx.fill();
    label(name, x + 14, y + 18);
    mono(value, x + 14, y + 42, 20, UI.text);
  };
  metric(288, 418, 'WAKTU', `${Math.round(L.elapsed)} DTK`);
  metric(504, 418, 'LANGKAH', `${L.steps} / PAR ${L.par}`);
  metric(288, 492, 'BAKWAN', `${L.bakwanGot}/${L.cfg.bakwan}`);
  metric(504, 492, 'ANJING KAGET', String(L.dogsWoken));
  mono(`SKOR AKHIR ${displayScore().toLocaleString('id-ID')}`, 496, 584, 24, UI.gold, 'center');
  text(win ? 'TEKAN ENTER • PULANG LAGI' : 'TEKAN ENTER • GANG BERIKUTNYA', 496, 612, 17, '#2DD4BF', 'center', 900);
}

function draw(now) {
  if (!L) return;
  if (L.shakeUntil && now < L.shakeUntil) {
    ctx.save(); ctx.translate((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
    drawScene(now); ctx.restore(); return;
  }
  drawScene(now);
}
function drawScene(now) {
  if (game.screen === 'title') return drawTitle(now);
  if (game.screen === 'levelclear' || game.screen === 'win') return drawEndPanel(now);
  drawFloorAndWalls(now);
  drawProps(now);
  drawGateKeyWarung(now);
  drawPlayer(now);
  drawRainAndDark(now);
  drawSidebar(now);
  drawHud(now);
}

// ---- Input: keyboard, mouse hold-to-steer, touch swipe ---------------------
const keys = new Set();
let swipeDir = null;
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'shift', ShiftRight: 'shift',
};
addEventListener('keydown', (e) => {
  if (KEYMAP[e.code]) { keys.add(KEYMAP[e.code]); e.preventDefault(); }
  if (e.code === 'Space') { e.preventDefault(); if (game.screen === 'play') toggleUmbrella(); else advanceScreen(); }
  if (e.code === 'Enter') advanceScreen();
  if (e.code === 'KeyE' && game.screen === 'play') toggleUmbrella();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'KeyR' && game.screen === 'play') startLevel(L.index);
  ensureAudio();
});
addEventListener('keyup', (e) => { if (KEYMAP[e.code]) keys.delete(KEYMAP[e.code]); });
addEventListener('blur', () => { keys.clear(); swipeDir = null; });

function advanceScreen() {
  ensureAudio();
  if (game.screen === 'title') { game.totalScore = 0; game.totalBakwan = 0; startLevel(0); }
  else if (game.screen === 'levelclear') startLevel(L.index + 1);
  else if (game.screen === 'win') { game.totalScore = 0; game.totalBakwan = 0; startLevel(0); }
}

let pointerStart = null;
canvas.addEventListener('pointerdown', (e) => { pointerStart = { x: e.clientX, y: e.clientY }; ensureAudio(); });
canvas.addEventListener('pointermove', (e) => {
  if (!pointerStart) return;
  const dx = e.clientX - pointerStart.x, dy = e.clientY - pointerStart.y;
  if (Math.hypot(dx, dy) < 24) return;
  swipeDir = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
  pointerStart = { x: e.clientX, y: e.clientY };
});
const endPointer = () => { pointerStart = null; swipeDir = null; };
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('click', () => { if (game.screen !== 'play') advanceScreen(); });

// ---- Sound: tiny WebAudio synth, rain patter included, no audio files ------
let audio = null, rainGain = null, muted = false;
function toggleMute() { muted = !muted; if (rainGain) rainGain.gain.value = muted ? 0 : 0.03; toast(muted ? 'Suara mati (M)' : 'Suara nyala (M)'); }
const barkSound = () => { beep(290, 0.11, 'sawtooth', 0.1, -170); setTimeout(() => beep(310, 0.11, 'sawtooth', 0.1, -180), 160); };
function ensureAudio() {
  if (audio) { if (audio.state === 'suspended') audio.resume(); return; }
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    const len = audio.sampleRate * 2;
    const buffer = audio.createBuffer(1, len, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * 0.4;
    const src = audio.createBufferSource();
    src.buffer = buffer; src.loop = true;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 900;
    rainGain = audio.createGain(); rainGain.gain.value = 0.015;
    src.connect(filter).connect(rainGain).connect(audio.destination);
    src.start();
  } catch { audio = null; }
}
function beep(freq, dur, type = 'sine', gain = 0.08, slide = 0) {
  if (!audio || muted) return;
  const osc = audio.createOscillator(), g = audio.createGain();
  osc.type = type; osc.frequency.value = freq;
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audio.currentTime + dur);
  g.gain.setValueAtTime(gain, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
  osc.connect(g).connect(audio.destination);
  osc.start(); osc.stop(audio.currentTime + dur);
}
let lastStep = 0;
function stepSound(wet) {
  const now = performance.now();
  if (now - lastStep < 190) return;
  lastStep = now;
  beep(wet ? 1350 : 750, wet ? 0.13 : 0.05, 'triangle', wet ? 0.06 : 0.03, wet ? -900 : -200); // sandal ceplak
}
const keySound = () => { beep(880, 0.12, 'sine', 0.09); setTimeout(() => beep(1320, 0.16, 'sine', 0.09), 90); };
const gateSound = () => beep(140, 0.5, 'sawtooth', 0.05, 220);
const bakwanSound = () => beep(660, 0.1, 'square', 0.045, 330);
const thunderSound = () => beep(58, 0.9, 'sawtooth', 0.12, -24);
const winSound = () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => beep(f, 0.22, 'triangle', 0.09), i * 130));

// ---- Screenshot staging (?shot=start|play|warung|end&seed=1) ---------------
// Each shot plays the real rules forward with a BFS autopilot (key, gate,
// warung), so the frame is a true mid-run moment with the minimap filled,
// never a menu and never an empty fog. Same seed, same frame.
function bfsPath(sx, sy, tx, ty, gateOpen) {
  const { maze } = L;
  const prev = new Int32Array(maze.tw * maze.th).fill(-2);
  const queue = [sy * maze.tw + sx];
  prev[sy * maze.tw + sx] = -1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head], x = cur % maze.tw, y = (cur / maze.tw) | 0;
    if (x === tx && y === ty) break;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, n = ny * maze.tw + nx;
      if (nx < 0 || ny < 0 || nx >= maze.tw || ny >= maze.th || prev[n] !== -2) continue;
      if (maze.tiles[n] === 1 && !(gateOpen && nx === L.gate.x && ny === L.gate.y)) continue; // narrow gaps are passable, folded
      prev[n] = cur;
      queue.push(n);
    }
  }
  const path = [];
  let cur = ty * maze.tw + tx;
  if (prev[cur] === -2) return path;
  while (cur !== -1) { path.push({ x: cur % maze.tw, y: (cur / maze.tw) | 0 }); cur = prev[cur]; }
  return path.reverse();
}

function autopilotTo(tx, ty, gateOpen, maxSteps) {
  const path = bfsPath(Math.floor(L.px), Math.floor(L.py), tx, ty, gateOpen);
  let used = 0;
  for (const node of path.slice(1)) {
    if (used >= maxSteps) break;
    L.px = node.x + 0.5; L.py = node.y + 0.5;
    L.steps++; used++;
    L.footprints.push({ x: L.px, y: L.py, at: performance.now() - (path.length - used) * 60 });
    revealAroundPlayer();
    checkPickups();
    if (L.finished) break;
  }
  return used;
}

function stageShot(name) {
  const seed = Number(new URLSearchParams(location.search).get('seed') || 1);
  const nearTile = (tx, ty, far = false) => { // autopilot to a floor tile beside the target
    const offs = far ? [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, 0], [1, 0]] : [[-1, 0], [1, 0], [0, -1], [0, 1], [-2, 0], [0, -2]];
    for (const [dx, dy] of offs) {
      const nx = tx + dx, ny = ty + dy;
      if (nx > 0 && ny > 0 && nx < L.maze.tw && ny < L.maze.th && !L.maze.tiles[ny * L.maze.tw + nx]) {
        autopilotTo(nx, ny, true, 999); return;
      }
    }
  };
  if (name === 'play') {
    // Shot 2: anjing tidur + genangan, callout jalan pelan.
    startLevel(1, LEVELS[1].seed + seed);
    autopilotTo(L.key.x, L.key.y, false, 999);
    if (L.dogs.length) nearTile(L.dogs[0].x, L.dogs[0].y, true);
    L.bakwan.slice(0, 2).forEach((b) => b.taken = true); L.bakwanGot = 2;
    L.hasUmbrella = true; L.umbrellaOpen = true; L.rain = 52; L.elapsed = 31; L.timeLeft = L.cfg.seconds - 31; L.score = 200;
    game.toast = 'Genangan di mana-mana. Payung buka aman, anjing jangan dibangunkan.';
    game.toastUntil = performance.now() + 60000;
  } else if (name === 'warung') {
    // Shot 3: petir + jejak palsu + darurat 22:58.
    startLevel(2, LEVELS[2].seed + seed);
    autopilotTo(L.key.x, L.key.y, false, 999);
    const path = bfsPath(Math.floor(L.px), Math.floor(L.py), L.exit.x, L.exit.y, true);
    autopilotTo(L.exit.x, L.exit.y, true, Math.max(0, path.length - 7));
    L.bakwan.slice(0, 3).forEach((b) => b.taken = true); L.bakwanGot = 3;
    L.hasUmbrella = true; L.umbrellaOpen = true;
    L.rain = 84; L.elapsed = 63.5; L.timeLeft = 9; L.score = 300;
    game.lightningAt = performance.now() - 30;
    game.toast = 'SISA 9 DETIK • Itu bukan jejakku. Abaikan jejak asing!';
    game.toastUntil = performance.now() + 60000;
  } else if (name === 'end') {
    startLevel(2, LEVELS[2].seed + seed);
    game.totalScore = 1480; game.totalBakwan = 9;
    autopilotTo(L.key.x, L.key.y, false, 999);
    autopilotTo(L.exit.x, L.exit.y, true, 999);
    L.bakwan.slice(0, 4).forEach((b) => b.taken = true); L.bakwanGot = 4; L.score = 400;
    L.rain = 58; L.elapsed = 61; L.timeLeft = 14;
    if (game.screen === 'play') finishLevel();
  } else {
    // Shot 1 (cover): di mulut celah sempit, payung kelebaran, callout mekanik.
    startLevel(1, LEVELS[1].seed + seed);
    autopilotTo(L.key.x, L.key.y, false, 999);
    if (L.narrow.length) { const gap = [...L.narrow].sort((a, b) => Math.abs(a.y - L.maze.th / 2) - Math.abs(b.y - L.maze.th / 2))[0]; nearTile(gap.x, gap.y); }
    L.bakwan.slice(0, 1).forEach((b) => b.taken = true); L.bakwanGot = 1;
    L.hasUmbrella = true; L.umbrellaOpen = true; L.rain = 46; L.elapsed = 26; L.timeLeft = L.cfg.seconds - 26; L.score = 200;
    game.toast = 'Celah sempit di depan: lipat payung [SPACE] atau memutar lewat genangan.';
    game.toastUntil = performance.now() + 60000;
  }
  for (let i = 0; i < 170; i++) L.drops.push({ x: 16 + Math.random() * 960, y: 96 + Math.random() * 656, v: 0, front: i % 3 === 0 });
  game.screen = game.screen === 'title' ? 'play' : game.screen;
}

// ---- Main loop ---------------------------------------------------------------
const params = new URLSearchParams(location.search);
if (params.has('shot')) {
  stageShot(params.get('shot'));
  draw(performance.now());
} else {
  startLevel(0);
  game.screen = 'title';
  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (rainGain && L) rainGain.gain.value = 0.008 + L.rain * 0.00045;
    update(dt);
    draw(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
