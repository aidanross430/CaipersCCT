import { useEffect, useState, type JSX } from 'react'
import Instructions from './Instructions'
import Reconnect from './Reconnect'
import SessionScreen from './SessionScreen'
import { useProctorLink } from './useProctorLink'

// The proctor client: the instructions first, then the live session, or Reconnect when not
// joined (main joins the lab's room on its own at startup, while the instructions are open).
// All connection logic is in main (main/proctor.ts); this only shows its state
export default function ProctorApp(): JSX.Element | null {
  const { state, view, instructions } = useProctorLink()
  // 'start': the first screen when the app opens. 'session': reopened from the session screen
  const [showInstructions, setShowInstructions] = useState<'start' | 'session' | null>('start')
  // The name the participant sees, typed on the instructions screen ('' until then)
  const [name, setName] = useState('')

  // Send the name whenever there's a participant to receive it: once it's typed, and again on
  // every (re)connection, since the link drops anything sent while unpaired
  const connected = state?.connection === 'joined' && state.status.state === 'connected'
  useEffect(() => {
    if (connected && name !== '') window.proctorApi.send({ type: 'name', name })
  }, [connected, name])

  // main hasn't answered yet: a blank frame, not a flash of Reconnect
  if (!state || instructions === null) return null

  if (showInstructions) {
    return (
      <Instructions
        text={instructions}
        name={name}
        doneLabel={showInstructions === 'start' ? 'Start' : 'Back to the session'}
        onDone={(typed) => {
          setName(typed)
          setShowInstructions(null)
        }}
      />
    )
  }

  if (state.connection === 'idle') {
    return <Reconnect problem={state.problem} />
  }
  return (
    <SessionScreen
      code={state.code}
      status={state.status}
      view={view}
      name={name}
      onSend={window.proctorApi.send}
      onDisconnect={window.proctorApi.disconnect}
      onShowInstructions={() => setShowInstructions('session')}
    />
  )
}
