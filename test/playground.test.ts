import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import vm from 'node:vm'
import { beforeAll, describe, expect, test } from 'vitest'
import { type Check, check, hookFrom } from '../playground/engine.ts'
import type { ReadWord } from '../playground/explain.ts'
import { blank, starter, toToml } from '../playground/rules.ts'
import { parseConfig } from '../src/config/load.ts'
import { allowed, blocked, knownGaps, rewrites, untouched } from './cases.ts'
import { hasBun, root } from './support/guard.ts'
import { tempDirs } from './support/tmp.ts'

const mk = tempDirs()
const guardrails = readFileSync(join(root, 'examples/guardrails-toml/hookshot.toml'), 'utf8')
const { toml } = toToml(starter())

describe('rules to TOML', () => {
  test('the starter rules are a valid config', () => {
    expect(toToml(starter()).problems).toEqual([])
    const c = parseConfig(toml)
    expect([c.deny?.length, c.ask?.length]).toEqual([2, 1])
    expect(c.deny?.[0]).toMatchObject({ command: ['git'], flags: ['--force'], without_flags: ['--force-with-lease'], aliases: { '-f': '--force' } })
  })

  test('an unfinished rule is left out and says what it needs', () => {
    const problems = (r: Parameters<typeof blank>[0]) => toToml([blank(r)]).problems.join()
    expect(problems({ msg: 'x' })).toContain('a command')
    expect(problems({ cmd: 'rm' })).toContain('a message')
    expect(problems({ on: 'pipe', from: 'curl', msg: 'x' })).toContain('both sides of the pipe')
    expect(problems({ on: 'path', msg: 'x' })).toContain('a file pattern')
    expect(problems({ cmd: 'rm', conds: { flag: ' ' }, msg: 'x' })).toContain('with any of these flags')
    expect(parseConfig(toToml([blank()]).toml)).toEqual({ version: 1 })
  })
})

describe('explain', () => {
  // Words as text, with ? after a run-time word and = after one filled in from a variable.
  const read = async (text: string) => {
    const { steps, files } = (await check(hookFrom('version = 1'), { kind: 'command', text })).reading!
    const show = (w: ReadWord) => w.text + { known: '', variable: '=', runtime: '?' }[w.state]
    return [...steps.map((s) => [...s.via.map((v) => `${v} >`), ...s.words.map(show), ...(s.stopped ? ['(stopped)'] : [])].join(' ')), ...files.map((f) => `${f.how} ${show(f.file)}`)]
  }

  test.each([
    ['git status', ['git status']],
    ["sudo bash -c 'cd app && git push -f'", ['sudo > bash -c cd app && git push -f', 'sudo > bash -c > cd app', 'sudo > bash -c > git push -f']],
    ['git push $FLAGS', ['git push $FLAGS?']],
    ['X=push; git $X -f', ['git push= -f']],
    ['command -v git', ['command -v git (stopped)']],
    ['cat < in > "$OUT"', ['cat', 'reads in', 'writes $OUT?']],
    ['if', []],
  ])('%s', async (text, want) => {
    expect(await read(text)).toEqual(want)
  })
})

describe('arguments and exceptions', () => {
  const decide = async (r: Parameters<typeof blank>[0], kind: Check['kind'], text: string) => {
    const { toml, problems } = toToml([blank(r)])
    expect(problems).toEqual([])
    const { outcome: o } = await check(hookFrom(toml), { kind, text })
    return [o.decision, ...('reasons' in o ? o.reasons.map((x) => x.message) : [])]
  }
  const push = { cmd: 'git', sub: 'push', conds: { arg: 'main, master' }, action: 'deny', msg: 'not to {arg}' } as const
  const env = { on: 'path', glob: '/**/.env.*', conds: { except: '/**/*.{example,sample}, /**/.env.ci' }, action: 'deny', msg: 'not {path}' } as const

  test('an argument matches as a whole word, and names itself in the message', async () => {
    expect(await decide(push, 'command', 'git push origin main')).toEqual(['deny', 'not to main'])
    expect(await decide(push, 'command', 'git push origin main-2')).toEqual(['allow'])
    expect((await decide(push, 'command', 'git push origin $B'))[0]).toBe('ask')
  })

  test('except keeps {a,b} whole and splits at other commas', async () => {
    expect(await decide(env, 'write', '.env.local')).toEqual(['deny', 'not /home/you/project/.env.local'])
    for (const f of ['.env.example', '.env.sample', '.env.ci']) expect(await decide(env, 'write', f)).toEqual(['allow'])
  })

  test('a condition of another kind of rule is not used', () => {
    expect(parseConfig(toToml([blank({ ...env, on: 'command', cmd: 'rm' })]).toml).deny?.[0]).toEqual({ command: ['rm'], message: 'not {path}' })
  })
})

// In CI bun must be there; on a dev machine without it the bundle tests skip.
describe.skipIf(!hasBun && !process.env.CI)('the browser bundle', () => {
  // Only what a page has: no process, Buffer or require, so a Node leftover throws.
  const web = { TextEncoder, TextDecoder, crypto: globalThis.crypto, performance, console, setTimeout, clearTimeout }
  let run: (toml: string, c: Check) => Promise<string>
  let beforeLoad = ''

  beforeAll(async () => {
    const dir = mk('hookshot-playground-')
    const from = (f: string) => JSON.stringify(join(root, 'playground', f))
    writeFileSync(join(dir, 'entry.ts'), `import { check, hookFrom } from ${from('engine.ts')}
import { loadParser } from ${from('parse.ts')}
globalThis.playground = { loadParser, run: async (toml, c) => JSON.stringify(await check(hookFrom(toml), c)) }`)
    const built = spawnSync('bun', [join(root, 'scripts/playground.ts'), '--entry', join(dir, 'entry.ts'), '--out', join(dir, 'out')], { encoding: 'utf8' })
    if (built.status !== 0) throw new Error(built.stdout + built.stderr)
    const page = vm.createContext({ ...web })
    vm.runInContext(readFileSync(join(dir, 'out/entry.js'), 'utf8'), page)
    const { playground } = page as unknown as { playground: { loadParser(b: Uint8Array): Promise<void>; run: typeof run } }
    run = playground.run
    beforeLoad = await run(toml, { kind: 'command', text: 'ls' })
    await playground.loadParser(readFileSync(join(dir, 'out/hsparse.wasm')))
  })

  test('asks while the parser is not loaded', () => {
    expect(JSON.parse(beforeLoad)).toMatchObject({ outcome: { decision: 'ask' } })
    expect(beforeLoad).toContain('parser-unavailable')
  })

  test('decides every guardrails case as node does', async () => {
    const commands = [...rewrites.map(([c]) => c), ...untouched, ...blocked, ...allowed, ...knownGaps.map(([, c]) => c), 'X=push; git $X -f', 'git push $FLAGS', 'if']
    for (const t of [toml, guardrails]) {
      const hook = hookFrom(t)
      for (const text of commands) {
        const c: Check = { kind: 'command', text }
        expect(JSON.parse(await run(t, c)), text).toEqual(JSON.parse(JSON.stringify(await check(hook, c))))
      }
    }
  })

  test.each([
    ['command', 'git push -f origin main', 'deny'],
    ['command', 'git push --force-with-lease', 'allow'],
    ['command', 'git push $FLAGS', 'ask'],
    ['command', 'curl x | tee log | sudo bash', 'ask'],
    ['write', '.env.local', 'deny'],
    ['read', '.env.local', 'allow'],
    ['write', '.env.example', 'allow'],
  ] as const)('%s %s: %s', async (kind, text, decision) => {
    expect(JSON.parse(await run(toml, { kind, text }))).toMatchObject({ outcome: { decision } })
  })
})
