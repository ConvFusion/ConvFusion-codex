
export const NAV_ICON_MARK = 'data-convfusion-nav-icon'

export const NAV_SECTION_LABEL = 'ConvFusion'

export interface MinimalElement {
  textContent: string | null
  parentNode: MinimalElement | null
  getAttribute(name: string): string | null
  setAttribute(name: string, value: string): void
  querySelector(selector: string): MinimalElement | null
  replaceChild(newNode: MinimalElement, oldNode: MinimalElement): MinimalElement
}
export interface MinimalDocument {
  createElement(tag: string): MinimalElement
  querySelectorAll(selector: string): ArrayLike<MinimalElement>
}

export function applyNavIcon(doc: MinimalDocument, logoUrl: string): number {
  let replaced = 0
  const buttons = doc.querySelectorAll('button')
  for (let i = 0; i < buttons.length; i += 1) {
    const button = buttons[i]
    if (!button) continue
    if ((button.textContent ?? '').trim() !== NAV_SECTION_LABEL) continue
    if (button.getAttribute(NAV_ICON_MARK) === '1') continue

    const svg = button.querySelector('svg')
    if (!svg || !svg.parentNode) continue

    const img = doc.createElement('img')
    img.setAttribute('src', logoUrl)
    img.setAttribute('alt', '')
    img.setAttribute('width', '16')
    img.setAttribute('height', '16')
    img.setAttribute('aria-hidden', 'true')
    const cls = svg.getAttribute('class')
    if (cls) img.setAttribute('class', cls)
    img.setAttribute(NAV_ICON_MARK, '1')

    svg.parentNode.replaceChild(img, svg)
    button.setAttribute(NAV_ICON_MARK, '1')
    replaced += 1
  }
  return replaced
}

export function installNavIcon(logoUrl: string): () => void {
  const g = globalThis as unknown as {
    document?: MinimalDocument & { body?: unknown }
    MutationObserver?: new (cb: (records: Array<{ addedNodes: ArrayLike<unknown> }>) => void) => {
      observe(target: unknown, options: { childList: boolean; subtree: boolean }): void
      disconnect(): void
    }
  }
  const doc = g.document
  const Observer = g.MutationObserver
  if (!doc || !Observer || !doc.body) return () => {}

  const run = (): void => {
    try {
      applyNavIcon(doc, logoUrl)
    } catch {
    }
  }

  run()
  try {
    const observer = new Observer((records) => {
      for (const record of records) {
        const nodes = record.addedNodes
        for (let i = 0; i < nodes.length; i += 1) {
          if (nodes[i]) {
            run()
            return
          }
        }
      }
    })
    observer.observe(doc.body, { childList: true, subtree: true })
    return () => {
      try {
        observer.disconnect()
      } catch {
      }
    }
  } catch {
    return () => {}
  }
}
