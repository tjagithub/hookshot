import type { Call, Unknown } from './extract.ts'
import { braceExpansion } from './word.ts'

/** Replace bytes [start, end) of the original command with text. Offsets are UTF-8 bytes. */
export interface Edit {
  start: number
  end: number
  text: string
  rule?: string
}
export interface Reason {
  rule: string
  message: string
}
export type RuleUnknown = Unknown & { rule?: string }

/** What every rule said. combine() concatenates; resolve() applies precedence once, at the end. */
export interface Verdict {
  deny: Reason[]
  ask: Reason[]
  unknown: RuleUnknown[]
  edits: Edit[]
  notes: Reason[]
}

export const pass = (): Verdict => ({ deny: [], ask: [], unknown: [], edits: [], notes: [] })
export const deny = (rule: string, message: string): Verdict => ({ ...pass(), deny: [{ rule, message }] })
export const ask = (rule: string, message: string): Verdict => ({ ...pass(), ask: [{ rule, message }] })
export const note = (rule: string, message: string): Verdict => ({ ...pass(), notes: [{ rule, message }] })
export const unknown = (u: RuleUnknown): Verdict => ({ ...pass(), unknown: [u] })
export const rewrite = (edits: Edit[], notes: Reason[] = []): Verdict => ({ ...pass(), edits, notes })

export function combine(...vs: Verdict[]): Verdict {
  const out = pass()
  for (const v of vs) {
    out.deny.push(...v.deny)
    out.ask.push(...v.ask)
    out.unknown.push(...v.unknown)
    out.edits.push(...v.edits)
    out.notes.push(...v.notes)
  }
  return out
}

/**
 * An edit of [start, end) in one call's script, or null when that text cannot be edited in place. A brace word
 * ({a,b}) is several argv words with one span, and a substituted `$x` is not its value: an edit touching either is null.
 */
export function edit(call: Call, start: number, end: number, text: string): Edit | null {
  if (call.base === null) return null
  if (call.words.some((w) => w.start < Math.max(end, start + 1) && start < w.end && (w.substituted || braceExpansion(w) !== undefined))) return null
  if (call.origin.kind === 'single-quoted' && text.includes("'")) return null
  return { start: call.base + start, end: call.base + end, text }
}

export interface Policy {
  /** What an Unknown becomes. Default 'ask'. */
  onUnknown: 'ask' | 'deny' | 'allow'
}

export type Outcome =
  | { decision: 'deny'; reasons: Reason[] }
  | { decision: 'ask'; reasons: Reason[]; command?: string; notes: Reason[] }
  | { decision: 'allow'; command?: string; notes: Reason[] }

const sameEdit = (a: Edit, b: Edit) => a.start === b.start && a.end === b.end && a.text === b.text

/** Sorted, de-duplicated edits, or the pair that overlaps. Two inserts at one offset also conflict. */
export function orderEdits(edits: Edit[]): { ok: Edit[] } | { conflict: [Edit, Edit] } {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end)
  const ok: Edit[] = []
  for (const e of sorted) {
    const prev = ok.at(-1)
    if (prev && sameEdit(prev, e)) continue
    if (prev && (e.start < prev.end || (e.start === prev.start && e.start === e.end))) return { conflict: [prev, e] }
    ok.push(e)
  }
  return { ok }
}

export function applyEdits(command: string, edits: Edit[]): string {
  const utf8 = new TextEncoder()
  const bytes = utf8.encode(command)
  const parts: Uint8Array[] = []
  let at = 0
  for (const e of edits) {
    if (e.start < at || e.end < e.start || e.end > bytes.length) throw new RangeError(`edit ${e.start}-${e.end} out of range`)
    parts.push(bytes.subarray(at, e.start), utf8.encode(e.text))
    at = e.end
  }
  parts.push(bytes.subarray(at))
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0))
  let o = 0
  for (const x of parts) {
    out.set(x, o)
    o += x.length
  }
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(out)
}

export const unknownMessage = (u: RuleUnknown) =>
  `hookshot could not check this command (${u.why}${u.rule ? `, ${u.rule}` : ''}): ${u.detail}`

export function resolve(v: Verdict, command: string, policy: Policy = { onUnknown: 'ask' }): Outcome {
  const unknowns = [...v.unknown]
  let edits: Edit[] = []
  const ordered = orderEdits(v.edits)
  if ('conflict' in ordered) {
    const [a, b] = ordered.conflict
    unknowns.push({ why: 'edit-conflict', detail: `rules ${a.rule ?? '?'} and ${b.rule ?? '?'} edit the same text` })
  } else edits = ordered.ok

  let next: string | undefined
  try {
    next = edits.length ? applyEdits(command, edits) : undefined
  } catch (e) {
    unknowns.push({ why: 'rule-error', detail: e instanceof Error ? e.message : String(e) })
  }

  const asUnknown = unknowns.map((u): Reason => ({ rule: u.rule ?? 'hookshot', message: unknownMessage(u) }))
  const denyReasons = [...v.deny, ...(policy.onUnknown === 'deny' ? asUnknown : [])]
  if (denyReasons.length) return { decision: 'deny', reasons: denyReasons }
  const notes = [...v.notes, ...(policy.onUnknown === 'allow' ? asUnknown : [])]
  const askReasons = [...v.ask, ...(policy.onUnknown === 'ask' ? asUnknown : [])]
  const changed = next !== undefined && next !== command ? { command: next } : {}
  if (askReasons.length) return { decision: 'ask', reasons: askReasons, notes, ...changed }
  return { decision: 'allow', notes, ...changed }
}
