/** IDs belong to one attached document. Parent and controls refer to other nodes. */
export interface UINode {
  readonly id: number
  readonly parent: number | null
  readonly controls: readonly number[]
  readonly role: string
  readonly name: string
  readonly text?: string
  readonly value?: string
  readonly disabled?: boolean
  readonly checked?: boolean | 'mixed'
  readonly expanded?: boolean
  readonly selected?: boolean
}

export interface ChangeSet {
  added: UINode[]
  updated: UINode[]
  removed: number[]
  /** Number of elements considered for a semantic update, including excluded ones. */
  visited: number
}

export interface Query {
  role?: string
  name?: string | RegExp
  within?: UINode
  disabled?: boolean
  checked?: UINode['checked']
  expanded?: boolean
  selected?: boolean
}
