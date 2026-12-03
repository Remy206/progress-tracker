// Antigravity pixel mascot (animated levitating bot) + Claude Code cross-agent critter.
// run = working/flying, tired = stuck or error (overheated/sweating), sleep = docked idle,
// victory = task finished celebration, ultra = Ultracode/Boost super mode.

export const GREEN = '#22c55e'
export const GREEN_HI = '#4ade80'
export const RED = '#ef4444'
export const RED_HI = '#f87171'
export const BLUE = '#2563EB'
export const BLUE_HI = '#38BDF8'

// Antigravity bot palette
const AGY_CYAN = '#38BDF8'
const AGY_CYAN_HI = '#7DD3FC'
const AGY_INDIGO = '#818CF8'
const AGY_CHASSIS_HI = '#6366F1'
const AGY_DEEP = '#1E293B'
const AGY_VISOR = '#0F172A'
const AGY_EYE = '#E0F2FE'
const AGY_GOLD = '#FACC15'
const AGY_ALERT = '#F59E0B'
const AGY_TIRED = '#E2553F'
const AGY_TIRED_TRIM = '#FB7185'
const SWEAT = '#7CC8FF'
const ZED_AGY = '#7DD3FC'

// Claude Code terracotta critter palette (used for claudeBar cross-agent widget)
const BODY = '#D77757'
const BODY_TIRED = '#E2553F'
const EYE = '#000000'
const ZED = '#F3B79F'
const LINE = '#D77757'
const AURA_A = '#9B5CFF'
const AURA_B = '#FFC94A'
const GLOW = '#7FF3FF'

const OX = 5 // grid offset inside viewBox="0 0 28 18", leaves room for speed lines & Z's
const OY = 1.9 // optical vertical centering of Antigravity bot inside 28x18 viewBox aligned with bar track

function px(x, y, w, h, fill, extra = '') {
  return `<rect x="${x + OX}" y="${y + OY}" width="${w}" height="${h}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`
}

function blink(values, dur, begin = 0) {
  return `<animate attributeName="opacity" values="${values}" dur="${dur}s" begin="${begin}s" calcMode="discrete" repeatCount="indefinite"/>`
}

function zed(x, y, s, color = ZED) {
  const t = s / 3
  return (
    `<rect x="${x}" y="${y}" width="${s}" height="${t}" fill="${color}"/>` +
    `<rect x="${x + t}" y="${y + t}" width="${t}" height="${t}" fill="${color}"/>` +
    `<rect x="${x}" y="${y + 2 * t}" width="${s}" height="${t}" fill="${color}"/>`
  )
}

// ---------- Antigravity Pixel Bot (all 5 animated moods) ----------

function agyChassis(bodyColor, trimColor, visorGlow = trimColor, withAntenna = true) {
  const antenna = withAntenna
    ? px(8.5, -0.5, 1, 0.7, trimColor) +
      px(8.5, -0.8, 1, 0.35, AGY_EYE, 'opacity=".9"')
    : ''
  return (
    antenna +
    px(5, 0.2, 8, 0.7, trimColor) +
    px(4, 0.75, 10, 0.3, bodyColor) +
    px(3, 0.95, 12, 3.3, bodyColor) +
    px(4, 1.35, 10, 2.25, AGY_VISOR) +
    px(4.5, 1.4, 9, 0.22, visorGlow, 'opacity=".45"') +
    px(4, 4.2, 10, 0.28, bodyColor === AGY_TIRED ? '#991B1B' : '#312E81') +
    px(5.5, 4.45, 7, 0.65, AGY_DEEP)
  )
}

function agyWing(x, y, color, hiColor) {
  return px(x, y, 1.9, 1.75, color) + px(x, y, 1.9, 0.45, hiColor)
}

function agyEyesBlink() {
  return (
    `<g>` +
    px(6, 1.9, 2, 1.1, AGY_EYE) +
    px(10, 1.9, 2, 1.1, AGY_EYE) +
    `<animate attributeName="opacity" values="1;1;1;1;0.15;1" keyTimes="0;0.45;0.7;0.88;0.92;1" dur="3.4s" repeatCount="indefinite"/>` +
    `</g>`
  )
}

function agyThrusterFlame(color, dur = 0.36) {
  return (
    px(6.8, 5.1, 4.4, 0.45, color, 'opacity=".85"') +
    px(7.6, 5.45, 2.8, 0.35, AGY_EYE, `opacity=".75"`) +
    `<animate attributeName="opacity" values=".55;1;.55" dur="${dur}s" repeatCount="indefinite"/>`
  )
}

function agyHalo(color, dur = 1.1) {
  return (
    `<ellipse cx="${OX + 9}" cy="${OY + 6.05}" rx="6" ry="0.52" fill="${color}" opacity=".38">` +
    `<animate attributeName="rx" values="5.2;6.6;5.2" dur="${dur}s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values=".25;.5;.25" dur="${dur}s" repeatCount="indefinite"/>` +
    `</ellipse>`
  )
}

function agyRun() {
  const d = 0.85
  const streaks = [1.1, 2.4, 3.8]
    .map(
      (y, i) =>
        `<rect x="${OX - 4.4}" y="${y + OY}" width="3.2" height=".55" fill="${i === 1 ? AGY_INDIGO : AGY_CYAN}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.9;0" dur=".48s" begin="${i * 0.16}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1.2 0;-2.2 0" dur=".48s" begin="${i * 0.16}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const hover = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.65;0 0" dur="${d}s" repeatCount="indefinite"/>`
  const antennaPulse = `<rect x="${OX + 8.3}" y="${OY - 0.9}" width="1.4" height="0.5" fill="${AGY_GOLD}" opacity=".4"><animate attributeName="opacity" values=".3;1;.3" dur=".7s" repeatCount="indefinite"/></rect>`
  return (
    streaks +
    agyHalo(AGY_CYAN, d) +
    `<g>${hover}` +
    agyChassis(AGY_INDIGO, AGY_CYAN) +
    antennaPulse +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -0.35;0 0" dur=".55s" repeatCount="indefinite"/>${agyWing(0.8, 1.55, AGY_CYAN, AGY_CYAN_HI)}</g>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 -0.35;0 0;0 -0.35" dur=".55s" repeatCount="indefinite"/>${agyWing(15.3, 1.55, AGY_CYAN, AGY_CYAN_HI)}</g>` +
    agyEyesBlink() +
    `<g>${agyThrusterFlame(AGY_CYAN, 0.36)}</g>` +
    `</g>`
  )
}

function agyTired() {
  const d = 1.15
  const drops = [
    [2.1, -0.3, 0],
    [15.4, 0.0, 0.45],
    [16.3, 0.7, 0.88],
  ]
    .map(
      ([x, y, b]) =>
        `<rect x="${x + OX}" y="${y + OY}" width="0.95" height="1.15" fill="${SWEAT}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur="1s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${x > 9 ? 0.8 : -0.8} 3.1" dur="1s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const spark =
    `<rect x="${OX + 15.8}" y="${OY + 0.1}" width="1.1" height="0.6" fill="${AGY_GOLD}" opacity="0">` +
    `<animate attributeName="opacity" values="0;1;0;0;1;0" dur="1.1s" repeatCount="indefinite"/>` +
    `</rect>`
  return (
    agyHalo('#EF4444', 1.2) +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 .42;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;.32 0;0 0;-.32 0;0 0" dur=".7s" repeatCount="indefinite"/>` +
    agyChassis(AGY_TIRED, AGY_ALERT, AGY_TIRED_TRIM) +
    agyWing(0.8, 2.35, AGY_TIRED, AGY_ALERT) +
    agyWing(15.3, 2.35, AGY_TIRED, AGY_ALERT) +
    // half-closed strained eyes + flickering amber alert mouth bar
    px(6, 2.45, 2, 0.48, AGY_EYE) +
    px(10, 2.45, 2, 0.48, AGY_EYE) +
    `<rect x="${8.1 + OX}" y="${2.95 + OY}" width="1.8" height=".4" fill="${AGY_ALERT}"><animate attributeName="height" values=".25;.6;.25" dur=".5s" repeatCount="indefinite"/></rect>` +
    `</g></g>` +
    spark +
    drops
  )
}

function agySleep() {
  const zs = [0, 1, 2]
    .map(
      i =>
        `<g opacity="0">${zed(16.8 + OX, OY - 1.3, 2.1 + i * 0.75, ZED_AGY)}` +
        `<animate attributeName="opacity" values="0;1;0" dur="3s" begin="${i}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;2.4 -3.2" dur="3s" begin="${i}s" repeatCount="indefinite"/></g>`,
    )
    .join('')
  const floor = 5.2 + OY
  return (
    `<ellipse cx="${OX + 9}" cy="${OY + 6.05}" rx="5.8" ry="0.48" fill="${AGY_CYAN}" opacity=".22"/>` +
    `<g transform="translate(0 ${floor})"><g>` +
    `<animateTransform attributeName="transform" type="scale" values="1 1;1 1.06;1 1" dur="3s" repeatCount="indefinite"/>` +
    `<g transform="translate(0 ${-floor + 0.75})">` +
    agyChassis(AGY_INDIGO, AGY_CYAN, AGY_CYAN, false) +
    px(8.5, -0.25, 1, 0.45, AGY_CYAN, 'opacity=".7"') +
    agyWing(1.1, 2.45, '#64748B', AGY_CYAN) +
    agyWing(15.0, 2.45, '#64748B', AGY_CYAN) +
    px(6, 2.35, 2, 0.42, AGY_CYAN) +
    px(10, 2.35, 2, 0.42, AGY_CYAN) +
    `</g></g></g>` +
    zs
  )
}

function agyVictory() {
  const d = 0.55
  const colors = [AGY_GOLD, AGY_CYAN, AGY_INDIGO, '#4ADE80', '#F472B6', AGY_EYE]
  const bits = [
    [-2.2, -1.8, -2.4, -2.0],
    [1.0, -3.2, -1.1, -2.4],
    [5.2, -3.7, -0.2, -2.8],
    [9.2, -3.8, 0.4, -3.1],
    [13.2, -3.6, 1.0, -2.7],
    [16.8, -3.2, 1.6, -2.3],
    [19.8, -1.8, 2.4, -1.8],
    [-1.2, 1.0, -2.3, 0.8],
    [18.8, 1.0, 2.3, 0.8],
  ]
  const confetti = bits
    .map(
      ([x, y, dx, dy], i) =>
        `<rect x="${x + OX}" y="${y + OY}" width="1.2" height=".7" fill="${colors[i % colors.length]}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;1;0" dur="1.35s" begin="${(i % 5) * 0.16}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${dx} ${dy};${dx * 1.25} ${dy + 2.4}" dur="1.35s" begin="${(i % 5) * 0.16}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const happyEye = cx => px(cx - 0.85, 2.25, 0.55, 0.42, AGY_EYE) + px(cx - 0.3, 1.82, 0.6, 0.45, AGY_EYE) + px(cx + 0.3, 2.25, 0.55, 0.42, AGY_EYE)
  const wave = (cx, from, to) =>
    `<animateTransform attributeName="transform" type="rotate" values="${from} ${cx + OX} ${2 + OY};${to} ${cx + OX} ${2 + OY};${from} ${cx + OX} ${2 + OY}" dur="${d}s" repeatCount="indefinite"/>`
  return (
    confetti +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -1.45;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    `<g>${wave(1.8, -14, 14)}${agyWing(0.8, 0.35, AGY_CYAN, AGY_GOLD)}</g>` +
    `<g>${wave(16.2, 14, -14)}${agyWing(15.3, 0.35, AGY_CYAN, AGY_GOLD)}</g>` +
    agyChassis(AGY_INDIGO, AGY_CYAN, AGY_GOLD) +
    happyEye(7) +
    happyEye(11) +
    px(7.6, 2.95, 2.8, 0.35, AGY_GOLD) +
    `<g>${agyThrusterFlame(AGY_GOLD, 0.3)}</g>` +
    `</g>` +
    `<ellipse cx="${OX + 9}" cy="${OY + 6.05}" rx="6.2" ry="0.52" fill="${AGY_CYAN}" opacity=".35"><animate attributeName="opacity" values=".45;.18;.45" dur="${d}s" repeatCount="indefinite"/></ellipse>`
  )
}

function agyUltra() {
  const d = 0.24
  const flames = [
    [1.2, 0.0, AURA_A],
    [4.0, 0.22, AURA_B],
    [6.8, 0.44, AGY_CYAN],
    [9.6, 0.11, AURA_B],
    [12.4, 0.33, AURA_A],
    [15.2, 0.55, AGY_CYAN],
    [2.6, 0.66, AURA_B],
    [14.0, 0.77, AURA_A],
  ]
    .map(
      ([x, b, c]) =>
        `<rect x="${x + OX}" y="${4.3 + OY}" width=".8" height="1.35" fill="${c}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.95;0" dur=".85s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;0 -5.6" dur=".85s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const bolt = (x, y, flip, b) => {
    const f = flip ? -1 : 1
    const pts = [
      [x, y],
      [x + 1.2 * f, y + 1.15],
      [x + 0.4 * f, y + 1.25],
      [x + 1.6 * f, y + 2.65],
    ]
      .map(([a, c]) => `${a + OX},${c + OY}`)
      .join(' ')
    return `<polyline points="${pts}" fill="none" stroke="${GLOW}" stroke-width=".35" opacity="0"><animate attributeName="opacity" values="0;1;0;0;1;0" dur="1.0s" begin="${b}s" repeatCount="indefinite"/></polyline>`
  }
  const speed = [0.6, 1.9, 3.3, 4.4]
    .map(
      (y, i) =>
        `<rect x="${OX - 4.8}" y="${y + OY}" width="3.8" height=".5" fill="${i % 2 ? AURA_B : AGY_CYAN}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur=".28s" begin="${i * 0.07}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1 0;-2.8 0" dur=".28s" begin="${i * 0.07}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const aura =
    `<ellipse cx="${9 + OX}" cy="${2.7 + OY}" rx="10.8" ry="4.2" fill="url(#agy_ua)">` +
    `<animate attributeName="rx" values="9.8;11.8;9.8" dur=".75s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values=".6;.98;.6" dur=".75s" repeatCount="indefinite"/></ellipse>`
  const hover = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.75;0 0" dur="${d}s" repeatCount="indefinite"/>`
  const superEye = x =>
    px(x - 0.3, 1.65, 2.6, 1.6, GLOW, 'opacity=".45"') +
    px(x, 1.9, 2, 1.1, '#FFFFFF') +
    `<rect x="${x + OX}" y="${1.9 + OY}" width="2" height="1.1" fill="${GLOW}" opacity="0"><animate attributeName="opacity" values="0;.9;0" dur=".55s" repeatCount="indefinite"/></rect>`
  return (
    aura +
    speed +
    flames +
    bolt(-2.4, -0.3, false, 0) +
    bolt(19.8, 0.1, true, 0.42) +
    `<ellipse cx="${OX + 9}" cy="${OY + 6.05}" rx="6.6" ry="0.55" fill="${AURA_B}" opacity=".42"/>` +
    `<g>${hover}` +
    `<g>${agyChassis(AGY_CHASSIS_HI, AURA_B, GLOW)}<animate attributeName="opacity" values="1;.88;1" dur=".38s" repeatCount="indefinite"/></g>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -0.45;0 0" dur="${d}s" repeatCount="indefinite"/>${agyWing(0.7, 1.45, AGY_CYAN, AURA_B)}</g>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 -0.45;0 0;0 -0.45" dur="${d}s" repeatCount="indefinite"/>${agyWing(15.4, 1.45, AGY_CYAN, AURA_B)}</g>` +
    superEye(6) +
    superEye(10) +
    `<g>${agyThrusterFlame(AURA_B, 0.22)}</g>` +
    `</g>`
  )
}

export function agyMascotSvg(mood, width = 84, height = 54) {
  const inner =
    mood === 'run'
      ? agyRun()
      : mood === 'tired'
        ? agyTired()
        : mood === 'victory'
          ? agyVictory()
          : mood === 'ultra'
            ? agyUltra()
            : agySleep()
  const defs =
    mood === 'ultra'
      ? `<defs><radialGradient id="agy_ua"><stop offset="0" stop-color="${AURA_B}" stop-opacity=".9"/><stop offset=".52" stop-color="${AURA_A}" stop-opacity=".55"/><stop offset="1" stop-color="${AGY_CYAN}" stop-opacity="0"/></radialGradient></defs>`
      : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 18" width="${width}" height="${height}" shape-rendering="crispEdges">${defs}<g transform="scale(1 2)">${inner}</g></svg>`
}

export function agyMascotAlt(mood) {
  return mood === 'ultra'
    ? 'Antigravity in Ultracode super mode: working at full power'
    : mood === 'run'
      ? 'Antigravity is flying: working'
      : mood === 'tired'
        ? 'Antigravity is tired and sweaty: stuck or error'
        : mood === 'victory'
          ? 'Antigravity jumps for joy: task finished'
          : 'Antigravity is asleep: idle, all good'
}

export function agyMascotGlyph(mood, tick = 0) {
  if (mood === 'ultra') return tick % 2 ? '⚡[◈⚡◈]⚡' : '✦[◈‿◈]✦'
  if (mood === 'run') return tick % 2 ? '[◈‿◈] ≡' : '≡ [◈ᴗ◈]'
  if (mood === 'tired') return tick % 2 ? '[◈_◈!]💦' : '[◈_◈!] 💦'
  if (mood === 'victory') return tick % 2 ? '✦[◈‿◈]✦ 🎉' : '✧[◈^◈]✧ ✨'
  return tick % 2 ? '[–‿–] zZ' : '[–‿–] Zz'
}

// Primary Antigravity progress tracker exports
export const mascotSvg = agyMascotSvg
export const mascotAlt = agyMascotAlt
export const mascotGlyph = agyMascotGlyph

// ---------- Claude Code Terracotta Critter (retained for claudeBar cross-agent widget) ----------

function head(color) {
  return px(3, 0, 12, 2, color)
}

function torso(color) {
  return px(3, 2, 12, 2, color)
}

function arms(color, row) {
  return px(1, row, 2, 1, color) + px(15, row, 2, 1, color)
}

function eyesOpen() {
  return px(5, 1, 1, 1, EYE) + px(12, 1, 1, 1, EYE)
}

function legs(color, cols, extra = '') {
  return cols.map(c => px(c, 4, 1, 1, color, extra)).join('')
}

function claudeRun() {
  const d = 0.32
  const speed = [1, 2.5, 4]
    .map(
      (y, i) =>
        `<rect x="${OX - 4}" y="${y + OY}" width="3" height=".6" fill="${LINE}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.9;0" dur=".45s" begin="${i * 0.15}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1 0;-2 0" dur=".45s" begin="${i * 0.15}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const bob = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -.6" dur="${d}s" calcMode="discrete" repeatCount="indefinite"/>`
  return (
    speed +
    `<g>${bob}` +
    head(BODY) +
    torso(BODY) +
    `<g>${blink('1;0', d)}${px(1, 1, 2, 1, BODY)}${px(15, 2, 2, 1, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${px(1, 2, 2, 1, BODY)}${px(15, 1, 2, 1, BODY)}</g>` +
    eyesOpen() +
    `</g>` +
    `<g>${blink('1;0', d)}${legs(BODY, [4, 11])}${px(6, 3.6, 1, 0.6, BODY)}${px(13, 3.6, 1, 0.6, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${legs(BODY, [6, 13])}${px(4, 3.6, 1, 0.6, BODY)}${px(11, 3.6, 1, 0.6, BODY)}</g>` +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

function claudeTired() {
  const d = 1.2
  const drops = [
    [2.2, -0.5, 0],
    [15.6, -0.2, 0.5],
    [16.4, 0.6, 0.95],
  ]
    .map(
      ([x, y, b]) =>
        `<rect x="${x + OX}" y="${y + OY}" width="1" height="1.2" fill="${SWEAT}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur="1s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${x > 9 ? 0.8 : -0.8} 3" dur="1s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  return (
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 .4;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    head(BODY_TIRED) +
    torso(BODY_TIRED) +
    arms(BODY_TIRED, 3) +
    px(5, 1.5, 1, 0.5, EYE) +
    px(12, 1.5, 1, 0.5, EYE) +
    `<rect x="${8.5 + OX}" y="${2.4 + OY}" width="1" height=".5" fill="${EYE}"><animate attributeName="height" values=".3;.8;.3" dur=".5s" repeatCount="indefinite"/></rect>` +
    `</g>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;.3 0;0 0;-.3 0;0 0" dur="${d}s" repeatCount="indefinite"/>${legs(BODY_TIRED, [4, 6, 11, 13])}</g>` +
    drops +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

function claudeSleep() {
  const zs = [0, 1, 2]
    .map(
      i =>
        `<g opacity="0">${zed(17 + OX, OY - 1.5, 2.2 + i * 0.8, ZED)}` +
        `<animate attributeName="opacity" values="0;1;0" dur="3s" begin="${i}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;2.5 -3.5" dur="3s" begin="${i}s" repeatCount="indefinite"/></g>`,
    )
    .join('')
  const floor = 5 + OY
  return (
    `<g transform="translate(0 ${floor})"><g>` +
    `<animateTransform attributeName="transform" type="scale" values="1 1;1 1.07;1 1" dur="3s" repeatCount="indefinite"/>` +
    `<g transform="translate(0 ${-floor + 1})">` +
    head(BODY) +
    torso(BODY) +
    arms(BODY, 3) +
    px(4.6, 1.55, 1.6, 0.35, EYE) +
    px(11.8, 1.55, 1.6, 0.35, EYE) +
    `</g></g></g>` +
    zs +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

function claudeVictory() {
  const d = 0.55
  const colors = ['#FFD54A', '#7CC8FF', '#8BE07B', '#FF8FB1', '#B79CFF', '#F3B79F']
  const bits = [
    [-2, -2, -2.5, -2],
    [1, -3.5, -1, -2.5],
    [5, -4, 0, -3],
    [9, -4, 0.5, -3.5],
    [13, -4, 1, -3],
    [17, -3.5, 1.5, -2.5],
    [20, -2, 2.5, -2],
    [-1, 1, -2.5, 1],
    [19, 1, 2.5, 1],
    [11, -3, -0.5, -3],
  ]
  const confetti = bits
    .map(
      ([x, y, dx, dy], i) =>
        `<rect x="${x + OX}" y="${y + OY}" width="1.3" height=".7" fill="${colors[i % colors.length]}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;1;0" dur="1.4s" begin="${(i % 5) * 0.18}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${dx} ${dy};${dx * 1.3} ${dy + 2.5}" dur="1.4s" begin="${(i % 5) * 0.18}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const happyEye = cx => px(cx - 0.75, 1.3, 0.5, 0.4, EYE) + px(cx - 0.25, 0.85, 0.5, 0.45, EYE) + px(cx + 0.25, 1.3, 0.5, 0.4, EYE)
  const wave = (cx, from, to) =>
    `<animateTransform attributeName="transform" type="rotate" values="${from} ${cx + OX} ${2 + OY};${to} ${cx + OX} ${2 + OY};${from} ${cx + OX} ${2 + OY}" dur="${d}s" repeatCount="indefinite"/>`
  return (
    confetti +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -1.8;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    `<g>${wave(2, -12, 12)}${px(1.3, -1.8, 1.5, 3, BODY)}</g>` +
    `<g>${wave(16, 12, -12)}${px(15.2, -1.8, 1.5, 3, BODY)}</g>` +
    head(BODY) +
    torso(BODY) +
    happyEye(5.5) +
    happyEye(12.5) +
    px(7.4, 2.25, 3.2, 0.4, EYE) +
    px(7.9, 2.65, 2.2, 0.35, EYE) +
    legs(BODY, [4, 6, 11, 13]) +
    `</g>` +
    `<rect x="${3 + OX}" y="${5.2 + OY}" width="12" height=".5" fill="#000" opacity=".2"><animate attributeName="opacity" values=".25;.1;.25" dur="${d}s" repeatCount="indefinite"/></rect>`
  )
}

export function claudeMascotSvg(mood, width = 84, height = 54) {
  const inner =
    mood === 'run'
      ? claudeRun()
      : mood === 'tired'
        ? claudeTired()
        : mood === 'victory'
          ? claudeVictory()
          : claudeSleep()
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 18" width="${width}" height="${height}" shape-rendering="crispEdges"><g transform="scale(1 2)">${inner}</g></svg>`
}

export function claudeMascotAlt(mood) {
  return mood === 'ultra'
    ? 'Claude in Ultracode super mode: working at full power'
    : mood === 'run'
      ? 'Claude is running: working'
      : mood === 'tired'
        ? 'Claude is tired and sweaty: stuck or error'
        : mood === 'victory'
          ? 'Claude jumps for joy: task finished'
          : 'Claude is asleep: idle, all good'
}

export function claudeBarSvg(pct, isBad, isWorking, w = 260, h = 12) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0))
  const fill = Math.max(clamped > 0 ? h : 0, Math.round((clamped / 100) * w))
  const c1 = isBad ? RED : '#D77757'
  const c2 = isBad ? RED_HI : '#F59E0B'
  const uid = `cb_${w}_${h}_${clamped}_${isBad ? 1 : 0}`
  const shimmer =
    isWorking && !isBad && fill > 0
      ? `<rect x="-60" y="0" width="60" height="${h}" fill="url(#cs_${uid})" clip-path="url(#cc_${uid})"><animate attributeName="x" from="-60" to="${fill}" dur="1.5s" repeatCount="indefinite"/></rect>`
      : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">` +
    `<defs><linearGradient id="cg_${uid}" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="cs_${uid}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="cc_${uid}"><rect width="${fill}" height="${h}" rx="${h / 2}"/></clipPath></defs>` +
    `<rect width="${w}" height="${h}" rx="${h / 2}" fill="#D77757" fill-opacity=".2"/>` +
    (fill > 0 ? `<rect width="${fill}" height="${h}" rx="${h / 2}" fill="url(#cg_${uid})"/>` : '') +
    shimmer +
    `</svg>`
  )
}

export function barSvg(pct, isBad, isWorking, isUltra = false, isTeam = false, w = 300, h = 16) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0))
  const fill = Math.max(clamped > 0 ? h : 0, Math.round((clamped / 100) * w))
  const c1 = isBad ? RED : isTeam ? BLUE : isUltra ? '#9B5CFF' : GREEN
  const c2 = isBad ? RED_HI : isTeam ? (isUltra ? '#A855F7' : BLUE_HI) : isUltra ? '#FFC94A' : GREEN_HI
  const uid = `b_${w}_${h}_${clamped}_${isBad ? 1 : 0}_${isUltra ? 1 : 0}_${isTeam ? 1 : 0}`
  const sparks =
    isUltra && !isBad && fill > 0
      ? [0, 0.3, 0.6, 0.9]
          .map(
            b =>
              `<rect y="${h / 2 - 1.5}" width="3" height="3" fill="#FFFFFF" opacity="0" clip-path="url(#c_${uid})"><animate attributeName="x" from="0" to="${fill}" dur="1.2s" begin="${b}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;0" dur="1.2s" begin="${b}s" repeatCount="indefinite"/></rect>`,
          )
          .join('')
      : ''
  const shimmer =
    (isWorking && !isBad && fill > 0
      ? `<rect x="-60" y="0" width="60" height="${h}" fill="url(#s_${uid})" clip-path="url(#c_${uid})"><animate attributeName="x" from="-60" to="${fill}" dur="${isUltra ? 0.7 : 1.6}s" repeatCount="indefinite"/></rect>`
      : '') + sparks
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">` +
    `<defs><linearGradient id="g_${uid}" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="s_${uid}" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="c_${uid}"><rect width="${fill}" height="${h}" rx="${h / 2}"/></clipPath></defs>` +
    `<rect width="${w}" height="${h}" rx="${h / 2}" fill="#888" fill-opacity=".25"/>` +
    (fill > 0 ? `<rect width="${fill}" height="${h}" rx="${h / 2}" fill="url(#g_${uid})"/>` : '') +
    shimmer +
    `</svg>`
  )
}
