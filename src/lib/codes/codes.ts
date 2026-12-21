import { lastIndexAtOrBefore } from '../timing/timeWindow'

export const CODE_SLOT_COUNT = 6

export interface CodeDef {
  name: string
  color: string
}

/** A coded stretch of one path. `slot` (0-5) maps to key slot+1 and to its CodeDef, so
 * renaming a code after recording renames it everywhere, including the export. */
export interface CodeInterval {
  slot: number
  start: number
  end: number
}

// Okabe-Ito colors, chosen to stay distinct from the pure RGB path colors.
const DEFAULT_CODE_COLORS = ['#E69F00', '#56B4E9', '#009E73', '#CC79A7', '#0072B2', '#D55E00']

export const DEFAULT_CODE_DEFS: readonly CodeDef[] = DEFAULT_CODE_COLORS.map((color, i) => ({
  name: `Code ${i + 1}`,
  color,
}))

const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** The slot for a physical number key (top row or numpad), so Shift and layouts where
 * digits need Shift still work. */
export function codeSlotForKey(code: string): number | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  if (!match) return null
  const slot = Number(match[1]) - 1
  return slot < CODE_SLOT_COUNT ? slot : null
}

export function codeName(defs: readonly CodeDef[], slot: number): string {
  return defs[slot]?.name.trim() || DEFAULT_CODE_DEFS[slot]?.name || `Code ${slot + 1}`
}

export function sanitizeCodeDefs(raw: unknown): CodeDef[] {
  const list = Array.isArray(raw) ? raw : []
  return DEFAULT_CODE_DEFS.map((fallback, i) => {
    const r = list[i] as Partial<CodeDef> | undefined
    return {
      name: typeof r?.name === 'string' ? r.name : fallback.name,
      color: typeof r?.color === 'string' && HEX_COLOR.test(r.color) ? r.color : fallback.color,
    }
  })
}

const isSlot = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < CODE_SLOT_COUNT

export function sanitizeCodeIntervals(raw: unknown): CodeInterval[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const codes = raw
    .filter(
      (c): c is CodeInterval =>
        !!c &&
        isSlot(c.slot) &&
        Number.isFinite(c.start) &&
        Number.isFinite(c.end) &&
        c.end > c.start
    )
    .map(({ slot, start, end }) => ({ slot, start, end }))
  return codes.length > 0 ? codes : undefined
}

/** Drop what was coded after `time`, as rewinding drops the points after it. */
export function clipCodes(
  codes: readonly CodeInterval[] | undefined,
  time: number
): CodeInterval[] | undefined {
  if (!codes) return undefined
  const clipped = codes
    .filter((c) => c.start < time)
    .map((c) => (c.end > time ? { ...c, end: time } : c))
  return clipped.length > 0 ? clipped : undefined
}

/** Drawn where more than one code covers a stretch. Dark enough to stand apart from the
 * pure RGB path colors and the mid-grey axes. */
export const MIXED_CODE_COLOR = '#333333'

/** A stretch of a path under the same codes: `slot` when one code covers it, null when
 * several do. `from` and `to` are inclusive point indexes. */
export interface CodeSpan {
  slot: number | null
  from: number
  to: number
}

/** `colors` holds each slot's color, as in the code definitions. */
function codeSpanColor(colors: readonly string[], slot: number | null): string | undefined {
  return slot === null ? MIXED_CODE_COLOR : colors[slot]
}

/** Split a path into the stretches each code, or each overlap of codes, covers, in time
 * order. Shared by the 2D and 3D views; stretches that cover no recorded point are left out. */
export function codeSpans(
  points: readonly { time: number }[],
  codes: readonly CodeInterval[]
): CodeSpan[] {
  const events = codes
    .flatMap(({ slot, start, end }) => [
      { time: start, slot, delta: 1 },
      { time: end, slot, delta: -1 },
    ])
    .sort((a, b) => a.time - b.time)
  const active = new Map<number, number>() // slot -> how many of its intervals cover now
  const spans: CodeSpan[] = []
  let current: { slot: number | null; start: number } | null = null
  for (let i = 0; i < events.length; ) {
    const time = events[i].time
    for (; i < events.length && events[i].time === time; i++) {
      const { slot, delta } = events[i]
      const count = (active.get(slot) ?? 0) + delta
      if (count > 0) active.set(slot, count)
      else active.delete(slot)
    }
    const slot = active.size === 0 ? undefined : active.size === 1 ? [...active.keys()][0] : null
    if (current && current.slot === slot) continue
    if (current) {
      const from = Math.max(0, lastIndexAtOrBefore(points, current.start))
      const to = lastIndexAtOrBefore(points, time)
      if (to >= from) spans.push({ slot: current.slot, from, to })
    }
    current = slot === undefined ? null : { slot, start: time }
  }
  return spans
}

/** A stretch of a path drawn in one color; neighbouring runs share their boundary point,
 * so together they cover every segment of the path. */
export interface ColorRun {
  color: string
  from: number
  to: number
}

/** The whole path as color runs: the path's color where uncoded, its code's color, or the
 * mixed color where codes overlap. Codes too short to cover a segment are dropped. */
export function colorRuns(
  points: readonly { time: number }[],
  codes: readonly CodeInterval[],
  pathColor: string,
  colors: readonly string[]
): ColorRun[] {
  const count = points.length
  const spans = codeSpans(points, codes)
  if (count === 0) return []
  if (count === 1) {
    const color = spans.length > 0 ? codeSpanColor(colors, spans[0].slot) : undefined
    return [{ color: color ?? pathColor, from: 0, to: 0 }]
  }
  const runs: ColorRun[] = []
  const add = (color: string, from: number, to: number) => {
    if (to <= from) return
    const last = runs.at(-1)
    if (last && last.color === color && last.to === from) last.to = to
    else runs.push({ color, from, to })
  }
  let at = 0
  for (const { slot, from, to } of spans) {
    add(pathColor, at, from)
    add(codeSpanColor(colors, slot) ?? pathColor, from, to)
    at = Math.max(at, to)
  }
  add(pathColor, at, count - 1)
  return runs
}

const TIME_DECIMALS = 2

function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

/** IGS code file: one `code,start,end` row per interval, in time order. */
export function codeCsv(
  codes: readonly CodeInterval[],
  defs: readonly CodeDef[],
  scale = 1
): string {
  const rows = [...codes]
    .sort((a, b) => a.start - b.start || a.slot - b.slot)
    .map(
      (c) =>
        `${csvField(codeName(defs, c.slot))},${(c.start * scale).toFixed(TIME_DECIMALS)},${(c.end * scale).toFixed(TIME_DECIMALS)}`
    )
  return ['code,start,end', ...rows].join('\n')
}
