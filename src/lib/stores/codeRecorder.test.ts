import { beforeEach, describe, expect, it } from 'vitest'
import { get } from 'svelte/store'
import { drawingState, handleRewindSpeculateMode, type PathData } from './drawingState'
import {
  discardOpenCodes,
  heldCodes,
  openCodes,
  openCodesByPath,
  pressCode,
  releaseAllCodes,
  releaseCode,
  syncCodes,
} from './codeRecorder'
import { speculateClock, syncSpeculateClock } from '../timing/sessionClocks'
import { drawingConfig } from './drawingConfig'

const pathWith = (pathId: number, times: number[]): PathData => ({
  pathId,
  color: '#f00',
  points: times.map((time) => ({ x: 0, y: 0, time, pathId })),
})

function recording(paths: PathData[], currentPathId = paths[0].pathId) {
  drawingState.update((s) => ({ ...s, shouldTrackMouse: true, currentPathId, paths }))
}

const stop = () => drawingState.update((s) => ({ ...s, shouldTrackMouse: false }))
const codesOf = (pathId: number) => get(drawingState).paths.find((p) => p.pathId === pathId)?.codes

describe('code recorder', () => {
  beforeEach(() => {
    discardOpenCodes()
    releaseAllCodes()
    recording([pathWith(1, [0, 1, 2, 3, 4, 5])])
  })

  it('records the stretch a key is held while recording', () => {
    syncCodes(1)
    pressCode(0)
    syncCodes(1.5)
    syncCodes(2.5)
    releaseCode(0)
    syncCodes(3)
    expect(codesOf(1)).toEqual([{ slot: 0, start: 1.5, end: 3 }])
  })

  it('ignores repeated presses and tracks overlapping keys separately', () => {
    pressCode(0)
    syncCodes(1)
    pressCode(1)
    pressCode(0)
    syncCodes(2)
    releaseCode(0)
    syncCodes(3)
    releaseCode(1)
    syncCodes(4)
    expect(codesOf(1)).toEqual([
      { slot: 0, start: 1, end: 3 },
      { slot: 1, start: 2, end: 4 },
    ])
  })

  it('codes nothing while not recording, and opens once recording starts', () => {
    stop()
    pressCode(0)
    syncCodes(null)
    expect([...openCodes()]).toHaveLength(0)
    drawingState.update((s) => ({ ...s, shouldTrackMouse: true }))
    syncCodes(2)
    syncCodes(3)
    releaseCode(0)
    syncCodes(3.5)
    expect(codesOf(1)).toEqual([{ slot: 0, start: 2, end: 3.5 }])
  })

  it('closes a held code when recording pauses, and opens a new one on resume', () => {
    pressCode(0)
    syncCodes(1)
    syncCodes(2)
    syncCodes(null)
    expect(codesOf(1)).toEqual([{ slot: 0, start: 1, end: 2 }])
    syncCodes(3)
    syncCodes(4)
    releaseCode(0)
    syncCodes(4)
    expect(codesOf(1)).toEqual([
      { slot: 0, start: 1, end: 2 },
      { slot: 0, start: 3, end: 4 },
    ])
  })

  it('closes on the old path when the current path changes', () => {
    recording([pathWith(1, [0, 1, 2, 3]), pathWith(2, [])], 1)
    pressCode(0)
    syncCodes(1)
    syncCodes(2)
    drawingState.update((s) => ({ ...s, currentPathId: 2 }))
    syncCodes(0)
    expect(codesOf(1)).toEqual([{ slot: 0, start: 1, end: 2 }])
    expect([...openCodes()]).toEqual([{ slot: 0, pathId: 2, start: 0, end: 0 }])
  })

  it('groups held codes by path for live drawing, skipping ones that have not grown', () => {
    recording([pathWith(1, [0, 1, 2, 3])], 1)
    pressCode(0)
    pressCode(2)
    syncCodes(1)
    expect(openCodesByPath().size).toBe(0)
    syncCodes(2)
    expect(openCodesByPath()).toEqual(
      new Map([
        [
          1,
          [
            { slot: 0, start: 1, end: 2 },
            { slot: 2, start: 1, end: 2 },
          ],
        ],
      ])
    )
  })

  it('releasing every key (window blur) closes everything', () => {
    pressCode(0)
    pressCode(3)
    syncCodes(1)
    releaseAllCodes()
    syncCodes(2)
    expect(get(heldCodes).size).toBe(0)
    expect(codesOf(1)).toEqual([
      { slot: 0, start: 1, end: 2 },
      { slot: 3, start: 1, end: 2 },
    ])
  })

  it('drops a code that a rewind cut back to before it started', () => {
    drawingConfig.update((c) => ({ ...c, speculateJumpSeconds: 3 }))
    const now = performance.now()
    syncSpeculateClock(1, 5, now)
    speculateClock.seek(5, now)
    pressCode(0)
    syncCodes(4)
    syncCodes(5)
    handleRewindSpeculateMode()
    syncCodes(null)
    expect(codesOf(1)).toBeUndefined()
  })

  it('clips a code to where the path ends after a rewind', () => {
    drawingConfig.update((c) => ({ ...c, speculateJumpSeconds: 3 }))
    const now = performance.now()
    syncSpeculateClock(1, 5, now)
    speculateClock.seek(5, now)
    pressCode(0)
    syncCodes(1)
    syncCodes(5)
    handleRewindSpeculateMode()
    syncCodes(null)
    expect(codesOf(1)).toEqual([{ slot: 0, start: 1, end: 2 }])
  })

  it('rewinding clips codes already committed', () => {
    recording([{ ...pathWith(1, [0, 1, 2, 3, 4, 5]), codes: [{ slot: 2, start: 1, end: 4 }] }])
    drawingConfig.update((c) => ({ ...c, speculateJumpSeconds: 3 }))
    const now = performance.now()
    syncSpeculateClock(1, 5, now)
    speculateClock.seek(5, now)
    handleRewindSpeculateMode()
    expect(codesOf(1)).toEqual([{ slot: 2, start: 1, end: 2 }])
  })
})
