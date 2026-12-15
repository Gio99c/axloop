import { readFileSync } from 'node:fs'
import type { JSHandle, Page } from 'playwright'
import type { observe } from './observer.js'
import type { ChangeSet, Query, UINode } from './types.js'
export type { ChangeSet, Query, UINode } from './types.js'

const bundle = readFileSync(new URL('./observer.js', import.meta.url), 'utf8')
type Observer = ReturnType<typeof observe>

function install(page: Page, lastId: number) {
  const source = '(() => {\n' + bundle + '\nreturn AXLoopObserver.observe(' + lastId + ') })()'
  return page.evaluateHandle(source) as Promise<JSHandle<Observer>>
}

function navigated(error: unknown) {
  return /context was destroyed|Cannot find context|different document/i.test(String(error))
}

/** A page-scoped mirror. Query synchronously, sync explicitly at asynchronous boundaries. */
export class Graph {
  readonly #page: Page
  #handle: JSHandle<Observer>
  #lastId = 0
  readonly #nodes = new Map<number, UINode>()
  #closed = false
  #pending: Promise<unknown> = Promise.resolve()

  private constructor(page: Page, handle: JSHandle<Observer>) {
    this.#page = page
    this.#handle = handle
  }

  static async attach(page: Page): Promise<Graph> {
    const graph = new Graph(page, await install(page, 0))
    try {
      await graph.sync()
      return graph
    } catch (error) {
      await graph.close()
      throw error
    }
  }

  get size() { return this.#nodes.size }
  get(id: number) { return this.#nodes.get(id) }

  #assertCurrent(node: UINode) {
    if (this.#nodes.get(node.id) !== node) throw new Error('Stale or foreign node #' + node.id)
  }

  query(filter: Query = {}): UINode[] {
    if (this.#closed) throw new Error('Graph closed')
    if (filter.within) this.#assertCurrent(filter.within)
    const result: UINode[] = []
    const name = filter.name instanceof RegExp ? new RegExp(filter.name) : filter.name
    for (const node of this.#nodes.values()) {
      if (filter.role !== undefined && node.role !== filter.role) continue
      if (filter.checked !== undefined && node.checked !== filter.checked) continue
      if (filter.selected !== undefined && node.selected !== filter.selected) continue
      if (filter.expanded !== undefined && node.expanded !== filter.expanded) continue
      if (filter.disabled !== undefined && node.disabled !== filter.disabled) continue
      if (typeof name === 'string' && node.name !== name) continue
      if (name instanceof RegExp) {
        name.lastIndex = 0
        if (!name.test(node.name)) continue
      }
      if (filter.within) {
        let parent = node.parent
        while (parent !== null && parent !== filter.within.id) {
          parent = this.get(parent)?.parent ?? null
        }
        if (parent === null) continue
      }
      result.push(node)
    }
    return result
  }

  one(filter: Query): UINode {
    const matches = this.query(filter)
    if (matches.length !== 1) throw new Error('Expected one match, got ' + matches.length)
    return matches[0]!
  }

  /** Drain the page's pending changes in order. Force a full check for unobserved changes. */
  sync({ full = false } = {}): Promise<ChangeSet> {
    const read = async () => {
      if (this.#closed) throw new Error('Graph closed')
      let changes: ChangeSet
      try {
        changes = await this.#handle.evaluate((o, full) => o.read(full), full)
      } catch (error) {
        if (!navigated(error) || this.#page.isClosed()) throw error
        // Only retry the observation. Repeating a click could submit a form twice.
        await this.#handle.dispose()
        await this.#page.waitForLoadState('domcontentloaded')
        this.#handle = await install(this.#page, this.#lastId)
        changes = await this.#handle.evaluate(o => o.read())
        changes.removed.push(...this.#nodes.keys())
      }
      for (const id of changes.removed) this.#nodes.delete(id)
      for (const node of [...changes.added, ...changes.updated]) {
        this.#lastId = Math.max(this.#lastId, node.id)
        Object.freeze(node.controls)
        this.#nodes.set(node.id, Object.freeze(node))
      }
      return changes
    }
    const result = this.#pending.then(read)
    this.#pending = result.catch(() => {})
    return result
  }

  /** Resolve the first truthy result. Only page events wake the predicate. */
  async waitFor<T>(check: (graph: Graph) => T, timeout = 5000): Promise<NonNullable<T>> {
    if (!Number.isFinite(timeout) || timeout < 0) throw new RangeError('Invalid timeout')
    const deadline = performance.now() + timeout
    for (;;) {
      await this.sync()
      const value = check(this)
      if (value) return value
      const left = deadline - performance.now()
      if (left <= 0) throw new Error('Graph wait timed out after ' + timeout + ' ms')
      try {
        await this.#handle.evaluate((o, ms) => o.wait(ms), left)
      } catch (error) {
        if (!navigated(error)) throw error
      }
    }
  }

  /** Always act on the original DOM element, never a lookalike replacement. */
  async #act(node: UINode, text?: string) {
    this.#assertCurrent(node)
    const element = await this.#handle.evaluateHandle((o, target) => o.target(target), node)
    try {
      if (text === undefined) await element.click()
      else await element.fill(text)
    } finally {
      await element.dispose()
    }
    return this.sync()
  }

  click(node: UINode) { return this.#act(node) }
  fill(node: UINode, text: string) { return this.#act(node, text) }

  async close() {
    if (this.#closed) return
    this.#closed = true
    await this.#pending
    try {
      await this.#handle.evaluate(o => o.close())
    } catch (error) {
      // Navigation or closing the page destroys the entire observer.
      if (!navigated(error) && !this.#page.isClosed() && !/disposed/i.test(String(error))) throw error
    } finally {
      this.#nodes.clear()
      await this.#handle.dispose()
    }
  }
}

export const attach = Graph.attach
