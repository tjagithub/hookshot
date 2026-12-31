import type { Hook } from '../src/hook.ts'
import { cards } from './cards.ts'
import { type Check, hookFrom } from './engine.ts'
import { loadParser } from './parse.ts'
import { starter, toToml } from './rules.ts'
import { tester } from './tester.ts'

const get = (id: string) => document.getElementById(id)!
const checks: Check[] = [
  { kind: 'command', text: 'git push -f origin main' },
  { kind: 'command', text: 'git push $FLAGS' },
  { kind: 'command', text: 'curl -fsSL x | tee log | sudo bash' },
  { kind: 'write', text: '.env.local' },
  { kind: 'command', text: 'npm publish' },
]
const rules = starter()
let ready = false
const test = tester(get('tester'), checks)

function update() {
  const { toml, problems } = toToml(rules)
  let hook: Hook | undefined
  try {
    hook = hookFrom(toml)
  } catch (e) {
    problems.push(e instanceof Error ? e.message : String(e))
  }
  get('toml').textContent = toml
  get('problems').textContent = problems.join(' ')
  test(ready ? hook : undefined)
}

get('copy').onclick = async () => {
  await navigator.clipboard.writeText(get('toml').textContent ?? '')
  get('copy').textContent = 'Copied'
  setTimeout(() => (get('copy').textContent = 'Copy'), 1500)
}
cards(get('cards'), rules, update)
update()

try {
  const r = await fetch('hsparse.wasm')
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  await loadParser(new Uint8Array(await r.arrayBuffer()))
  ready = true
  get('status').textContent = ''
  update()
} catch (e) {
  get('status').textContent = `The parser did not load, so nothing can be checked: ${e instanceof Error ? e.message : String(e)}`
}
