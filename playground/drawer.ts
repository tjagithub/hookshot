/** A side panel that leaves the page usable: its button toggles it, Escape closes it. */
export function drawer(button: HTMLElement, panel: HTMLElement): void {
  const show = (open: boolean) => {
    panel.hidden = !open
    button.ariaExpanded = String(open)
    document.body.classList.toggle('with-drawer', open)
  }
  button.onclick = () => show(panel.hidden !== false)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return
    if (panel.contains(document.activeElement)) button.focus()
    show(false)
  })
}
