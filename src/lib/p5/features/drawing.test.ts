import type { VideoSource } from '../../video/source'
import { beforeEach, describe, expect, it } from 'vitest'
import { get } from 'svelte/store'
import type p5 from 'p5'
import { sampleCodes, sampleHold, setupDrawing } from './drawing'
import {
  addPointsToCurrentPath,
  appendFinalPoint,
  drawingState,
  handleForwardSpeculateMode,
  replacePathsWithImported,
  markerStaysAtEnd,
  waitingPoint,
} from '../../stores/drawingState'
import { discardOpenCodes, pressCode, releaseAllCodes } from '../../stores/codeRecorder'
import { drawingConfig } from '../../stores/drawingConfig'
import { mediaClock, speculateClock } from '../../timing/sessionClocks'
import { resamplePath } from '../../timing/sampling'

type FakeVideo = { currentTime: number; paused: boolean; playbackRate: number }

const points = () => get(drawingState).paths[0].points

function startRecording(isTranscriptionMode: boolean, time = 2) {
  drawingConfig.update((c) => ({ ...c, isTranscriptionMode }))
  drawingState.update((s) => ({
    ...s,
    shouldTrackMouse: true,
    currentPathId: 1,
    paths: [{ pathId: 1, color: '#FF0000', points: [] }],
  }))
  addPointsToCurrentPath([{ x: 40, y: 60, time, pathId: 1 }])
}

function runFrames(fps: number, wallSeconds: number, perfStart: number, video?: FakeVideo) {
  const frames = Math.round(wallSeconds * fps)
  let perf = perfStart
  for (let i = 1; i <= frames; i++) {
    perf = perfStart + (i * 1000) / fps
    if (video && !video.paused) video.currentTime += video.playbackRate / fps
    sampleHold(video as unknown as VideoSource, perf)
  }
  return perf
}

function stillSpeculate(fps: number) {
  startRecording(false)
  speculateClock.pause(0)
  speculateClock.seek(2, 0)
  speculateClock.start(1000)
  runFrames(fps, 5, 1000)
  speculateClock.pause(6000)
  return points()
}

function stillVideo(fps: number, playbackRate: number, wallSeconds: number) {
  startRecording(true)
  mediaClock.reset()
  const video: FakeVideo = { currentTime: 2, paused: false, playbackRate }
  runFrames(fps, wallSeconds, 1000, video)
  return points()
}

describe('hold points for a still pointer', () => {
  beforeEach(() => mediaClock.reset())

  it('adds one point per 100 ms of speculate clock time at the last position', () => {
    const held = stillSpeculate(60)
    expect(held).toHaveLength(51)
    expect(held.every((p) => p.x === 40 && p.y === 60)).toBe(true)
    held.slice(1).forEach((p, i) => expect(p.time).toBeCloseTo(2 + (i + 1) * 0.1, 9))
  })

  it('stamps the same times at 30 and 120 fps', () => {
    const at30 = stillSpeculate(30).map((p) => p.time)
    const at120 = stillSpeculate(120).map((p) => p.time)
    expect(at30).toEqual(at120)
  })

  it('follows media time, so half speed gives five points per wall second', () => {
    expect(stillVideo(30, 0.5, 1)).toHaveLength(1 + 5)
    const half30 = stillVideo(30, 0.5, 10).map((p) => p.time)
    const half120 = stillVideo(120, 0.5, 10).map((p) => p.time)
    expect(half30).toHaveLength(51)
    expect(half30).toEqual(half120.map((t) => expect.closeTo(t, 9)))
    expect(stillVideo(60, 1, 5)).toHaveLength(51)
  })

  it('adds nothing while the video is paused', () => {
    startRecording(true)
    const video: FakeVideo = { currentTime: 2, paused: true, playbackRate: 1 }
    runFrames(60, 3, 1000, video)
    expect(points()).toHaveLength(1)
  })

  it('adds nothing when not recording or with the speculate clock stopped', () => {
    startRecording(false)
    speculateClock.pause(0)
    runFrames(60, 3, 1000)
    expect(points()).toHaveLength(1)

    speculateClock.start(5000)
    drawingState.update((s) => ({ ...s, shouldTrackMouse: false }))
    runFrames(60, 3, 5000)
    speculateClock.pause(8000)
    expect(points()).toHaveLength(1)
  })

  it('interleaves with moves in time order and keeps export on the grid', () => {
    startRecording(false, 0)
    speculateClock.pause(0)
    speculateClock.seek(0, 0)
    speculateClock.start(0)
    let perf = runFrames(60, 1, 0)
    for (let i = 1; i <= 30; i++) {
      perf += 1000 / 60
      const time = speculateClock.timeAt(perf)
      addPointsToCurrentPath([{ x: 40 + i, y: 60, time, pathId: 1 }])
      sampleHold(null, perf)
    }
    runFrames(60, 1, perf)
    speculateClock.pause(perf + 1000)

    const times = points().map((p) => p.time)
    times.slice(1).forEach((t, i) => expect(t - times[i]).toBeGreaterThanOrEqual(0.01 - 1e-9))
    const out = resamplePath(points(), { rate: 10 })
    expect(out.every((p, i) => Math.abs(p.time - i / 10) < 1e-9)).toBe(true)
    expect(out.slice(0, 10).every((p) => p.x === 40)).toBe(true)
    expect(out.at(-1)!.x).toBe(70)
  })
})

describe('a real move right after a hold point', () => {
  function holdThenMove(moveDelay: number) {
    startRecording(false)
    speculateClock.pause(0)
    speculateClock.seek(2, 0)
    speculateClock.start(1000)
    sampleHold(null, 1100)
    const time = speculateClock.timeAt(1100 + moveDelay)
    addPointsToCurrentPath([{ x: 90, y: 10, time, pathId: 1 }])
    speculateClock.pause(2000)
    return points()
  }

  it.each([0, 4, 9])('keeps a move %i ms after the hold, replacing the hold point', (delay) => {
    const recorded = holdThenMove(delay)
    expect(recorded.map((p) => p.x)).toEqual([40, 90])
    expect(recorded[1].time).toBeCloseTo(2.1 + delay / 1000, 9)
  })

  it('records the same points at 24 and 120 fps when the move lands just after a hold', () => {
    const run = (fps: number) => {
      startRecording(false)
      speculateClock.pause(0)
      speculateClock.seek(2, 0)
      speculateClock.start(1000)
      const moveAt = 1105
      for (let perf = 1000 + 1000 / fps; perf <= moveAt; perf += 1000 / fps) sampleHold(null, perf)
      const time = speculateClock.timeAt(moveAt)
      addPointsToCurrentPath([{ x: 90, y: 10, time, pathId: 1 }])
      runFrames(fps, 0.5, moveAt)
      speculateClock.pause(2000)
      return points().map((p) => [p.x, p.time])
    }
    expect(run(24)).toEqual(run(120))
  })

  it('keeps both once the move is past the minimum spacing', () => {
    expect(holdThenMove(12).map((p) => p.x)).toEqual([40, 40, 90])
  })

  it('still thins a real move within 10 ms of a real one', () => {
    startRecording(false)
    addPointsToCurrentPath([{ x: 90, y: 10, time: 2.005, pathId: 1 }])
    expect(points().map((p) => p.x)).toEqual([40])
  })

  it('keeps a move 4 ms after a Speculate fast-forward point', () => {
    startRecording(false)
    speculateClock.pause(0)
    speculateClock.seek(2, 0)
    handleForwardSpeculateMode()
    const jumped = points().at(-1)!.time
    addPointsToCurrentPath([{ x: 90, y: 10, time: jumped + 0.004, pathId: 1 }])
    expect(points().map((p) => p.x)).toEqual([40, 90])
  })

  it('keeps a move landing on the final point of a stopped take', () => {
    startRecording(false)
    appendFinalPoint(2.5)
    addPointsToCurrentPath([{ x: 90, y: 10, time: 2.5, pathId: 1 }])
    expect(points().map((p) => [p.x, p.time])).toEqual([
      [40, 2],
      [90, 2.5],
    ])
  })
})

const at = (x: number, timeStamp: number) =>
  ({ clientX: x, clientY: 10, timeStamp, target: null }) as unknown as PointerEvent

// Speculate mode with a floor plan the size of the canvas, so positions map one to one.
function setup() {
  drawingConfig.update((c) => ({ ...c, isTranscriptionMode: false, showSpaceTime: false }))
  replacePathsWithImported([{ name: '', points: [] }])
  drawingState.update((s) => ({ ...s, imageWidth: 1000, imageHeight: 1000 }))
  return setupDrawing({ width: 1000, height: 1000 } as p5, () => null)
}

describe('pressing somewhere new after a pause', () => {
  it.each(['hold', 'toggle'])('starts the new line where it was pressed (%s)', (mode) => {
    const d = setup()
    const down = (e: PointerEvent) =>
      mode === 'hold' ? d.handleHoldStart(e, null) : d.handlePressSpeculate(e)
    const up = (e: PointerEvent) =>
      mode === 'hold' ? d.handleHoldEnd(e, null) : d.handlePressSpeculate(e)
    const t = performance.now()
    down(at(100, t))
    d.handleMove(at(200, t + 50))
    up(at(300, t + 100))
    down(at(700, t + 1000))
    sampleHold(null, t + 1350) // held still at the new spot
    up(at(700, t + 1400))

    const { points: recorded, breaks } = get(drawingState).paths[0]
    expect(breaks).toHaveLength(1)
    const line = recorded.filter((p) => p.time >= breaks![0])
    expect(line.length).toBeGreaterThan(3)
    expect(line.every((p) => Math.round(p.x) === 700)).toBe(true)
    const before = recorded.filter((p) => p.time < breaks![0])
    expect(before.every((p) => p.x < 400)).toBe(true)
    if (mode === 'hold') expect(Math.round(before.at(-1)!.x)).toBe(300)
    recorded.slice(1).forEach((p, i) => expect(p.time).toBeGreaterThan(recorded[i].time))
  })
})

describe('recording from before the end of the path', () => {
  const current = () => get(drawingState).paths[0]

  /** Record from 10 s to 14 s, then move the video to `time` and press at x = 900. */
  function resumeFrom(time: number) {
    const d = setup()
    drawingConfig.update((c) => ({ ...c, isTranscriptionMode: true, splitPosition: 0 }))
    const video = {
      currentTime: 10,
      duration: 100,
      paused: true,
      playbackRate: 1,
      play() {
        this.paused = false
        return Promise.resolve()
      },
      pause() {
        this.paused = true
      },
    }
    const source = video as unknown as VideoSource
    const event = (x: number) => at(x, performance.now())
    const playTo = (t: number) => {
      video.currentTime = t
      sampleHold(source, performance.now())
      sampleCodes(source, performance.now())
    }
    const moveTo = (x: number) => d.handleMove(event(x), source)
    const release = (x: number) => d.handleHoldEnd(event(x), source)

    d.handleHoldStart(event(100), source)
    for (let t = 11; t <= 14; t++) {
      video.currentTime = t
      moveTo(t * 10)
    }
    release(140)
    const original = current()

    video.currentTime = time
    d.handleHoldStart(event(900), source)
    return { original, playTo, moveTo, release }
  }

  /** The original is untouched, and one new line follows it, held at `x`. */
  function expectNewLineAt(x: number, original: ReturnType<typeof current>) {
    const { points, breaks } = current()
    const count = original.points.length
    expect(points.slice(0, count)).toEqual(original.points)
    const line = points.slice(count)
    expect(line.length).toBeGreaterThan(3)
    expect(line.every((p) => Math.round(p.x) === x)).toBe(true)
    expect(breaks).toEqual([line[0].time])
    expect(get(waitingPoint)).toBeNull()
  }

  it('changes nothing while waiting, and remembers when the wait began', () => {
    const { original, playTo, moveTo } = resumeFrom(12)
    playTo(13)
    moveTo(800)
    playTo(13.5)
    expect(current()).toEqual(original)
    expect(Math.round(get(waitingPoint)!.x)).toBe(800)
    expect(get(waitingPoint)!.time).toBeCloseTo(12, 1)
  })

  it('codes nothing while waiting, and starts a held code once the video catches up', () => {
    const { original, playTo } = resumeFrom(12)
    pressCode(0)
    playTo(13)
    playTo(13.9)
    expect(current().codes).toBeUndefined()
    playTo(14.1)
    playTo(14.6)
    releaseAllCodes()
    playTo(14.7)
    const [code, ...others] = current().codes!
    discardOpenCodes()
    expect(others).toEqual([])
    expect(code.start).toBeGreaterThan(original.points.at(-1)!.time)
    expect(code.start).toBeCloseTo(14.1, 1)
  })

  it('has the marker follow the video until new points are added', () => {
    const { playTo, release } = resumeFrom(12)
    expect(markerStaysAtEnd(get(drawingState))).toBe(false)
    playTo(14.1)
    expect(markerStaysAtEnd(get(drawingState))).toBe(true)
    release(900)
    expect(markerStaysAtEnd(get(drawingState))).toBe(false)
  })

  it('starts a new line where the pointer is held once the video catches up', () => {
    const { original, playTo } = resumeFrom(12)
    playTo(13)
    playTo(14.1)
    playTo(14.6)
    expectNewLineAt(900, original)
  })

  it('starts at the latest position if the pointer moved while waiting', () => {
    const { original, playTo, moveTo } = resumeFrom(12)
    playTo(13)
    moveTo(800)
    playTo(14.1)
    playTo(14.6)
    expectNewLineAt(800, original)
  })

  it('starts where pressed after stepping back a frame', () => {
    const { original, playTo } = resumeFrom(14 - 1 / 30)
    playTo(14.02)
    playTo(14.5)
    expectNewLineAt(900, original)
  })

  it('records nothing if stopped before the video catches up', () => {
    const { original, playTo, release } = resumeFrom(12)
    playTo(13)
    expect(get(waitingPoint)).not.toBeNull()
    release(800)
    expect(current()).toEqual(original)
    expect(get(waitingPoint)).toBeNull()
  })
})
