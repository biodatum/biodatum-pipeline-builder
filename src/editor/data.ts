// Catalogue, sources and templates, bundled into the page at build time.
import type { TestRecord } from '../generator/fingerprint.ts'
import type { Catalogue, Graph, ModuleSpec, Sources, TestData } from '../generator/types.ts'
import sourcesJson from '../../catalogue/sources.json'
import testDataJson from '../../catalogue/testdata.json'
import testedJson from '../../catalogue/tested.json'

const specs = Object.values(import.meta.glob('../../catalogue/modules/*.json', { eager: true, import: 'default' })) as ModuleSpec[]
export const catalogue: Catalogue = Object.fromEntries(specs.map((s) => [s.id, s]))
export const sources: Sources = sourcesJson
export const testData = testDataJson as unknown as TestData
export const tested = testedJson as Record<string, TestRecord>

const templateFiles = import.meta.glob('../../templates/*.json', { eager: true, import: 'default' }) as Record<string, Graph>
export const templates: Record<string, Graph> = Object.fromEntries(
  Object.entries(templateFiles).map(([path, graph]) => [path.split('/').pop()!.replace('.json', ''), graph]),
)
