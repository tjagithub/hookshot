import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

// Function and alias definitions as Claude Code writes them; a stray match only adds a name.
const defined = [/^(\S+) \(\) \{/gm, /^alias (?:-\w )*(?:-- )?([^=\s]+)=/gm]

/** The names one zsh snapshot defines; undefined when the text is not laid out as expected. */
export function snapshotNames(text: string): string[] | undefined {
  if (!text.startsWith('# Snapshot file') || !text.includes('\n# Functions\n')) return undefined
  return defined.flatMap((re) => [...text.matchAll(re)].map((m) => m[1]!))
}

const configDir = (home: string) => {
  try {
    return process.env.CLAUDE_CONFIG_DIR || join(home, '.claude')
  } catch {
    return join(home, '.claude')
  }
}

/** Functions and aliases of the shell that runs commands, from every saved snapshot; undefined if not known. */
export function shellNames(home: string): ReadonlySet<string> | undefined {
  try {
    const dir = join(configDir(home), 'shell-snapshots')
    const files = readdirSync(dir).filter((f) => f.endsWith('.sh'))
    const names = new Set<string>()
    for (const f of files) {
      const found = f.startsWith('snapshot-zsh-') ? snapshotNames(readFileSync(join(dir, f), 'utf8')) : undefined
      if (!found) return undefined
      for (const n of found) names.add(n)
    }
    return files.length ? names : undefined
  } catch {
    return undefined
  }
}
