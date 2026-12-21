import { toNumber } from '../utils/math'

/** One code per number key, 1-9. */
export const MAX_CODES = 9
const DEFAULT_CODE_COUNT = 3

export interface CodeDef {
  name: string
  color: string
}

/** A coded stretch of one path. `slot` (0-8) maps to key slot+1 and to its CodeDef, so
 * renaming a code after recording renames it everywhere, including the export. */
export interface CodeInterval {
  slot: number
  start: number
  end: number
}

// Six Okabe-Ito colors, chosen to stay distinct from the pure RGB path colors, then three
// picked to stay about as far from those, the path colors and the mixed-code grey, including
// under simulated color blindness.
const CODE_COLORS = [
  '#E69F00',
  '#56B4E9',
  '#009E73',
  '#CC79A7',
  '#0072B2',
  '#D55E00',
  '#332288',
  '#FFB3A7',
  '#661100',
]

const defaultCodeDef = (slot: number): CodeDef => ({
  name: `Code ${slot + 1}`,
  color: CODE_COLORS[slot],
})

export const DEFAULT_CODE_DEFS: readonly CodeDef[] = Array.from(
  { length: DEFAULT_CODE_COUNT },
  (_, slot) => defaultCodeDef(slot)
)

export function addCodeDef(defs: readonly CodeDef[]): CodeDef[] {
  return defs.length < MAX_CODES ? [...defs, defaultCodeDef(defs.length)] : [...defs]
}

/** How many codes must be defined to cover every slot these paths use. */
export function codesNeeded(paths: readonly { codes?: readonly CodeInterval[] }[]): number {
  let needed = 0
  for (const { codes } of paths) {
    for (const { slot } of codes ?? []) needed = Math.max(needed, slot + 1)
  }
  return needed
}

/** The keys for this many codes, as shown in help text. */
export function codeKeysLabel(count: number): string {
  return count > 1 ? `1–${count}` : '1'
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i

/** The slot for a physical number key (top row or numpad), so Shift and layouts where
 * digits need Shift still work. Null for keys past the last of `count` codes. */
export function codeSlotForKey(code: string, count = MAX_CODES): number | null {
  const match = /^(?:Digit|Numpad)([1-9])$/.exec(code)
  if (!match) return null
  const slot = Number(match[1]) - 1
  return slot < count ? slot : null
}

export function codeName(defs: readonly CodeDef[], slot: number): string {
  return defs[slot]?.name.trim() || `Code ${slot + 1}`
}

/** Saved definitions made safe to use, keeping as many as were saved. At least `needed` come
 * back, so every code already on a path has a name and color. */
export function sanitizeCodeDefs(raw: unknown, needed = 0): CodeDef[] {
  const list = Array.isArray(raw) ? raw : []
  const count = Math.min(Math.max(list.length || DEFAULT_CODE_COUNT, needed), MAX_CODES)
  return Array.from({ length: count }, (_, i) => {
    const fallback = defaultCodeDef(i)
    const r = list[i] as Partial<CodeDef> | undefined
    return {
      name: typeof r?.name === 'string' ? r.name : fallback.name,
      color: typeof r?.color === 'string' && HEX_COLOR.test(r.color) ? r.color : fallback.color,
    }
  })
}

const isSlot = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < MAX_CODES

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

/** A coded stretch as a code file has it: by name, since the file doesn't store slots. */
export interface NamedCode {
  name: string
  start: number
  end: number
}

const CODE_ROW = /^(?:\s*"((?:[^"]|"")*)"\s*|([^",]*)),([^,]*),([^,]*)$/

export function isCodeCsv(text: string): boolean {
  const header = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0]
  const cells = header.split(',').map((cell) => cell.trim().toLowerCase())
  return cells.length === 3 && cells[0] === 'code' && cells[1] === 'start' && cells[2] === 'end'
}

/** Read back what `codeCsv` writes, leaving out rows that aren't a usable stretch. */
export function parseCodeCsv(text: string): NamedCode[] {
  const codes: NamedCode[] = []
  for (const line of text.split(/\r?\n/).slice(1)) {
    const match = CODE_ROW.exec(line)
    if (!match) continue
    const name = (match[1]?.replace(/""/g, '"') ?? match[2]).trim()
    const start = toNumber(match[3])
    const end = toNumber(match[4])
    if (name && start >= 0 && end > start && Number.isFinite(end)) codes.push({ name, start, end })
  }
  return codes
}

/**
 * Give each imported code name a slot. A name already in use keeps its slot. The rest take
 * codes nobody has renamed, then new slots, then codes the import doesn't use, which is safe
 * because an import replaces every path. Names beyond MAX_CODES get no slot.
 */
export function placeCodeNames(current: readonly CodeDef[], names: ReadonlySet<string>) {
  // "Code 5" belongs on key 5, so make sure that key exists before matching names.
  const numbered = [...names].map((name) => Number(/^Code ([1-9])$/.exec(name)?.[1] ?? 0))
  const defs = sanitizeCodeDefs(current, Math.max(0, ...numbered))

  const slots = new Map<string, number>()
  defs.forEach((_, slot) => {
    const name = codeName(defs, slot)
    if (names.has(name) && !slots.has(name)) slots.set(name, slot)
  })

  const taken = new Set(slots.values())
  const unused = defs.map((_, slot) => slot).filter((slot) => !taken.has(slot))
  const isRenamed = (slot: number) => codeName(defs, slot) !== defaultCodeDef(slot).name
  const free = [
    ...unused.filter((slot) => !isRenamed(slot)),
    ...Array.from({ length: MAX_CODES - defs.length }, (_, i) => defs.length + i),
    ...unused.filter(isRenamed),
  ]

  for (const name of names) {
    if (slots.has(name)) continue
    const slot = free.shift()
    if (slot === undefined) break
    defs[slot] = { ...(defs[slot] ?? defaultCodeDef(slot)), name }
    slots.set(name, slot)
  }
  return { defs, slots }
}

/** Turn imported paths' named codes into slots, along with the definitions they need and how
 * many distinct codes didn't fit. */
export function resolveImportedCodes<T extends { codes?: readonly NamedCode[] }>(
  paths: readonly T[],
  current: readonly CodeDef[]
) {
  const names = new Set(paths.flatMap((path) => path.codes?.map((code) => code.name) ?? []))
  const { defs, slots } = placeCodeNames(current, names)
  const resolved = paths.map((path) => {
    const codes = path.codes?.flatMap(({ name, start, end }): CodeInterval[] => {
      const slot = slots.get(name)
      return slot === undefined ? [] : [{ slot, start, end }]
    })
    return { ...path, codes: codes?.length ? codes : undefined }
  })
  return { paths: resolved, defs, leftOut: names.size - slots.size }
}
