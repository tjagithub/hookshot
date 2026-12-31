import type { Hook } from '../src/hook.ts'
import type { Outcome } from '../src/verdict.ts'
import { visible } from '../src/visible.ts'
import { choice, el, field, removeButton, row } from './dom.ts'
import { type Check, check } from './engine.ts'

const labels = { allow: 'allow', ask: 'ask', deny: 'deny' } as const

function lines(o: Outcome): string[] {
  const reasons = o.decision === 'allow' ? [] : o.reasons
  const notes = o.decision === 'deny' ? [] : o.notes
  const next = o.decision === 'deny' || o.command === undefined ? [] : [`runs instead: ${visible(o.command)}`]
  return [...next, ...[...reasons, ...notes].map((r) => `[${visible(r.rule)}] ${visible(r.message)}`)]
}

/** Draws the checks; the returned function runs them all against a hook, or marks them unknown without one. */
export function tester(stage: HTMLElement, checks: Check[]): (hook: Hook | undefined) => void {
  let hook: Hook | undefined
  const shows = new Map<Check, () => Promise<void>>()

  function line(c: Check): HTMLElement {
    const badge = el('span', { className: 'badge' })
    const why = el('div', { className: 'why' })
    let latest = 0
    const show = async () => {
      const mine = ++latest
      const set = (state: string, text: string[]) => {
        if (mine !== latest) return
        badge.className = `badge ${state}`
        badge.textContent = state || '–'
        why.replaceChildren(...text.map((t) => el('div', { textContent: t })))
      }
      if (!hook || !c.text.trim()) return set('', [])
      try {
        const o = await check(hook, c)
        set(labels[o.decision], lines(o))
      } catch (e) {
        set('error', [e instanceof Error ? e.message : String(e)])
      }
    }
    shows.set(c, show)
    const kind = choice(c.kind, 'Tool', { command: 'run', write: 'write file', read: 'read file' }, (v) => {
      c.kind = v
      void show()
    })
    const input = field(c.text, 'Command or path', 'git push -f', (v) => {
      c.text = v
      void show()
    })
    const remove = removeButton('Remove check', () => {
      checks.splice(checks.indexOf(c), 1)
      shows.delete(c)
      item.remove()
    })
    const item = el('article', { className: 'check' }, row('', badge, kind, input, remove), why)
    void show()
    return item
  }

  const add = el('button', { textContent: '+ check', onclick: () => {
    const c: Check = { kind: 'command', text: '' }
    checks.push(c)
    const item = line(c)
    add.before(item)
    item.querySelector('input')?.focus()
  } })
  stage.replaceChildren(...checks.map(line), add)
  return (next) => {
    hook = next
    for (const show of shows.values()) void show()
  }
}
