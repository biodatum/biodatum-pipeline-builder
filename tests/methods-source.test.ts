// The methods text of the builder (catalogue/modules/*.json) and the "// Methods:" paragraph of the module itself must not drift apart.
// Only modules that Biodatum maintains (biodatum/*, local/*) have such a paragraph; nf-core modules keep their methods text in the catalogue.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadCatalogue, root } from '../src/load.ts'
import { PUBLIC_MODULES } from '../src/generator/public.ts'

const paragraph = (file: string): string | undefined => {
  const lines = readFileSync(file, 'utf8').split('\n')
  const start = lines.findIndex((l) => l.startsWith('// Methods:'))
  if (start < 0) return undefined
  const out = [lines[start].slice('// Methods:'.length)]
  for (let i = start + 1; lines[i]?.startsWith('//') && !lines[i].startsWith('// Command line:'); i++) out.push(lines[i].slice(2))
  return out.map((l) => l.trim()).join(' ')
}
const mainOf = (id: string) => join(root, id.startsWith('local/') ? 'modules' : join('.cache', id.split('/')[0], 'modules'), id, 'main.nf')

test('maintained modules have a methods paragraph that agrees with the catalogue', () => {
  const catalogue = loadCatalogue()
  for (const spec of Object.values(catalogue).filter((s) => s.id.startsWith('biodatum/'))) {
    const text = paragraph(mainOf(spec.id))
    assert.ok(text, `${spec.id}: no "// Methods:" paragraph in main.nf`)
    assert.ok(text!.includes(spec.version), `${spec.id}: the paragraph does not name version ${spec.version}`)
    // every DOI of the module paragraph is also in the methods text of the builder
    for (const doi of text!.match(/10\.\d{4,}\/[^\s;,)]+/g) ?? []) assert.ok(spec.methods.includes(doi.replace(/[.:]+$/, '')), `${spec.id}: ${doi} is missing from the catalogue methods text`)
  }
})

test('local modules that ship with the builder carry a methods paragraph', () => {
  for (const id of PUBLIC_MODULES) {
    const file = mainOf(id)
    if (existsSync(file)) assert.ok(paragraph(file), `${id}: no "// Methods:" paragraph`)
  }
})
