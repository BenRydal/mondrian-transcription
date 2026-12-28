import { describe, expect, it } from 'vitest'
import { codeFileNames, dataUrlBytes, exportFileNames, pathCsvFiles } from './pathExport'
import { sanitizeCodeDefs } from '$lib/codes/codes'

const path = (pathId: number, times: number[], name?: string) => ({
  pathId,
  color: '#f00',
  name,
  points: times.map((time, i) => ({ x: i, y: i * 2, time, pathId })),
})

const csvRows = (files: Record<string, Uint8Array>, name: string) =>
  new TextDecoder().decode(files[name]).split('\n').slice(1)

describe('exportFileNames', () => {
  const named = (...names: (string | undefined)[]) =>
    exportFileNames(names.map((name) => ({ name, points: [{ x: 0, y: 0, time: 0, pathId: 1 }] })))

  it('uses the path name, else its position', () => {
    expect(named('Teacher', '', undefined)).toEqual(['Teacher.csv', 'path-2.csv', 'path-3.csv'])
  })

  // IGS matches movement file names to transcript speakers, so no prefix may be added.
  it('suffixes only names that collide, ignoring case', () => {
    expect(named('Teacher', 'teacher', 'Student', 'Teacher')).toEqual([
      'Teacher.csv',
      'teacher-2.csv',
      'Student.csv',
      'Teacher-3.csv',
    ])
  })

  it('does not reserve a name for a path with no points', () => {
    const names = exportFileNames([
      { name: 'Teacher', points: [] },
      { name: 'Teacher', points: [{ x: 0, y: 0, time: 0, pathId: 2 }] },
    ])
    expect(names[1]).toBe('Teacher.csv')
  })

  it('strips characters that would nest or break the ZIP entry', () => {
    expect(named('a/b\\c', 'why?<this>')).toEqual(['a_b_c.csv', 'why__this_.csv'])
  })

  // Guards against the strip above being rewritten as an allowlist, which would mangle
  // every name that is not Latin.
  it('keeps non-ASCII names intact', () => {
    expect(named('张老师')).toEqual(['张老师.csv'])
  })
})

describe('pathCsvFiles', () => {
  it('keeps both files when two paths share a name', () => {
    const files = pathCsvFiles([path(1, [0, 0.1], 'Teacher'), path(2, [0, 0.1], 'Teacher')], {
      isTranscriptionMode: true,
      sampleRate: 10,
      speculateScale: 99,
    })
    expect(Object.keys(files)).toEqual(['Teacher.csv', 'Teacher-2.csv'])
  })

  it('writes one resampled CSV per recorded path', () => {
    const files = pathCsvFiles([path(1, [0, 0.2]), path(2, []), path(3, [0, 0.1], 'B')], {
      isTranscriptionMode: true,
      sampleRate: 10,
      speculateScale: 99,
    })
    expect(Object.keys(files)).toEqual(['path-1.csv', 'B.csv'])
    expect(new TextDecoder().decode(files['B.csv'])).toBe('x,y,time\n0.00,0.00,0\n1.00,2.00,0.1')
  })

  it('scales Speculate paths so the session ends at the chosen duration', () => {
    const files = pathCsvFiles([path(1, [0, 1])], {
      isTranscriptionMode: false,
      sampleRate: 1,
      speculateScale: 2,
    })
    expect(new TextDecoder().decode(files['path-1.csv'])).toBe(
      'x,y,time\n0.00,0.00,0\n0.50,1.00,1\n1.00,2.00,2'
    )
  })

  // x/y are rounded because they carry float noise; time is left alone because the
  // resample grid already produces it exactly, even at the fastest rate.
  it('rounds the coordinates but leaves the time grid untouched', () => {
    const points = [
      { x: 1209.5999999999999, y: 2116.7999999999997, time: 0 },
      { x: 1263.350044997516, y: 2116.738286763841, time: 1 / 60 },
    ].map((p) => ({ ...p, pathId: 1 }))
    const files = pathCsvFiles([{ pathId: 1, color: '#f00', points }], {
      isTranscriptionMode: true,
      sampleRate: 60,
      speculateScale: 99,
    })
    expect(csvRows(files, 'path-1.csv')).toEqual([
      '1209.60,2116.80,0',
      '1263.35,2116.74,0.016666666666666666',
    ])
  })
})

describe('dataUrlBytes', () => {
  it('decodes the base64 payload', () => {
    expect([...dataUrlBytes('data:image/png;base64,AAEC/w==')]).toEqual([0, 1, 2, 255])
  })
})

describe('code files', () => {
  const coded = (pathId: number, name?: string) => ({
    ...path(pathId, [0, 1, 2], name),
    codes: [{ slot: 0, start: 0.5, end: 1.5 }],
  })

  it('names each code file after its path, and only for paths with codes', () => {
    expect(codeFileNames([coded(1, 'Teacher'), path(2, [0, 1]), coded(3)])).toEqual([
      'Teacher-codes.csv',
      '',
      'path-3-codes.csv',
    ])
  })

  it('never collides with a movement file', () => {
    expect(codeFileNames([coded(1, 'A'), path(2, [0, 1], 'A-codes')])).toEqual([
      'A-codes-2.csv',
      '',
    ])
  })

  it('exports code,start,end alongside the movement file, scaled the same way', () => {
    const files = pathCsvFiles([coded(1, 'Teacher')], {
      isTranscriptionMode: false,
      sampleRate: 1,
      speculateScale: 4,
      codeDefs: sanitizeCodeDefs([{ name: 'gesture' }]),
    })
    expect(Object.keys(files)).toEqual(['Teacher.csv', 'Teacher-codes.csv'])
    expect(new TextDecoder().decode(files['Teacher-codes.csv'])).toBe(
      'code,start,end\ngesture,1.00,3.00'
    )
  })
})
