import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ITEMS, inOwnOrder, movedTo } from '../src/editor/items.ts'

test('tools can be put in another order, and new ones still show', () => {
  assert.deepEqual(movedTo(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(movedTo(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
  assert.deepEqual(movedTo(['a', 'b'], 'x', 'a'), ['a', 'b'])
  const reads = ITEMS.filter((i) => i.category === 'Alignment')
  const chosen = inOwnOrder(reads, [reads[2].what])
  assert.deepEqual(chosen.map((i) => i.what), [reads[2].what, reads[0].what, reads[1].what])
  assert.equal(inOwnOrder(reads).length, reads.length)
})
