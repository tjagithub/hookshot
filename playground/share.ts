// Rules and checks as a link: a #hash, which browsers never send to the server. What comes back in is untrusted.
import { visible } from '../src/visible.ts'
import type { Check } from './engine.ts'
import { type Rule, blank, conditions } from './rules.ts'

export interface Shared {
  rules: Rule[]
  checks: Check[]
}
const prefix = '#v1='
const maxItems = 100
export const enums = { on: ['command', 'pipe', 'path'], op: ['write', 'read', 'any'], action: ['deny', 'ask', 'note'] } as const
export const checkKinds = ['command', 'write', 'read'] as const

function fields(v: unknown, at: string): Array<[string, unknown]> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${at} is not an object`)
  return Object.entries(v)
}

// Hidden characters are refused: a rule must be what it looks like before someone copies its TOML.
function text(v: unknown, at: string): string {
  if (typeof v !== 'string') throw new Error(`${at} is not text`)
  if (visible(v) !== v) throw new Error(`${at} has hidden characters`)
  return v
}
function oneOf(v: unknown, allowed: readonly string[], at: string): string {
  if (typeof v !== 'string' || !allowed.includes(v)) throw new Error(`${at} is not one of ${allowed.join(', ')}`)
  return v
}
function list<T>(v: unknown, at: string, read: (x: unknown, at: string) => T): T[] {
  if (!Array.isArray(v) || v.length > maxItems) throw new Error(`${at} is not a list of at most ${maxItems}`)
  return v.map((x, i) => read(x, `${at} ${i + 1}`))
}

function readRule(v: unknown, at: string): Rule {
  const known = Object.keys(blank())
  const read = ([k, x]: [string, unknown]) => {
    if (!known.includes(k)) throw new Error(`${at} has an unknown field ${JSON.stringify(k)}`)
    if (k === 'conds') return [k, Object.fromEntries(fields(x, `${at} conds`).map(([c, w]) => [oneOf(c, Object.keys(conditions), `${at} condition`), text(w, `${at} ${c}`)]))]
    return [k, k in enums ? oneOf(x, enums[k as keyof typeof enums], `${at} ${k}`) : text(x, `${at} ${k}`)]
  }
  return blank(Object.fromEntries(fields(v, at).map(read)) as Partial<Rule>)
}
export const readRules = (v: unknown) => list(v, 'rule', readRule)

export function readCheck(v: unknown, at = 'check'): Check {
  const o = Object.fromEntries(fields(v, at))
  return { kind: oneOf(o.kind, checkKinds, `${at} kind`) as Check['kind'], text: text(o.text, `${at} text`) }
}

export function toHash({ rules, checks }: Shared): string {
  const start = blank() as unknown as Record<string, unknown>
  const small = rules.map((r) => Object.fromEntries(Object.entries(r).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(start[k]))))
  const bytes = new TextEncoder().encode(JSON.stringify({ rules: small, checks }))
  const base64 = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
  return prefix + base64.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function unpack(data: string): unknown {
  try {
    const binary = atob(data.replaceAll('-', '+').replaceAll('_', '/'))
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))))
  } catch {
    throw new Error('it is damaged or incomplete')
  }
}

/** undefined when the hash is not a shared link; throws when it is one but is damaged. */
export function fromHash(hash: string): Shared | undefined {
  if (!hash.startsWith(prefix)) return undefined
  const o = Object.fromEntries(fields(unpack(hash.slice(prefix.length)), 'the link'))
  return { rules: readRules(o.rules), checks: list(o.checks, 'check', readCheck) }
}
