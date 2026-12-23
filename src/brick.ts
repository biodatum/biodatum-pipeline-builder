// Writes the Biodatum Bricks module of a tool into a checkout of biodatum/nf-modules.
// Usage: node src/brick.ts <tool of spec/tools> <nf-modules directory>
// The test snapshot and the lock file stay as they are: tests/brick.sh checks them.
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { brickFiles, type Brick } from './generator/spec/brick.ts'
import { loadTools } from './load-tools.ts'

const [id, repo] = process.argv.slice(2)
const tool = loadTools()[id]
const source = join(import.meta.dirname, '..', 'spec', 'tools', id ?? '')
if (!tool || !repo || !existsSync(join(source, 'brick.yml')) || !existsSync(join(repo, 'modules', 'biodatum'))) {
  console.error('usage: node src/brick.ts <tool with a brick.yml> <nf-modules directory>')
  process.exit(1)
}
const brick = parse(readFileSync(join(source, 'brick.yml'), 'utf8')) as Brick
const out = join(repo, 'modules', 'biodatum', brick.module)
for (const [path, content] of Object.entries(brickFiles(tool, brick))) {
  mkdirSync(dirname(join(out, path)), { recursive: true })
  writeFileSync(join(out, path), content)
}
cpSync(join(source, 'brick'), join(out, 'tests'), { recursive: true })
console.log(out)
