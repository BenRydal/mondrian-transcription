import { describe, expect, it } from 'vitest'
import {
  clipCodes,
  codeCsv,
  codeSpans,
  MIXED_CODE_COLOR,
  colorRuns,
  codeSlotForKey,
  DEFAULT_CODE_DEFS,
  sanitizeCodeDefs,
  sanitizeCodeIntervals,
} from './codes'

describe('codeSlotForKey', () => {
  it('maps the top-row and numpad 1-6 to slots 0-5', () => {
    expect(codeSlotForKey('Digit1')).toBe(0)
    expect(codeSlotForKey('Digit6')).toBe(5)
    expect(codeSlotForKey('Numpad3')).toBe(2)
  })

  it('ignores other keys, including 7-9 and 0', () => {
    for (const code of ['Digit7', 'Digit9', 'Digit0', 'Numpad0', 'KeyG', 'Space']) {
      expect(codeSlotForKey(code)).toBeNull()
    }
  })
})

describe('sanitizeCodeDefs', () => {
  it('falls back to the defaults for anything missing or malformed', () => {
    expect(sanitizeCodeDefs(undefined)).toEqual(DEFAULT_CODE_DEFS)
    const defs = sanitizeCodeDefs([{ name: 'gesture', color: 'red' }, null])
    expect(defs).toHaveLength(6)
    expect(defs[0]).toEqual({ name: 'gesture', color: DEFAULT_CODE_DEFS[0].color })
    expect(defs[1]).toEqual(DEFAULT_CODE_DEFS[1])
  })
})

describe('sanitizeCodeIntervals', () => {
  it('keeps only well-formed intervals', () => {
    expect(
      sanitizeCodeIntervals([
        { slot: 0, start: 1, end: 2 },
        { slot: 6, start: 1, end: 2 },
        { slot: 1, start: 3, end: 3 },
        { slot: 1, start: NaN, end: 3 },
        null,
      ])
    ).toEqual([{ slot: 0, start: 1, end: 2 }])
    expect(sanitizeCodeIntervals([])).toBeUndefined()
    expect(sanitizeCodeIntervals('nope')).toBeUndefined()
  })
})

describe('clipCodes', () => {
  it('drops intervals after the time and shortens the one spanning it', () => {
    const codes = [
      { slot: 0, start: 1, end: 3 },
      { slot: 1, start: 5, end: 6 },
    ]
    expect(clipCodes(codes, 2)).toEqual([{ slot: 0, start: 1, end: 2 }])
    expect(clipCodes(codes, 1)).toBeUndefined()
    expect(clipCodes(undefined, 1)).toBeUndefined()
  })
})

describe('codeCsv', () => {
  const defs = sanitizeCodeDefs([{ name: 'gesture' }, { name: 'talk, loud' }, { name: '  ' }])

  it('writes code,start,end rows in time order using code names', () => {
    const csv = codeCsv(
      [
        { slot: 1, start: 4, end: 5.5 },
        { slot: 0, start: 1.234, end: 2 },
        { slot: 2, start: 6, end: 7 },
      ],
      defs
    )
    expect(csv.split('\n')).toEqual([
      'code,start,end',
      'gesture,1.23,2.00',
      '"talk, loud",4.00,5.50',
      'Code 3,6.00,7.00',
    ])
  })

  it('scales times like the movement file', () => {
    expect(codeCsv([{ slot: 0, start: 1, end: 2 }], defs, 10).split('\n')[1]).toBe(
      'gesture,10.00,20.00'
    )
  })
})

describe('codeSpans', () => {
  const points = [0, 1, 2, 3, 4, 5].map((time) => ({ time }))

  it('maps a lone code to the inclusive point indexes it covers', () => {
    expect(codeSpans(points, [{ slot: 0, start: 1.5, end: 4 }])).toEqual([
      { slot: 0, from: 1, to: 4 },
    ])
  })

  it('marks where codes overlap as mixed, and splits the rest by code', () => {
    expect(
      codeSpans(points, [
        { slot: 2, start: 1, end: 3 },
        { slot: 0, start: 2, end: 5 },
      ])
    ).toEqual([
      { slot: 2, from: 1, to: 2 },
      { slot: null, from: 2, to: 3 },
      { slot: 0, from: 3, to: 5 },
    ])
  })

  it('merges back-to-back stretches of the same code and skips gaps', () => {
    expect(
      codeSpans(points, [
        { slot: 1, start: 0, end: 1 },
        { slot: 1, start: 1, end: 2 },
        { slot: 1, start: 4, end: 5 },
      ])
    ).toEqual([
      { slot: 1, from: 0, to: 2 },
      { slot: 1, from: 4, to: 5 },
    ])
  })

  it('clamps a code that starts before the first point', () => {
    const late = [2, 3, 4].map((time) => ({ time }))
    expect(codeSpans(late, [{ slot: 0, start: 0, end: 3 }])).toEqual([{ slot: 0, from: 0, to: 1 }])
  })

  it('leaves out stretches that cover no recorded point', () => {
    const late = [2, 3].map((time) => ({ time }))
    expect(codeSpans(late, [{ slot: 0, start: 0, end: 1 }])).toEqual([])
    expect(codeSpans([], [{ slot: 0, start: 0, end: 1 }])).toEqual([])
    expect(codeSpans(points, [])).toEqual([])
  })
})

describe('colorRuns', () => {
  const colors = ['#aaa', '#bbb']
  const points = Array.from({ length: 10 }, (_, time) => ({ time }))

  it('is one run in the path color with no codes', () => {
    expect(colorRuns(points.slice(0, 5), [], '#f00', colors)).toEqual([
      { color: '#f00', from: 0, to: 4 },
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
  })

  it('colors a single-point path by its code', () => {
    expect(colorRuns([{ time: 0 }], [{ slot: 1, start: 0, end: 1 }], '#f00', colors)).toEqual([
      { color: '#bbb', from: 0, to: 0 },
    ])
    expect(colorRuns([], [], '#f00', colors)).toEqual([])
  })
})
