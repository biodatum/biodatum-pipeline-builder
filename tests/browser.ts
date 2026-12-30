// End-to-end test of the built editor in Chromium: build a pipeline by clicking and compare the download with the generator.
// Needs `npm run build`. CHROME: path of a Chromium executable (default: Playwright's cache).
// SHOTS: directory for screenshots (default: build/shots).
import { stripMarker } from '../src/generator/marker.ts'
import { specProject } from '../src/generator/spec/project.ts'
import { loadResources } from '../src/load-tools.ts'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as model from '../src/editor/model.ts'
import { chromium, type Page } from 'playwright-core'
import { strFromU8, unzipSync, strToU8, zipSync } from 'fflate'
import { root } from '../src/load.ts'
import { loadCatalogue } from '../src/load-tools.ts'
import { revision } from '../src/revision.ts'
import { projectFingerprint } from '../src/generator/fingerprint.ts'
import type { Graph } from '../src/generator/types.ts'

function findChrome(): string {
  const cache = join(homedir(), '.cache', 'ms-playwright')
  const dir = readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().at(-1)
  assert.ok(dir, 'no Chromium found: set CHROME')
  return join(cache, dir, 'chrome-linux64', 'chrome')
}

const shots = process.env.SHOTS ?? join(root, 'build', 'shots')
mkdirSync(shots, { recursive: true })
const url = 'http://127.0.0.1:4317/'
const server = spawn(join(root, 'node_modules', '.bin', 'vite'), ['preview', '--host', '127.0.0.1', '--port', '4317', '--strictPort'], { cwd: root, stdio: 'ignore' })
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? findChrome() })
const errors: string[] = []

async function open(width: number, height: number, firstVisit = false): Promise<Page> {
  const page = await browser.newPage({ viewport: { width, height }, acceptDownloads: true })
  // the help opens after someone's first download and would cover the page in the other checks
  if (!firstVisit) await page.addInitScript(() => localStorage.setItem('biodatum-pipeline-builder.help-seen', '1'))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('dialog', (d) => d.accept())
  page.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data|mailto):/.test(r.url())) errors.push(`external request: ${r.url()}`) })
  for (let i = 0; ; i++) {
    try { await page.goto(url); break } catch (e) { if (i > 40) throw e; await page.waitForTimeout(250) }
  }
  return page
}

const port = (page: Page, side: 'in' | 'out', ref: string) => page.locator(`[data-port="${side}:${ref}"]`)
const edgeCount = (page: Page) => page.locator('.react-flow__edge').count()
async function link(page: Page, from: string, to: string) {
  await port(page, 'out', from).click()
  await port(page, 'in', to).click()
}
async function field(page: Page, label: string, value: string) {
  const input = page.getByRole('textbox', { name: label, exact: true })
  await input.fill(value)
  await input.press('Enter')
}

/** Loads a workflow from the list behind "Start from a workflow". */
async function workflow(page: Page, id: string) {
  await page.locator('.bar .load').click()
  await page.locator(`[data-workflow="${id}"]`).click()
}

/** Opens the Download button and picks one of its two entries. */
async function menu(page: Page, entry: string) {
  await page.locator('.download > button').click()
  await page.getByRole('button', { name: entry }).click()
}

try {
  const template: Graph = JSON.parse(readFileSync(join(root, 'templates', 'short_reads.json'), 'utf8'))
  const page = await open(1700, 1000)
  const download = page.locator('.download > button')
  assert.ok(await download.isDisabled(), 'an empty pipeline cannot be downloaded')
  await page.screenshot({ path: join(shots, '1-empty.png') })

  // build the short-read template by hand
  await field(page, 'Name', template.name)
  await field(page, 'Description', template.description!)
  for (const node of template.nodes) {
    await page.locator(`[data-add="${node.type === 'module' ? node.module : node.type}"]`).click()
    await field(page, 'Step name', node.id)
  }
  await page.getByRole('button', { name: 'Arrange' }).click()
  await page.waitForTimeout(600)
  for (const { from, to } of template.edges) await link(page, from, to)
  assert.equal(await edgeCount(page), template.edges.length, 'every connection was made')

  // a wrong connection is refused
  await link(page, 'samples.reads', 'markdup.bam')
  assert.equal(await edgeCount(page), template.edges.length, 'mismatched types stay unconnected')
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } })

  await page.screenshot({ path: join(shots, '2-built.png') })
  assert.ok(await download.isEnabled(), `still to do: ${await page.locator('.problems').allInnerTexts()}`)
  await download.click()
  await page.screenshot({ path: join(shots, '2-download-menu.png') })
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.download .choices').count(), 0, 'Escape closes the menu')
  const [file] = await Promise.all([page.waitForEvent('download'), menu(page, 'Download Project')])
  const zip = unzipSync(readFileSync(await file.path()))
  const downloaded = Object.fromEntries(Object.entries(zip).map(([p, data]) => [p.replace(`${template.name}/`, ''), strFromU8(data)]))
  const expected = specProject('nextflow', template, loadResources(), revision())
  assert.deepEqual(Object.keys(downloaded).sort(), Object.keys(expected).sort())
  for (const path of Object.keys(expected)) assert.equal(downloaded[path], expected[path], path)
  console.log(`PASS built by clicking: ${Object.keys(expected).length} files identical to the command line`)

  // code preview, extra arguments, deleting, reload
  // code view: highlighting, line numbers, jump to a step, text size
  const view = page.locator('.code-body')
  assert.equal(await view.count(), 0, 'the code starts collapsed')
  await page.locator('.code.hint').waitFor()
  await page.getByRole('button', { name: 'Expand code' }).click()
  assert.match(await view.innerText(), /GATK4_HAPLOTYPECALLER/)
  const mainNf = stripMarker(expected['main.nf']).replace(/\n$/, '')
  assert.equal(await view.locator('li').count(), mainNf.split('\n').length, 'one numbered line per line of code')
  assert.equal((await view.locator('code').allTextContents()).join(''), `${mainNf}\n`, 'highlighting keeps the text')
  assert.equal(await view.locator('li').first().locator('.number').innerText(), '1')
  assert.ok((await view.locator('.tok-process').count()) > 5 && (await view.locator('.tok-string').count()) > 5)
  for (const step of ['report', 'trim', 'genome', 'samples']) {
    // the code covers part of the canvas: send the click to the node itself
    await page.locator(`.react-flow__node[data-id="${step}"]`).dispatchEvent('click')
    await page.waitForTimeout(700)
    const marked = view.locator('li.marked')
    assert.ok((await marked.count()) > 0, `${step} is marked`)
    const [box, row] = [await view.boundingBox(), await marked.first().boundingBox()]
    assert.ok(row!.y >= box!.y - 1 && row!.y < box!.y + box!.height, `${step} is scrolled into view`)
    const text = await marked.allInnerTexts()
    const wanted = { report: /MULTIQC\(/, trim: /FASTP\(/, genome: /ch_fasta = channel\.value/, samples: /splitCsv[\s\S]*ch_reads/ }[step]!
    assert.match(text.join('\n'), wanted, step)
  }
  await page.locator('.react-flow__node[data-id="call"]').dispatchEvent('click')
  await page.waitForTimeout(700)
  await page.screenshot({ path: join(shots, '7-code.png') })
  const size = () => view.evaluate((e) => getComputedStyle(e).fontSize)
  assert.equal(await size(), '13px')
  await page.getByRole('button', { name: 'Larger text' }).click()
  await page.getByRole('button', { name: 'Larger text' }).click()
  assert.equal(await size(), '15px')
  await page.getByRole('button', { name: 'Smaller text' }).click()
  assert.equal(await size(), '14px')
  await page.getByRole('button', { name: 'Reset text size' }).click()
  assert.equal(await size(), '13px')
  await page.locator('.code-bar').screenshot({ path: join(shots, '8-code-bar.png') })
  await page.getByRole('button', { name: 'Collapse code' }).click()
  assert.equal(await page.locator('.code-body').count(), 0)
  assert.equal(await page.locator('.code-bar').count(), 1, 'the bar stays, to open it again')
  await page.getByRole('button', { name: 'Expand code' }).click()
  assert.equal(await page.locator('.code-body').count(), 1)
  assert.equal(await page.locator('.code.hint').count(), 0, 'the hint stops once the view was opened')
  console.log('PASS code view')
  // settings, the default toggle and the methods text
  await page.locator('[data-node="trim"] header').click()
  const toggle = page.getByLabel('Use default settings')
  const minLength = page.getByLabel('Min. read length', { exact: true })
  assert.equal(await toggle.isChecked(), true)
  assert.equal(await minLength.isDisabled(), true)
  assert.equal(await minLength.inputValue(), '15')
  const text = page.locator('aside details.methods:not(.commands)')
  await text.locator('summary').click()
  assert.match(await text.innerText(), /fastp v1\.4\.0[\s\S]*shorter than 15 bp/)
  await toggle.uncheck()
  await field(page, 'Min. read length', '50')
  await page.getByLabel("Sliding-window cut from 3'").check()
  assert.match(await text.innerText(), /shorter than 50 bp[\s\S]*3' end was|shorter than 50 bp[\s\S]*from the 3' end/)
  await page.screenshot({ path: join(shots, '9-settings.png') })
  await field(page, 'Extra arguments', '-q 20; rm -rf x')
  assert.match(await page.locator('small.error').first().innerText(), /allowed/)
  await field(page, 'Extra arguments', '--length_required 3')
  assert.match(await page.locator('aside').innerText(), /with the field "Min\. read length"/)
  await field(page, 'Extra arguments', '')
  await field(page, 'Min. read length', '-4')
  assert.match(await page.locator('small.error').first().innerText(), /between/)
  await field(page, 'Min. read length', '50')
  await toggle.check()
  assert.equal(await minLength.inputValue(), '15', 'defaults are shown while they apply')
  assert.match(await text.innerText(), /shorter than 15 bp/)
  await toggle.uncheck()
  assert.equal(await minLength.inputValue(), '50', 'own settings come back')
  await page.locator('[data-node="align"] header').click() // the Methods area stays open
  assert.equal(await page.locator('aside details.methods:not(.commands) mark.blank').first().innerText(), '[reference name and version]')
  await page.screenshot({ path: join(shots, '10-methods.png') })
  assert.match(await text.locator('p.scope strong').innerText(), /ONLY covers[\s\S]*Modify it/)
  await page.locator('[data-node="trim"] header').click()
  const commands = page.locator('aside details.commands')
  await commands.locator('summary').click()
  assert.match(await commands.locator('pre').innerText(), /^# fastp:[\s\S]*--length_required 50/)
  await page.locator('aside details.methods:not(.commands)').scrollIntoViewIfNeeded()
  await commands.scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(shots, '12-command.png') })
  const [exported] = await Promise.all([page.waitForEvent('download'), menu(page, 'Export CLI')])
  assert.match(exported.suggestedFilename(), /\.commands\.sh$/)
  const script = readFileSync(await exported.path(), 'utf8')
  assert.match(script, /^#!\/usr\/bin\/env bash[\s\S]*INPUT=\$\{1:-[\s\S]*--length_required 50[\s\S]*bwa mem[\s\S]*HaplotypeCaller/)
  console.log('PASS settings and methods')
  console.log('PASS command line and export')

  // undo, redo and the questions before a file replaces the pipeline
  const steps = () => page.locator('.step').count()
  const before = await steps()
  const undo = page.getByRole('button', { name: 'Undo' })
  await page.locator('[data-node="report"] header').click()
  await page.keyboard.press('Delete')
  assert.equal(await steps(), before - 1)
  await page.keyboard.press('Control+z')
  assert.equal(await steps(), before, 'Ctrl+Z brings the step back')
  await page.keyboard.press('Control+Shift+Z')
  assert.equal(await steps(), before - 1)
  await undo.click()
  assert.equal(await steps(), before)
  assert.equal(await page.getByRole('button', { name: 'Redo' }).isEnabled(), true)
  const shared = JSON.parse(readFileSync(join(root, 'templates', 'read_qc.json'), 'utf8'))
  shared.nodes.find((n: { id: string }) => n.id === 'trim').args = '--verbose'
  const asked: string[] = []
  const answer = (accept: boolean) => page.once('dialog', async (d) => { asked.push(d.message()); await (accept ? d.accept() : d.dismiss()) })
  page.removeAllListeners('dialog')
  const open1 = { name: 'shared.graph.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(shared)) }
  answer(false)
  await page.locator('input[type=file]').setInputFiles(open1)
  await page.waitForTimeout(500)
  assert.match(asked[0], /adds arguments[\s\S]*trim: --verbose[\s\S]*replaces the current pipeline/)
  assert.equal(await steps(), before, 'saying no keeps the pipeline')
  answer(true)
  await page.locator('input[type=file]').setInputFiles(open1)
  await page.locator('[data-node="long_qc"]').waitFor()
  await undo.click()
  assert.equal(await steps(), before, 'opening a file can be undone')
  page.on('dialog', (d) => d.accept())
  console.log('PASS undo and open')
  await page.locator('[data-node="report"] header').click()
  await page.keyboard.press('Delete')
  assert.equal(await page.locator('[data-node="report"]').count(), 0, 'Delete removes the selected step')
  await page.reload()
  await page.locator('[data-node="call"]').waitFor()
  assert.equal(await page.locator('.step').count(), template.nodes.length - 1, 'the pipeline survives a reload')
  console.log('PASS preview, argument check, delete, reload')

  // a graph with a tool that is not released: drawn and marked, but nothing can be downloaded
  const drafted = {
    version: 1, name: 'with-draft',
    drafts: [{ id: 'kraken2', label: 'Kraken 2', summary: 'Classify reads by taxon', inputs: [{ id: 'reads', accepts: ['reads'], files: 'reads' }], outputs: [{ id: 'report', type: 'report' }] }],
    nodes: [{ id: 'samples', type: 'samples', columns: ['reads'] }, { id: 'trim', type: 'module', module: 'fastp' }, { id: 'classify', type: 'module', module: 'kraken2' }, { id: 'summary', type: 'module', module: 'multiqc' }],
    edges: [{ from: 'samples.reads', to: 'trim.reads' }, { from: 'trim.reads', to: 'classify.reads' }, { from: 'classify.report', to: 'summary.reports' }],
  }
  const drawing = await open(1500, 900)
  await drawing.locator('input[type=file]').setInputFiles({ name: 'draft.graph.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(drafted)) })
  await drawing.locator('[data-node="classify"].step-draft').waitFor()
  assert.equal(await edgeCount(drawing), 3)
  assert.ok(await drawing.locator('.download > button').isDisabled(), 'no download with a draft tool')
  assert.match(await drawing.locator('aside .draft-note').innerText(), /Kraken 2/)
  await drawing.screenshot({ path: join(shots, '9-draft.png') })
  await drawing.locator('[data-node="classify"] header').click()
  assert.match(await drawing.locator('aside').innerText(), /Draft tool: not released yet/)
  await drawing.reload()
  await drawing.locator('[data-node="classify"].step-draft').waitFor()
  await drawing.close()
  console.log('PASS draft tools')

  // the skill: what is downloaded is the file of the repository, plus the disclaimer
  const getting = await open(1500, 900)
  await getting.getByRole('button', { name: 'Get Skill' }).click()
  await getting.screenshot({ path: join(shots, '18-skill.png') })
  const [skillZip] = await Promise.all([getting.waitForEvent('download'), getting.getByRole('button', { name: 'Download the skill' }).click()])
  assert.equal(skillZip.suggestedFilename(), 'biodatum-pipeline-skill.zip')
  const inside = unzipSync(readFileSync(await skillZip.path()))
  assert.deepEqual(Object.keys(inside).sort(), ['SKILL.md', 'TOOLS.md', 'VERSION', 'example.graph.json', 'graph.schema.json'].map((f) => `biodatum-pipeline/${f}`))
  assert.match(strFromU8(inside['biodatum-pipeline/TOOLS.md']), /^fastp {2}\[Reads\]/m)
  const skillText = strFromU8(inside['biodatum-pipeline/SKILL.md'])
  assert.ok(skillText.startsWith(readFileSync(join(root, 'skills', 'biodatum-pipeline', 'SKILL.md'), 'utf8')))
  assert.match(skillText, /## Disclaimer[\s\S]*without warranty/)
  // an installed copy compares itself with what the site publishes
  const published = async (file: string) => (await getting.request.get(`${url}skill/${file}`)).text()
  assert.equal(strFromU8(inside['biodatum-pipeline/VERSION']), await published('version.txt'))
  assert.equal(strFromU8(inside['biodatum-pipeline/TOOLS.md']), await published('tools.md'))
  await getting.close()
  console.log('PASS get the skill')

  // templates, and a graph file that is not valid
  for (const name of ['short_reads', 'read_qc', 'assembly_qc', 'optional_adapters', 'chromosome_variants', 'region_coverage']) {
    await workflow(page, name)
    const recorded = JSON.parse(readFileSync(join(root, 'catalogue', 'tested.json'), 'utf8'))
    const graph: Graph = JSON.parse(readFileSync(join(root, 'templates', `${name}.json`), 'utf8'))
    const print = projectFingerprint(specProject('nextflow', { ...graph, name: 'pipeline', description: '' }, loadResources(), revision()))
    await page.locator('.pill').getByText(print in recorded ? '✓ Tested' : 'Not tested', { exact: true }).waitFor()
    await page.waitForTimeout(500)
    assert.ok(await download.isEnabled(), name)
    await page.screenshot({ path: join(shots, `3-${name}.png`) })
  }
  await page.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":9}') })
  assert.match(await page.locator('.toast').innerText(), /Could not open/)
  await page.getByText(/^Builder revision \d{4}-\d{2}-\d{2}/).waitFor()
  await page.locator('.pill.dev').waitFor()
  await workflow(page, 'short_reads')
  const linked = JSON.parse(readFileSync(join(root, 'catalogue', 'learn.json'), 'utf8'))
  await page.locator('[data-node=trim]').waitFor()
  const shortReads: Graph = JSON.parse(readFileSync(join(root, 'templates', 'short_reads.json'), 'utf8'))
  assert.equal(await page.locator('.step .learn').count(), shortReads.nodes.filter((n) => n.type === 'module' && n.module in linked).length, 'only tools listed in learn.json get the hat')
  console.log('PASS templates and rejected file')

  // floating search
  await page.getByRole('button', { name: 'Clear' }).click()
  const finder = page.getByRole('dialog', { name: 'Find a step' })
  for (const [keys, typed, expected] of [['Control+f', 'markdup', 'picard_markduplicates'], ['Control+k', 'sample', 'samples']]) {
    await page.keyboard.press(keys)
    await finder.waitFor()
    await page.keyboard.type(typed)
    await page.keyboard.press('Enter')
    await finder.waitFor({ state: 'hidden' })
    assert.equal(await page.locator(`[data-node="${expected}"]`).count(), 1, `${keys} adds ${expected}`)
  }
  await page.keyboard.press('Control+f')
  await page.keyboard.type('index')
  const options = finder.getByRole('option')
  assert.ok((await options.count()) >= 2)
  await page.keyboard.press('ArrowDown')
  assert.equal(await options.nth(1).getAttribute('aria-selected'), 'true')
  await page.screenshot({ path: join(shots, '5-finder.png') })
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Escape')
  await finder.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.step').count(), 2, 'typing and Escape in the search change nothing')
  await page.keyboard.press('Control+f')
  await page.keyboard.type('zzzz')
  assert.match(await finder.innerText(), /Nothing matches/)
  await page.mouse.click(20, 500)
  await finder.waitFor({ state: 'hidden' })
  console.log('PASS floating search')

  // the workflow list: shortcut, fuzzy search, keyboard
  const loader = page.getByRole('dialog', { name: 'Start from a workflow' })
  await page.keyboard.press('Control+l')
  await loader.waitFor()
  assert.equal(await loader.getByRole('option').count(), 8, 'every workflow is listed')
  await page.keyboard.type('asmbly')
  assert.deepEqual(await loader.locator('[data-workflow]').evaluateAll((a) => a.map((e) => e.getAttribute('data-workflow'))), ['assembly_qc'])
  await page.screenshot({ path: join(shots, '16-loader.png') })
  await page.keyboard.press('Enter')
  await loader.waitFor({ state: 'hidden' })
  await page.locator('[data-node="craq"]').waitFor()
  await page.keyboard.press('Control+l')
  await page.keyboard.press('Escape')
  await loader.waitFor({ state: 'hidden' })
  console.log('PASS workflow list')

  // collapsible headings
  const heading = page.getByRole('button', { name: /^.?\s*Variants/ })
  const tool = page.locator('[data-add="gatk4_haplotypecaller"]')
  await heading.click()
  assert.equal(await tool.count(), 0, 'a closed section hides its tools')
  await page.reload()
  await heading.waitFor()
  assert.equal(await heading.getAttribute('aria-expanded'), 'false', 'closed sections are remembered')
  await page.getByLabel('Filter tools').fill('haplotype')
  assert.equal(await tool.count(), 1, 'filtering shows matches inside closed sections')
  await page.getByLabel('Filter tools').fill('')
  assert.equal(await tool.count(), 0)
  await page.getByRole('button', { name: 'Collapse all' }).click()
  assert.equal(await page.locator('nav button.item').count(), 0)
  await page.screenshot({ path: join(shots, '6-collapsed.png') })
  await page.getByRole('button', { name: 'Expand all' }).click()
  assert.equal(await tool.count(), 1)
  console.log('PASS collapsible headings')

  // the cog: menus can be taken out of the list, and the choice is kept
  const cog = page.getByRole('button', { name: 'Choose the menus' })
  await cog.click()
  assert.equal(await page.getByRole('checkbox', { name: 'Inputs' }).count(), 0, 'the inputs cannot be hidden')
  await page.getByRole('checkbox', { name: 'Variants' }).uncheck()
  await page.screenshot({ path: join(shots, '17-menus.png') })
  assert.equal(await tool.count(), 0, 'a hidden menu has no tools in the list')
  await page.reload()
  await page.getByRole('button', { name: '1 hidden' }).waitFor()
  assert.equal(await tool.count(), 0, 'the choice is remembered')
  await page.getByLabel('Filter tools').fill('haplotype')
  assert.equal(await tool.count(), 1, 'the filter still finds a hidden tool')
  await page.getByLabel('Filter tools').fill('')
  await cog.click()
  await page.getByRole('checkbox', { name: 'Variants' }).check()
  assert.equal(await tool.count(), 1)
  await cog.click()
  console.log('PASS menu settings')

  // adjustable right panel
  const aside = page.locator('aside')
  const handle = page.getByRole('separator', { name: 'Panel width' })
  const width = async () => Math.round((await aside.boundingBox())!.width)
  assert.equal(await width(), 288)
  const edge = (await handle.boundingBox())!
  await page.mouse.move(edge.x + edge.width / 2, 400)
  await page.mouse.down()
  await page.mouse.move(edge.x - 200, 400, { steps: 5 })
  await page.mouse.up()
  const wide = await width()
  assert.ok(wide > 470 && wide < 500, `dragged to ${wide}`)
  await page.screenshot({ path: join(shots, '11-wide-panel.png') })
  await page.reload()
  await handle.waitFor()
  assert.equal(await width(), wide, 'the width is remembered')
  await handle.press('ArrowRight')
  assert.equal(await width(), wide - 20)
  for (let i = 0; i < 30; i++) await handle.press('ArrowRight')
  assert.equal(await width(), 240, 'not narrower than the minimum')
  await handle.dblclick()
  assert.equal(await width(), 288)
  console.log('PASS panel width')

  // converted tools: the manager can be chosen, and the download follows it
  {
    const p = await open(1700, 1000)
    const manager = p.getByLabel('Workflow manager')
    await workflow(p, 'read_qc')
    assert.equal(await manager.locator('option[value=snakemake]').isDisabled(), false, 'long reads too')
    assert.equal(await p.getByLabel('Read type').isDisabled(), false)
    await workflow(p, 'public_variants')
    assert.equal(await p.getByLabel('Read type').isDisabled(), true, 'public reads are pairs')
    await workflow(p, 'trim_align')
    await manager.selectOption('snakemake')
    await p.locator('.code-bar').click() // anywhere on the collapsed bar
    assert.match(await p.locator('.code-body').innerText(), /rule trim:[\s\S]*rule align:/)
    await p.locator('.react-flow__node[data-id="align"]').dispatchEvent('click')
    await p.waitForTimeout(700)
    assert.match((await p.locator('.code-body li.marked').allInnerTexts()).join('\n'), /^\d+\s*rule align:/)
    await p.screenshot({ path: join(shots, '13-snakemake.png') })
    for (const [choice, main] of [['snakemake', 'Snakefile'], ['nextflow', 'main.nf']] as const) {
      await manager.selectOption(choice)
      const [got] = await Promise.all([p.waitForEvent('download'), menu(p, 'Download Project')])
      const files = unzipSync(readFileSync(await got.path()))
      assert.ok(files[`trim-align/${main}`], `${choice}: ${main}`)
      writeFileSync(join(shots, `trim-align-${choice}.zip`), readFileSync(await got.path()))
    }
    await p.getByLabel('Read type').selectOption('single')
    await p.waitForTimeout(300)
    assert.doesNotMatch(await p.locator('.code-body').innerText(), /_R2/)
    console.log('PASS Nextflow or Snakemake for converted tools')
  }

  // a shared link gives the same pipeline to someone who opens it
  {
    const p = await open(1700, 1000)
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await workflow(p, 'trim_align')
    await p.getByRole('button', { name: 'Share' }).click()
    assert.match(await p.locator('.toast').innerText(), /Link copied/)
    const link = await p.evaluate(() => navigator.clipboard.readText())
    assert.ok(link.startsWith(`${url}#p=`), link.slice(0, 60))
    const other = await open(1700, 1000)
    await other.goto(link)
    await other.locator('[data-node="align"]').waitFor()
    assert.equal(await other.locator('.step').count(), 5)
    assert.equal(new URL(other.url()).hash, '', 'the link is removed from the address')
    await other.goto(`${url}#p=broken`)
    await other.locator('.toast').getByText(/Could not open the link/).waitFor()
    console.log('PASS share link')
  }

  // opening a downloaded project, and asking for a pipeline
  {
    const p = await open(1700, 1000)
    const input = p.locator('input[type=file]')
    const zip = readFileSync(join(shots, 'trim-align-snakemake.zip'))
    await input.setInputFiles({ name: 'trim-align.zip', mimeType: 'application/zip', buffer: zip })
    await p.locator('[data-node="align"]').waitFor()
    assert.equal(await p.getByLabel('Workflow manager').inputValue(), 'snakemake')
    assert.equal(await p.locator('.toast').count(), 0, 'an unchanged project opens without a warning')
    const edited = unzipSync(zip)
    edited['trim-align/Snakefile'] = strToU8(strFromU8(edited['trim-align/Snakefile']).replace('rule all:', '# edited\nrule all:'))
    await input.setInputFiles({ name: 'edited.zip', mimeType: 'application/zip', buffer: Buffer.from(zipSync(edited)) })
    await p.locator('.toast').getByText(/are NOT imported/).waitFor()
    await input.setInputFiles({ name: 'Snakefile', mimeType: 'text/plain', buffer: Buffer.from(strFromU8(edited['trim-align/Snakefile'])) })
    await p.locator('.toast').getByText(/open a project \(\.zip\)/).waitFor()
    // with a pipeline on the canvas, the request shows its text first
    await p.getByRole('button', { name: 'Request Workflow' }).click()
    await p.getByRole('button', { name: 'via GitHub' }).click()
    const go = p.getByRole('link', { name: 'Open on GitHub' })
    const request = new URL((await go.getAttribute('href'))!)
    assert.equal(request.pathname, '/biodatum/biodatum-pipeline-builder/issues/new')
    assert.equal(request.searchParams.get('title'), 'Pipeline request: trim-align')
    assert.match(request.searchParams.get('body')!, /align: bwa_mem[\s\S]*\[Open it in the builder\]\(https:\/\/builder\.biodatum\.io\/#p=/)
    await p.screenshot({ path: join(shots, '19-request.png') })
    await p.getByRole('button', { name: 'Close' }).click()
    // by email: the message names the address and holds the link; headless Chromium has no email program
    await p.getByRole('button', { name: 'Request Workflow' }).click()
    await p.getByRole('button', { name: 'via Email' }).click()
    await p.locator('.toast').getByText(/write to info@biodatum\.io/).waitFor()
    const blank = await open(1700, 1000)
    await blank.context().route('https://github.com/**', (route) => route.abort())
    await blank.evaluate(() => localStorage.removeItem('biodatum-pipeline-builder.graph'))
    await blank.reload()
    await blank.getByRole('button', { name: 'Request Workflow' }).click()
    const [issue] = await Promise.all([blank.context().waitForEvent('request', (r) => r.url().startsWith('https://github.com/')),
      blank.getByRole('button', { name: 'via GitHub' }).click()])
    assert.match(issue.url(), /issues\/new\?title=Pipeline\+request/)
    await blank.close()
    console.log('PASS open a project, request link')
  }

  const phone = await open(390, 800)
  await workflow(phone, 'read_qc')
  await phone.waitForTimeout(500)
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scrolling on a phone')
  await phone.screenshot({ path: join(shots, '4-phone.png') })
  await phone.locator('.download > button').click()
  const choices = (await phone.locator('.download .choices').boundingBox())!
  assert.ok(choices.x >= 0 && choices.x + choices.width <= 390, `the download menu fits on a phone: ${choices.x} ${choices.width}`)
  // the header is two rows of two buttons, the floating menu a row of settings and a row of tools
  for (const width of [360, 412]) {
    const small = await open(width, 800)
    await workflow(small, 'assembly_qc')
    const tops = (selector: string) => small.locator(selector).evaluateAll((all) => all.map((e) => {
      const r = e.getBoundingClientRect()
      return { middle: Math.round(r.top + r.height / 2), left: r.left, right: r.right }
    }))
    const rows = async (selector: string) => new Set((await tops(selector)).map((r) => r.middle)).size
    assert.equal(await rows('.bar > .load, .bar .download > button'), 1, `${width}: workflow and Download share a row`)
    assert.equal(await rows('.bar > .how, .bar .requesting > button'), 1, `${width}: How to run and Request Workflow share a row`)
    assert.equal(await rows('.floating select'), 1, `${width}: the two settings share a row`)
    assert.equal(await rows('.floating button'), 1, `${width}: the tools share a row`)
    for (const r of await tops('.bar > *, .floating > select, .floating > button')) assert.ok(r.left >= 0 && r.right <= width, `${width}: inside the screen`)
    await small.screenshot({ path: join(shots, `15-phone-${width}.png`) })
    await small.close()
  }
  console.log('PASS phone width')

  assert.deepEqual(errors, [])
  // every tool of the catalogue fits in its box, also with the longer id a second copy gets
  {
    const catalogue = loadCatalogue()
    let all = model.emptyGraph()
    for (const id of Object.keys(catalogue)) all = model.addModule(model.addModule(all, id), id)
    const wide = await open(1700, 1000)
    await wide.evaluate((g) => localStorage.setItem('biodatum-pipeline-builder:graph', g), JSON.stringify(all))
    await wide.reload()
    await wide.locator('.step').first().waitFor()
    const outside = await wide.locator('.step').evaluateAll((boxes) => boxes.flatMap((box) => {
      const limit = box.getBoundingClientRect()
      const over = [...box.querySelectorAll('header *, .port > span, .port > em, p')].some((e) => {
        const r = e.getBoundingClientRect()
        return r.right > limit.right + 0.5 || r.left < limit.left - 0.5
      })
      return over ? [box.getAttribute('data-node')] : []
    }))
    assert.equal(await wide.locator('.step').count(), all.nodes.length, 'every tool is on the canvas')
    await wide.screenshot({ path: join(shots, '12-all-tools.png') })
    assert.deepEqual(outside, [], 'text sticks out of these boxes')
    await wide.close()
    console.log('PASS every tool fits in its box')
  }
  {
    const novice = await open(1500, 950, true)
    const help = novice.getByRole('dialog', { name: 'How to run your pipeline' })
    await novice.getByRole('button', { name: 'How to run' }).click()
    assert.match(await help.innerText(), /Miniforge[\s\S]*Choose or complete a pipeline/, 'help without a pipeline')
    await help.getByRole('button', { name: 'Close' }).click()
    await workflow(novice, 'assembly_qc')
    const [first] = await Promise.all([novice.waitForEvent('download'), menu(novice, 'Download Project')])
    const readme = strFromU8(unzipSync(readFileSync(await first.path()))['assembly-qc/README.md'])
    const shown = await help.innerText()
    for (const line of ['nextflow run main.nf -profile test,mamba', 'nextflow run main.nf -profile conda --input samplesheet.csv', 'sample,fastq_1,fastq_2,long_reads,assembly']) {
      assert.ok(shown.includes(line) && readme.includes(line), `the help and the README both show: ${line}`)
    }
    await novice.screenshot({ path: join(shots, '13-help.png') })
    await novice.keyboard.press('Escape')
    await help.waitFor({ state: 'hidden' })
    await Promise.all([novice.waitForEvent('download'), menu(novice, 'Download Project')])
    assert.equal(await help.count(), 0, 'the help opens by itself only once')
    await novice.getByLabel('Workflow manager').selectOption('snakemake')
    await novice.getByRole('button', { name: 'How to run' }).click()
    assert.match(await help.innerText(), /snakemake=[0-9.]+ conda[\s\S]*snakemake --use-conda/, 'help for Snakemake')
    await novice.setViewportSize({ width: 390, height: 800 })
    const box = (await help.boundingBox())!
    assert.ok(box.x >= 0 && box.x + box.width <= 390, 'the help fits on a phone')
    await novice.screenshot({ path: join(shots, '14-help-phone.png') })
    await novice.close()
    console.log('PASS how to run')
  }
  console.log('PASS no console errors, no external requests')
  // public data: build the variant-calling pipeline on a region and compare the download with the generator
  const publicGraph: Graph = JSON.parse(readFileSync(join(root, 'templates', 'public_variants.json'), 'utf8'))
  const pub = await open(1500, 950)
  await pub.evaluate(() => localStorage.clear())
  await pub.reload()
  await field(pub, 'Name', publicGraph.name)
  await field(pub, 'Description', publicGraph.description!)
  for (const node of publicGraph.nodes) {
    await pub.locator(`[data-add="${node.type === 'module' ? node.module : node.type}"]`).click()
    await field(pub, 'Step name', node.id)
  }
  assert.ok(await pub.locator('[data-add="public"]').isDisabled(), 'only one public data step')
  await pub.getByRole('button', { name: 'Arrange' }).click()
  await pub.waitForTimeout(600)
  for (const { from, to } of publicGraph.edges) await link(pub, from, to)
  assert.equal(await edgeCount(pub), publicGraph.edges.length, 'every connection was made')
  await pub.getByRole('button', { name: 'Arrange' }).click()
  await pub.locator('[data-node="public"] header').click()
  await field(pub, 'Region', 'chrX:1-100')
  assert.match(await pub.locator('aside .error').innerText(), /chromosomes 1 to 22/)
  await field(pub, 'Region', 'chr20:10,000,000-10,200,000')
  await pub.waitForTimeout(600)
  await pub.screenshot({ path: join(shots, '8-public.png') })
  const [saved] = await Promise.all([pub.waitForEvent('download'), menu(pub, 'Download Project')])
  const got = unzipSync(readFileSync(await saved.path()))
  for (const [path, content] of Object.entries(specProject('nextflow', publicGraph, loadResources(), revision()))) {
    // node order follows the clicks, and the last line of main.nf holds the graph
    if (path === 'pipeline.graph.json') continue
    assert.equal(stripMarker(strFromU8(got[`${publicGraph.name}/${path}`] ?? got[path])), stripMarker(content), path)
  }
  assert.deepEqual(errors, [])
  console.log('PASS public data: built by clicking, bad region refused, download equals the generator output')

  // flow control and the product: saved files open with their symbols, and the symbols work when clicked
  const flows = await open(1700, 1000)
  for (const name of ['flow_chromosomes', 'flow_product', 'flow_if']) {
    await flows.evaluate(() => localStorage.clear())
    await flows.reload()
    await flows.locator('input[type="file"]').setInputFiles(join(root, 'tests', 'graphs', `${name}.json`))
    const saved: Graph = JSON.parse(readFileSync(join(root, 'tests', 'graphs', `${name}.json`), 'utf8'))
    await flows.locator('.react-flow__node').nth(saved.nodes.length - 1).waitFor()
    assert.equal(await edgeCount(flows), saved.edges.length, `${name}: every connection is drawn`)
    await flows.getByText('All connections are complete.').waitFor()
    await flows.getByRole('button', { name: 'Arrange' }).click()
    await flows.waitForTimeout(700)
    await flows.screenshot({ path: join(shots, `20-${name}.png`) })
    const [project] = await Promise.all([flows.waitForEvent('download'), menu(flows, 'Download Project')])
    assert.ok(Object.keys(unzipSync(readFileSync(await project.path()))).some((f) => f.endsWith('main.nf')), `${name}: a project is downloaded`)
  }
  await flows.evaluate(() => localStorage.clear())
  await flows.reload()
  for (const what of ['samples', 'reference', 'if', 'fastp', 'for', 'mosdepth']) await flows.locator(`[data-add="${what}"]`).click()
  await flows.getByRole('button', { name: 'Arrange' }).click()
  await flows.waitForTimeout(700)
  await link(flows, 'samples.reads', 'if_given.data')
  await link(flows, 'fasta_file.file', 'if_given.given')
  await link(flows, 'if_given.no', 'fastp.reads')
  assert.equal(await edgeCount(flows), 3, 'data passes through the IF')
  await flows.locator('[data-node="mosdepth"] header').click()
  await flows.getByLabel('Repeat inside').selectOption('chrom')
  const around = (await flows.locator('[data-node="chrom"]').boundingBox())!
  const step = (await flows.locator('[data-node="mosdepth"]').boundingBox())!
  assert.ok(step.x > around.x && step.y > around.y && step.x + step.width < around.x + around.width, 'the box surrounds its step')
  await flows.screenshot({ path: join(shots, '21-clicked.png') })
  await flows.close()
  assert.deepEqual(errors, [])
  console.log('PASS flow control and product')

  // tools can be dragged into another order, which is kept
  const sorting = await open(1500, 950)
  await sorting.evaluate(() => localStorage.clear())
  await sorting.reload()
  const alignment = () => sorting.locator('nav li button.item').evaluateAll((all) => all.map((b) => b.getAttribute('data-add')!).filter((n) => ['bwa_mem', 'picard_markduplicates', 'samtools_index'].includes(n)))
  const usual = await alignment()
  await sorting.locator('[data-add="samtools_index"]').dragTo(sorting.locator('[data-add="bwa_mem"]'))
  assert.deepEqual(await alignment(), ['samtools_index', 'bwa_mem', 'picard_markduplicates'])
  await sorting.reload()
  assert.deepEqual(await alignment(), ['samtools_index', 'bwa_mem', 'picard_markduplicates'], 'the order is kept')
  await sorting.locator('[data-add="samtools_index"]').press('Alt+ArrowDown')
  assert.deepEqual(await alignment(), ['bwa_mem', 'samtools_index', 'picard_markduplicates'])
  assert.equal(await sorting.locator('.step').count(), 0, 'moving a tool adds nothing to the pipeline')
  await sorting.getByRole('button', { name: 'Choose the menus' }).click()
  await sorting.getByRole('button', { name: 'Usual order' }).click()
  assert.deepEqual(await alignment(), usual)
  // and so can the menus themselves
  const menus = () => sorting.locator('nav [data-menu]').evaluateAll((all) => all.map((d) => d.getAttribute('data-menu')!))
  const usualMenus = await menus()
  await sorting.locator('[data-menu="Alignment"] .section').dragTo(sorting.locator('[data-menu="Inputs"] .section'))
  assert.deepEqual((await menus()).slice(0, 2), ['Alignment', 'Inputs'])
  await sorting.reload()
  assert.deepEqual((await menus()).slice(0, 2), ['Alignment', 'Inputs'], 'the order of the menus is kept')
  await sorting.locator('[data-menu="Alignment"] .section').press('Alt+ArrowDown')
  assert.deepEqual((await menus()).slice(0, 2), ['Inputs', 'Alignment'])
  assert.equal(await sorting.locator('[data-menu="Alignment"] li').count(), 3, 'moving a menu does not close it')
  await sorting.getByRole('button', { name: 'Choose the menus' }).click()
  await sorting.getByRole('button', { name: 'Usual order' }).click()
  assert.deepEqual(await menus(), usualMenus)
  await sorting.close()
  assert.deepEqual(errors, [])
  console.log('PASS tools can be reordered')

} finally {
  await browser.close()
  server.kill()
}
