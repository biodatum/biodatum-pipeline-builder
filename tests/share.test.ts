import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { deflateSync, strToU8 } from 'fflate'
import { isShareHash, readShare, shareLink } from '../src/editor/share.ts'

const graph = JSON.parse(readFileSync(new URL('../templates/short_reads.json', import.meta.url), 'utf8'))

test('a link carries the pipeline after "#" and gives it back', () => {
  const link = shareLink(graph, 'https://example.org/')
  const hash = link.slice(link.indexOf('#'))
  assert.ok(isShareHash(hash))
  assert.match(hash, /^#p=[A-Za-z0-9_-]+$/)
  assert.deepEqual(readShare(hash), graph)
})

test('damaged, oversized and inflating links are refused', () => {
  assert.throws(() => readShare('#p=abc'), /damaged/)
  assert.throws(() => readShare(`#p=${'a'.repeat(50_000)}`), /too long/)
  const bomb = Buffer.from(deflateSync(strToU8(`"${'a'.repeat(5_000_000)}"`))).toString('base64url')
  assert.throws(() => readShare(`#p=${bomb}`), /damaged/)
})
