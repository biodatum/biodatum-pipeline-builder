// Collect the tool definitions into JSON files that are built into the editor.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { skillVersion, toolsPage } from '../src/generator/skill.ts'
import { root } from '../src/load.ts'
import { loadFetchEnvironment, loadTools } from '../src/load-tools.ts'

const out = join(root, 'src', 'editor', 'generated')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'tools.json'), JSON.stringify(loadTools()))
console.log('wrote src/editor/generated/tools.json')
writeFileSync(join(out, 'fetch.json'), JSON.stringify(loadFetchEnvironment()))

// published with the site: an installed skill reads these to get the current tools and to see whether it is out of date
const read = (...path: string[]) => readFileSync(join(root, ...path), 'utf8')
const published = join(root, 'public', 'skill')
mkdirSync(published, { recursive: true })
writeFileSync(join(published, 'tools.md'), toolsPage(loadTools(), new Date().toISOString().slice(0, 10)))
writeFileSync(join(published, 'version.txt'), `${skillVersion({ skill: read('skills', 'biodatum-pipeline', 'SKILL.md'), schema: read('schema', 'graph.schema.json'), example: read('templates', 'read_qc.json') })}\n`)
