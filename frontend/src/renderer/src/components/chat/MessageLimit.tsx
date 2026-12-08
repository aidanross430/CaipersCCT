import type { JSX } from 'react'
import { messagesLeft, type MessageLimitCount } from '../../../../shared/messageCounts'

// "3 messages left this round", shown under the composer by both the participant's ChatPanel
// and the proctor's ProctorChat. Shows nothing when there's no maximum
export default function MessageLimit({
  limit
}: {
  limit: MessageLimitCount | null
}): JSX.Element | null {
  const left = messagesLeft(limit)
  if (left === null) return null
  return (
    <p className={left === 0 ? 'message-limit reached' : 'message-limit'} aria-live="polite">
      {left === 0
        ? 'No messages left this round'
        : `${left} message${left === 1 ? '' : 's'} left this round`}
    </p>
  )
}
