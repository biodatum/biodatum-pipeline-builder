import { useState } from 'react'

export function Copy({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setStatus('Copied')
    } catch {
      setStatus('Copying failed: select the text instead')
    }
    setTimeout(() => setStatus(''), 3000)
  }
  return (
    <>
      <button type="button" onClick={copy}>{label}</button> {status && <span role="status">{status}</span>}
    </>
  )
}
