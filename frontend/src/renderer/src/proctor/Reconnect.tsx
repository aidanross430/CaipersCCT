import { useState, type JSX } from 'react'
import { LAB_ROOM } from '../../../shared/partner/relay'

type ReconnectProps = {
  problem: string | null // why the last connection ended, or null after Disconnect
}

// Shown only when the proctor isn't joined: main connects to the lab's room on its own at
// startup, so this appears after Disconnect or a failure retrying can't fix (wrong key, version)
export default function Reconnect({ problem }: ReconnectProps): JSX.Element {
  const [busy, setBusy] = useState(false)

  const handleClick = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    // On success main switches to the session screen, which replaces this one
    await window.proctorApi.connect(LAB_ROOM)
    setBusy(false)
  }

  return (
    <main className="welcome">
      <h1>Proctor</h1>
      {problem && (
        <p className="proctor-notice" role="alert">
          The last session ended: {problem}
        </p>
      )}
      <p>Not connected to the participant app.</p>
      <div className="actions">
        <button className="btn-primary" type="button" onClick={handleClick} disabled={busy}>
          Reconnect
        </button>
      </div>
    </main>
  )
}
