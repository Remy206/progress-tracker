// The Claude Code pixel critter from the welcome screen, animated beside the bar.
//   ▐▛███▜▌      decoded into an 18 x 6 pixel grid:
//  ▝▜█████▛▘     rows 0-1 head (eyes at x5 and x12, row 1), row 2 arms (x1..x16),
//    ▘▘ ▝▝       row 3 body, row 4 legs at x4, x6, x11, x13.
// Terminal quadrant pixels are twice as tall as wide, so the drawing is scaled 1 x 2.
// run = working, tired = stuck or error (red), sleep = idle.
export type MascotMood = 'run' | 'tired' | 'sleep' | 'victory' | 'ultra'

const BODY = '#D77757'
const BODY_TIRED = '#E2553F'
const EYE = '#000000'
const SWEAT = '#7CC8FF'
const ZED = '#F3B79F'
const LINE = '#D77757'

const OX = 5 // grid offset inside the view, leaves room for speed lines and Z's
const OY = 2.3 // optical vertical centering inside 28x18 viewBox so mascot aligns cleanly with bar track

function px(x: number, y: number, w: number, h: number, fill: string, extra = ''): string {
  return `<rect x="${x + OX}" y="${y + OY}" width="${w}" height="${h}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`
}

function blink(values: string, dur: number, begin = 0): string {
  return `<animate attributeName="opacity" values="${values}" dur="${dur}s" begin="${begin}s" calcMode="discrete" repeatCount="indefinite"/>`
}

function head(color: string): string {
  return px(3, 0, 12, 2, color)
}

function torso(color: string): string {
  return px(3, 2, 12, 2, color)
}

function arms(color: string, row: number): string {
  return px(1, row, 2, 1, color) + px(15, row, 2, 1, color)
}

function eyesOpen(): string {
  return px(5, 1, 1, 1, EYE) + px(12, 1, 1, 1, EYE)
}

function legs(color: string, cols: number[], extra = ''): string {
  return cols.map(c => px(c, 4, 1, 1, color, extra)).join('')
}

function run(): string {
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
    // arms pump: one up, one level, swapping each step
    `<g>${blink('1;0', d)}${px(1, 1, 2, 1, BODY)}${px(15, 2, 2, 1, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${px(1, 2, 2, 1, BODY)}${px(15, 1, 2, 1, BODY)}</g>` +
    eyesOpen() +
    `</g>` +
    // legs alternate pairs
    `<g>${blink('1;0', d)}${legs(BODY, [4, 11])}${px(6, 3.6, 1, 0.6, BODY)}${px(13, 3.6, 1, 0.6, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${legs(BODY, [6, 13])}${px(4, 3.6, 1, 0.6, BODY)}${px(11, 3.6, 1, 0.6, BODY)}</g>` +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

function tired(): string {
  const d = 1.2
  const drops = [
    [2.2, -0.5, 0],
    [15.6, -0.2, 0.5],
    [16.4, 0.6, 0.95],
  ]
    .map(
      ([x, y, b]) =>
        `<rect x="${x! + OX}" y="${y! + OY}" width="1" height="1.2" fill="${SWEAT}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur="1s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${x! > 9 ? 0.8 : -0.8} 3" dur="1s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  return (
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 .4;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    head(BODY_TIRED) +
    torso(BODY_TIRED) +
    // droopy arms hang a row lower
    arms(BODY_TIRED, 3) +
    // half-closed eyes
    px(5, 1.5, 1, 0.5, EYE) +
    px(12, 1.5, 1, 0.5, EYE) +
    // panting mouth
    `<rect x="${8.5 + OX}" y="${2.4 + OY}" width="1" height=".5" fill="${EYE}"><animate attributeName="height" values=".3;.8;.3" dur=".5s" repeatCount="indefinite"/></rect>` +
    `</g>` +
    // wobbly legs
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;.3 0;0 0;-.3 0;0 0" dur="${d}s" repeatCount="indefinite"/>${legs(BODY_TIRED, [4, 6, 11, 13])}</g>` +
    drops +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

function zed(x: number, y: number, s: number): string {
  // pixel "Z", s x s
  const t = s / 3
  return (
    `<rect x="${x}" y="${y}" width="${s}" height="${t}" fill="${ZED}"/>` +
    `<rect x="${x + t}" y="${y + t}" width="${t}" height="${t}" fill="${ZED}"/>` +
    `<rect x="${x}" y="${y + 2 * t}" width="${s}" height="${t}" fill="${ZED}"/>`
  )
}

function sleep(): string {
  const zs = [0, 1, 2]
    .map(
      i =>
        `<g opacity="0">${zed(17 + OX, OY - 1.5, 2.2 + i * 0.8)}` +
        `<animate attributeName="opacity" values="0;1;0" dur="3s" begin="${i}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;2.5 -3.5" dur="3s" begin="${i}s" repeatCount="indefinite"/></g>`,
    )
    .join('')
  // Sits down: legs tucked, body one pixel lower, breathing from the floor.
  const floor = 5 + OY
  return (
    `<g transform="translate(0 ${floor})"><g>` +
    `<animateTransform attributeName="transform" type="scale" values="1 1;1 1.07;1 1" dur="3s" repeatCount="indefinite"/>` +
    `<g transform="translate(0 ${-floor + 1})">` +
    head(BODY) +
    torso(BODY) +
    arms(BODY, 3) +
    // closed eyes: thin lines
    px(4.6, 1.55, 1.6, 0.35, EYE) +
    px(11.8, 1.55, 1.6, 0.35, EYE) +
    `</g></g></g>` +
    zs +
    px(3, 5.2, 12, 0.5, '#000', 'opacity=".2"')
  )
}

// Ultracode, the super mode: a pulsing violet-gold aura, rising energy, crackling sparks,
// glowing eyes and a faster run.
const AURA_A = '#9B5CFF'
const AURA_B = '#FFC94A'
const GLOW = '#7FF3FF'

function ultra(): string {
  const d = 0.22
  const flames = [
    [1, 0.0, AURA_A],
    [4, 0.25, AURA_B],
    [7, 0.5, AURA_A],
    [10, 0.12, AURA_B],
    [13, 0.38, AURA_A],
    [16, 0.62, AURA_B],
    [2.5, 0.75, AURA_B],
    [14.5, 0.88, AURA_A],
  ]
    .map(
      ([x, b, c]) =>
        `<rect x="${(x as number) + OX}" y="${4 + OY}" width=".8" height="1.4" fill="${c}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.95;0" dur=".9s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;0 -6" dur=".9s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const bolt = (x: number, y: number, flip: boolean, b: number) => {
    const f = flip ? -1 : 1
    const pts = [
      [x, y],
      [x + 1.2 * f, y + 1.2],
      [x + 0.4 * f, y + 1.3],
      [x + 1.6 * f, y + 2.8],
    ]
      .map(([a, c]) => `${a! + OX},${c! + OY}`)
      .join(' ')
    return `<polyline points="${pts}" fill="none" stroke="${GLOW}" stroke-width=".35" opacity="0"><animate attributeName="opacity" values="0;1;0;0;1;0" dur="1.1s" begin="${b}s" repeatCount="indefinite"/></polyline>`
  }
  const speed = [0.5, 2, 3.5, 4.6]
    .map(
      (y, i) =>
        `<rect x="${OX - 5}" y="${y + OY}" width="4" height=".5" fill="${i % 2 ? AURA_B : AURA_A}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur=".3s" begin="${i * 0.08}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1 0;-3 0" dur=".3s" begin="${i * 0.08}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const aura =
    `<ellipse cx="${9 + OX}" cy="${2.6 + OY}" rx="11" ry="4.4" fill="url(#ua)">` +
    `<animate attributeName="rx" values="10;12;10" dur=".8s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values=".55;.95;.55" dur=".8s" repeatCount="indefinite"/></ellipse>`
  const bob = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -.7" dur="${d}s" calcMode="discrete" repeatCount="indefinite"/>`
  const eye = (x: number) =>
    px(x - 0.3, 0.7, 1.6, 1.6, GLOW, 'opacity=".45"') +
    px(x, 1, 1, 1, '#FFFFFF') +
    `<rect x="${x + OX}" y="${1 + OY}" width="1" height="1" fill="${GLOW}" opacity="0"><animate attributeName="opacity" values="0;1;0" dur=".6s" repeatCount="indefinite"/></rect>`
  return (
    aura +
    speed +
    flames +
    bolt(-2.5, -0.5, false, 0) +
    bolt(20, 0, true, 0.45) +
    `<g>${bob}` +
    `<g>${head(BODY)}${torso(BODY)}<animate attributeName="opacity" values="1;.85;1" dur=".4s" repeatCount="indefinite"/></g>` +
    `<g>${blink('1;0', d)}${px(1, 1, 2, 1, BODY)}${px(15, 2, 2, 1, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${px(1, 2, 2, 1, BODY)}${px(15, 1, 2, 1, BODY)}</g>` +
    eye(5) +
    eye(12) +
    `</g>` +
    `<g>${blink('1;0', d)}${legs(BODY, [4, 11])}${px(6, 3.6, 1, 0.6, BODY)}${px(13, 3.6, 1, 0.6, BODY)}</g>` +
    `<g opacity="0">${blink('0;1', d)}${legs(BODY, [6, 13])}${px(4, 3.6, 1, 0.6, BODY)}${px(11, 3.6, 1, 0.6, BODY)}</g>` +
    px(3, 5.2, 12, 0.5, AURA_A, 'opacity=".35"')
  )
}

// Task finished: jumps with both arms up, happy ^ ^ eyes, open smile, pixel confetti.
function victory(): string {
  const d = 0.55
  const colors = ['#FFD54A', '#7CC8FF', '#8BE07B', '#FF8FB1', '#B79CFF', '#F3B79F']
  const bits: [number, number, number, number][] = [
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
  const happyEye = (cx: number) => px(cx - 0.75, 1.3, 0.5, 0.4, EYE) + px(cx - 0.25, 0.85, 0.5, 0.45, EYE) + px(cx + 0.25, 1.3, 0.5, 0.4, EYE)
  const wave = (cx: number, from: number, to: number) =>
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

// Model tier: each Claude model adds one upgrade on the critter, by power.
// haiku = sprout, sonnet = blue headband, opus = gold crown, fable = crown + royal cape + sparkles.
export type Tier = '' | 'haiku' | 'sonnet' | 'opus' | 'fable'
let currentTier: Tier = ''
export function setMascotTier(t: Tier): void {
  currentTier = t
}
export function getMascotTier(): Tier {
  return currentTier
}
export function tierOf(model: string): Tier {
  const m = (model || '').toLowerCase()
  if (/fable|mythos/.test(m)) return 'fable'
  if (/opus/.test(m)) return 'opus'
  if (/sonnet/.test(m)) return 'sonnet'
  if (/haiku/.test(m)) return 'haiku'
  return ''
}
export const TIER_NAME: Record<Tier, string> = { '': '', haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' }
const GOLD = '#FFD54A'
const GOLD_DK = '#C99A16'
const CAPE = '#7C3AED'
const CAPE_HI = '#A78BFA'

// Same motion as the body in each mood, so the accessory stays on the head.
function follow(mood: MascotMood): string {
  if (mood === 'run') return `<animateTransform attributeName="transform" type="translate" values="0 0;0 -.6" dur=".32s" calcMode="discrete" repeatCount="indefinite"/>`
  if (mood === 'ultra') return `<animateTransform attributeName="transform" type="translate" values="0 0;0 -.7" dur=".22s" calcMode="discrete" repeatCount="indefinite"/>`
  if (mood === 'victory') return `<animateTransform attributeName="transform" type="translate" values="0 0;0 -1.8;0 0" dur=".55s" repeatCount="indefinite"/>`
  if (mood === 'tired') return `<animateTransform attributeName="transform" type="translate" values="0 0;0 .4;0 0" dur="1.2s" repeatCount="indefinite"/>`
  return ''
}

function crown(gem: string): string {
  return (
    px(5.5, -0.55, 7, 0.55, GOLD) +
    px(5.5, -1.15, 1, 0.6, GOLD) +
    px(8.5, -1.35, 1, 0.8, GOLD) +
    px(11.5, -1.15, 1, 0.6, GOLD) +
    px(5.5, -0.15, 7, 0.15, GOLD_DK) +
    px(8.6, -0.45, 0.8, 0.3, gem)
  )
}

// Fable's royal cape, drawn behind the body.
function tierBack(tier: Tier, mood: MascotMood): string {
  if (tier !== 'fable') return ''
  const dy = mood === 'sleep' ? 1 : 0
  const flap =
    mood === 'run' || mood === 'ultra' || mood === 'victory'
      ? `<animate attributeName="width" values="14;15.2;14" dur=".5s" repeatCount="indefinite"/>`
      : ''
  return (
    `<g transform="translate(0 ${dy})"><g>${follow(mood)}` +
    `<rect x="${1.4 + OX}" y="${0.7 + OY}" width="14" height="${mood === 'sleep' ? 2.9 : 3.3}" fill="${CAPE}">${flap}</rect>` +
    px(1.4, 0.7, 15.2, 0.4, CAPE_HI) +
    `</g></g>`
  )
}

function tierFront(tier: Tier, mood: MascotMood): string {
  if (!tier) return ''
  const dy = mood === 'sleep' ? 1 : 0
  let a = ''
  if (tier === 'haiku') {
    // a small sprout: light and quick
    a = px(8.8, -0.9, 0.4, 0.9, '#4ADE80') + px(9.2, -1.2, 1.1, 0.45, '#86EFAC') + px(7.7, -1.0, 1.1, 0.4, '#4ADE80')
  } else if (tier === 'sonnet') {
    // a blue headband, its tails moving in the wind
    const wave = mood === 'sleep' ? '' : `<animateTransform attributeName="transform" type="translate" values="0 0;0 .25;0 0" dur=".4s" repeatCount="indefinite"/>`
    a = px(3, 0.15, 12, 0.4, '#3B82F6') + `<g>${wave}${px(15, 0.2, 1.8, 0.3, '#60A5FA')}${px(16.6, 0.45, 1.2, 0.25, '#93C5FD')}</g>`
  } else if (tier === 'opus') {
    a = crown('#EF4444')
  } else {
    // fable: violet-gem crown + twinkling sparkles
    const sp = ([
      [-1.5, -0.5, 0],
      [18.8, 0.5, 0.5],
      [9, -2.4, 1],
    ] as const)
      .map(
        ([x, y, b]) =>
          `<rect x="${x + OX}" y="${y + OY}" width=".8" height=".5" fill="${GOLD}" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="1.5s" begin="${b}s" repeatCount="indefinite"/></rect>`,
      )
      .join('')
    a = crown(CAPE_HI) + sp
  }
  return `<g transform="translate(0 ${dy})"><g>${follow(mood)}${a}</g></g>`
}

export function mascotSvg(mood: MascotMood, tier: Tier = currentTier): string {
  const body = mood === 'run' ? run() : mood === 'tired' ? tired() : mood === 'victory' ? victory() : mood === 'ultra' ? ultra() : sleep()
  const inner = tierBack(tier, mood) + body + tierFront(tier, mood)
  const defs =
    mood === 'ultra'
      ? `<defs><radialGradient id="ua"><stop offset="0" stop-color="${AURA_B}" stop-opacity=".9"/><stop offset=".55" stop-color="${AURA_A}" stop-opacity=".55"/><stop offset="1" stop-color="${AURA_A}" stop-opacity="0"/></radialGradient></defs>`
      : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 18" width="84" height="54" shape-rendering="crispEdges">${defs}<g transform="scale(1 2)">${inner}</g></svg>`
}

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
const ZED_AGY = '#7DD3FC'
const AGY_OY = 1.9 // optical vertical centering of Antigravity bot inside 28x18 viewBox

function agyR(gx: number, gy: number, gw: number, gh: number, fill: string, extra = ''): string {
  return `<rect x="${OX + gx}" y="${AGY_OY + gy}" width="${gw}" height="${gh}" fill="${fill}"${extra ? ` ${extra}` : ''}/>`
}

function agyChassis(bodyColor: string, trimColor: string, visorGlow = trimColor, withAntenna = true): string {
  const antenna = withAntenna
    ? agyR(8.5, -0.5, 1, 0.7, trimColor) + agyR(8.5, -0.8, 1, 0.35, AGY_EYE, 'opacity=".9"')
    : ''
  return (
    antenna +
    agyR(5, 0.2, 8, 0.7, trimColor) +
    agyR(4, 0.75, 10, 0.3, bodyColor) +
    agyR(3, 0.95, 12, 3.3, bodyColor) +
    agyR(4, 1.35, 10, 2.25, AGY_VISOR) +
    agyR(4.5, 1.4, 9, 0.22, visorGlow, 'opacity=".45"') +
    agyR(4, 4.2, 10, 0.28, bodyColor === AGY_TIRED ? '#991B1B' : '#312E81') +
    agyR(5.5, 4.45, 7, 0.65, AGY_DEEP)
  )
}

function agyWing(x: number, y: number, color: string, hiColor: string): string {
  return agyR(x, y, 1.9, 1.75, color) + agyR(x, y, 1.9, 0.45, hiColor)
}

function agyEyesBlink(): string {
  return (
    `<g>` +
    agyR(6, 1.9, 2, 1.1, AGY_EYE) +
    agyR(10, 1.9, 2, 1.1, AGY_EYE) +
    `<animate attributeName="opacity" values="1;1;1;1;0.15;1" keyTimes="0;0.45;0.7;0.88;0.92;1" dur="3.4s" repeatCount="indefinite"/>` +
    `</g>`
  )
}

function agyThrusterFlame(color: string, dur = 0.36): string {
  return (
    agyR(6.8, 5.1, 4.4, 0.45, color, 'opacity=".85"') +
    agyR(7.6, 5.45, 2.8, 0.35, AGY_EYE, 'opacity=".75"') +
    `<animate attributeName="opacity" values=".55;1;.55" dur="${dur}s" repeatCount="indefinite"/>`
  )
}

function agyHalo(color: string, dur = 1.1): string {
  return (
    `<ellipse cx="${OX + 9}" cy="${AGY_OY + 6.05}" rx="6" ry="0.52" fill="${color}" opacity=".38">` +
    `<animate attributeName="rx" values="5.2;6.6;5.2" dur="${dur}s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values=".25;.5;.25" dur="${dur}s" repeatCount="indefinite"/>` +
    `</ellipse>`
  )
}

function agyRun(): string {
  const d = 0.85
  const streaks = [1.1, 2.4, 3.8]
    .map(
      (y, i) =>
        `<rect x="${OX - 4.4}" y="${y + AGY_OY}" width="3.2" height=".55" fill="${i === 1 ? AGY_INDIGO : AGY_CYAN}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.9;0" dur=".48s" begin="${i * 0.16}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1.2 0;-2.2 0" dur=".48s" begin="${i * 0.16}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const hover = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.65;0 0" dur="${d}s" repeatCount="indefinite"/>`
  const antennaPulse = `<rect x="${OX + 8.3}" y="${AGY_OY - 0.9}" width="1.4" height="0.5" fill="${AGY_GOLD}" opacity=".4"><animate attributeName="opacity" values=".3;1;.3" dur=".7s" repeatCount="indefinite"/></rect>`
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

function agyTired(): string {
  const d = 1.15
  const drops: [number, number, number][] = [
    [2.1, -0.3, 0],
    [15.4, 0.0, 0.45],
    [16.3, 0.7, 0.88],
  ]
  const dropsSvg = drops
    .map(
      ([x, y, b]) =>
        `<rect x="${x + OX}" y="${y + AGY_OY}" width="0.95" height="1.15" fill="${SWEAT}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur="1s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${x > 9 ? 0.8 : -0.8} 3.1" dur="1s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const spark =
    `<rect x="${OX + 15.8}" y="${AGY_OY + 0.1}" width="1.1" height="0.6" fill="${AGY_GOLD}" opacity="0">` +
    `<animate attributeName="opacity" values="0;1;0;0;1;0" dur="1.1s" repeatCount="indefinite"/>` +
    `</rect>`
  return (
    agyHalo('#EF4444', 1.2) +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 .42;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;.32 0;0 0;-.32 0;0 0" dur=".7s" repeatCount="indefinite"/>` +
    agyChassis(AGY_TIRED, AGY_ALERT, AGY_TIRED_TRIM) +
    agyWing(0.8, 2.35, AGY_TIRED, AGY_ALERT) +
    agyWing(15.3, 2.35, AGY_TIRED, AGY_ALERT) +
    agyR(6, 2.45, 2, 0.48, AGY_EYE) +
    agyR(10, 2.45, 2, 0.48, AGY_EYE) +
    `<rect x="${8.1 + OX}" y="${2.95 + AGY_OY}" width="1.8" height=".4" fill="${AGY_ALERT}"><animate attributeName="height" values=".25;.6;.25" dur=".5s" repeatCount="indefinite"/></rect>` +
    `</g></g>` +
    spark +
    dropsSvg
  )
}

function agyZed(x: number, y: number, s: number): string {
  const t = s / 3
  return (
    `<rect x="${x}" y="${y}" width="${s}" height="${t}" fill="${ZED_AGY}"/>` +
    `<rect x="${x + t}" y="${y + t}" width="${t}" height="${t}" fill="${ZED_AGY}"/>` +
    `<rect x="${x}" y="${y + 2 * t}" width="${s}" height="${t}" fill="${ZED_AGY}"/>`
  )
}

function agySleep(): string {
  const zs = [0, 1, 2]
    .map(
      i =>
        `<g opacity="0">${agyZed(16.8 + OX, AGY_OY - 1.3, 2.1 + i * 0.75)}` +
        `<animate attributeName="opacity" values="0;1;0" dur="3s" begin="${i}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;2.4 -3.2" dur="3s" begin="${i}s" repeatCount="indefinite"/></g>`,
    )
    .join('')
  const floor = 5.2 + AGY_OY
  return (
    `<ellipse cx="${OX + 9}" cy="${AGY_OY + 6.05}" rx="5.8" ry="0.48" fill="${AGY_CYAN}" opacity=".22"/>` +
    `<g transform="translate(0 ${floor})"><g>` +
    `<animateTransform attributeName="transform" type="scale" values="1 1;1 1.06;1 1" dur="3s" repeatCount="indefinite"/>` +
    `<g transform="translate(0 ${-floor + 0.75})">` +
    agyChassis(AGY_INDIGO, AGY_CYAN, AGY_CYAN, false) +
    agyR(8.5, -0.25, 1, 0.45, AGY_CYAN, 'opacity=".7"') +
    agyWing(1.1, 2.45, '#64748B', AGY_CYAN) +
    agyWing(15.0, 2.45, '#64748B', AGY_CYAN) +
    agyR(6, 2.35, 2, 0.42, AGY_CYAN) +
    agyR(10, 2.35, 2, 0.42, AGY_CYAN) +
    `</g></g></g>` +
    zs
  )
}

function agyVictory(): string {
  const d = 0.55
  const colors = [AGY_GOLD, AGY_CYAN, AGY_INDIGO, '#4ADE80', '#F472B6', AGY_EYE]
  const bits: [number, number, number, number][] = [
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
        `<rect x="${x + OX}" y="${y + AGY_OY}" width="1.2" height=".7" fill="${colors[i % colors.length]}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;1;0" dur="1.35s" begin="${(i % 5) * 0.16}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;${dx} ${dy};${dx * 1.25} ${dy + 2.4}" dur="1.35s" begin="${(i % 5) * 0.16}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const happyEye = (cx: number) =>
    agyR(cx - 0.85, 2.25, 0.55, 0.42, AGY_EYE) +
    agyR(cx - 0.3, 1.82, 0.6, 0.45, AGY_EYE) +
    agyR(cx + 0.3, 2.25, 0.55, 0.42, AGY_EYE)
  const wave = (cx: number, from: number, to: number) =>
    `<animateTransform attributeName="transform" type="rotate" values="${from} ${cx + OX} ${2 + AGY_OY};${to} ${cx + OX} ${2 + AGY_OY};${from} ${cx + OX} ${2 + AGY_OY}" dur="${d}s" repeatCount="indefinite"/>`
  return (
    confetti +
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -1.45;0 0" dur="${d}s" repeatCount="indefinite"/>` +
    `<g>${wave(1.8, -14, 14)}${agyWing(0.8, 0.35, AGY_CYAN, AGY_GOLD)}</g>` +
    `<g>${wave(16.2, 14, -14)}${agyWing(15.3, 0.35, AGY_CYAN, AGY_GOLD)}</g>` +
    agyChassis(AGY_INDIGO, AGY_CYAN, AGY_GOLD) +
    happyEye(7) +
    happyEye(11) +
    agyR(7.6, 2.95, 2.8, 0.35, AGY_GOLD) +
    `<g>${agyThrusterFlame(AGY_GOLD, 0.3)}</g>` +
    `</g>` +
    `<ellipse cx="${OX + 9}" cy="${AGY_OY + 6.05}" rx="6.2" ry="0.52" fill="${AGY_CYAN}" opacity=".35"><animate attributeName="opacity" values=".45;.18;.45" dur="${d}s" repeatCount="indefinite"/></ellipse>`
  )
}

function agyUltra(): string {
  const d = 0.24
  const flames: [number, number, string][] = [
    [1.2, 0.0, AURA_A],
    [4.0, 0.22, AURA_B],
    [6.8, 0.44, AGY_CYAN],
    [9.6, 0.11, AURA_B],
    [12.4, 0.33, AURA_A],
    [15.2, 0.55, AGY_CYAN],
    [2.6, 0.66, AURA_B],
    [14.0, 0.77, AURA_A],
  ]
  const flamesSvg = flames
    .map(
      ([x, b, c]) =>
        `<rect x="${x + OX}" y="${4.3 + AGY_OY}" width=".8" height="1.35" fill="${c}" opacity="0">` +
        `<animate attributeName="opacity" values="0;.95;0" dur=".85s" begin="${b}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="0 0;0 -5.6" dur=".85s" begin="${b}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const bolt = (x: number, y: number, flip: boolean, b: number) => {
    const f = flip ? -1 : 1
    const pts = [
      [x, y],
      [x + 1.2 * f, y + 1.15],
      [x + 0.4 * f, y + 1.25],
      [x + 1.6 * f, y + 2.65],
    ]
      .map(([a, c]) => `${a! + OX},${c! + AGY_OY}`)
      .join(' ')
    return `<polyline points="${pts}" fill="none" stroke="${GLOW}" stroke-width=".35" opacity="0"><animate attributeName="opacity" values="0;1;0;0;1;0" dur="1.0s" begin="${b}s" repeatCount="indefinite"/></polyline>`
  }
  const speed = [0.6, 1.9, 3.3, 4.4]
    .map(
      (y, i) =>
        `<rect x="${OX - 4.8}" y="${y + AGY_OY}" width="3.8" height=".5" fill="${i % 2 ? AURA_B : AGY_CYAN}" opacity="0">` +
        `<animate attributeName="opacity" values="0;1;0" dur=".28s" begin="${i * 0.07}s" repeatCount="indefinite"/>` +
        `<animateTransform attributeName="transform" type="translate" values="1 0;-2.8 0" dur=".28s" begin="${i * 0.07}s" repeatCount="indefinite"/></rect>`,
    )
    .join('')
  const aura =
    `<ellipse cx="${9 + OX}" cy="${2.7 + AGY_OY}" rx="10.8" ry="4.2" fill="url(#agy_ua)">` +
    `<animate attributeName="rx" values="9.8;11.8;9.8" dur=".75s" repeatCount="indefinite"/>` +
    `<animate attributeName="opacity" values=".6;.98;.6" dur=".75s" repeatCount="indefinite"/></ellipse>`
  const hover = `<animateTransform attributeName="transform" type="translate" values="0 0;0 -0.75;0 0" dur="${d}s" repeatCount="indefinite"/>`
  const superEye = (x: number) =>
    agyR(x - 0.3, 1.65, 2.6, 1.6, GLOW, 'opacity=".45"') +
    agyR(x, 1.9, 2, 1.1, '#FFFFFF') +
    `<rect x="${x + OX}" y="${1.9 + AGY_OY}" width="2" height="1.1" fill="${GLOW}" opacity="0"><animate attributeName="opacity" values="0;.9;0" dur=".55s" repeatCount="indefinite"/></rect>`
  return (
    aura +
    speed +
    flamesSvg +
    bolt(-2.4, -0.3, false, 0) +
    bolt(19.8, 0.1, true, 0.42) +
    `<ellipse cx="${OX + 9}" cy="${AGY_OY + 6.05}" rx="6.6" ry="0.55" fill="${AURA_B}" opacity=".42"/>` +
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

// Antigravity levitating pixel sprite (cyan-indigo body + visor + gravity halo, all 5 animated states).
export function agyMascotSvg(mood: MascotMood): string {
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 18" width="84" height="54" shape-rendering="crispEdges">${defs}<g transform="scale(1 2)">${inner}</g></svg>`
}

export function agyMascotAlt(mood: MascotMood): string {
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

export function agyMascotGlyph(mood: MascotMood, frame = 0): string {
  if (mood === 'ultra') return frame % 2 === 0 ? '⚡[◈⚡◈]⚡' : '✦[◈‿◈]✦'
  if (mood === 'tired') return frame % 2 === 0 ? '[◈_◈!]💦' : '[◈_◈!] 💦'
  if (mood === 'victory') return frame % 2 === 0 ? '✦[◈‿◈]✦ 🎉' : '✧[◈^◈]✧ ✨'
  if (mood === 'sleep') return frame % 2 === 0 ? '[–‿–] zZ' : '[–‿–] Zz'
  return frame % 2 === 0 ? '[◈‿◈] ≡' : '≡ [◈ᴗ◈]'
}

export function agyBarSvg(pct: number, isBad: boolean, isWorking: boolean, w = 320, h = 14): string {
  const fill = Math.max(pct > 0 ? h : 0, Math.round((pct / 100) * w))
  const c1 = isBad ? '#EF4444' : '#0EA5E9'
  const c2 = isBad ? '#F87171' : '#818CF8'
  const shimmer =
    isWorking && !isBad && fill > 0
      ? `<rect x="-60" y="0" width="60" height="${h}" fill="url(#as)" clip-path="url(#ac)"><animate attributeName="x" from="-60" to="${fill}" dur="1.5s" repeatCount="indefinite"/></rect>`
      : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" preserveAspectRatio="none">` +
    `<defs><linearGradient id="ag" x1="0" x2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>` +
    `<linearGradient id="as" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="ac"><rect width="${fill}" height="${h}" rx="${h / 2}"/></clipPath></defs>` +
    `<rect width="${w}" height="${h}" rx="${h / 2}" fill="#38BDF8" fill-opacity=".18"/>` +
    (fill > 0 ? `<rect width="${fill}" height="${h}" rx="${h / 2}" fill="url(#ag)"/>` : '') +
    shimmer +
    `</svg>`
  )
}

export function mascotAlt(mood: MascotMood, tier: Tier = currentTier): string {
  const s = mascotAltBase(mood)
  return tier ? s.replace(/^Claude/, `Claude ${TIER_NAME[tier]}`) : s
}

function mascotAltBase(mood: MascotMood): string {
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

// Terminal: the welcome-screen critter itself, with a mood tag.
const TIER_GLYPH: Record<Tier, string> = { '': '', haiku: '🌱', sonnet: '🎽', opus: '👑', fable: '👑✨' }
export function mascotGlyph(mood: MascotMood, tick: number, tier: Tier = currentTier): string {
  return `${TIER_GLYPH[tier]}${mascotGlyphBase(mood, tick)}`
}
function mascotGlyphBase(mood: MascotMood, tick: number): string {
  if (mood === 'ultra') return tick % 2 ? '⚡▐▛███▜▌⚡ ≋' : '≋ ✦▐▛███▜▌✦'
  if (mood === 'run') return tick % 2 ? '▐▛███▜▌ ≡' : '≡ ▐▛███▜▌'
  if (mood === 'tired') return tick % 2 ? '▐▛███▜▌💦' : '▐▛███▜▌ 💦'
  if (mood === 'victory') return tick % 2 ? '٩▐▛███▜▌۶ 🎉' : 'ヽ▐▛███▜▌ﾉ ✨'
  return tick % 2 ? '▐▀███▀▌ zZ' : '▐▀███▀▌ Zz'
}
