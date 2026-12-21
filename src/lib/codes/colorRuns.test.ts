import { describe, expect, it } from 'vitest'
import { colorRuns, MIXED_CODE_COLOR } from './colorRuns'

describe('colorRuns', () => {
  const colors = ['#aaa', '#bbb', '#ccc']
  const points = Array.from({ length: 10 }, (_, time) => ({ time }))
  const six = points.slice(0, 6)

  it('is one run in the path color with no codes', () => {
    expect(colorRuns(points.slice(0, 5), [], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 4 },
    ])
  })

  it('maps a lone code to the inclusive point indexes it covers', () => {
    expect(colorRuns(six, [{ slot: 0, start: 1.5, end: 4 }], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 1 },
      { color: '#aaa', from: 1, to: 4 },
      { color: '#f00', from: 4, to: 5 },
    ])
  })

  it('marks where codes overlap as mixed, and splits the rest by code', () => {
    const codes = [
      { slot: 2, start: 1, end: 3 },
      { slot: 0, start: 2, end: 5 },
    ]
    expect(colorRuns(six, codes, '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 1 },
      { color: '#ccc', from: 1, to: 2 },
      { color: MIXED_CODE_COLOR, from: 2, to: 3 },
      { color: '#aaa', from: 3, to: 5 },
    ])
  })

  it('merges back-to-back stretches of the same code and fills gaps with the path color', () => {
    const codes = [
      { slot: 1, start: 0, end: 1 },
      { slot: 1, start: 1, end: 2 },
      { slot: 1, start: 4, end: 5 },
    ]
    expect(colorRuns(six, codes, '#f00', colors)).toEqual([
      { color: '#bbb', from: 0, to: 2 },
      { color: '#f00', from: 2, to: 4 },
      { color: '#bbb', from: 4, to: 5 },
    ])
  })

  it('covers every segment, sharing boundary points between runs', () => {
    const codes = [
      { slot: 0, start: 2, end: 5 },
      { slot: 1, start: 4, end: 5 },
      { slot: 1, start: 7, end: 8 },
    ]
    expect(colorRuns(points, codes, '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 2 },
      { color: '#aaa', from: 2, to: 4 },
      { color: MIXED_CODE_COLOR, from: 4, to: 5 },
      { color: '#f00', from: 5, to: 7 },
      { color: '#bbb', from: 7, to: 8 },
      { color: '#f00', from: 8, to: 9 },
    ])
  })

  it('clamps a code that starts before the first point', () => {
    const late = [2, 3, 4].map((time) => ({ time }))
    expect(colorRuns(late, [{ slot: 0, start: 0, end: 3 }], '#f00', colors)).toEqual([
      { color: '#aaa', from: 0, to: 1 },
      { color: '#f00', from: 1, to: 2 },
    ])
  })

  it('runs a held code (open-ended) to the end of the path', () => {
    expect(colorRuns(points, [{ slot: 1, start: 6, end: Infinity }], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 6 },
      { color: '#bbb', from: 6, to: 9 },
    ])
  })

  it('drops codes too short to cover a segment and merges what is left', () => {
    expect(
      colorRuns(points.slice(0, 5), [{ slot: 0, start: 2, end: 2.5 }], '#f00', colors)
    ).toEqual([{ color: '#f00', from: 0, to: 4 }])
    const late = [2, 3].map((time) => ({ time }))
    expect(colorRuns(late, [{ slot: 0, start: 0, end: 1 }], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 1 },
    ])
  })

  it('colors a single-point path by the codes covering it', () => {
    expect(colorRuns([{ time: 0 }], [{ slot: 1, start: 0, end: 1 }], '#f00', colors)).toEqual([
      { color: '#bbb', from: 0, to: 0 },
    ])
    expect(colorRuns([{ time: 2 }], [{ slot: 1, start: 0, end: 1 }], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 0 },
    ])
  })

  it('is empty for an empty path', () => {
    expect(colorRuns([], [], '#f00', colors)).toEqual([])
    expect(colorRuns([], [{ slot: 0, start: 0, end: 1 }], '#f00', colors)).toEqual([])
  })
})
