// The released tools with their connections and settings, as text: for people and AI agents writing a graph.
import type { Tools } from './spec/plan.ts'

export function toolList(tools: Tools): string {
  return Object.values(tools)
    // the public data tools are added by a "public" node, not one by one
    .filter(({ spec }) => spec.category !== 'Public data')
    .map(({ spec, versions }) => [
      `${spec.id}  [${spec.category}]  ${spec.summary}  (${Object.entries(versions).map(([n, v]) => `${n} ${v}`).join(', ')})`,
      `  in:  ${spec.inputs.map((i) => `${i.id}:${i.accepts.join('|')}${i.optional ? '?' : ''}${i.files === 'many' ? '*' : ''}`).join('  ')}`,
      `  out: ${spec.outputs.map((o) => `${o.id}:${o.type}`).join('  ')}`,
      ...(spec.per_item ? ['  per item: can be restricted to the item of a FOR box'] : []),
      ...(spec.options?.length ? [`  settings: ${spec.options.map((o) => `${o.key} (${o.type}${o.choices ? `: ${o.choices.join('/')}` : ''}${o.min !== undefined ? ` ${o.min}..${o.max ?? ''}` : ''})`).join(', ')}`] : []),
    ].join('\n'))
    .join('\n') + '\n'
}
