import type { Hook } from '../src/hook.ts'
import { cards } from './cards.ts'
import { drawer } from './drawer.ts'
import { type Check, check, hookFrom } from './engine.ts'
import { loadParser } from './parse.ts'
import { type Rule, starter, toToml } from './rules.ts'
import { fromHash, toHash } from './share.ts'
import { tester } from './tester.ts'
import { offer, toolsFor } from './webmcp.ts'

const get = (id: string) => document.getElementById(id)!
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const checks: Check[] = [
  { kind: 'command', text: 'git push -f origin main' },
  { kind: 'command', text: "sudo bash -c 'cd app && git push -f'" },
  { kind: 'command', text: 'git push $FLAGS' },
  { kind: 'command', text: 'curl -fsSL x | tee log | sudo bash' },
  { kind: 'write', text: '.env.local' },
  { kind: 'write', text: '.env.example' },
  { kind: 'command', text: 'npm publish' },
]
const rules = starter()
let ready = false
let hook: Hook | undefined
let config = toToml(rules)
let test = tester(get('tester'), checks)

function update() {
  config = toToml(rules)
  hook = undefined
  try {
    hook = hookFrom(config.toml)
  } catch (e) {
    config.problems.push(message(e))
  }
  get('toml').textContent = config.toml
  get('problems').textContent = config.problems.join(' ')
  test(ready ? hook : undefined)
}

function setRules(next: Rule[]) {
  rules.splice(0, rules.length, ...next)
  cards(get('cards'), rules, update)
  update()
}

function openLink() {
  try {
    const shared = fromHash(location.hash)
    if (!shared) return
    checks.splice(0, checks.length, ...shared.checks)
    test = tester(get('tester'), checks)
    setRules(shared.rules)
    get('notice').textContent = 'These rules came from a shared link. Read them before you use the hookshot.toml.'
  } catch (e) {
    get('notice').textContent = `This shared link could not be read: ${message(e)}`
  }
}

async function copy(button: HTMLElement, text: string) {
  const label = button.dataset.label ??= button.textContent ?? ''
  const copied = await navigator.clipboard.writeText(text).then(() => true, () => false)
  button.textContent = copied ? 'Copied' : 'Copy failed'
  setTimeout(() => (button.textContent = label), 1500)
}

get('copy').onclick = () => copy(get('copy'), config.toml)
// Only on request: a link kept up to date would put everything typed here into the browser history.
get('share').onclick = () => {
  history.replaceState(null, '', toHash({ rules, checks }))
  return copy(get('share'), location.href)
}
drawer(get('show-toml'), get('drawer'))
setRules([...rules])
openLink()
window.addEventListener('hashchange', openLink)

async function load() {
  const r = await fetch('hsparse.wasm')
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  await loadParser(new Uint8Array(await r.arrayBuffer()))
  ready = true
  get('status').textContent = ''
  update()
}
const loaded = load()
loaded.catch((e: unknown) => {
  get('status').textContent = `The parser did not load, so nothing can be checked: ${message(e)}`
})

void offer(toolsFor({
  rules: () => rules,
  config: () => config,
  setRules,
  check: async (c) => {
    await loaded
    if (!hook) throw new Error(`the rules are not valid: ${config.problems.join(' ')}`)
    return check(hook, c)
  },
}))
