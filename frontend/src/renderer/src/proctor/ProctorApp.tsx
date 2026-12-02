import type { JSX } from 'react'
import Reconnect from './Reconnect'
import SessionScreen from './SessionScreen'
import { useProctorLink } from './useProctorLink'

// The proctor client: the live session, or Reconnect when not joined (main joins the lab's
// room on its own at startup).
// All connection logic is in main (main/proctor.ts); this only shows its state
export default function ProctorApp(): JSX.Element | null {
  const { state, view } = useProctorLink()
  if (!state) return null // main hasn't answered yet: a blank frame, not a flash of Reconnect

  if (state.connection === 'idle') {
    return <Reconnect problem={state.problem} />
  }
  return (
    <SessionScreen
      code={state.code}
      status={state.status}
      view={view}
      onSend={window.proctorApi.send}
      onDisconnect={window.proctorApi.disconnect}
    />
  )
}
