// The small public data with which a generated project can try itself.
import type { TestData } from '../types.ts'
import { headers, type Plan } from './plan.ts'

export interface TestSet {
  label: string
  /** Samplesheet columns of the pipeline; empty if the data comes with the pipeline itself. */
  columns: string[]
  samples: Record<string, string>[]
  references: Record<string, string>
  params: Record<string, string>
  sets: Record<string, string[]>
}

/** The first public data set that provides every input of the pipeline, if any. */
export function testSet(plan: Plan, data: TestData): TestSet | undefined {
  if (!plan.columns.length) {
    return plan.fixedSamples.length && !plan.references.length
      ? { label: `the region of ${plan.fixedSamples[0]} selected in the pipeline, from Genome in a Bottle`, columns: [], samples: [], references: {}, params: {}, sets: {} }
      : undefined
  }
  const columns = headers(plan)
  // a file that may be left out needs no test data; loops need their items and sets their files
  const found = data.sets.find((s) => columns.every((h) => s.samples.some((row) => row[h])) &&
    plan.references.every((r) => plan.optional.includes(r.param) || s.references[r.param]) &&
    plan.loops.every((l) => s.params?.[l]) && plan.sets.every((x) => s.sets?.[x.param]))
  // a single-end pipeline takes the first read file of each pair
  return found && { label: `${found.label}, from ${data.source}`, columns, samples: found.samples.filter((row) => columns.some((h) => row[h])), references: found.references,
    params: Object.fromEntries(plan.loops.map((l) => [l, found.params![l]])),
    sets: Object.fromEntries(plan.sets.map((x) => [x.param, found.sets![x.param]])) }
}

export const testRows = (test: TestSet) =>
  [['sample', ...test.columns].join(','), ...test.samples.map((row) => [row.sample, ...test.columns.map((h) => row[h] ?? '')].join(','))].join('\n') + '\n'
