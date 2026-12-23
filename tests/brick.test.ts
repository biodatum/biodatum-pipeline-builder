import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { parse } from 'yaml'
import { brickFiles, type Brick } from '../src/generator/spec/brick.ts'
import { loadTools } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const tool = loadTools().yak_qv
const brick = parse(readFileSync(join(root, 'spec', 'tools', 'yak_qv', 'brick.yml'), 'utf8')) as Brick

test('a brick runs the tool\'s script, with every shell variable left to the shell', () => {
  const script = brickFiles(tool, brick)['templates/yak_qv.sh']
  assert.match(script, /^#!\/usr\/bin\/env bash\nPREFIX="\$\{prefix\}"\nTHREADS=\$\{task\.cpus\}\n/)
  assert.match(script, /yak qv \$\{args\} -t "\\\$THREADS" "\\\$IN_YAK"/)
  // without what Nextflow fills in, the script is run.sh again
  const body = script.slice(script.indexOf('set -euo'))
  assert.equal(body.replace('${args}', '\\$ARGS').replaceAll('\\$', '$'), tool.script.slice(tool.script.indexOf('set -euo')))
})

test('a brick needs nothing of the builder and names what it emits', () => {
  const files = brickFiles(tool, brick)
  assert.doesNotMatch(files['main.nf'], /moduleBinaries|resources\/usr/)
  assert.match(files['main.nf'], /tuple val\(meta\), path\(fasta\), path\(yak\)/)
  for (const emit of ['qv', 'log', 'versions_yak']) assert.match(files['main.nf'], new RegExp(`emit: ${emit}\\b`))
  const meta = parse(files['meta.yml'])
  assert.deepEqual(Object.keys(meta.output), ['qv', 'log', 'versions_yak'])
  assert.ok(files['environment.yml'].startsWith('---\n'))
})

test('a brick is refused if an input of the tool is not named', () => {
  assert.throws(() => brickFiles(tool, { ...brick, inputs: [[brick.inputs[0][0]]] }), /name the input "yak" once/)
})
