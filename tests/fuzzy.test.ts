import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fuzzy } from '../src/editor/fuzzy.ts'

const flows = [['Trim and align', 'fastp bwa'], ['Short reads: variants', 'alignment variant calling HaplotypeCaller'], ['Assembly QC', 'consensus quality yak Inspector CRAQ']]
const names = (query: string) => fuzzy(flows, query, (f) => [f[0], f[1]]).map((f) => f[0])

test('workflows are found by parts of words, left out letters, typos and tools', () => {
  assert.equal(names('').length, 3)
  assert.deepEqual(names('assem'), ['Assembly QC'])
  assert.deepEqual(names('asmqc'), ['Assembly QC'])
  assert.deepEqual(names('assmebly'), ['Assembly QC'])
  assert.deepEqual(names('craq'), ['Assembly QC'])
  assert.deepEqual(names('haplotypcaller'), ['Short reads: variants'])
  assert.deepEqual(names('short variant'), ['Short reads: variants'])
  assert.deepEqual(names('align')[0], 'Trim and align', 'a name match comes first')
  assert.deepEqual(names('zzzz'), [])
})
