import { get, writable } from 'svelte/store'
import type { CodeInterval } from '../codes/codes'
import { addCodeToPath, drawingState } from './drawingState'

export interface OpenCode extends CodeInterval {
  pathId: number
}

/** Code keys currently held down, whether or not anything is being recorded. */
export const heldCodes = writable<ReadonlySet<number>>(new Set())

const open = new Map<number, OpenCode>()

export function pressCode(slot: number) {
  heldCodes.update((held) => (held.has(slot) ? held : new Set(held).add(slot)))
}

export function releaseCode(slot: number) {
  heldCodes.update((held) => {
    if (!held.has(slot)) return held
    const next = new Set(held)
    next.delete(slot)
    return next
  })
}

export function releaseAllCodes() {
  heldCodes.update((held) => (held.size === 0 ? held : new Set()))
}

/** Intervals still being held, including ones that haven't grown yet (for tests and
 * debugging; drawing uses openCodesByPath). */
export function openCodes(): Iterable<OpenCode> {
  return open.values()
}

/** Intervals still being held, by path, for drawing them live before they are committed. */
export function openCodesByPath(): Map<number, CodeInterval[]> {
  const byPath = new Map<number, CodeInterval[]>()
  for (const { pathId, slot, start, end } of open.values()) {
    if (end > start) byPath.set(pathId, [...(byPath.get(pathId) ?? []), { slot, start, end }])
  }
  return byPath
}

/**
 * Bring open intervals in line with the held keys and the recording clock.
 * `now` is the recording time, or null when nothing is being recorded; an interval
 * then ends at the last time it was seen, so pausing or stopping closes it.
 */
export function syncCodes(now: number | null) {
  const state = get(drawingState)
  const held = get(heldCodes)
  for (const [slot, code] of open) {
    if (now !== null && code.pathId === state.currentPathId) code.end = Math.max(code.end, now)
    if (now === null || code.pathId !== state.currentPathId || !held.has(slot)) {
      open.delete(slot)
      commit(code)
    }
  }
  if (now === null) return
  for (const slot of held) {
    if (!open.has(slot)) open.set(slot, { slot, pathId: state.currentPathId, start: now, end: now })
  }
}

function commit({ slot, pathId, start, end }: OpenCode) {
  const state = get(drawingState)
  const path = state.paths.find((p) => p.pathId === pathId)
  if (!path) return
  // Once a take has stopped, the path's last point is where its recording ends (a rewind
  // may have just cut it short), and a code can't run past what was recorded.
  const stillRecording = state.shouldTrackMouse && state.currentPathId === pathId
  const lastTime = path.points.at(-1)?.time
  const clippedEnd = !stillRecording && lastTime !== undefined ? Math.min(end, lastTime) : end
  if (clippedEnd > start) addCodeToPath(pathId, { slot, start, end: clippedEnd })
}

/** Forget open intervals without saving them, e.g. when a session is replaced. */
export function discardOpenCodes() {
  open.clear()
}
