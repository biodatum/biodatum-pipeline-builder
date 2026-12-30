// Lists the tools of spec/tools with their connections and settings. Usage: node scripts/tools.ts
import { loadTools } from '../src/load-tools.ts'

for (const { spec, versions } of Object.values(loadTools())) {
  if (spec.category === 'Public data') continue // added by a "public" node, not one by one
  console.log(`${spec.id}  [${spec.category}]  ${spec.summary}  (${Object.entries(versions).map(([n, v]) => `${n} ${v}`).join(', ')})`)
  console.log(`  in:  ${spec.inputs.map((i) => `${i.id}:${i.accepts.join('|')}${i.optional ? '?' : ''}${i.files === 'many' ? '*' : ''}`).join('  ')}`)
  console.log(`  out: ${spec.outputs.map((o) => `${o.id}:${o.type}`).join('  ')}`)
  if (spec.options?.length) console.log(`  settings: ${spec.options.map((o) => o.key).join(', ')}`)
}
