import { choice, el, field, removeButton, row } from './dom.ts'
import { type Condition, type Rule, blank, conditions } from './rules.ts'

const hints: Record<Condition, string> = { flag: '--force', noflag: '--dry-run', via: 'sudo' }
const list = ' (separate several with commas)'

/** Draws the rules into stage; changed() runs after every edit. */
export function cards(stage: HTMLElement, rules: Rule[], changed: () => void): void {
  const text = (value: string, label: string, hint: string, set: (v: string) => void) =>
    field(value, label, hint, (v) => {
      set(v)
      changed()
    })
  const redraw = () => {
    cards(stage, rules, changed)
    changed()
  }

  function subject(r: Rule): Array<Node | string> {
    if (r.on === 'pipe') return ['sends', text(r.from, `From commands${list}`, 'curl, wget', (v) => (r.from = v)), 'into', text(r.to, `To commands${list}`, 'bash, sh', (v) => (r.to = v))]
    const op = () => choice(r.op, 'Access', { write: 'written', read: 'read', any: 'read or written' }, (v) => {
      r.op = v
      changed()
    })
    if (r.on === 'path') return ['matching', text(r.glob, 'File pattern', '/**/.env', (v) => (r.glob = v)), 'is', op()]
    return ['is', text(r.cmd, `Command${list}`, 'npm', (v) => (r.cmd = v)), text(r.sub, 'Subcommand', 'publish', (v) => (r.sub = v))]
  }

  function condition(r: Rule, kind: Condition): HTMLElement {
    const extra = kind === 'flag' ? ['also written', text(r.also, 'Short form', '-f', (v) => (r.also = v))] : []
    const main = text(r.conds[kind] ?? '', `${conditions[kind]}${list}`, hints[kind], (v) => (r.conds[kind] = v))
    main.dataset.kind = kind
    return row('cond', conditions[kind], main, ...extra, removeButton('Remove condition', () => {
      delete r.conds[kind]
      if (kind === 'flag') r.also = ''
      redraw()
    }))
  }

  // Each kind is offered once: a second flag joins the "any of" list instead of looking like an AND.
  function addCondition(r: Rule): HTMLElement[] {
    const left = (Object.keys(conditions) as Condition[]).filter((k) => !(k in r.conds))
    if (r.on !== 'command' || !left.length) return []
    const options = { '': '+ condition', ...Object.fromEntries(left.map((k) => [k, conditions[k]])) } as Record<Condition | '', string>
    const menu = choice<Condition | ''>('', 'Add condition', options, (k) => {
      if (!k) return
      r.conds[k] = ''
      redraw()
      stage.children[rules.indexOf(r)]?.querySelector<HTMLInputElement>(`[data-kind=${k}]`)?.focus()
    })
    menu.className = 'add'
    return [row('more', menu)]
  }

  const card = (r: Rule) => {
    const on = choice(r.on, 'Match', { command: 'a command', pipe: 'a pipe', path: 'a file' }, (v) => {
      r.on = v
      redraw()
    })
    const action = choice(r.action, 'Action', { deny: 'deny', ask: 'ask me', note: 'allow with a note' }, (v) => {
      r.action = v
      changed()
    })
    const remove = removeButton('Remove rule', () => {
      rules.splice(rules.indexOf(r), 1)
      redraw()
    })
    return el('article', { className: 'card' },
      row('', el('strong', { textContent: 'When' }), on, ...subject(r), remove),
      ...(r.on === 'command' ? (Object.keys(r.conds) as Condition[]).map((k) => condition(r, k)) : []),
      ...addCondition(r),
      row('', el('strong', { textContent: 'Then' }), action, 'and say', text(r.msg, 'Message', 'why this rule exists', (v) => (r.msg = v))))
  }

  const add = el('button', { textContent: '+ rule', onclick: () => {
    rules.push(blank())
    redraw()
    stage.children[rules.length - 1]?.querySelector('input')?.focus()
  } })
  stage.replaceChildren(...rules.map(card), add)
}
