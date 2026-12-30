import { useEffect, useRef, useState } from 'react'

interface Props {
  disabled: boolean
  /** Why nothing can be downloaded, if it is not one of the listed problems. */
  why?: string
  onProject: () => void
  onCli: () => void
}

/** One "Download" button that opens the two things to download. */
export function DownloadMenu({ disabled, why, onProject, onCli }: Props) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // a click elsewhere or Escape closes it
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  useEffect(() => { if (disabled) setOpen(false) }, [disabled])

  const choose = (action: () => void) => () => { setOpen(false); action() }
  return (
    <div className="download" ref={box}>
      <button type="button" className="primary" disabled={disabled} title={why} aria-expanded={open} onClick={() => setOpen(!open)}>
        Download <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="choices">
          <button type="button" className="primary" onClick={choose(onProject)}
            title="The complete pipeline as a zip file: it installs its tools and runs all your samples, with Nextflow or Snakemake.">
            Download Project
          </button>
          <button type="button" onClick={choose(onCli)}
            title="One shell script with the commands of every step, to read, document or run without a workflow manager. You install the tools yourself.">
            Export CLI
          </button>
        </div>
      )}
    </div>
  )
}
