// Collect the pinned module files into one JSON file that the editor loads when a project is downloaded.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadCatalogue, loadModuleFiles, root } from '../src/load.ts'

const out = join(root, 'src', 'editor', 'generated')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'modules.json'), JSON.stringify(loadModuleFiles(Object.keys(loadCatalogue()))))
console.log('wrote src/editor/generated/modules.json')
