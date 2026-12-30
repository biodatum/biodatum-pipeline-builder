// The test profiles download files of this repository by commit: those links must lead to a commit that is published.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
// a shallow checkout, as in CI, does not have the older commits
const shallow = git('rev-parse', '--is-shallow-repository').trim() === 'true'

test('test files of this repository are linked by a commit of this history that has them', { skip: shallow }, () => {
  const text = readFileSync(new URL('../catalogue/testdata.json', import.meta.url), 'utf8')
  const links = [...text.matchAll(/biodatum-pipeline-builder\/([0-9a-f]{40})\/([^"]+)/g)]
  assert.ok(links.length)
  for (const [, commit, path] of links) {
    assert.doesNotThrow(() => git('merge-base', '--is-ancestor', commit, 'HEAD'), `${commit} is not in the history (rebased?)`)
    assert.doesNotThrow(() => git('cat-file', '-e', `${commit}:${path}`), `${path} is not in ${commit}`)
  }
})
