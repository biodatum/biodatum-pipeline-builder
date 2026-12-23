// Catalogue, sources and templates, bundled into the page at build time.
import type { TestRecord } from '../generator/fingerprint.ts'
import type { Catalogue, Graph, ModuleSpec, Sources, TestData } from '../generator/types.ts'
import learnJson from '../../catalogue/learn.json'
import sourcesJson from '../../catalogue/sources.json'
import testDataJson from '../../catalogue/testdata.json'
import testedJson from '../../catalogue/tested.json'
import type { Tools } from '../generator/spec/plan.ts'
import toolsJson from './generated/tools.json'
import fetchJson from './generated/fetch.json'

const specs = Object.values(import.meta.glob('../../catalogue/modules/*.json', { eager: true, import: 'default' })) as ModuleSpec[]
export const catalogue: Catalogue = Object.fromEntries(specs.map((s) => [s.id, s]))
export const sources: Sources = sourcesJson
/** Tool definitions of spec/tools (written by scripts/bundle-modules.ts). */
export const tools = toolsJson as unknown as Tools
export const resources = { tools, testData: testDataJson as unknown as TestData, fetchEnvironment: fetchJson as string }
/** Tools that have a page on learn.biodatum.io: module id -> address. Add a line only once the page is live. */
// For local work, VITE_LEARN_URL=http://localhost:4321 points the links at a local copy of the learn site.
const LEARN = import.meta.env.VITE_LEARN_URL
export const learn: Record<string, string> = LEARN
  ? Object.fromEntries(Object.entries(learnJson as Record<string, string>).map(([id, url]) => [id, url.replace('https://learn.biodatum.io', LEARN)]))
  : (learnJson as Record<string, string>)
export const testData = testDataJson as unknown as TestData
export const tested = testedJson as Record<string, TestRecord>

const templateFiles = import.meta.glob('../../templates/*.json', { eager: true, import: 'default' }) as Record<string, Graph>
export const templates: Record<string, Graph> = Object.fromEntries(
  Object.entries(templateFiles).map(([path, graph]) => [path.split('/').pop()!.replace('.json', ''), graph]),
)
