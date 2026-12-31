// Tools for a browser agent (WebMCP). Without the API the page works the same.
import type { Check, Result } from './engine.ts'
import type { Rule } from './rules.ts'
import { checkKinds, enums, readCheck, readRules } from './share.ts'

export interface Page {
  rules(): readonly Rule[]
  config(): { toml: string; problems: string[] }
  setRules(rules: Rule[]): void
  /** Waits for the parser; throws when it did not load. */
  check(c: Check): Promise<Result>
}
export interface Tool {
  name: string
  description: string
  inputSchema: object
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean }
  execute(input: unknown): Promise<unknown>
}

const string = (description: string) => ({ type: 'string', description })
const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const names = 'separate several with commas'
const rule = object({
  on: { type: 'string', enum: enums.on, description: 'What the rule matches. Default command.' },
  cmd: string(`on=command: command name, such as git; ${names}`),
  sub: string('on=command: subcommand, such as push'),
  conds: object({
    arg: string(`on=command: any argument is exactly one of these, such as main or $HOME; ${names}`),
    except: string(`on=path: file patterns the rule leaves alone, such as /**/*.example; ${names}`),
    flag: string(`with any of these flags; ${names}`), noflag: string(`without these flags; ${names}`), via: string(`run through, such as sudo; ${names}`),
  }),
  also: string('Short form of the first conds.flag, such as -f'),
  from: string(`on=pipe: commands that write into the pipe; ${names}`),
  to: string(`on=pipe: commands that read from the pipe; ${names}`),
  glob: string('on=path: file pattern, such as /**/.env'),
  op: { type: 'string', enum: enums.op, description: 'on=path: which access. Default write.' },
  action: { type: 'string', enum: enums.action, description: 'deny, ask the user, or allow with a note. Default ask.' },
  msg: string('Why the rule exists. Required for the rule to take effect. {path} (on=path) or {arg} (conds.arg) becomes what matched.'),
})

// Rules can come from a shared link, so everything that echoes them is marked untrusted.
const hints = (readOnlyHint: boolean) => ({ readOnlyHint, untrustedContentHint: true })

export function toolsFor(page: Page): Tool[] {
  const state = () => ({ rules: page.rules(), ...page.config() })
  return [
    {
      name: 'get_rules',
      description: 'Get the hookshot rules on the page, the hookshot.toml they make, and what unfinished rules still need.',
      inputSchema: object({}),
      annotations: hints(true),
      execute: async () => state(),
    },
    {
      name: 'set_rules',
      description: 'Replace all rules on the page. Call get_rules first and include the rules to keep.',
      inputSchema: object({ rules: { type: 'array', items: rule } }, ['rules']),
      annotations: hints(false),
      execute: async (input) => {
        page.setRules(readRules((input as { rules?: unknown }).rules))
        return state()
      },
    },
    {
      name: 'check',
      description: 'Decide one shell command or file access with the current rules: deny, ask or allow, why, and how the command was read. Nothing is run.',
      inputSchema: object({ kind: { type: 'string', enum: checkKinds }, text: string('The shell command, or the file path') }, ['kind', 'text']),
      annotations: hints(true),
      execute: async (input) => page.check(readCheck(input)),
    },
  ]
}

/** The browser hides why a tool threw, so the reason goes back as a result the agent can act on. */
export const answer = (t: Tool, input: unknown): Promise<unknown> =>
  t.execute(input).catch((e: unknown) => ({ error: e instanceof Error ? e.message : String(e) }))

/** Chrome's origin-trial API. The spec draft is renaming it (window.toolManager), so only this function knows it. */
export async function offer(tools: Tool[]): Promise<void> {
  const { modelContext } = document as { modelContext?: { registerTool(t: Tool): Promise<void> } }
  if (!modelContext) return
  const done = await Promise.allSettled(tools.map(async (t) => modelContext.registerTool({ ...t, execute: (input) => answer(t, input) })))
  for (const d of done) if (d.status === 'rejected') console.warn('WebMCP tool not registered:', d.reason)
}
