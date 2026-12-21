import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { guardrails } from '../examples/guardrails/hooks.ts'
import { handlePreToolUse } from '../src/claude.ts'
import { shellNames } from '../src/shell-names.ts'
import { tempDirs } from './support/tmp.ts'

const tmp = tempDirs()
const snapshot = "# Snapshot file\nunalias -a\n# Functions\nmyfn () {\n\t:\n}\n# Aliases\nalias -- ll='ls -l'\n"

function home(files: Record<string, string>): string {
  const dir = tmp('hookshot-snap-')
  const snapshots = join(dir, '.claude', 'shell-snapshots')
  mkdirSync(snapshots, { recursive: true })
  for (const [name, text] of Object.entries(files)) writeFileSync(join(snapshots, name), text)
  return dir
}

const decide = async (command: string, h: string) =>
  (await handlePreToolUse(guardrails, { tool_name: 'Bash', tool_input: { command } }, { cwd: '/p', root: '/p', home: h }))?.hookSpecificOutput
    .permissionDecision

describe('shell snapshots', () => {
  test('lists functions and aliases', () => {
    expect([...shellNames(home({ 'snapshot-zsh-a.sh': snapshot }))!].sort()).toEqual(['ll', 'myfn'])
  })

  test.each([
    ['none saved', {}],
    ['another shell', { 'snapshot-bash-a.sh': snapshot }],
    ['another layout', { 'snapshot-zsh-a.sh': 'myfn() { :; }' }],
  ] as [string, Record<string, string>][])('is unknown with %s', (_, files) => {
    expect(shellNames(home(files))).toBeUndefined()
  })

  test.each([
    ['x=ls; git status; $x', undefined],
    ['x=ls; myfn; $x', 'ask'],
    ['x=ls; ll; $x', 'ask'],
    ['x=ls; command myfn; $x', 'ask'],
    ['x=myfn; $x; y=ls; $y', 'ask'],
  ])('%j -> %s', async (command, want) => {
    expect(await decide(command, home({ 'snapshot-zsh-a.sh': snapshot }))).toBe(want)
  })
})
