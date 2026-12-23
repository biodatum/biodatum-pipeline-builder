// Collect the tool definitions into JSON files that are built into the editor.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { root } from '../src/load.ts'
import { loadFetchEnvironment, loadTools } from '../src/load-tools.ts'

const out = join(root, 'src', 'editor', 'generated')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'tools.json'), JSON.stringify(loadTools()))
console.log('wrote src/editor/generated/tools.json')
writeFileSync(join(out, 'fetch.json'), JSON.stringify(loadFetchEnvironment()))
