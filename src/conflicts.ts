// Pure parser and resolver for standard Git merge/rebase/cherry-pick conflict markers (2-way and diff3).

export interface ConflictBlock {
  /** Zero-based index of this conflict block within the file. */
  index: number
  /** Zero-based start line index of `<<<<<<<`. */
  startLine: number
  /** Zero-based line index of `=======`. */
  sepLine: number
  /** Zero-based end line index of `>>>>>>>`. */
  endLine: number
  /** Label after `<<<<<<<`. */
  oursLabel: string
  /** Label after `>>>>>>>`. */
  theirsLabel: string
  /** Lines in the current (ours) section. */
  ours: string[]
  /** Optional diff3 base section lines (`|||||||`). */
  base?: string[]
  /** Lines in the incoming (theirs) section. */
  theirs: string[]
}

export type ConflictChoice = 'ours' | 'theirs' | 'both'

/** Finds all well-formed conflict marker blocks in a line array. */
export function parseConflictBlocks(lines: string[]): ConflictBlock[] {
  const blocks: ConflictBlock[] = []
  let i = 0
  while (i < lines.length) {
    const startMatch = /^<{7}(?: (.*))?$/.exec(lines[i])
    if (!startMatch) { i++; continue }
    const startLine = i
    const oursLabel = (startMatch[1] ?? '').trim()
    let baseLine = -1
    let sepLine = -1
    let endLine = -1
    let theirsLabel = ''
    for (let j = i + 1; j < lines.length; j++) {
      if (/^<{7}(?: |$)/.test(lines[j])) break
      if (sepLine === -1 && baseLine === -1 && /^\|{7}(?: |$)/.test(lines[j])) {
        baseLine = j
      } else if (sepLine === -1 && /^={7}$/.test(lines[j])) {
        sepLine = j
      } else if (sepLine !== -1) {
        const endMatch = /^>{7}(?: (.*))?$/.exec(lines[j])
        if (endMatch) {
          endLine = j
          theirsLabel = (endMatch[1] ?? '').trim()
          break
        }
      }
    }
    if (sepLine !== -1 && endLine !== -1) {
      const oursEnd = baseLine !== -1 ? baseLine : sepLine
      const block: ConflictBlock = {
        index: blocks.length,
        startLine,
        sepLine,
        endLine,
        oursLabel,
        theirsLabel,
        ours: lines.slice(startLine + 1, oursEnd),
        theirs: lines.slice(sepLine + 1, endLine)
      }
      if (baseLine !== -1) block.base = lines.slice(baseLine + 1, sepLine)
      blocks.push(block)
      i = endLine + 1
    } else {
      i++
    }
  }
  return blocks
}

/** Resolves one conflict block by index, returning a new lines array (or null if index is out of range). */
export function resolveConflictBlock(lines: string[], blockIndex: number, choice: ConflictChoice): string[] | null {
  const blocks = parseConflictBlocks(lines)
  const blk = blocks[blockIndex]
  if (!blk) return null
  const replacement =
    choice === 'ours' ? blk.ours
      : choice === 'theirs' ? blk.theirs
        : [...blk.ours, ...blk.theirs]
  return [...lines.slice(0, blk.startLine), ...replacement, ...lines.slice(blk.endLine + 1)]
}
