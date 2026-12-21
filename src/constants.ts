import type { Assign, Stmt } from './ast.ts'
import { type Segment, type WordValue, wordValue } from './word.ts'

/** A variable whose value, or at least file name, the command text fixes from byte offset `after` on. */
export interface Constant {
  value: Segment[]
  after: number
}
export type Constants = ReadonlyMap<string, Constant>

// No whitespace, glob, ~ or = characters: the value is one word in bash and zsh, however it is used.
const plainValue = /^[\w./:@%+,-]+$/

// Names the shell sets, ties to other values or refuses to assign.
const special = new Set(
  ('_ IFS HOME PWD OLDPWD PATH path CDPATH cdpath FPATH fpath MANPATH manpath module_path mailpath fignore psvar watch ' +
    'RANDOM SRANDOM SECONDS LINENO UID EUID GID EGID PPID SHLVL HISTCMD EPOCHSECONDS EPOCHREALTIME OPTIND ERRNO USERNAME ' +
    'COLUMNS LINES TTYIDLE histchars signals dirstack status pipestatus argv options commands aliases functions funcstack').split(' '),
)

// Builtins that can set a variable named elsewhere than in the text, so no value is certain.
const setters = new Set(
  ('eval source . read unset getopts mapfile readarray trap vared let printf print declare typeset local export readonly ' +
    'integer float zparseopts zmodload zstyle zformat strftime sysread sysopen emulate autoload wait compadd').split(' '),
)

/** Whether running `name` with these arguments may change a variable. An unknown command may be any of them. */
export function maySet(name: string | undefined, args: readonly (string | undefined)[]): boolean {
  if (name === undefined) return true
  if (name === 'set') return args.some((a) => a === undefined || /^[-+]\w*A/.test(a))
  if (name === 'printf' || name === 'print') return args.some((a) => a === undefined || a.startsWith('-v'))
  return setters.has(name)
}

// Every mention of the name must be its one assignment, a plain $name or ${name}, or part of a path or flag.
function onlyReads(command: string, name: string): boolean {
  let assigned = 0
  for (const m of command.matchAll(new RegExp(`(?<!\\w)${name}(?!\\w)`, 'g'))) {
    const before = command.slice(Math.max(0, m.index - 2), m.index)
    const after = command[m.index + name.length] ?? ''
    if (before.endsWith('$') && after !== ':' && after !== '[') continue
    if (before === '${' && after === '}') continue
    if (/[/.-]$/.test(before) || after === '/' || after === '.') continue
    if (after !== '=' || ++assigned > 1) return false
  }
  return true
}

// Builtins that run no user code, for when the shell's own functions are not known.
const harmless = new Set('echo cd pwd test [ true false : set exit return shift'.split(' '))

/** Whether running the command written as `word` could run a shell function, which may set any variable. */
export function mayBeFunction(word: string, names: ReadonlySet<string> | undefined): boolean {
  if (names) return names.has(word)
  return !word.includes('/') && !harmless.has(word)
}

// The whole value, or a run-time directory before a literal file name ($d/tool). $PWD moves with cd.
function known(w: WordValue): Segment[] | undefined {
  if (w.kind === 'literal') return plainValue.test(w.text) ? [w.text] : undefined
  const last = w.segments.at(-1)
  if (typeof last !== 'string' || !last.includes('/')) return undefined
  const fine = w.segments.every((s) => (typeof s === 'string' ? s === '' || plainValue.test(s) : s.dynamic !== '$PWD' && s.dynamic !== '$OLDPWD'))
  return fine ? w.segments : undefined
}

const isPlain = (a: Assign) => !a.Append && !a.Naked && !a.Index && !a.Array && a.Name && a.Value

/** Variables set once, to a literal, by a statement of the command's own list that always runs. */
export function constantsOf(command: string, stmts: readonly Stmt[]): Constants {
  const out = new Map<string, Constant>()
  // IFS changes how values split, and arithmetic can assign.
  if (command.includes('((') || /\bIFS\b/.test(command)) return out
  for (const s of stmts) {
    if (s.Background || s.Disown || s.Coprocess || s.Negated || s.Redirs?.length) continue
    if (s.Cmd?.Type !== 'CallExpr' || s.Cmd.Args?.length) continue
    for (const a of s.Cmd.Assigns ?? []) {
      if (!isPlain(a)) continue
      const name = a.Name!.Value!
      const value = known(wordValue(a.Value!))
      if (!value || special.has(name)) continue
      if (/^(BASH|ZSH)/.test(name) || !onlyReads(command, name)) continue
      out.set(name, { value, after: a.End.Offset })
    }
  }
  return out
}
