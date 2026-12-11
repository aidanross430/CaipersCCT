import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import { MAX_MESSAGE_LENGTH } from '../../../shared/partner/protocol'
import type { ChatMessage } from '../../../shared/types'
import { messagesLeft, type MessageLimitCount } from '../../../shared/messageCounts'
import MessageLimit from '../components/chat/MessageLimit'
import RoundDivider from '../components/chat/RoundDivider'
import { chatTimeline } from '../components/chat/chatTimeline'

type ProctorChatProps = {
  messages: ChatMessage[] // the session's messages so far, from the view: the participant app is the writer
  open: boolean // during a round in the advised block, until it ends, as for the participant
  // The round on the participant's screen in the advised block (null between rounds and outside
  // the block): its divider shows from the start of the round, as for the participant
  currentRound: number | null
  connected: boolean // messages are dropped by the link otherwise
  // The proctor's messages this round, out of maxMessagesPerRound.partner (null: no maximum).
  // Reaching it disables sending; the participant app enforces it too
  messageLimit: MessageLimitCount | null
  // How many more messages the proctor must send before the participant can stop the round
  // (minMessagesPerRound.partner); 0 when none are needed
  messagesNeeded: number
  onSend: (text: string) => void
  onTyping: (isTyping: boolean) => void
}

// After this long without a keystroke, the participant's "is typing..." is turned off
const TYPING_IDLE_MS = 3_000

// The chat from the proctor's side. Not ChatPanel: that one is drawn from the participant's
// side (their messages outgoing, the partner's incoming), and this is the mirror image.
// A sent message appears once the participant app has saved it and sent the next view, so there
// is no local copy to get out of step
export default function ProctorChat({
  messages,
  open,
  currentRound,
  connected,
  messageLimit,
  messagesNeeded,
  onSend,
  onTyping
}: ProctorChatProps): JSX.Element {
  const [draft, setDraft] = useState('')
  const limitReached = messagesLeft(messageLimit) === 0
  const canSend = open && connected && !limitReached

  // Typing signal: on with the first keystroke, off after TYPING_IDLE_MS idle, on send, and
  // whenever the chat closes or this unmounts, so the participant's indicator never sticks
  const typing = useRef(false)
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The idle timer can fire after a re-render, so it calls the latest onTyping through a ref
  const onTypingRef = useRef(onTyping)
  useEffect(() => {
    onTypingRef.current = onTyping
  }, [onTyping])
  const stopTyping = (): void => {
    clearTimeout(idleTimer.current)
    if (typing.current) {
      typing.current = false
      onTypingRef.current(false)
    }
  }
  const noteKeystroke = (): void => {
    if (!typing.current) {
      typing.current = true
      onTypingRef.current(true)
    }
    clearTimeout(idleTimer.current)
    idleTimer.current = setTimeout(stopTyping, TYPING_IDLE_MS)
  }
  useEffect(() => {
    if (!canSend) stopTyping()
  }, [canSend])
  useEffect(() => stopTyping, [])

  // Keep the newest message in view
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages.length, currentRound])

  const handleSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault() // stop the form from reloading the page
    if (!draft.trim() || !canSend) return
    stopTyping()
    onSend(draft)
    setDraft('')
  }

  // System records (failed replies and the like) are data, never chat bubbles
  const shown = messages.filter((m) => m.sender !== 'system')

  return (
    <aside className="chat" aria-labelledby="proctor-chat-title">
      <h2 id="proctor-chat-title">Chat with the participant</h2>

      <div className="messages" ref={listRef} aria-live="polite">
        {chatTimeline(shown, currentRound, null).map((item) =>
          item.kind === 'divider' ? (
            <RoundDivider key={`round-${item.roundIndex}`} roundIndex={item.roundIndex} />
          ) : item.message.sender === 'participant' ? (
            <div key={item.key} className="msg-in">
              <div className="avatar" aria-hidden="true">
                P
              </div>
              <div>
                <div className="name">Participant</div>
                <div className="bubble-in">{item.message.text}</div>
              </div>
            </div>
          ) : (
            <div key={item.key} className="bubble-out">
              {item.message.text}
            </div>
          )
        )}
        {shown.length === 0 && (
          <p className="typing-status">
            {open ? 'No messages yet.' : 'The chat opens during rounds in the advised block.'}
          </p>
        )}
      </div>

      {/* Only while the participant could still stop: once the round ends the chat closes */}
      {open && messagesNeeded > 0 && (
        <p className="message-needed" role="status">
          You have to send {messagesNeeded === 1 ? 'a message' : `${messagesNeeded} more messages`} before the
          participant can stop this round.
        </p>
      )}

      <form className="composer-row" onSubmit={handleSubmit}>
        <input
          className="composer"
          type="text"
          placeholder={
            !open
              ? 'Chat is closed right now'
              : !connected
                ? 'Not connected'
                : limitReached
                  ? 'Message limit reached for this round'
                  : 'Type a message...'
          }
          aria-label="Message the participant"
          autoComplete="off"
          maxLength={MAX_MESSAGE_LENGTH}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            if (e.target.value) noteKeystroke()
            else stopTyping()
          }}
          disabled={!canSend}
        />
        <button className="send-btn" type="submit" disabled={!canSend || !draft.trim()}>
          Send
        </button>
      </form>
      <MessageLimit limit={messageLimit} />
    </aside>
  )
}
