import { expect, describe, test } from 'vitest'
import { check, hookFrom } from '../playground/engine.ts'
import { type Rule, blank, starter, toToml } from '../playground/rules.ts'
import { fromHash, toHash } from '../playground/share.ts'
import { type Page, answer, toolsFor } from '../playground/webmcp.ts'

const link = (v: unknown) => `#v1=${Buffer.from(JSON.stringify(v)).toString('base64url')}`

describe('shared links', () => {
  test('rules and checks survive the round trip', () => {
    const shared = { rules: [...starter(), blank({ msg: 'naïve 🪝' }), blank()], checks: [{ kind: 'command' as const, text: 'echo "日本" && ls' }] }
    const hash = toHash(shared)
    expect(hash).toMatch(/^#v1=[\w-]+$/)
    expect(fromHash(hash)).toEqual(shared)
  })

  test('another hash is not a link', () => {
    expect([fromHash(''), fromHash('#rules')]).toEqual([undefined, undefined])
  })

  test.each([
    ['not base64', '#v1=%%%', 'damaged'],
    ['not JSON', `#v1=${btoa('nope')}`, 'damaged'],
    ['no rules', link({ checks: [] }), 'rule is not a list'],
    ['an unknown field', link({ rules: [{ cmdd: 'x' }], checks: [] }), 'unknown field "cmdd"'],
    ['a __proto__ field', `#v1=${btoa('{"rules":[{"__proto__":{}}],"checks":[]}')}`, 'unknown field'],
    ['a wrong type', link({ rules: [{ cmd: 1 }], checks: [] }), 'rule 1 cmd is not text'],
    ['an unknown action', link({ rules: [{ action: 'allow' }], checks: [] }), 'rule 1 action is not one of'],
    ['an unknown condition', link({ rules: [{ conds: { x: '' } }], checks: [] }), 'condition is not one of'],
    ['a hidden character', link({ rules: [{ msg: `a${String.fromCodePoint(0x202e)}b` }], checks: [] }), 'hidden characters'],
    ['an unknown check', link({ rules: [], checks: [{ kind: 'run', text: '' }] }), 'check 1 kind is not one of'],
    ['too many rules', link({ rules: Array(101).fill({}), checks: [] }), 'at most 100'],
  ])('refuses %s', (_, hash, error) => {
    expect(() => fromHash(hash)).toThrow(error)
  })
})

describe('agent tools', () => {
  let rules: Rule[] = starter()
  const page: Page = {
    rules: () => rules,
    config: () => toToml(rules),
    setRules: (r) => (rules = r),
    check: (c) => check(hookFrom(toToml(rules).toml), c),
  }
  const call = (name: string, input: unknown) => toolsFor(page).find((t) => t.name === name)!.execute(input)

  test('set_rules takes effect in get_rules and check', async () => {
    expect(await call('set_rules', { rules: [{ cmd: 'npm', sub: 'publish', msg: 'public' }] })).toMatchObject({ problems: [] })
    expect(await call('get_rules', {})).toMatchObject({ toml: expect.stringContaining('"npm"') })
    expect(await call('check', { kind: 'command', text: 'npm publish' })).toMatchObject({ outcome: { decision: 'ask' } })
  })

  test('bad input changes nothing', async () => {
    const before = rules
    await expect(call('set_rules', { rules: [{ action: 'allow' }] })).rejects.toThrow('action is not one of')
    await expect(call('check', { kind: 'command' })).rejects.toThrow('text is not text')
    expect(await answer(toolsFor(page)[1]!, { rules: {} })).toEqual({ error: 'rule is not a list of at most 100' })
    expect(rules).toBe(before)
  })

  test('only set_rules says it changes the page', () => {
    expect(toolsFor(page).filter((t) => !t.annotations.readOnlyHint).map((t) => t.name)).toEqual(['set_rules'])
  })
})
