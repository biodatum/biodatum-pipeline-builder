// Usage: node src/cli.ts <graph.json> <output directory (must not exist or be empty)>
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { generate } from './generator/generate.ts'
import { assemble } from './generator/assemble.ts'
import { revision } from './revision.ts'
import { loadCatalogue, loadModuleFiles, loadSources, loadTestData } from './load.ts'

const [graphFile, outDir] = process.argv.slice(2)
if (!graphFile || !outDir) {
  console.error('usage: node src/cli.ts <graph.json> <output directory>')
  process.exit(2)
}
if (existsSync(outDir) && readdirSync(outDir).length) {
  console.error(`${outDir} exists and is not empty`)
  process.exit(1)
}

const project = generate(JSON.parse(readFileSync(graphFile, 'utf8')), loadCatalogue(), loadSources(), loadTestData())

const files = assemble(project, loadModuleFiles(project.modules), revision())
for (const [path, content] of Object.entries(files)) {
  mkdirSync(dirname(join(outDir, path)), { recursive: true })
  writeFileSync(join(outDir, path), content)
}
console.log(`wrote ${outDir} (${project.modules.length} modules)`)
