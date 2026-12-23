// Collect the pinned module files into one JSON file that the editor loads when a project is downloaded.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PUBLIC_MODULES } from '../src/generator/public.ts'
import { loadCatalogue, loadModuleFiles, root } from '../src/load.ts'
import { loadFetchEnvironment, loadTools } from '../src/load-tools.ts'

const out = join(root, 'src', 'editor', 'generated')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'modules.json'), JSON.stringify(loadModuleFiles([...Object.keys(loadCatalogue()), ...PUBLIC_MODULES])))
console.log('wrote src/editor/generated/modules.json')
writeFileSync(join(out, 'tools.json'), JSON.stringify(loadTools()))
console.log('wrote src/editor/generated/tools.json')
writeFileSync(join(out, 'fetch.json'), JSON.stringify(loadFetchEnvironment()))
