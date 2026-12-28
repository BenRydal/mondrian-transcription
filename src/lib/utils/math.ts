export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function expDecay(dt: number, tau: number): number {
  return Math.exp(-Math.max(0, dt) / tau)
}

/** A CSV cell as a number, or NaN if any of it isn't one. */
export function toNumber(cell: string | undefined): number {
  const text = cell?.trim()
  // Number('') is 0, which would turn a blank cell into a real value.
  return text ? Number(text) : NaN
}
