// Node only: the revision of the builder itself, from git. The editor gets it at build time (vite.config.ts).
import { execSync } from 'node:child_process'
import type { Revision } from './generator/assemble.ts'

const git = (args: string) => execSync(`git ${args}`, { cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()

export function revision(): Revision {
  try {
    const [hash, date] = git('log -1 --format=%h,%cs').split(',')
    return { hash, date, modified: git('status --porcelain --untracked-files=no') !== '' }
  } catch {
    return { hash: '', date: 'unknown', modified: false }
  }
}
