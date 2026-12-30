import { useEffect, useRef } from 'react'
import { REPO } from '../generator/about.ts'
import { Copy } from './Copy.tsx'
import { downloadSkill } from './download.ts'

const INSTALL = 'mkdir -p ~/.claude/skills\nunzip biodatum-pipeline-skill.zip -d ~/.claude/skills'
const ASK = 'Build a pipeline that trims my short reads and classifies them with Kraken 2.'

/** What the agent skill does, what it needs, and how to install it. */
export function GetSkill({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return (
    <dialog ref={dialog} className="help" aria-labelledby="skill-title" onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === dialog.current) onClose() }}>
      <div>
        <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="skill-title">Build pipelines with an AI agent</h2>
        <p>
          The skill teaches an AI assistant to make pipelines with the tools of this builder. An agent with a terminal also writes missing
          tools and runs the pipeline on small test data. A web chat gives you a graph file to open here, to download or to request.
        </p>
        <p><button type="button" className="primary" onClick={downloadSkill}>Download the skill (.zip)</button></p>
        <h3>On claude.ai (no terminal)</h3>
        <p>Upload the zip file in the skill settings of claude.ai, if your plan offers skills. Then describe your pipeline in a chat and open the file it gives you here.</p>
        <h3>With Claude Code</h3>
        <p>To run the pipeline you also need Linux, git, Node 22.18 or later, conda or mamba, and Nextflow or Snakemake.</p>
        <pre>{INSTALL}</pre>
        <Copy text={INSTALL} label="Copy commands" />
        <p>Then start Claude Code in an empty folder and describe what you want, for example:</p>
        <pre>{ASK}</pre>
        <h3>Before you use it</h3>
        <ul>
          <li>Nothing a web chat makes has been run.</li>
          <li>New tools are code written by an AI that nobody has reviewed. Read it before you let it run.</li>
          <li>What you tell the agent goes to its provider. Do not include sample names, patient data or private paths.</li>
          <li>A pipeline that runs is not shown to be scientifically right. Check its steps, settings and results.</li>
        </ul>
        <p className="muted">
          The skill is new and little tried. <a href={`${REPO}/issues/new`} target="_blank" rel="noopener noreferrer">Report a problem</a> (a public GitHub issue).
        </p>
      </div>
    </dialog>
  )
}
