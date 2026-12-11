import type { JSX } from 'react'
import type { PartnerMessage } from '../../../shared/ipc'
import type { PartnerStatus } from '../../../shared/partner/link'
import type { ProctorView } from '../../../shared/partner/protocol'
import LiveRound from './LiveRound'
import ProctorChat from './ProctorChat'

type SessionScreenProps = {
  code: string
  status: PartnerStatus
  view: ProctorView | null // null until the participant's first view arrives
  name: string // the name the participant sees, typed on the instructions screen
  onSend: (message: PartnerMessage) => void
  onDisconnect: () => void
}

// Joined a room: a status bar, then what the participant is doing and the chat.
// Everything shown comes from the participant's ProctorView; nothing is computed here
export default function SessionScreen({
  status,
  view,
  name,
  onSend,
  onDisconnect
}: SessionScreenProps): JSX.Element {
  const connected = status.state === 'connected'
  // Same rule as the participant's screen: the chat is open during a round in the advised block,
  // until the round ends (the participant's panel stays visible after that, but can't send)
  const chatOpen =
    view !== null &&
    view.phase === 'task' &&
    !view.betweenRounds &&
    view.block === 'advised' &&
    view.round !== null &&
    !view.round.roundEnded
  // The round on the participant's screen, ended or not (their chat panel is still up), so its
  // divider shows from the start of the round
  const chatRound =
    view !== null && view.phase === 'task' && !view.betweenRounds && view.block === 'advised'
      ? (view.round?.config.roundIndex ?? null)
      : null

  return (
    <main className="trial proctor">
      <header className="proctor-bar">
        {/* <span className="trial-badge">Session</span> */}
        <StatusPill status={status} />
        <span className="status-pill">You appear as {name}</span>
        {/* <button className="btn-secondary" type="button" onClick={onShowInstructions}>
          Instructions
        </button> */}
        <button className="btn-secondary proctor-disconnect" type="button" onClick={onDisconnect}>
          Disconnect
        </button>
      </header>

      {view === null ? (
        <p className="proctor-note">
          {connected
            ? "Connected. Waiting for the participant's screen..."
            : 'Waiting for the participant app to connect. Make sure it is open.'}
        </p>
      ) : (
        <>
          <Summary view={view} />
          <div className="proctor-layout">
            <div>
              <Activity view={view} />
            </div>
            <ProctorChat
              messages={view.chat}
              open={chatOpen}
              currentRound={chatRound}
              connected={connected}
              messageLimit={
                view.limits.max ? { sent: view.counts.partner, max: view.limits.max.partner } : null
              }
              messagesNeeded={
                view.limits.min ? Math.max(view.limits.min.partner - view.counts.partner, 0) : 0
              }
              onSend={(text) => onSend({ type: 'chat', text })}
              onTyping={(isTyping) => onSend({ type: 'typing', isTyping })}
            />
          </div>
        </>
      )}
    </main>
  )
}

function StatusPill({ status }: { status: PartnerStatus }): JSX.Element {
  switch (status.state) {
    case 'waiting':
      return <span className="status-pill">Waiting for the participant</span>
    case 'connected':
      return <span className="status-pill ok">Connected</span>
    case 'disconnected':
      return <span className="status-pill bad">Reconnecting: {status.reason}</span>
  }
}

// The header numbers, as the participant sees them
function Summary({ view }: { view: ProctorView }): JSX.Element {
  // roundNumber is the round being played or the one after the break, so it passes
  // totalRounds once the last round is done
  const round = Math.min(view.roundNumber, view.totalRounds)
  return (
    <div className="info proctor-summary">
      <div className="info-row">
        {/* Practice rounds aren't counted in roundNumber or trialScore; the board shows their score */}
        {view.phase === 'practice' ? (
          <span>Practice rounds</span>
        ) : (
          <>
            <span>
              Round {round} of {view.totalRounds}
            </span>
            <span>Total score: {view.trialScore}</span>
          </>
        )}
        <span>
          {/* During practice, block is already set to the first block, which hasn't started */}
          {view.phase === 'practice'
            ? 'No chat'
            : view.block === 'advised'
              ? 'Advised block (chat on breaks)'
              : 'Solo block (no chat)'}
        </span>
      </div>
    </div>
  )
}

// The left column: what the participant is doing now
function Activity({ view }: { view: ProctorView }): JSX.Element {
  switch (view.phase) {
    case 'welcome':
      return <p className="proctor-note">The participant hasn&apos;t started the task yet.</p>
    case 'interlude':
      return <p className="proctor-note">The participant is reading the introduction to the next block.</p>
    case 'practice':
      if (!view.betweenRounds) return <LiveRound round={view.round} />
      return <p className="proctor-note">The participant is on the break between practice rounds.</p>
    case 'complete':
      return <p className="proctor-note">The participant has finished the task.</p>
    case 'task':
      if (!view.betweenRounds) return <LiveRound round={view.round} />
      return <p className="proctor-note">The participant is on the break before the next round.</p>
  }
}
