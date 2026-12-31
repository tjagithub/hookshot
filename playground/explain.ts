// What hookshot read in a command, as plain data for the page. It only describes the extraction; it decides nothing.
import type { Extraction, RedirectInfo } from '../src/extract.ts'
import type { WordValue } from '../src/word.ts'

/** known: written in the command; variable: filled in from an earlier assignment; runtime: only the shell knows it. */
export type WordState = 'known' | 'variable' | 'runtime'
export interface ReadWord {
  text: string
  state: WordState
}
export interface Step {
  /** What it was unwrapped from, outermost first: sudo, then bash -c. */
  via: string[]
  words: ReadWord[]
  /** No command to check was found in it, as with `command -v git` or a wrapper flag hookshot does not know. */
  stopped?: true
}
export interface Reading {
  steps: Step[]
  files: Array<{ how: 'writes' | 'reads'; file: ReadWord }>
}

function readWord(w: WordValue): ReadWord {
  if (w.kind === 'dynamic') return { text: w.hint, state: 'runtime' }
  return { text: w.text, state: w.substituted ? 'variable' : 'known' }
}

const fileOf = (r: RedirectInfo): Reading['files'] => {
  const how = r.kind === 'write' ? 'writes' : r.kind === 'read' ? 'reads' : undefined
  return how && r.target ? [{ how, file: readWord(r.target) }] : []
}

export function explain(x: Extraction): Reading {
  const steps = x.calls.flatMap((call): Step[] => {
    const found = x.invocations.filter((i) => i.call === call)
    if (!found.length) return [{ via: [], words: call.words.map(readWord), stopped: true }]
    return found.map((i) => ({ via: i.via, words: i.argv.map(readWord) }))
  })
  return { steps, files: x.redirects.flatMap(fileOf) }
}
