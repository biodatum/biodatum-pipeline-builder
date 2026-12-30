import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import {
  applyNodeChanges, Background, ConnectionMode, Controls, ReactFlow, ReactFlowProvider, useReactFlow,
  type Connection, type Edge, type NodeChange,
} from '@xyflow/react'
import { script } from '../generator/commands.ts'
import { projectFingerprint } from '../generator/fingerprint.ts'
import { extraArgs } from '../generator/options.ts'
import type { Graph } from '../generator/types.ts'
import { REPO, type Revision } from '../generator/about.ts'
import { validate } from '../generator/validate.ts'
import { addHeader } from '../generator/disclaimer.ts'
import { stripMarker } from '../generator/marker.ts'
import { readPipeline } from './importFile.ts'
import { EMAIL, emailRequest, pipelineRequest } from './request.ts'
import { RequestMenu } from './RequestMenu.tsx'
import { RequestDialog } from './RequestDialog.tsx'
import { GetSkill } from './GetSkill.tsx'
import { withDrafts } from '../generator/catalogue.ts'
import { toSpecGraph } from '../generator/spec/convert.ts'
import { MAIN_FILE, MANAGERS, specProject, type Manager } from '../generator/spec/project.ts'
import { testedVersions } from '../generator/versions.ts'
import { CodeView } from './CodeView.tsx'
import { catalogue, learn, templates, tested, resources, tools } from './data.ts'
import { downloadProject, save } from './download.ts'
import { Help } from './Help.tsx'
import { Loader } from './Loader.tsx'
import { DownloadMenu } from './DownloadMenu.tsx'
import { Finder } from './Finder.tsx'
import { FloatingMenu } from './FloatingMenu.tsx'
import { ArrangeIcon, ClearIcon, OpenIcon, RedoIcon, SaveIcon, ShareIcon, UndoIcon } from './Icons.tsx'
import { isShareHash, readShare, shareLink } from './share.ts'
import { useHistory } from './history.ts'
import * as model from './model.ts'
import { NodeView, typeColor, type ViewNode } from './NodeView.tsx'
import { DRAG, Palette } from './Palette.tsx'
import { Panel } from './Panel.tsx'
import { Resizer, usePanelWidth } from './Resizer.tsx'

const nodeTypes = { step: NodeView }
const STORE = 'biodatum-pipeline-builder:graph'
const MANAGER_STORE = 'biodatum-pipeline-builder:manager'
const CODE_STORE = 'biodatum-pipeline-builder:code-view'
// room for the floating menu above the steps
const FIT = { padding: { top: '80px', left: '60px', right: 0.05, bottom: 0.05 }, maxZoom: 1 } as const
const SHORTCUT = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘F' : 'Ctrl+F'
const HELP_SEEN = 'biodatum-pipeline-builder.help-seen'
const LOAD_SHORTCUT = /Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘L' : 'Ctrl+L'
const TEMPLATE_NAMES: Record<string, string> = { trim_align: 'Trim and align', short_reads: 'Short reads: variants', read_qc: 'Read QC: short and long', assembly_qc: 'Assembly QC', public_variants: 'Public data: variants', optional_adapters: 'IF: optional adapter file', chromosome_variants: 'FOR: variants by chromosome', region_coverage: '×: coverage by region list', variant_panel: 'Variant panel: look up known variants' }
const WORKFLOWS = Object.entries(templates).map(([id, graph]) => ({
  id,
  name: TEMPLATE_NAMES[id] ?? id,
  description: graph.description ?? '',
  tools: [...new Set(graph.nodes.flatMap((n) => (n.type === 'module' ? [catalogue[n.module].label] : [])))].join(' · '),
}))

declare const __REVISION__: Revision

const LINKS = [
  ['biodatum.io', 'https://biodatum.io/'],
  ['Source', REPO],
  ['Impressum', 'https://biodatum.io/#/impressum'],
  ['Datenschutz', 'https://biodatum.io/#/datenschutz'],
]

// Browser storage can be unavailable or hold something old; the editor must work without it.
function restore(): Graph {
  try {
    const saved = localStorage.getItem(STORE)
    if (saved) return model.parseGraph(JSON.parse(saved), catalogue)
  } catch { /* start empty */ }
  return model.emptyGraph()
}

function toView(graph: Graph, errors: string[], selected: string | null, previous: ViewNode[]): ViewNode[] {
  const before = new Map(previous.map((n) => [n.id, n]))
  const known = withDrafts(catalogue, graph)
  return graph.nodes.map((node) => {
    const spec = node.type === 'module' ? known[node.module] : undefined
    const { inputs, outputs } = model.ports(node, known, graph)
    const box = node.type === 'for' ? model.boxOf(graph, known, node.id) : undefined
    return {
      ...before.get(node.id),
      id: node.id,
      type: 'step',
      position: box ? { x: box.x, y: box.y } : (graph.layout?.[node.id] ?? { x: 0, y: 0 }),
      // the box lies behind its steps and their connections
      ...(box ? { zIndex: -1, style: { width: box.width, height: box.height } } : {}),
      selected: node.id === selected,
      data: {
        kind: node.type,
        draft: spec?.draft ?? false,
        title: spec?.label ?? KINDS[node.type],
        subtitle: node.type === 'reference' || node.type === 'files' ? `--${node.param} (${node.dataType})` : node.type === 'for' ? node.items.join(', ') : node.type === 'public' ? `${node.dataset} ${node.region}` : (spec?.summary ?? ''),
        inputs,
        outputs,
        learn: node.type === 'module' ? learn[node.module] : undefined,
        problems: errors.filter((e) => e.startsWith(`${node.id}.`) || e.startsWith(`${node.id}:`)),
      },
    }
  })
}

const KINDS: Record<string, string> = { samples: 'Samplesheet', public: 'Public reads (region)', reference: 'Reference file', files: 'Set of files', for: 'FOR each', if: 'IF given', product: 'Product' }

function Editor() {
  const { value: graph, set: setGraph, undo, redo, canUndo, canRedo } = useHistory<Graph>(restore)
  const [selected, setSelected] = useState<string | null>(null)
  const [nodes, setNodes] = useState<ViewNode[]>([])
  const [selectedEdge, setSelectedEdge] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  // the code starts collapsed; once someone has opened it, their choice is kept and the hint stops
  const [codeChoice, setCodeChoice] = useState<string | null>(() => { try { return localStorage.getItem(CODE_STORE) } catch { return null } })
  const preview = codeChoice === 'true'
  const togglePreview = () => setCodeChoice(String(!preview))
  useEffect(() => { try { if (codeChoice) localStorage.setItem(CODE_STORE, codeChoice) } catch { /* not saved */ } }, [codeChoice])
  const [fitAtStart] = useState(() => graph.nodes.length > 0)
  const [jump, setJump] = useState(0)
  const [panelWidth, setPanelWidth] = usePanelWidth()
  const [finding, setFinding] = useState(false)
  const [loading, setLoading] = useState(false)
  const [help, setHelp] = useState(false)
  const [skill, setSkill] = useState(false)
  const [asking, setAsking] = useState(false)
  const canvas = useRef<HTMLElement>(null)
  const flow = useReactFlow()
  const file = useRef<HTMLInputElement>(null)

  // the released tools and the draft tools of this graph
  const known = useMemo(() => withDrafts(catalogue, graph), [graph])
  const errors = useMemo(() => (graph.nodes.length ? validate(graph, catalogue).errors : ['Add an input (samplesheet or public reads) and some tools, or start from a workflow.']), [graph])
  const [chosen, setChosen] = useState<Manager>(() => { try { return localStorage.getItem(MANAGER_STORE) === 'snakemake' ? 'snakemake' : 'nextflow' } catch { return 'nextflow' } })
  useEffect(() => { try { localStorage.setItem(MANAGER_STORE, chosen) } catch { /* not saved */ } }, [chosen])
  // Projects are generated from spec/tools for both managers; there are none for a pipeline with draft tools.
  const spec = useMemo(() => {
    if (errors.length) return { reason: '' }
    const converted = toSpecGraph(graph, tools)
    if ('reason' in converted) return converted
    try {
      const revision = __REVISION__
      return { files: { nextflow: specProject('nextflow', graph, resources, revision), snakemake: specProject('snakemake', graph, resources, revision) } }
    } catch (error) {
      return { reason: (error as Error).message }
    }
  }, [graph, errors])
  const manager: Manager = 'files' in spec ? chosen : 'nextflow'
  // a valid pipeline that no code can be made from, e.g. one with draft tools
  const blocked = 'reason' in spec ? spec.reason : ''
  const code = useMemo(() => {
    if (!preview || errors.length) return ''
    return 'files' in spec ? stripMarker(spec.files[manager][MAIN_FILE[manager]]) : ''
  }, [graph, errors, preview, spec, manager])
  const record = useMemo(() => {
    if (errors.length) return undefined
    if (!('files' in spec)) return undefined
    // neither the name nor the description changes what runs
    return tested[projectFingerprint(specProject(manager, { ...graph, name: 'pipeline', description: '' }, resources, __REVISION__))]
  }, [graph, errors, spec, manager])
  const testedNote = record && `This exact code ran to completion (${record.tasks} tasks, ${record.date}, ${MANAGERS[record.manager]} ${record.version}, ${record.installer}, ${record.profile}) on small public data. The results were not checked for correctness.`

  const readmeNow = () => ('files' in spec ? spec.files[manager]['README.md'] : null)
  // after someone's first download, say what to do with it; later it is behind "How to run"
  const helpOnce = () => {
    if (localStorage.getItem(HELP_SEEN)) return
    localStorage.setItem(HELP_SEEN, '1')
    setHelp(true)
  }

  useEffect(() => setNodes((previous) => toView(graph, errors, selected, previous)), [graph, errors, selected])
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify(graph)) } catch { /* not saved */ } }, [graph])

  const edges: Edge[] = graph.edges.map(({ from, to }) => {
    const [source, sourceHandle] = from.split('.')
    const [target, targetHandle] = to.split('.')
    const type = model.typeOf(graph, known, from) ?? ''
    const id = `${from}>${to}`
    return { id, source, sourceHandle, target, targetHandle, selected: id === selectedEdge, style: { stroke: typeColor(type), strokeWidth: id === selectedEdge ? 4 : 2 } }
  })

  // Ctrl/Cmd+F or +K opens the floating search, in place of the browser's own find.
  useEffect(() => {
    const shortcut = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || !['f', 'k'].includes(e.key.toLowerCase())) return
      e.preventDefault()
      setFinding(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  // Ctrl/Cmd+L opens the workflows instead of the browser's address bar; not on top of another dialog
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'l') return
      e.preventDefault()
      if (!document.querySelector('dialog[open]')) setLoading(true)
    }
    window.addEventListener('keydown', open)
    return () => window.removeEventListener('keydown', open)
  }, [])

  // Ctrl/Cmd+Z undoes, with Shift (or Ctrl+Y) redoes; text fields keep their own undo.
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !['z', 'y'].includes(key)) return
      if ((e.target as HTMLElement).closest('input:not([type=checkbox]), textarea, select, dialog')) return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [undo, redo])

  const ends = (c: Connection | Edge) => [`${c.source}.${c.sourceHandle}`, `${c.target}.${c.targetHandle}`] as const

  const add = useCallback((what: string, at?: { x: number; y: number }) => {
    setGraph((g) => {
      const adders: Record<string, () => Graph> = {
        samples: () => model.addSamples(g, at), public: () => model.addPublic(g, at), reference: () => model.addReference(g, 'fasta', at),
        files: () => model.addFiles(g, 'bed', at), for: () => model.addFor(g, at), if: () => model.addIf(g, at), product: () => model.addProduct(g, at),
      }
      const next = adders[what] ? adders[what]() : model.addModule(g, what, at)
      const added = next.nodes.find((n) => !g.nodes.some((o) => o.id === n.id))
      if (added) setSelected(added.id)
      return next
    })
  }, [])

  /** A free place near the middle of what is visible. */
  const middle = (what: string) => {
    const box = canvas.current!.getBoundingClientRect()
    const centre = flow.screenToFlowPosition({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    // 300 px holds all but the tallest tools
    return model.freePlace(graph, known, { x: centre.x - model.NODE_WIDTH / 2, y: centre.y - 60 }, ['samples', 'public', 'reference'].includes(what) ? 110 : 300)
  }

  const load = (next: Graph) => {
    setGraph(next)
    setSelected(null)
    setMessage('')
    setTimeout(() => flow.fitView({ ...FIT, duration: 200 }), 60)
  }

  /** Replaces the pipeline with one from a file or a link, after checking it and asking where needed. */
  const accept = (data: unknown, from: string) => {
    const opened = model.parseGraph(data, catalogue)
    // extra arguments end up in commands on the user's computer: show them before accepting the pipeline
    const added = opened.nodes.flatMap((n) => (n.type === 'module' && extraArgs(n) ? [`  ${n.id}: ${extraArgs(n)}`] : []))
    const questions = [
      ...(added.length ? [`This ${from} adds arguments to these steps. Open it only if you trust them:\n${added.join('\n')}`] : []),
      ...(graph.nodes.length ? ['It replaces the current pipeline.'] : []),
    ]
    if (questions.length && !confirm(`${questions.join('\n\n')}\n\nOpen the ${from}?`)) return null
    load(opened)
    return opened
  }

  /** The workflow file this version of the builder writes for a graph. */
  const generated = (opened: Graph, by: Manager) => stripMarker(specProject(by, opened, resources, __REVISION__)[MAIN_FILE[by]])

  const openFile = async (input: HTMLInputElement) => {
    const picked = input.files?.[0]
    input.value = ''
    if (!picked) return
    try {
      if (picked.size > 20_000_000) throw new Error('file too large')
      const { data, code: imported } = readPipeline(picked.name, new Uint8Array(await picked.arrayBuffer()))
      const opened = accept(data, 'file')
      if (!opened || !imported) return
      setChosen(imported.manager)
      let same = false
      try {
        same = generated(opened, imported.manager) === stripMarker(imported.text.replaceAll('\r\n', '\n'))
      } catch { /* cannot be generated any more: reported as different */ }
      if (!same) setMessage(`Opened the pipeline stored in ${picked.name}. Its ${MAIN_FILE[imported.manager]} differs from what the builder writes now: changes made by hand, or by another builder version, are NOT imported.`)
    } catch (error) {
      setMessage(`Could not open ${picked.name}: ${(error as Error).message}`)
    }
  }

  // a shared link is read once and then removed from the address
  const acceptRef = useRef(accept)
  acceptRef.current = accept
  useEffect(() => {
    const read = () => {
      const { hash, pathname, search } = window.location
      if (!isShareHash(hash)) return
      window.history.replaceState(null, '', pathname + search)
      try {
        acceptRef.current(readShare(hash), 'link')
      } catch (error) {
        setMessage(`Could not open the link: ${(error as Error).message}`)
      }
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])

  const share = async () => {
    const link = shareLink(graph, window.location.origin + window.location.pathname)
    try {
      await navigator.clipboard.writeText(link)
      setMessage('Link copied. It holds the whole pipeline: anyone who has it can see it.')
    } catch {
      prompt('Copy this link. It holds the whole pipeline: anyone who has it can see it.', link)
    }
  }

  // inputs of which a pipeline can have only one
  const present = graph.nodes.flatMap((n) => (n.type === 'samples' || n.type === 'public' ? [n.type as string] : []))

  const drop = (event: DragEvent) => {
    const what = event.dataTransfer.getData(DRAG)
    if (!what) return
    event.preventDefault()
    add(what, flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
  }

  return (
    <div className="app" style={{ ['--side' as string]: `${panelWidth}px` }}>
      <header className="bar">
        <div className="brand">
          <a href="https://biodatum.io/">Biodatum<span>Pipeline Builder</span></a>
          <span className="pill dev" title="Early version: check every pipeline before you rely on it.">In development</span>
        </div>
        {!errors.length && <span className={`pill${record ? ' tested' : ''}`} title={testedNote ?? 'This exact combination of steps and settings has not been run.'}>{record ? '✓ Tested' : 'Not tested'}</span>}
        <button type="button" className="load" onClick={() => setLoading(true)} title="Search the workflows and load one">
          Start from a workflow… <kbd>{LOAD_SHORTCUT}</kbd>
        </button>
        <RequestMenu
          onGitHub={() => (graph.nodes.length ? setAsking(true) : window.open(pipelineRequest(graph, catalogue).url, '_blank', 'noopener,noreferrer'))}
          onEmail={() => {
            const mail = emailRequest(graph, catalogue)
            window.location.href = mail.url
            // nothing tells the page whether an email program opened
            setMessage(`${mail.attach ? 'Save the pipeline (disk button) and attach it to the email. ' : ''}If no email program opened, write to ${EMAIL}.`)
          }}
        />
        <button type="button" className="how" onClick={() => setHelp(true)} title="What you need and what to type, before and after downloading">How to run</button>
        <DownloadMenu
          disabled={errors.length > 0 || !!blocked}
          why={blocked ? `No download: ${blocked}` : undefined}
          onProject={() => {
            try { downloadProject(graph, manager); helpOnce() } catch (e) { setMessage(`Download failed: ${(e as Error).message}`) }
          }}
          onCli={() => {
            try { save(`${graph.name}.commands.sh`, addHeader('commands.sh', script(graph, tools)), 'text/x-shellscript') } catch (e) { setMessage((e as Error).message) }
          }}
        />
      </header>

      {help && <Help manager={manager} name={graph.name} readme={readmeNow()} issues={`${REPO}/issues/new`} onClose={() => setHelp(false)} />}

      {asking && <RequestDialog graph={graph} onClose={() => setAsking(false)} />}

      {skill && <GetSkill onClose={() => setSkill(false)} />}

      <Palette present={present} onAdd={add} onGetSkill={() => setSkill(true)} />
      {loading && (
        <Loader
          workflows={WORKFLOWS}
          onClose={() => setLoading(false)}
          onLoad={(id) => {
            if (graph.nodes.length && !confirm('Replace the current pipeline with the workflow?')) return
            load(model.parseGraph(templates[id], catalogue))
          }}
        />
      )}
      {finding && (
        <Finder present={present} onAdd={(what) => add(what, middle(what))} onClose={() => setFinding(false)} />
      )}

      <main ref={canvas} onDrop={drop} onDragOver={(e) => e.preventDefault()}>
        <div className="flow">
        <FloatingMenu>
          <select aria-label="Workflow manager" value={manager} onChange={(e) => setChosen(e.target.value as Manager)}
            title={'reason' in spec && spec.reason ? `No download: ${spec.reason}` : 'Workflow manager of the downloaded project'}>
            <option value="nextflow">{MANAGERS.nextflow}</option>
            <option value="snakemake" disabled={!!('reason' in spec && spec.reason)}>{MANAGERS.snakemake}</option>
          </select>
          <select aria-label="Read type" value={graph.nodes.some((n) => n.type === 'public') ? 'paired' : (graph.readLayout ?? 'paired')} disabled={graph.nodes.some((n) => n.type === 'public')}
            title={'files' in spec ? 'Layout of the short reads of every sample. Long reads are chosen by connecting the long-read column.' : 'Complete the pipeline to choose'}
            onChange={(e) => setGraph((g) => ({ ...g, readLayout: e.target.value as 'single' | 'paired' }))}>
            <option value="paired">Paired-end reads</option>
            <option value="single">Single-end reads</option>
          </select>
          <span className="divider" />
          <button type="button" className="icon" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)"><UndoIcon /></button>
          <button type="button" className="icon" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)"><RedoIcon /></button>
          <button type="button" className="icon" onClick={() => load(model.arrange(graph, known))} aria-label="Arrange" title="Arrange the steps"><ArrangeIcon /></button>
          <span className="divider" />
          <button type="button" className="icon" onClick={() => file.current?.click()} aria-label="Open" title="Open a saved pipeline (.graph.json) or a downloaded project (.zip)"><OpenIcon /></button>
          <input ref={file} type="file" accept=".zip,.json" hidden onChange={(e) => openFile(e.target)} />
          <button type="button" className="icon" onClick={() => save(`${graph.name}.graph.json`, JSON.stringify(graph, null, 2) + '\n', 'application/json')} aria-label="Save" title="Save the pipeline to a file"><SaveIcon /></button>
          <button type="button" className="icon" onClick={share} disabled={!graph.nodes.length} aria-label="Share" title="Share this pipeline/workflow"><ShareIcon /></button>
          <button type="button" className="icon" onClick={() => (!graph.nodes.length || confirm('Remove all steps?')) && load(model.emptyGraph())} aria-label="Clear" title="Remove all steps"><ClearIcon /></button>
          <span className="divider" />
          <button type="button" className="find" onClick={() => setFinding(true)}>Find <kbd>{SHORTCUT}</kbd></button>
        </FloatingMenu>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          connectionMode={ConnectionMode.Strict}
          minZoom={0.15}
          fitView={fitAtStart}
          fitViewOptions={FIT}
          deleteKeyCode={['Delete', 'Backspace']}
          onNodesChange={(changes: NodeChange<ViewNode>[]) => setNodes((n) => applyNodeChanges(changes.filter((c) => c.type !== 'remove'), n))}
          onNodeDragStop={(_e, _node, moved) =>
            setGraph((g) => model.moved(g, withDrafts(catalogue, g), moved))}
          onNodeClick={(_e, node) => { setSelected(node.id); setSelectedEdge(null); setJump((j) => j + 1) }}
          onEdgeClick={(_e, edge) => { setSelectedEdge(edge.id); setSelected(null) }}
          onPaneClick={() => { setSelected(null); setSelectedEdge(null) }}
          isValidConnection={(c) => !model.connectionError(graph, known, ...ends(c))}
          onConnect={(c) => { setMessage(''); setGraph((g) => model.connect(g, known, ...ends(c))) }}
          onConnectEnd={(_e, state) => {
            if (state.isValid === false && state.fromHandle && state.toHandle) {
              const [out, into] = state.fromHandle.type === 'source' ? [state.fromHandle, state.toHandle] : [state.toHandle, state.fromHandle]
              setMessage(model.connectionError(graph, known, `${out.nodeId}.${out.id}`, `${into.nodeId}.${into.id}`) ?? '')
            }
          }}
          onBeforeDelete={async () => {
            // the graph is the source of truth: apply the deletion there
            setGraph((g) => {
              if (selected) return model.removeNode(g, catalogue, selected)
              if (selectedEdge) return model.disconnect(g, catalogue, ...(selectedEdge.split('>') as [string, string]))
              return g
            })
            setSelected(null)
            setSelectedEdge(null)
            return false
          }}
        >
          <Background gap={24} />
          <Controls showInteractive={false} />
        </ReactFlow>
        </div>
        <CodeView code={code} file={MAIN_FILE[manager]} node={graph.nodes.find((n) => n.id === selected)} jump={jump} open={preview} hint={codeChoice === null} onToggle={togglePreview} />
        {message && <div className="toast" role="status">{message}<button type="button" onClick={() => setMessage('')} aria-label="Dismiss">×</button></div>}
      </main>

      <Resizer width={panelWidth} onResize={setPanelWidth} />
      <aside>
        <Panel graph={graph} node={graph.nodes.find((n) => n.id === selected)} onChange={setGraph} onSelect={setSelected} />
        <section>
          <h2>{errors.length ? `To do (${errors.length})` : 'Ready'}</h2>
          {errors.length ? (
            <ul className="problems">{errors.map((e) => <li key={e}>{e}</li>)}</ul>
          ) : (
            <>
              <p className="ready">All connections are complete.</p>
              <p className="muted">{testedNote ?? 'Not tested: this exact combination of steps and settings has not been run.'}</p>
              <p className="muted">{'files' in spec ? 'Available for Nextflow and Snakemake.' : `No download: ${spec.reason}.`}</p>
            </>
          )}
          <p className="muted">Matching data types does not make a pipeline scientifically sound: check the steps and settings. Your pipeline stays in this browser; nothing is uploaded unless you share or request it.</p>
        </section>
        <section className="versions">
          <h2>Tested versions</h2>
          <table>
            <thead><tr><th>Workflow manager</th><th>Built with</th><th>Date</th></tr></thead>
            <tbody>
              {testedVersions.map((v) => (
                <tr key={`${v.manager} ${v.installer}`} title={v.covered}><td>{v.manager} {v.version}</td><td>{v.installer}</td><td>{v.date}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Test runs on small public data. Other versions may work but have not been tried. Snakemake needs conda 24.7.1 or later.</p>
        </section>
        <footer className="legal muted">
          <p><strong>In active development:</strong> tools, settings and generated code can change at any time. Check every pipeline before you rely on it.</p>
          <p>
            Builder revision {__REVISION__.date}
            {__REVISION__.hash && <> · <a href={`${REPO}/commit/${__REVISION__.hash}`} target="_blank" rel="noopener noreferrer">{__REVISION__.hash}</a></>}
            {__REVISION__.modified && ' with uncommitted changes'}
          </p>
          <p>Some tool commands are based on those of nf-core/modules (MIT). Not affiliated with or endorsed by nf-core.</p>
          <p>
            {LINKS.map(([label, url]) => <a key={url} href={url} target="_blank" rel="noopener noreferrer">{label}</a>)}
          </p>
        </footer>
      </aside>
    </div>
  )
}

export const App = () => (
  <ReactFlowProvider>
    <Editor />
  </ReactFlowProvider>
)
