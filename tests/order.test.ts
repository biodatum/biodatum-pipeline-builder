import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Item } from '../src/editor/items.ts'
import { inOwnOrder, movedTo } from '../src/editor/order.ts'

test('tools can be put in another order, and new ones still show', () => {
  assert.deepEqual(movedTo(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(movedTo(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
  assert.deepEqual(movedTo(['a', 'b'], 'x', 'a'), ['a', 'b'])
  const list = ['a', 'b', 'c'].map((what) => ({ what }) as Item)
  assert.deepEqual(inOwnOrder(list, ['c']).map((i) => i.what), ['c', 'a', 'b'])
  assert.deepEqual(inOwnOrder(list).map((i) => i.what), ['a', 'b', 'c'])
})
