import { useEffect, useMemo, useRef } from 'react'
import type { Graph } from '../generator/types.ts'
import { catalogue } from './data.ts'
import { pipelineRequest } from './request.ts'

/** Shows what a request for this pipeline would hold, before anything goes to GitHub. */
export function RequestDialog({ graph, onClose }: { graph: Graph; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  const request = useMemo(() => pipelineRequest(graph, catalogue), [graph])
  return (
    <dialog ref={dialog} className="help" aria-labelledby="request-title" onClose={onClose}
      onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { if (e.target === dialog.current) onClose() }}>
      <div>
        <button type="button" className="close" onClick={onClose} aria-label="Close">×</button>
        <h2 id="request-title">Request this pipeline</h2>
        <p>
          This opens a new issue on GitHub with the text below (you need a GitHub account). You can change it there.
          <strong> Once you submit it, it is public:</strong> check the names, the description and the extra arguments.
        </p>
        <pre className="wrap">{request.body}</pre>
        {!request.linked && <p><strong>This pipeline is too large to put in the link.</strong> Save it with the disk button and attach the file to the issue.</p>}
        <p><a className="button request" href={request.url} target="_blank" rel="noopener noreferrer" onClick={onClose}>Open on GitHub</a></p>
      </div>
    </dialog>
  )
}
