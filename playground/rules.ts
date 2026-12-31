// What the cards edit, and how it becomes a hookshot.toml.
import { stringify } from 'smol-toml'

export const conditions = { flag: 'with any of these flags', noflag: 'without these flags', via: 'run through' } as const
export type Condition = keyof typeof conditions
const keys = { flag: 'flags', noflag: 'without_flags', via: 'via' } as const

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
  blank({ on: 'path', glob: '/**/.env{,.*}', action: 'deny', msg: 'do not write .env files' }),
]

const words = (s: string | undefined) => (s ?? '').split(/[\s,]+/).filter(Boolean)
const entries = (r: Rule) => Object.entries(r.conds) as Array<[Condition, string]>

function missing(r: Rule): string | undefined {
  if (r.on === 'command' && !words(r.cmd).length) return 'a command'
  if (r.on === 'pipe' && !(words(r.from).length && words(r.to).length)) return 'both sides of the pipe'
  if (r.on === 'path' && !r.glob.trim()) return 'a file pattern'
  const empty = r.on === 'command' ? entries(r).find(([, v]) => !words(v).length) : undefined
  if (empty) return `something in "${conditions[empty[0]]}"`
  return r.msg.trim() ? undefined : 'a message'
}

function matcher(r: Rule): object {
  if (r.on === 'pipe') return { pipe: { from: words(r.from), to: words(r.to) } }
  if (r.on === 'path') return { path: r.glob.trim(), op: r.op }
  const flag = words(r.conds.flag)[0]
  const aliases = flag ? Object.fromEntries(words(r.also).map((a) => [a, flag])) : {}
  return {
    command: words(r.cmd),
    ...(words(r.sub).length ? { subcommand: words(r.sub) } : {}),
    ...Object.fromEntries(entries(r).map(([k, v]) => [keys[k], words(v)])),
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
