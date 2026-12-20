'use strict';
/* EMBERWING — Valley Ring Run
   An original arcade flight game: thread twelve glowing rings down a river
   valley, over farms and a hillside village, then land back on the strip.
   Pure canvas, no assets, no network. Keyboard + mouse. */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
function angNorm(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
// deterministic hash noise so every visit sees the same valley
function hash2(x, z) { let n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return n - Math.floor(n); }
function smoothNoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(hash2(xi, zi), hash2(xi + 1, zi), u), lerp(hash2(xi, zi + 1), hash2(xi + 1, zi + 1), u), v);
}
// The river snakes along x = riverX(z); the valley floor hugs it, hills rise away.
function riverX(z) { return Math.sin(z * 0.0016) * 420 + Math.sin(z * 0.00043 + 1.7) * 260; }
const RUNWAY = { x: 0, z: 0, len: 900, wid: 46 }; // strip runs north (+z), threshold at z=0
function terrainH(x, z) {
  const dRiver = Math.abs(x - riverX(z));
  let h = 14 + smoothNoise(x * 0.004, z * 0.004) * 26;                 // valley floor undulation
  const rise = clamp((dRiver - 260) / 900, 0, 1);
  h += rise * rise * (340 + smoothNoise(x * 0.0016 + 9, z * 0.0016) * 420); // hills / mountains
  h += smoothNoise(x * 0.02, z * 0.02) * 5;                            // detail
  const dStrip = Math.max(Math.abs(x - RUNWAY.x) - 90, Math.max(-160 - z, z - (RUNWAY.len + 160)));
  const flat = clamp(dStrip / 260, 0, 1);
  return lerp(16, h, flat * flat * (3 - 2 * flat));                    // flatten around the airfield
}
// Ring course: twelve gates down the valley and back, each labelled.
const RINGS = [];
(function buildCourse() {
  const legs = [
    [0, 150, 1500], [180, 210, 2600], [-260, 260, 3800], [320, 200, 5100],
    [-120, 330, 6500], [480, 260, 7900], [-520, 380, 9300], [140, 300, 10800],
    [760, 430, 8800], [980, 360, 6600], [820, 280, 4400], [420, 190, 2300]
  ];
  legs.forEach((p, i) => RINGS.push({ x: p[0] + riverX(p[2]) * 0.35, y: p[1], z: p[2], r: 62 - Math.min(i, 6) * 3, done: false }));
})();
// Village + farm props, placed once with a seeded scatter.
const PROPS = [];
(function scatter() {
  let seed = 1234567;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < 900; i++) {
    const z = -600 + rnd() * 12500, side = rnd() < 0.5 ? -1 : 1;
    const x = riverX(z) + side * (120 + rnd() * 1500);
    if (Math.abs(x) < 200 && z > -300 && z < 1300) continue;           // keep the strip clear
    const h = terrainH(x, z);
    const village = z > 4200 && z < 5600 && Math.abs(x - riverX(z)) < 520;
    PROPS.push({ x, z, h, kind: village && rnd() < 0.55 ? 'house' : (rnd() < 0.82 ? 'tree' : 'barn'),
      s: 0.8 + rnd() * 0.9, tone: rnd(), rot: rnd() * TAU });
  }
  for (let i = 0; i < 46; i++) PROPS.push({ x: (rnd() - 0.5) * 5200, z: rnd() * 12000, h: 620 + rnd() * 260,
    kind: 'cloud', s: 1 + rnd() * 2.2, tone: rnd(), rot: 0 });
})();
const plane = { x: 0, y: 19, z: -60, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0, vy: 0 };
let mode = 'title';            // title | fly | paused | crashed | landed | finished
let ringIdx = 0, score = 0, elapsed = 0, best = +(localStorage.getItem('emberwing-best') || 0);
let message = '', messageT = 0, shake = 0, camMode = 0, muted = false, started = false;
let mouseX = 0.5, mouseY = 0.5, mouseSteer = false;
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if (e.code === 'KeyM') muted = !muted;
  if (e.code === 'KeyC') camMode = (camMode + 1) % 2;
  if (e.code === 'KeyP' && (mode === 'fly' || mode === 'paused')) mode = mode === 'fly' ? 'paused' : 'fly';
  if ((e.code === 'Enter' || e.code === 'Space') && mode !== 'fly' && mode !== 'paused') resetFlight();
});
addEventListener('keyup', e => keys[e.code] = false);
cv.addEventListener('mousemove', e => {
  const r = cv.getBoundingClientRect();
  mouseX = (e.clientX - r.left) / r.width; mouseY = (e.clientY - r.top) / r.height; mouseSteer = true;
});
cv.addEventListener('mousedown', () => { initAudio(); if (mode !== 'fly' && mode !== 'paused') resetFlight(); });
// --- generated audio: engine hum, wind, ring chime (no files) ---
let AC = null, engOsc = null, engGain = null, windGain = null;
function initAudio() {
  if (AC) { if (AC.state === 'suspended') AC.resume(); return; }
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    engOsc = AC.createOscillator(); engOsc.type = 'sawtooth'; engOsc.frequency.value = 55;
    const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    engGain = AC.createGain(); engGain.gain.value = 0;
    engOsc.connect(lp).connect(engGain).connect(AC.destination); engOsc.start();
    const buf = AC.createBuffer(1, AC.sampleRate, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const bp = AC.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700;
    windGain = AC.createGain(); windGain.gain.value = 0;
    src.connect(bp).connect(windGain).connect(AC.destination); src.start();
  } catch (e) { AC = null; }
}
function chime(good) {
  if (!AC || muted) return;
  const t = AC.currentTime, notes = good ? [880, 1318] : [196, 147];
  notes.forEach((f, i) => {
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.16, t + i * 0.11); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.11 + 0.5);
    o.connect(g).connect(AC.destination); o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.55);
  });
}
function resetFlight() {
  Object.assign(plane, { x: 0, y: 19, z: -60, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0, vy: 0 });
  RINGS.forEach(r => r.done = false);
  ringIdx = 0; score = 0; elapsed = 0; message = ''; started = true; mode = 'fly';
  say('Throttle up with W — lift off, then thread ring 1');
}
function say(t) { message = t; messageT = 4.5; }
// --- flight model: arcade but honest about stall, sink and ground ---
function step(dt) {
  if (mode !== 'fly') return;
  elapsed += dt;
  const p = plane;
  if (keys.KeyW || keys.Equal) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.KeyS || keys.Minus) p.throttle = clamp(p.throttle - dt * 0.55, 0, 1);
  let pitchIn = 0, rollIn = 0;
  if (keys.ArrowUp) pitchIn -= 1; if (keys.ArrowDown) pitchIn += 1;
  if (keys.ArrowLeft || keys.KeyA) rollIn -= 1; if (keys.ArrowRight || keys.KeyD) rollIn += 1;
  if (mouseSteer && !rollIn && !pitchIn) { rollIn = clamp((mouseX - 0.5) * 3.2, -1, 1); pitchIn = clamp((mouseY - 0.46) * 3.0, -1, 1); }
  const airborne = p.y > terrainH(p.x, p.z) + 3.2;
  p.roll = lerp(p.roll, rollIn * 1.05, 1 - Math.exp(-dt * 3.2));
  p.pitch = lerp(p.pitch, pitchIn * 0.52, 1 - Math.exp(-dt * 2.6));
  if (airborne) p.heading += Math.sin(p.roll) * dt * clamp(p.speed / 90, 0.25, 1.15);
  const boost = (keys.ShiftLeft || keys.ShiftRight) ? 1.45 : 1;
  const targetSpeed = p.throttle * 128 * boost - Math.sin(p.pitch) * 46;
  p.speed = lerp(p.speed, Math.max(0, targetSpeed), 1 - Math.exp(-dt * 0.55));
  const lift = clamp((p.speed - 34) / 60, 0, 1);
  p.vy = Math.sin(p.pitch) * p.speed * 0.92 - (1 - lift) * 26;
  if (!airborne && p.speed < 46) p.vy = Math.min(p.vy, 0);
  p.x += Math.sin(p.heading) * Math.cos(p.pitch) * p.speed * dt;
  p.z += Math.cos(p.heading) * Math.cos(p.pitch) * p.speed * dt;
  p.y += p.vy * dt;
  const ground = terrainH(p.x, p.z);
  const onStrip = Math.abs(p.x - RUNWAY.x) < RUNWAY.wid / 2 && p.z > -40 && p.z < RUNWAY.len;
  if (p.y <= ground + 3) {
    p.y = ground + 3;
    const gentle = p.vy > -9 && Math.abs(p.roll) < 0.35;
    if (!gentle && p.speed > 26) { mode = 'crashed'; shake = 1; chime(false); return; }
    if (onStrip && ringIdx >= RINGS.length && p.speed < 30) {
      mode = 'finished'; score += Math.max(0, 900 - Math.floor(elapsed) * 2);
      if (score > best) { best = score; localStorage.setItem('emberwing-best', best); }
      chime(true); return;
    }
    if (onStrip && p.speed < 12 && ringIdx > 0 && ringIdx < RINGS.length) say('Touchdown — throttle up and keep going, rings remain');
  }
  // ring capture: crossing near the gate centre while it is the active one
  const ring = RINGS[ringIdx];
  if (ring) {
    const dx = p.x - ring.x, dy = p.y - ring.y, dz = p.z - ring.z;
    if (dx * dx + dy * dy + dz * dz < ring.r * ring.r) {
      ring.done = true; ringIdx++; score += 250 + Math.floor(p.speed); chime(true);
      say(ringIdx >= RINGS.length ? 'All twelve rings! Land back on the home strip' : 'Ring ' + ringIdx + ' of 12 — next gate lit');
    }
  }
  if (AC && engGain) {
    engOsc.frequency.value = 48 + p.throttle * 74 + p.speed * 0.12;
    engGain.gain.value = muted ? 0 : 0.015 + p.throttle * 0.05;
    windGain.gain.value = muted ? 0 : clamp(p.speed / 2600, 0, 0.05);
  }
  if (messageT > 0) messageT -= dt;
  shake = Math.max(0, shake - dt * 1.6);
}
// --- camera + projection (chase or cockpit) ---
let cam = { x: 0, y: 30, z: -120, heading: 0, pitch: 0, roll: 0 };
function updateCamera(dt) {
  const p = plane, back = camMode === 0 ? 58 : 2, up = camMode === 0 ? 17 : 4.5;
  const tx = p.x - Math.sin(p.heading) * back, tz = p.z - Math.cos(p.heading) * back;
  const ty = Math.max(p.y + up - Math.sin(p.pitch) * back * 0.6, terrainH(tx, tz) + 9);
  const k = 1 - Math.exp(-dt * 5);
  cam.x = lerp(cam.x, tx, k); cam.y = lerp(cam.y, ty, k); cam.z = lerp(cam.z, tz, k);
  cam.heading += angNorm(p.heading - cam.heading) * (1 - Math.exp(-dt * 4));
  cam.pitch = lerp(cam.pitch, p.pitch * 0.72 - 0.045, k);
  cam.roll = lerp(cam.roll, p.roll * 0.55, k);
}
const FOCAL = 760;
function project(x, y, z) {
  let dx = x - cam.x, dy = y - cam.y, dz = z - cam.z;
  const ch = Math.cos(-cam.heading), sh = Math.sin(-cam.heading);
  let a = dx * ch - dz * sh, b = dx * sh + dz * ch;      // yaw into camera space
  const cp = Math.cos(-cam.pitch), sp = Math.sin(-cam.pitch);
  let c = dy * cp - b * sp, d = dy * sp + b * cp;        // pitch
  const cr = Math.cos(cam.roll), sr = Math.sin(cam.roll);
  const e = a * cr - c * sr, f = a * sr + c * cr;        // roll
  if (d < 4) return null;
  return { x: W / 2 + e / d * FOCAL, y: H / 2 - f / d * FOCAL, d, s: FOCAL / d };
}
function poly(pts, fill) {
  ctx.beginPath();
  pts.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function shade(base, t) { // base [r,g,b], t 0..1 brightness
  return 'rgb(' + Math.round(base[0] * t) + ',' + Math.round(base[1] * t) + ',' + Math.round(base[2] * t) + ')';
}
function groundColor(x, z, h, slope) {
  const dRiver = Math.abs(x - riverX(z));
  if (dRiver < 62) return [64, 138, 196];                                   // river
  if (dRiver < 92) return [196, 178, 128];                                  // sandy banks
  if (h > 470) return slope > 0.5 ? [148, 152, 164] : [226, 233, 240];      // rock / snowcap
  if (h > 300) return [112, 128, 96];
  const field = hash2(Math.floor(x / 240), Math.floor(z / 240));
  if (h < 90 && field > 0.72) return [206, 172, 84];                        // wheat fields
  if (h < 90 && field > 0.5) return [132, 176, 92];                         // pasture
  return [84, 148, 78];                                                     // meadow / forest floor
}
function drawSky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2e6db4'); g.addColorStop(0.42, '#79b4e0'); g.addColorStop(0.68, '#cfe8f4'); g.addColorStop(1, '#f6e3bb');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // sun with warm halo, fixed in the north-west sky
  const sun = project(cam.x - 2600, cam.y + 1500, cam.z + 5200);
  if (sun) {
    const rg = ctx.createRadialGradient(sun.x, sun.y, 4, sun.x, sun.y, 190);
    rg.addColorStop(0, 'rgba(255,246,200,0.95)'); rg.addColorStop(0.18, 'rgba(255,226,150,0.55)'); rg.addColorStop(1, 'rgba(255,226,150,0)');
    ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(sun.x, sun.y, 190, 0, TAU); ctx.fill();
    ctx.fillStyle = '#fff7d6'; ctx.beginPath(); ctx.arc(sun.x, sun.y, 34, 0, TAU); ctx.fill();
  }
  // far mountain silhouette ring, parallax by heading
  ctx.beginPath(); ctx.moveTo(-40, H);
  for (let i = 0; i <= 40; i++) {
    const a = cam.heading + (i / 40 - 0.5) * 2.4;
    const peak = 120 + smoothNoise(Math.cos(a) * 3 + 7, Math.sin(a) * 3) * 210;
    ctx.lineTo(i / 40 * (W + 80) - 40, H * 0.62 - peak + cam.pitch * 300);
  }
  ctx.lineTo(W + 40, H); ctx.closePath();
  ctx.fillStyle = 'rgba(96,124,164,0.55)'; ctx.fill();
}
function drawTerrain() {
  const STEP = 105, R = 22;
  const cx = Math.round(cam.x / STEP) * STEP, cz = Math.round(cam.z / STEP) * STEP;
  const rows = [];
  for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
    const x = cx + i * STEP, z = cz + j * STEP;
    const dx = x - cam.x, dz = z - cam.z;
    if (dx * Math.sin(cam.heading) + dz * Math.cos(cam.heading) < -STEP) continue;
    rows.push({ x, z, d: dx * dx + dz * dz });
  }
  rows.sort((a, b) => b.d - a.d);
  for (const cell of rows) {
    const { x, z } = cell, s = STEP;
    const h00 = terrainH(x, z), h10 = terrainH(x + s, z), h11 = terrainH(x + s, z + s), h01 = terrainH(x, z + s);
    const pts = [project(x, h00, z), project(x + s, h10, z), project(x + s, h11, z + s), project(x, h01, z + s)];
    if (pts.some(q => !q)) continue;
    const hAvg = (h00 + h10 + h11 + h01) / 4;
    const slope = Math.max(Math.abs(h10 - h00), Math.abs(h01 - h00)) / s;
    const fog = clamp(1 - Math.sqrt(cell.d) / 4600, 0.35, 1);
    const base = groundColor(x + s / 2, z + s / 2, hAvg, slope);
    const lit = clamp(0.82 + (h10 - h01) / 260, 0.6, 1.12) * fog;
    poly(pts, shade([lerp(base[0], 190, 1 - fog), lerp(base[1], 214, 1 - fog), lerp(base[2], 232, 1 - fog)], lit));
  }
}
function drawRunway() {
  const y = 16.6, x0 = -RUNWAY.wid / 2, x1 = RUNWAY.wid / 2;
  const corners = [project(x0, y, -60), project(x1, y, -60), project(x1, y, RUNWAY.len), project(x0, y, RUNWAY.len)];
  if (corners.some(q => !q)) return;
  poly(corners, '#3c4148');
  // threshold bars, centreline dashes, edge lights
  for (let i = 0; i < 6; i++) {
    const bx = -19 + i * 7.6;
    const a = project(bx, y + 0.2, 6), b = project(bx + 3.6, y + 0.2, 6), c = project(bx + 3.6, y + 0.2, 66), d = project(bx, y + 0.2, 66);
    if (a && b && c && d) poly([a, b, c, d], '#f2f4f6');
  }
  for (let z = 110; z < RUNWAY.len - 40; z += 90) {
    const a = project(-1.6, y + 0.2, z), b = project(1.6, y + 0.2, z), c = project(1.6, y + 0.2, z + 42), d = project(-1.6, y + 0.2, z + 42);
    if (a && b && c && d) poly([a, b, c, d], '#e8ecf0');
  }
  for (let z = -40; z <= RUNWAY.len; z += 100) for (const sx of [-27, 27]) {
    const q = project(sx, y + 2, z); if (!q) continue;
    ctx.fillStyle = '#ffd76a'; ctx.beginPath(); ctx.arc(q.x, q.y, clamp(q.s * 1.6, 1, 5), 0, TAU); ctx.fill();
  }
  // windsock + hangar + tower beside the strip
  drawBox(120, 16, 180, 64, 26, 48, '#8a4f36', '#5d3626');
  drawBox(-130, 16, 320, 30, 58, 30, '#cfd6dd', '#33506e');
  const sock = project(66, 44, 40);
  if (sock) { ctx.fillStyle = '#e86a2a'; ctx.beginPath(); ctx.moveTo(sock.x, sock.y);
    ctx.lineTo(sock.x + 26 * sock.s * 0.14 + 8, sock.y + 4); ctx.lineTo(sock.x, sock.y + 9); ctx.fill(); }
}
function drawBox(x, y, z, w, h, d, wall, roof) {
  const c = [[-1,-1],[1,-1],[1,1],[-1,1]].map(([sx, sz]) => ({
    lo: project(x + sx * w / 2, y, z + sz * d / 2), hi: project(x + sx * w / 2, y + h, z + sz * d / 2) }));
  if (c.some(q => !q.lo || !q.hi)) return;
  for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; poly([a.lo, b.lo, b.hi, a.hi], shade(hexRgb(wall), 0.72 + i * 0.09)); }
  poly(c.map(q => q.hi), roof);
}
function hexRgb(hex) { return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]; }
function drawProps(t) {
  const near = PROPS.map(p => ({ p, d: (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2 }))
    .filter(o => o.d < 2400 * 2400).sort((a, b) => b.d - a.d);
  for (const { p } of near) {
    if (p.kind === 'cloud') {
      const q = project(p.x + Math.sin(t * 0.01 + p.tone * 9) * 60, p.h, p.z); if (!q) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      for (let i = 0; i < 5; i++) { ctx.beginPath();
        ctx.ellipse(q.x + (i - 2) * 34 * p.s * q.s * 0.16, q.y + Math.sin(i * 2.1) * 7, 52 * p.s * q.s * 0.16, 20 * p.s * q.s * 0.16, 0, 0, TAU); ctx.fill(); }
      continue;
    }
    const q = project(p.x, p.h, p.z); if (!q || q.d > 2300) continue;
    const s = q.s * p.s;
    if (p.kind === 'tree') {
      ctx.fillStyle = '#5d4630'; ctx.fillRect(q.x - 1.6 * s, q.y - 14 * s, 3.2 * s, 14 * s);
      ctx.fillStyle = shade([38, 104, 52], 0.8 + p.tone * 0.45);
      ctx.beginPath(); ctx.moveTo(q.x, q.y - 52 * s); ctx.lineTo(q.x - 15 * s, q.y - 12 * s); ctx.lineTo(q.x + 15 * s, q.y - 12 * s); ctx.fill();
      ctx.fillStyle = shade([52, 132, 66], 0.85 + p.tone * 0.4);
      ctx.beginPath(); ctx.moveTo(q.x, q.y - 64 * s); ctx.lineTo(q.x - 10 * s, q.y - 30 * s); ctx.lineTo(q.x + 10 * s, q.y - 30 * s); ctx.fill();
    } else {
      const w = (p.kind === 'barn' ? 30 : 22) * s, h = (p.kind === 'barn' ? 17 : 14) * s;
      ctx.fillStyle = p.kind === 'barn' ? '#9c4a34' : ['#e8dcc4', '#d9c8a8', '#cfd8dc', '#e6cdb0'][Math.floor(p.tone * 4)];
      ctx.fillRect(q.x - w / 2, q.y - h, w, h);
      ctx.fillStyle = p.kind === 'barn' ? '#6e3423' : '#7a4a34';
      ctx.beginPath(); ctx.moveTo(q.x - w / 2 - 3 * s, q.y - h); ctx.lineTo(q.x, q.y - h - 10 * s); ctx.lineTo(q.x + w / 2 + 3 * s, q.y - h); ctx.fill();
      ctx.fillStyle = 'rgba(255,214,120,0.95)';
      ctx.fillRect(q.x - w / 4, q.y - h * 0.62, 4.4 * s, 5 * s); ctx.fillRect(q.x + w / 6, q.y - h * 0.62, 4.4 * s, 5 * s);
    }
  }
}
function drawRings(t) {
  RINGS.forEach((r, i) => {
    const active = i === ringIdx, done = r.done;
    if (done || i > ringIdx + 2) return; // only the next gates glow; far ones read as clutter
    const pts = [];
    for (let k = 0; k < 28; k++) {
      const a = k / 28 * TAU;
      const q = project(r.x + Math.cos(a) * r.r, r.y + Math.sin(a) * r.r, r.z);
      if (!q) return; pts.push(q);
    }
    const pulse = active ? 1 + Math.sin(t * 4) * 0.16 : 1;
    ctx.beginPath(); pts.forEach((q, k) => k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath();
    ctx.strokeStyle = active ? 'rgba(255,176,32,' + (0.55 + pulse * 0.3) + ')' : 'rgba(140,220,255,0.4)';
    ctx.lineWidth = active ? 13 : 6; ctx.stroke();
    ctx.strokeStyle = active ? '#ffe9a8' : 'rgba(220,245,255,0.75)'; ctx.lineWidth = active ? 4.5 : 2.4; ctx.stroke();
    if (active) { // beacon pillar so the gate reads from far away
      const top = project(r.x, r.y + 520, r.z), bot = project(r.x, terrainH(r.x, r.z), r.z);
      if (top && bot) { const g = ctx.createLinearGradient(0, top.y, 0, bot.y);
        g.addColorStop(0, 'rgba(255,190,60,0)'); g.addColorStop(1, 'rgba(255,190,60,0.4)');
        ctx.fillStyle = g; ctx.fillRect(bot.x - 5, top.y, 10, bot.y - top.y); }
      const c = project(r.x, r.y + r.r + 26, r.z);
      if (c) { ctx.fillStyle = '#fff3cf'; ctx.font = 'bold ' + clamp(c.s * 15, 13, 30) + 'px Verdana';
        ctx.textAlign = 'center'; ctx.fillText(String(i + 1), c.x, c.y); }
    }
  });
}
// The Emberwing herself: drawn as a detailed chase-view aircraft.
function drawPlane(t) {
  if (camMode === 1) { drawCockpit(t); return; }
  const p = plane;
  const cx = W / 2 + Math.sin(p.roll) * 26, cy = H * 0.60 + p.pitch * 90 + Math.sin(t * 7) * 1.6;
  const s = 1.55, bank = p.roll * 0.92;
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(bank); ctx.scale(s, s * 0.64); // rear three-quarter foreshortening
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; // soft shadow blob under the airframe
  ctx.beginPath(); ctx.ellipse(0, 46, 120, 13, 0, 0, TAU); ctx.fill();
  const wing = (dir) => { // tapered wing with aileron + tip light
    ctx.beginPath();
    ctx.moveTo(dir * 14, 6); ctx.lineTo(dir * 138, -16 - Math.abs(p.roll) * 8);
    ctx.lineTo(dir * 146, -4); ctx.lineTo(dir * 20, 20); ctx.closePath();
    const g = ctx.createLinearGradient(0, -18, 0, 22);
    g.addColorStop(0, '#f4f7fa'); g.addColorStop(0.55, '#c9d6e2'); g.addColorStop(1, '#8fa6ba');
    ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = 'rgba(40,60,84,0.5)'; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(dir * 30, 14); ctx.lineTo(dir * 132, -8); ctx.lineTo(dir * 136, -1); ctx.lineTo(dir * 34, 19); ctx.closePath();
    ctx.fillStyle = '#e4572e'; ctx.fill();                                   // ember stripe
    ctx.fillStyle = dir < 0 ? '#ff4040' : '#38e06c';                        // nav lights
    ctx.beginPath(); ctx.arc(dir * 143, -6, 4.6, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.beginPath(); ctx.arc(dir * 143, -6, 8.5, 0, TAU);
    ctx.globalAlpha = 0.28 + 0.2 * Math.sin(t * 6); ctx.fill(); ctx.globalAlpha = 1;
  };
  wing(-1); wing(1);
  // tailplane + fin
  ctx.beginPath(); ctx.moveTo(-52, 34); ctx.lineTo(52, 34); ctx.lineTo(40, 46); ctx.lineTo(-40, 46); ctx.closePath();
  ctx.fillStyle = '#d7e2ec'; ctx.fill(); ctx.strokeStyle = 'rgba(40,60,84,0.5)'; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4, 30); ctx.lineTo(0, -34); ctx.lineTo(9, 30); ctx.closePath();
  ctx.fillStyle = '#e4572e'; ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 13px Verdana'; ctx.textAlign = 'center'; ctx.fillText('E', 2, 8);
  // fuselage, spine to nose
  const fg = ctx.createLinearGradient(-26, 0, 26, 0);
  fg.addColorStop(0, '#9db4c8'); fg.addColorStop(0.35, '#f7fafc'); fg.addColorStop(0.65, '#e8eff5'); fg.addColorStop(1, '#87a0b6');
  ctx.beginPath();
  ctx.moveTo(0, -86); ctx.bezierCurveTo(20, -70, 25, -30, 21, 8);
  ctx.bezierCurveTo(18, 34, 9, 48, 0, 50); ctx.bezierCurveTo(-9, 48, -18, 34, -21, 8);
  ctx.bezierCurveTo(-25, -30, -20, -70, 0, -86); ctx.closePath();
  ctx.fillStyle = fg; ctx.fill(); ctx.strokeStyle = 'rgba(40,60,84,0.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  ctx.fillStyle = '#e4572e'; ctx.fillRect(-21, -6, 42, 7);                  // cheatline
  // canopy with lit instrument glow inside
  const cg = ctx.createRadialGradient(-5, -44, 3, 0, -38, 30);
  cg.addColorStop(0, '#bfe6ff'); cg.addColorStop(0.6, '#3d7fb8'); cg.addColorStop(1, '#173d5e');
  ctx.beginPath(); ctx.ellipse(0, -38, 15, 27, 0, 0, TAU); ctx.fillStyle = cg; ctx.fill();
  ctx.strokeStyle = '#20384f'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = 'rgba(120,255,190,0.9)';
  [-8, 0, 8].forEach((dx, i) => { ctx.beginPath(); ctx.arc(dx, -24 - (i % 2) * 4, 2.1, 0, TAU); ctx.fill(); });
  ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.beginPath(); ctx.ellipse(-6, -50, 5, 13, -0.35, 0, TAU); ctx.fill();   // canopy glint
  // propeller disc + spinner, blur grows with throttle
  ctx.save(); ctx.translate(0, -88);
  ctx.fillStyle = 'rgba(30,40,54,' + (0.10 + plane.throttle * 0.16) + ')';
  ctx.beginPath(); ctx.ellipse(0, 0, 58, 15, 0, 0, TAU); ctx.fill();
  ctx.rotate(Math.sin(t * 40) * 0.12);
  ctx.fillStyle = 'rgba(24,32,44,0.75)';
  ctx.beginPath(); ctx.ellipse(-30, 0, 30, 4.6, 0.1, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(30, 0, 30, 4.6, -0.1, 0, TAU); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#e4572e'; ctx.beginPath(); ctx.ellipse(0, -88, 8, 11, 0, 0, TAU); ctx.fill();
  // landing gear hint when slow / low
  if (plane.speed < 62) { ctx.strokeStyle = '#33465c'; ctx.lineWidth = 4;
    [-34, 34].forEach(dx => { ctx.beginPath(); ctx.moveTo(dx * 0.5, 16); ctx.lineTo(dx, 38); ctx.stroke();
      ctx.fillStyle = '#1d2733'; ctx.beginPath(); ctx.arc(dx, 42, 8, 0, TAU); ctx.fill();
      ctx.fillStyle = '#cfd8e2'; ctx.beginPath(); ctx.arc(dx, 42, 3.4, 0, TAU); ctx.fill(); }); }
  ctx.restore();
}
function drawCockpit(t) {
  // panel + glareshield for camera 2, instruments lit
  ctx.fillStyle = '#141e2a'; ctx.beginPath();
  ctx.moveTo(0, H); ctx.lineTo(0, H - 168); ctx.quadraticCurveTo(W / 2, H - 236, W, H - 168); ctx.lineTo(W, H); ctx.fill();
  ctx.fillStyle = '#1e2c3e'; ctx.fillRect(0, H - 150, W, 150);
  drawGauge(W / 2 - 250, H - 78, 58, 'AIRSPEED', plane.speed * 1.94, 260, 'kt');
  drawGauge(W / 2, H - 84, 66, 'ATTITUDE', 0, 1, '');
  drawGauge(W / 2 + 250, H - 78, 58, 'ALTITUDE', plane.y * 3.28, 4000, 'ft');
  ctx.strokeStyle = 'rgba(180,220,255,0.5)'; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W / 2 - 90, H - 300); ctx.lineTo(W / 2 + 90, H - 300); ctx.stroke();
}
function drawGauge(x, y, r, label, value, max, unit) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fillStyle = '#0a121e'; ctx.fill();
  ctx.strokeStyle = '#5b7a99'; ctx.lineWidth = 3; ctx.stroke();
  if (label === 'ATTITUDE') {
    ctx.save(); ctx.beginPath(); ctx.arc(x, y, r - 4, 0, TAU); ctx.clip();
    ctx.translate(x, y); ctx.rotate(-plane.roll);
    ctx.fillStyle = '#3d7fb8'; ctx.fillRect(-r, -r + plane.pitch * 60, r * 2, r);
    ctx.fillStyle = '#8a6a44'; ctx.fillRect(-r, plane.pitch * 60, r * 2, r);
    ctx.restore();
    ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.moveTo(x - 30, y); ctx.lineTo(x - 9, y); ctx.lineTo(x, y + 7); ctx.lineTo(x + 9, y); ctx.lineTo(x + 30, y); ctx.stroke();
  } else {
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * 0.75 + i / 10 * Math.PI * 1.5;
      ctx.strokeStyle = '#cfe4f5'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * (r - 11), y + Math.sin(a) * (r - 11));
      ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4)); ctx.stroke();
    }
    const a = Math.PI * 0.75 + clamp(value / max, 0, 1) * Math.PI * 1.5;
    ctx.strokeStyle = '#ffb020'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13)); ctx.stroke();
    ctx.fillStyle = '#eaf4ff'; ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = '#9fc3e2'; ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'center';
  ctx.fillText(label, x, y + r - 12);
  if (unit) { ctx.fillStyle = '#fff'; ctx.font = 'bold 16px Verdana'; ctx.fillText(Math.round(value) + ' ' + unit, x, y + 26); }
}
function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(8,20,36,0.62)'; ctx.strokeStyle = 'rgba(150,200,240,0.45)'; ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 10); ctx.fill(); ctx.stroke();
}
function drawHUD(t) {
  const p = plane;
  const altFt = Math.round(p.y * 3.28), spdKt = Math.round(p.speed * 1.94);
  const hdg = ((Math.round(p.heading * 180 / Math.PI) % 360) + 360) % 360;
  // top-left: score / rings / clock
  panel(18, 16, 252, 96);
  ctx.textAlign = 'left'; ctx.fillStyle = '#ffd76a'; ctx.font = 'bold 25px Verdana';
  ctx.fillText('EMBERWING', 34, 48);
  ctx.fillStyle = '#eaf4ff'; ctx.font = 'bold 18px Verdana';
  ctx.fillText('Rings  ' + ringIdx + ' / 12', 34, 76);
  ctx.font = '15px Verdana'; ctx.fillStyle = '#bcd9f2';
  const mm = String(Math.floor(elapsed / 60)).padStart(2, '0'), ss = String(Math.floor(elapsed % 60)).padStart(2, '0');
  ctx.fillText('Score ' + score + '   Time ' + mm + ':' + ss, 34, 99);
  // top-centre: compass tape with heading readout
  panel(W / 2 - 190, 16, 380, 58);
  ctx.save(); ctx.beginPath(); ctx.rect(W / 2 - 182, 20, 364, 40); ctx.clip();
  ctx.font = 'bold 16px Verdana'; ctx.textAlign = 'center';
  for (let d = -45; d <= 45; d += 15) {
    const deg = ((hdg + d) % 360 + 360) % 360, x = W / 2 + d * 3.1;
    ctx.fillStyle = deg % 90 === 0 ? '#ffd76a' : '#cfe4f5';
    ctx.fillText(deg % 90 === 0 ? 'NESW'[deg / 90] : String(deg).padStart(3, '0'), x, 44);
    ctx.fillRect(x - 1, 50, 2, 8);
  }
  ctx.restore();
  ctx.fillStyle = '#ffb020'; ctx.beginPath();
  ctx.moveTo(W / 2 - 8, 18); ctx.lineTo(W / 2 + 8, 18); ctx.lineTo(W / 2, 30); ctx.fill();
  ctx.font = 'bold 15px Verdana'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  ctx.fillText('HDG ' + String(hdg).padStart(3, '0') + '°', W / 2, 69);
  // right: altitude + speed tapes, throttle, vario
  panel(W - 196, 16, 178, 196);
  ctx.textAlign = 'left'; ctx.fillStyle = '#9fc3e2'; ctx.font = 'bold 12px Verdana';
  ctx.fillText('ALTITUDE', W - 178, 42); ctx.fillText('AIRSPEED', W - 178, 96); ctx.fillText('THROTTLE', W - 178, 150);
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 31px Verdana';
  ctx.fillText(altFt + ' ft', W - 178, 76); ctx.fillText(spdKt + ' kt', W - 178, 130);
  ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(W - 178, 160, 140, 15);
  ctx.fillStyle = '#ffb020'; ctx.fillRect(W - 178, 160, 140 * p.throttle, 15);
  ctx.fillStyle = '#bcd9f2'; ctx.font = '13px Verdana';
  ctx.fillText('V/S ' + (p.vy >= 0 ? '+' : '') + Math.round(p.vy * 197) + ' fpm', W - 178, 198);
  // bottom-left gauges: attitude + altimeter dials, instruments lit
  if (camMode === 0) { drawGauge(96, H - 96, 62, 'ATTITUDE', 0, 1, ''); drawGauge(238, H - 96, 62, 'ALTITUDE', altFt, 4000, 'ft'); }
  // minimap: valley, strip, rings, plane arrow
  const mx = W - 196, my = H - 212, mw = 178, mh = 196;
  panel(mx, my, mw, mh);
  const mapX = x => mx + mw / 2 + x * 0.045, mapY = z => my + mh - 14 - z * 0.0142;
  ctx.strokeStyle = 'rgba(90,170,230,0.85)'; ctx.lineWidth = 5; ctx.beginPath();
  for (let z = 0; z <= 11800; z += 400) { const x = mapX(riverX(z)), y = mapY(z); z ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
  ctx.stroke();
  ctx.fillStyle = '#e8ecf0'; ctx.fillRect(mapX(0) - 3, mapY(RUNWAY.len), 6, mapY(0) - mapY(RUNWAY.len));
  RINGS.forEach((r, i) => { ctx.fillStyle = r.done ? '#38e06c' : i === ringIdx ? '#ffb020' : 'rgba(160,220,255,0.8)';
    ctx.beginPath(); ctx.arc(mapX(r.x), mapY(r.z), i === ringIdx ? 6 : 4, 0, TAU); ctx.fill(); });
  ctx.save(); ctx.translate(mapX(p.x), mapY(p.z)); ctx.rotate(p.heading);
  ctx.fillStyle = '#ff5a2a'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.fill(); ctx.restore();
  ctx.fillStyle = '#9fc3e2'; ctx.font = 'bold 11px Verdana'; ctx.textAlign = 'left'; ctx.fillText('VALLEY CHART', mx + 12, my + 20);
  // next-ring guidance arrow + distance
  const ring = RINGS[ringIdx];
  if (ring && mode === 'fly') {
    const dist = Math.round(Math.hypot(ring.x - p.x, ring.y - p.y, ring.z - p.z));
    const want = Math.atan2(ring.x - p.x, ring.z - p.z), rel = angNorm(want - p.heading);
    ctx.save(); ctx.translate(W / 2, 118); ctx.rotate(rel);
    ctx.fillStyle = '#ffb020'; ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(11, 8); ctx.lineTo(0, 2); ctx.lineTo(-11, 8); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#fff3cf'; ctx.font = 'bold 16px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('Ring ' + (ringIdx + 1) + ' · ' + dist + ' m', W / 2, 158);
  } else if (mode === 'fly') {
    ctx.fillStyle = '#b6ffc9'; ctx.font = 'bold 17px Verdana'; ctx.textAlign = 'center';
    ctx.fillText('All rings clear — land on the home strip', W / 2, 132);
  }
  // stall + terrain warnings, centre message
  const agl = p.y - terrainH(p.x, p.z);
  ctx.textAlign = 'center'; ctx.font = 'bold 21px Verdana';
  if (mode === 'fly' && p.speed > 8 && p.speed < 40 && agl > 14) { ctx.fillStyle = '#ff5348'; ctx.fillText('⚠ STALL — nose down, add throttle', W / 2, 196); }
  else if (mode === 'fly' && agl < 46 && p.vy < -12) { ctx.fillStyle = '#ffb020'; ctx.fillText('⚠ TERRAIN — pull up', W / 2, 196); }
  if (messageT > 0 && message) {
    ctx.font = 'bold 20px Verdana';
    const wdt = ctx.measureText(message).width + 44;
    panel(W / 2 - wdt / 2, H - 74, wdt, 42);
    ctx.fillStyle = '#ffeec2'; ctx.fillText(message, W / 2, H - 46);
  }
}
function overlay(title, lines, accent) {
  ctx.fillStyle = 'rgba(6,16,30,0.45)'; ctx.fillRect(0, 0, W, H);
  panel(W / 2 - 400, 128, 800, 430);
  ctx.textAlign = 'center'; ctx.fillStyle = accent; ctx.font = 'bold 58px Verdana';
  ctx.fillText(title, W / 2, 216);
  ctx.fillStyle = '#eaf4ff'; ctx.font = '20px Verdana';
  lines.forEach((ln, i) => ctx.fillText(ln, W / 2, 272 + i * 34));
}
function drawOverlays() {
  if (mode === 'title') overlay('EMBERWING', [
    'Valley Ring Run — twelve glowing gates down the river valley.',
    'Take off from the home strip, thread every ring in order,',
    'then bring her back and land on the runway.',
    '',
    'Mouse steers · W/S throttle · Arrows pitch & roll · Shift boost',
    'C cockpit/chase camera · P pause · M mute',
    '',
    'Click or press Enter to fly' + (best ? '   ·   Best score ' + best : '')
  ], '#ffb020');
  else if (mode === 'paused') overlay('PAUSED', ['Press P to keep flying.'], '#bcd9f2');
  else if (mode === 'crashed') overlay('ROUGH ARRIVAL', [
    'The Emberwing is in the meadow, pride dented, pilot fine.',
    'Rings cleared: ' + ringIdx + ' / 12      Score: ' + score,
    '', 'Click or press Enter to fly again'
  ], '#ff7a5c');
  else if (mode === 'finished') overlay('VALLEY CHAMPION', [
    'All twelve rings threaded and a landing on the home strip.',
    'Time ' + Math.floor(elapsed / 60) + ':' + String(Math.floor(elapsed % 60)).padStart(2, '0') +
      '      Score ' + score + '      Best ' + best,
    '', 'Click or press Enter to fly it faster'
  ], '#7dff9a');
}
let last = performance.now(), clockT = 0;
function frame(now) {
  const dt = clamp((now - last) / 1000, 0, 0.05); last = now; clockT += dt;
  step(dt); updateCamera(mode === 'title' ? 0.016 : dt);
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake * 16, (Math.random() - 0.5) * shake * 16);
  drawSky(clockT); drawTerrain(); drawRunway(); drawProps(clockT); drawRings(clockT); drawPlane(clockT);
  ctx.restore();
  drawHUD(clockT); drawOverlays();
  requestAnimationFrame(frame);
}
// Screenshot poses: ?shot=1..4 freezes a real in-game moment (same code path).
const shot = new URLSearchParams(location.search).get('shot');
if (shot) {
  const poses = {
    '1': { x: 0, y: 95, z: 620, heading: 0.03, pitch: 0.16, roll: -0.1, speed: 74, throttle: 0.82, vy: 9, ring: 0, score: 0, t: 24 },
    '2': { x: 60, y: 205, z: 3150, heading: -0.22, pitch: 0.05, roll: 0.52, speed: 102, throttle: 0.9, vy: 4, ring: 2, score: 812, t: 96 },
    '3': { x: -260, y: 320, z: 5850, heading: -0.1, pitch: -0.02, roll: -0.3, speed: 118, throttle: 0.96, vy: -3, ring: 4, score: 1730, t: 148, cam: 1 },
    '4': { x: 30, y: 120, z: 1250, heading: Math.PI + 0.05, pitch: -0.1, roll: 0.08, speed: 58, throttle: 0.34, vy: -5, ring: 12, score: 3980, t: 263 }
  };
  const pose = poses[shot] || poses['1'];
  Object.assign(plane, pose); ringIdx = pose.ring; score = pose.score; elapsed = pose.t;
  RINGS.forEach((r, i) => r.done = i < pose.ring);
  camMode = pose.cam || 0; mode = 'fly'; started = true;
  cam = { x: plane.x - Math.sin(plane.heading) * 58, y: plane.y + 17, z: plane.z - Math.cos(plane.heading) * 58,
    heading: plane.heading, pitch: plane.pitch * 0.72 - 0.045, roll: plane.roll * 0.55 };
  message = shot === '1' ? 'Ring 1 ahead — climb through the gate' : shot === '4' ? 'Final approach — home strip in sight' : '';
  messageT = message ? 99 : 0;
  const frozen = () => { drawSky(3.2); drawTerrain(); drawRunway(); drawProps(3.2); drawRings(3.2); drawPlane(3.2); drawHUD(3.2); };
  frozen(); requestAnimationFrame(frozen);
} else {
  // title backdrop: parked on the strip, looking down the runway
  Object.assign(plane, { x: 0, y: 19, z: -60, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0.25 });
  cam = { x: -46, y: 42, z: -190, heading: 0.16, pitch: -0.06, roll: 0 };
  requestAnimationFrame(frame);
}
