// Node-only loading of the test data; the generator itself takes plain objects so it also runs in a browser.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestData } from './generator/types.ts'

export const root = join(import.meta.dirname, '..')

export const loadTestData = (): TestData => JSON.parse(readFileSync(join(root, 'catalogue', 'testdata.json'), 'utf8'))
