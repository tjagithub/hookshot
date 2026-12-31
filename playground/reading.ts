import { visible } from '../src/visible.ts'
import { el } from './dom.ts'
import type { ReadWord, Reading, Step } from './explain.ts'

const titles = { known: '', variable: 'Filled in from a variable set earlier in the command', runtime: 'Only known when the command runs' } as const

const short = { known: '', variable: ' (from a variable)', runtime: ' (run-time value)' } as const
const chip = (w: ReadWord) => el('code', { className: w.state, title: titles[w.state] }, visible(w.text) || "''", ...(short[w.state] ? [el('span', { className: 'sr', textContent: short[w.state] })] : []))

function step(s: Step): HTMLElement {
  const via = s.via.map((v) => el('span', { className: 'via', textContent: `${visible(v)} →` }))
  const end = s.stopped ? [el('span', { className: 'via', textContent: 'no command to check found inside' })] : []
  return el('li', {}, ...via, ...s.words.map(chip), ...end)
}

/** The lines under "How hookshot reads it". */
export function readingLines(r: Reading): HTMLElement[] {
  const files = r.files.map((f) => el('li', {}, el('span', { className: 'via', textContent: f.how }), chip(f.file)))
  const all = [...r.steps.map(step), ...files]
  const states = new Set([...r.steps.flatMap((s) => s.words), ...r.files.map((f) => f.file)].map((w) => w.state))
  const key = (['variable', 'runtime'] as const).filter((s) => states.has(s))
  if (!all.length) return [el('p', { textContent: 'No commands were read.' })]
  return [el('ul', {}, ...all), ...key.map((s) => el('p', { className: 'key' }, el('code', { className: s, textContent: 'abc' }), titles[s]))]
}
