import type { Hook } from '../src/hook.ts'
import type { Outcome } from '../src/verdict.ts'
import { visible } from '../src/visible.ts'
import { choice, el, field, removeButton, row } from './dom.ts'
import { type Check, check } from './engine.ts'
import type { Reading } from './explain.ts'
import { readingLines } from './reading.ts'

let ids = 0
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

  const number = () => {
    for (const [i, a] of [...stage.querySelectorAll('article')].entries()) a.ariaLabel = `Check ${i + 1}`
  }

  function line(c: Check): HTMLElement {
    const id = `check-${ids++}`
    const badge = el('span', { className: 'badge', id: `${id}-decision` })
    const why = el('div', { className: 'why', id: `${id}-why` })
    // Speaks only for the check being edited; a rule edit changes them all at once.
    const spoken = el('div', { className: 'sr', role: 'status' })
    const how = el('div')
    // Outside what set() replaces, so it stays open while you type.
    const details = el('details', { hidden: true }, el('summary', { textContent: 'How hookshot reads it' }), how)
    let latest = 0
    const show = async () => {
      const mine = ++latest
      const set = (state: string, text: string[], reading?: Reading) => {
        if (mine !== latest) return
        badge.className = `badge ${state}`
        badge.textContent = state || '–'
        why.replaceChildren(...text.map((t) => el('div', { textContent: t })))
        spoken.textContent = item.contains(document.activeElement) ? [state, ...text].join('. ') : ''
        details.hidden = !reading
        how.replaceChildren(...(reading ? readingLines(reading) : []))
      }
      if (!hook || !c.text.trim()) return set('', [])
      try {
        const { outcome, reading } = await check(hook, c)
        set(labels[outcome.decision], lines(outcome), reading)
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
    input.setAttribute('aria-describedby', `${badge.id} ${why.id}`)
    const remove = removeButton('Remove check', () => {
      checks.splice(checks.indexOf(c), 1)
      shows.delete(c)
      item.remove()
      number()
    })
    const item = el('article', { className: 'check' }, row('', badge, kind, input, remove), why, details, spoken)
    void show()
    return item
  }

  const add = el('button', { textContent: '+ check', onclick: () => {
    const c: Check = { kind: 'command', text: '' }
    checks.push(c)
    const item = line(c)
    add.before(item)
    number()
    item.querySelector('input')?.focus()
  } })
  stage.replaceChildren(...checks.map(line), add)
  number()
  return (next) => {
    hook = next
    for (const show of shows.values()) void show()
  }
}
