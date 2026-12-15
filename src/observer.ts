import { computeAccessibleName, getRole } from 'dom-accessibility-api'
import type { ChangeSet, UINode } from './types.js'

const textRoles = new Set(['listitem', 'status', 'alert', 'cell', 'gridcell', 'option', 'paragraph'])

function roleOf(el: Element) {
  const role = getRole(el) || (el.localName === 'p' ? 'paragraph' : null)
  if (!role || ['presentation', 'none', 'generic', 'document'].includes(role)) return null
  if (el.closest('[hidden],[inert],[aria-hidden="true"]')) return null
  return el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ? role : null
}

function state(el: Element) {
  const aria = (key: string) => {
    const raw = el.getAttribute('aria-' + key)
    return raw === 'true' ? true : raw === 'false' ? false : undefined
  }
  const input = el instanceof HTMLInputElement
  const checkable = input && ['checkbox', 'radio'].includes(el.type)
  const hasValue = (input && !['password', 'file'].includes(el.type) && !checkable)
    || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
  const value = hasValue ? el.value : undefined
  return {
    value,
    disabled: el.matches(':disabled') || !!el.closest('[aria-disabled="true"]'),
    checked: checkable ? (el.indeterminate ? 'mixed' as const : el.checked)
      : el.ariaChecked === 'mixed' ? 'mixed' as const : aria('checked'),
    expanded: aria('expanded'),
    selected: el instanceof HTMLOptionElement ? el.selected : aria('selected'),
  }
}

/** Bundled for the page. A Playwright handle owns this closure, with no DOM IDs injected. */
export function observe(seq = 0) {
  const ids = new WeakMap<Element, number>()
  const live = new Map<number, Element>()
  const nodes = new Map<number, UINode>()
  const dirty = new Set<Element>()
  const sleepers = new Set<() => void>()
  let closed = false

  function id(el: Element) {
    if (!ids.has(el)) ids.set(el, ++seq)
    return ids.get(el)!
  }

  function describe(el: Element): UINode | undefined {
    if (!el.isConnected || el.ownerDocument !== document) return
    const role = roleOf(el)
    if (!role) return
    let parent = el.parentElement
    while (parent && !roleOf(parent)) parent = parent.parentElement
    const controls: number[] = []
    for (const key of el.getAttribute('aria-controls')?.split(/\s+/) ?? []) {
      const target = document.getElementById(key)
      if (target && roleOf(target)) controls.push(id(target))
    }
    const name = computeAccessibleName(el)
    const text = textRoles.has(role) && el instanceof HTMLElement
      ? el.innerText.replace(/\s+/g, ' ').trim() : ''
    return {
      id: id(el), parent: parent ? id(parent) : null, controls, role, name,
      text: text && text !== name ? text : undefined, ...state(el)
    }
  }

  function mark(el: Element, oldId?: string | null) {
    dirty.add(el)
    // Names and control links can depend on elements outside the edited subtree.
    for (const key of new Set([el.id, oldId])) {
      if (!key) continue
      const token = CSS.escape(key)
      const selector = '[aria-labelledby~="' + token + '"],[aria-controls~="' + token + '"]'
      for (const ref of document.querySelectorAll(selector)) dirty.add(ref)
    }
    if (el instanceof HTMLLabelElement && el.control) dirty.add(el.control)
  }

  function subtree(el: Element) {
    mark(el)
    for (const child of el.querySelectorAll('*')) mark(child)
  }

  function ancestors(el: Element | null) {
    for (; el; el = el.parentElement) mark(el)
  }

  function collect(records: MutationRecord[]) {
    for (const record of records) {
      const target = record.target
      if (record.type === 'characterData') {
        ancestors(target.parentElement)
      } else if (record.type === 'attributes' && target instanceof Element) {
        subtree(target)
        ancestors(target.parentElement)
        if (record.attributeName === 'id') mark(target, record.oldValue)
        if (record.attributeName === 'for') {
          const previous = document.getElementById(record.oldValue ?? '')
          if (previous) mark(previous)
        }
      } else {
        ancestors(target instanceof Element ? target : null)
        for (const item of [...record.addedNodes, ...record.removedNodes]) {
          if (item instanceof Element) subtree(item)
        }
      }
    }
    if (dirty.size) wake()
  }

  function wake() {
    for (const done of sleepers) done()
  }

  const observer = new MutationObserver(collect)
  observer.observe(document, {
    subtree: true, childList: true, characterData: true, attributes: true, attributeOldValue: true
  })
  function formChange({ target }: Event) {
    if (!(target instanceof Element)) return
    ancestors(target)
    if (target instanceof HTMLSelectElement) subtree(target)
    if (target instanceof HTMLInputElement && target.type === 'radio') {
      for (const radio of document.querySelectorAll('input[type=radio]')) mark(radio)
    }
    wake()
  }
  function invalidate() {
    for (const el of live.values()) dirty.add(el)
    for (const el of document.querySelectorAll('*')) dirty.add(el)
    wake()
  }
  document.addEventListener('input', formChange, true)
  document.addEventListener('change', formChange, true)
  window.addEventListener('resize', invalidate)
  invalidate()

  function read(full = false): ChangeSet {
    collect(observer.takeRecords())
    if (full) invalidate()
    const result: ChangeSet = { added: [], updated: [], removed: [], visited: dirty.size }
    for (const el of dirty) {
      const old = nodes.get(ids.get(el) ?? -1)
      const next = describe(el)
      if (!next) {
        if (old) {
          live.delete(old.id)
          nodes.delete(old.id)
          result.removed.push(old.id)
        }
      } else if (!old || JSON.stringify(old) !== JSON.stringify(next)) {
        live.set(next.id, el)
        nodes.set(next.id, next)
        result[old ? 'updated' : 'added'].push(next)
      }
    }
    dirty.clear()
    return result
  }

  return {
    read,
    target(expected: UINode) {
      const el = live.get(expected.id)
      const actual = el && describe(el)
      if (!actual || actual.disabled || JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error('Stale or disabled target #' + expected.id)
      }
      return el!
    },
    wait(ms: number) {
      collect(observer.takeRecords())
      if (closed || dirty.size) return
      return new Promise<void>(resolve => {
        function done() {
          clearTimeout(timer)
          sleepers.delete(done)
          resolve()
        }
        const timer = setTimeout(done, ms)
        sleepers.add(done)
      })
    },
    close() {
      closed = true
      observer.disconnect()
      document.removeEventListener('input', formChange, true)
      document.removeEventListener('change', formChange, true)
      window.removeEventListener('resize', invalidate)
      wake()
    },
  }
}
