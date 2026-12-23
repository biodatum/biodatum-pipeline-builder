import { useEffect, useRef } from 'react'
import { MANAGERS, type Manager } from '../generator/spec/project.ts'
import { testedVersions } from '../generator/versions.ts'

interface Props {
  manager: Manager
  name: string
  /** README.md of the project as it would be downloaded now; null while the pipeline is incomplete. */
  readme: string | null
  issues: string
  onClose: () => void
}

/** Inline `code` in a line of the README. */
const inline = (text: string) => text.split('`').map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))

/** The plain text and code blocks of one README section; nothing else of Markdown is used there. */
const Section = ({ text }: { text: string }) => (
  <>
    {text.split('```').map((block, i) =>
      i % 2 ? <pre key={i}>{block.replace(/^\n|\n$/g, '')}</pre> : block.split('\n').filter(Boolean).map((line, j) => <p key={`${i}.${j}`}>{inline(line)}</p>))}
  </>
)

const section = (readme: string, title: string) => readme.split(/^## /m).find((s) => s.startsWith(`${title}\n`))?.slice(title.length + 1).trim()

/** What a user needs and does, from an empty computer to results. */
export function Help({ manager, name, readme, issues, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])

  const title = MANAGERS[manager]
  const version = testedVersions.find((v) => v.manager === title)?.version
  const install = `mamba create -n ${manager} -c conda-forge -c bioconda ${manager}${version ? `=${version}` : ''}${manager === 'snakemake' ? ' conda' : ''}\nconda activate ${manager}`
  const run = readme && section(readme, 'Run')
  const test = readme && section(readme, 'Test on your machine')
  return (
    <dialog ref={dialog} className="help" aria-labelledby="help-title" onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === dialog.current) onClose() }}>
      <div>
        <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="help-title">How to run your pipeline</h2>
        <p>The builder writes the pipeline; it runs on your own computer or server, where your data stay.</p>

        <h3>1. What you need, once</h3>
        <ul>
          <li>A 64-bit Linux computer. macOS and Windows have not been tried.</li>
          <li>Internet access and several GB of free disk: the tools are installed at the first run.</li>
          <li>About 16 GB of memory for the test runs. What human-sized data need has not been tested.</li>
          <li><a href="https://github.com/conda-forge/miniforge" target="_blank" rel="noopener noreferrer">Miniforge</a>, which provides <code>conda</code> and <code>mamba</code>.</li>
          <li>{title}{manager === 'nextflow' ? '' : ' with conda'}:<pre>{install}</pre></li>
        </ul>
        <p className="muted">For {manager === 'nextflow' ? 'Snakemake' : 'Nextflow'} instead, change the workflow manager in the floating menu.</p>

        <h3>2. Get the pipeline</h3>
        <p>Choose a workflow under “Start from a workflow”, or connect your own steps until the side panel says “Ready”. Then press Download → Download Project and unpack it:</p>
        <pre>{`unzip ${name}.zip\ncd ${name}`}</pre>

        {!run && <p><strong>Choose or complete a pipeline</strong> to see its commands here. They are also in the <code>README.md</code> of the download.</p>}
        {run && (
          <>
            <h3>3. Try it on small public data</h3>
            {test ? <Section text={test} /> : <p>This pipeline has no test data: start with a small part of your own.</p>}
            <h3>4. Run it on your data</h3>
            <Section text={run} />
            <p>Results are written to <code>results/</code>.</p>
          </>
        )}

        <p className="muted">“Export CLI” writes the same commands as one shell script; you then install the tools yourself.</p>
        <p className="muted">Something does not work? <a href={issues} target="_blank" rel="noopener noreferrer">Report a problem</a> (a public GitHub issue: do not include private data).</p>
      </div>
    </dialog>
  )
}
