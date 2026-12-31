// The real engine for the playground: TOML and one tool call in, the decision out. No DOM, so tests run it too.
import { compileConfig, parseConfig } from '../src/config/load.ts'
import type { Context } from '../src/context.ts'
import { type Hook, hooks } from '../src/hook.ts'
import { type FileOp, resolvePath } from '../src/paths.ts'
import { type Store, history } from '../src/state.ts'
import type { Outcome } from '../src/verdict.ts'

export interface Check {
  kind: 'command' | FileOp
  text: string
}

// A made-up place, all fields set so nothing is read from the environment.
const place: Context = { cwd: '/home/you/project', root: '/home/you/project', home: '/home/you', sessionId: 'playground' }
// Every check is the first of its session, so typing in the tester never escalates a rule.
const firstCall: Store = { load: () => history([]), save: () => {} }

/** Throws ConfigInvalid when the TOML is not a valid hookshot.toml. */
export function hookFrom(toml: string): Hook {
  const { rules, options } = compileConfig(parseConfig(toml))
  return hooks(rules, { ...options, store: firstCall, shellNames: () => undefined })
}

export async function check(hook: Hook, c: Check): Promise<Outcome> {
  if (c.kind === 'command') return (await hook.evaluate(c.text, place)).outcome
  const tool = c.kind === 'write' ? 'Write' : 'Read'
  return (await hook.evaluateFile({ op: c.kind, path: resolvePath(c.text, place), source: 'tool', tool }, place)).outcome
}
