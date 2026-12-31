// What the cards edit, and how it becomes a hookshot.toml.
import { stringify } from 'smol-toml'

export const conditions = { arg: 'with any of these arguments', flag: 'with any of these flags', noflag: 'without these flags', via: 'run through', except: 'except' } as const
export type Condition = keyof typeof conditions
const keys = { arg: 'args', flag: 'flags', noflag: 'without_flags', via: 'via', except: 'except' } as const
/** The conditions each kind of rule can have; others are kept while the kind is changed, but not used. */
export const conditionsFor: Record<Rule['on'], readonly Condition[]> = { command: ['arg', 'flag', 'noflag', 'via'], pipe: [], path: ['except'] }

export interface Rule {
  on: 'command' | 'pipe' | 'path'
  cmd: string
  sub: string
  conds: Partial<Record<Condition, string>>
  also: string
  from: string
  to: string
  glob: string
  op: 'write' | 'read' | 'any'
  action: 'deny' | 'ask' | 'note'
  msg: string
}
export const blank = (over: Partial<Rule> = {}): Rule => ({
  on: 'command', cmd: '', sub: '', conds: {}, also: '', from: '', to: '', glob: '', op: 'write', action: 'ask', msg: '', ...over,
})

export const starter = (): Rule[] => [
  blank({ cmd: 'git', sub: 'push', conds: { flag: '--force', noflag: '--force-with-lease' }, also: '-f', action: 'deny', msg: 'use --force-with-lease' }),
  blank({ on: 'pipe', from: 'curl, wget', to: 'bash, sh, zsh', msg: 'this pipes a download into a shell' }),
  blank({ on: 'path', glob: '/**/.env{,.*}', conds: { except: '/**/.env.example' }, action: 'deny', msg: 'do not write .env files' }),
]

const words = (s: string | undefined) => (s ?? '').split(/[\s,]+/).filter(Boolean)
// A comma inside {a,b} belongs to the pattern.
const globs = (s: string) => s.match(/(?:\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|[^\s,])+/g) ?? []
const split = (k: Condition, s: string) => (k === 'except' ? globs(s) : words(s))
export const entries = (r: Rule) => (Object.entries(r.conds) as Array<[Condition, string]>).filter(([k]) => conditionsFor[r.on].includes(k))
const given = (r: Rule) => Object.fromEntries(entries(r).map(([k, v]) => [keys[k], split(k, v)]))

function missing(r: Rule): string | undefined {
  if (r.on === 'command' && !words(r.cmd).length) return 'a command'
  if (r.on === 'pipe' && !(words(r.from).length && words(r.to).length)) return 'both sides of the pipe'
  if (r.on === 'path' && !r.glob.trim()) return 'a file pattern'
  const empty = entries(r).find(([k, v]) => !split(k, v).length)
  if (empty) return `something in "${conditions[empty[0]]}"`
  return r.msg.trim() ? undefined : 'a message'
}

function matcher(r: Rule): object {
  if (r.on === 'pipe') return { pipe: { from: words(r.from), to: words(r.to) } }
  if (r.on === 'path') return { path: r.glob.trim(), op: r.op, ...given(r) }
  const flag = words(r.conds.flag)[0]
  const aliases = flag ? Object.fromEntries(words(r.also).map((a) => [a, flag])) : {}
  return {
    command: words(r.cmd),
    ...(words(r.sub).length ? { subcommand: words(r.sub) } : {}),
    ...given(r),
    ...(Object.keys(aliases).length ? { aliases } : {}),
  }
}

/** Unfinished rules are left out, and named in problems. */
export function toToml(rules: readonly Rule[]): { toml: string; problems: string[] } {
  const problems: string[] = []
  const config: Record<string, unknown> = { version: 1 }
  for (const [i, r] of rules.entries()) {
    const need = missing(r)
    if (need) problems.push(`Rule ${i + 1} is left out until it has ${need}.`)
    else config[r.action] = [...((config[r.action] as object[] | undefined) ?? []), { ...matcher(r), message: r.msg.trim() }]
  }
  return { toml: stringify(config), problems }
}
