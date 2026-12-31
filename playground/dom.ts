type Props<K extends keyof HTMLElementTagNameMap> = Partial<HTMLElementTagNameMap[K]>

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props<K> = {}, ...kids: Array<Node | string>): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...kids)
  return e
}
export const row = (cls: string, ...kids: Array<Node | string>) => el('div', { className: `row ${cls}` }, ...kids)
export const removeButton = (label: string, onclick: () => void) => el('button', { className: 'x', textContent: '×', ariaLabel: label, title: label, onclick })

/** A text field as wide as its text. */
export function field(value: string, label: string, placeholder: string, change: (v: string) => void): HTMLInputElement {
  const e = el('input', { value, placeholder, ariaLabel: label, title: label, spellcheck: false, autocapitalize: 'off' })
  const fit = () => (e.style.width = `${Math.max(e.value.length, placeholder.length, 3) + 3}ch`)
  e.oninput = () => {
    fit()
    change(e.value)
  }
  fit()
  return e
}

export function choice<T extends string>(value: T, label: string, options: Readonly<Record<T, string>>, change: (v: T) => void): HTMLSelectElement {
  const kids = (Object.entries(options) as Array<[T, string]>).map(([v, textContent]) => el('option', { value: v, textContent }))
  const e = el('select', { ariaLabel: label }, ...kids)
  e.value = value
  e.onchange = () => change(e.value as T)
  return e
}
