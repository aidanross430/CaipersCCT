import { useEffect, useRef, useState, type FormEvent, type JSX } from 'react'
import type { ChatMessage } from '../../../../shared/types'
import type { Persona } from '../../../../shared/options'
import { messagesLeft, type MessageLimitCount } from '../../../../shared/messageCounts'
import MessageLimit from './MessageLimit'
import RoundDivider from './RoundDivider'
import { chatTimeline } from './chatTimeline'

type ChatPanelProps = {
  persona: Persona
  greeting: string
  messages: ChatMessage[] // the whole session's conversation; earlier rounds stay above, scrollable
  currentRound: number // the round being played: its divider shows from the start of the round
  firstRound: number // the advised block's first round, where the dividers start
  partnerTyping: boolean
  disabled: boolean // e.g. once the round has ended, since no reply would come
  // How many messages the participant has sent this round, out of maxMessagesPerRound.participant.
  // Null when there's no maximum: no counter is shown. Reaching it also disables sending
  messageLimit: MessageLimitCount | null
  error: string | null // the last reply failed
  onSend: (text: string) => void
}

// The chat box from the mockup: partner name, message list with a typing indicator, and
// the message composer. It only displays; useChat owns the conversation
export default function ChatPanel({
  persona,
  greeting,
  messages,
  currentRound,
  firstRound,
  partnerTyping,
  error,
  disabled: roundClosed,
  messageLimit,
  onSend
}: ChatPanelProps): JSX.Element {
  const [draft, setDraft] = useState('')
  const limitReached = messagesLeft(messageLimit) === 0
  const disabled = roundClosed || limitReached

  // Keep the newest message in view
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const list = listRef.current
    if (list) list.scrollTop = list.scrollHeight
  }, [messages.length, currentRound, partnerTyping, error])

  const handleSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault() // stop the form from reloading the page
    if (!draft.trim() || disabled) return
    onSend(draft)
    setDraft('')
  }

  return (
    <aside className="chat" aria-labelledby="chat-title">
      <h2 id="chat-title">Chatting with {persona.name}</h2>

      <div className="messages" ref={listRef} aria-live="polite">
        <IncomingMessage persona={persona} text={greeting} />
        {chatTimeline(messages, currentRound, firstRound).map((item) =>
          item.kind === 'divider' ? (
            <RoundDivider key={`round-${item.roundIndex}`} roundIndex={item.roundIndex} />
          ) : item.message.sender === 'participant' ? (
            <div key={item.key} className="bubble-out">
              {item.message.text}
            </div>
          ) : (
            <IncomingMessage key={item.key} persona={persona} text={item.message.text} />
          )
        )}
        {partnerTyping && <p className="typing-status">{persona.name} is typing...</p>}
        {/* The technical reason is logged, not shown: the participant only needs to know to get help */}
        {error && !partnerTyping && (
          <p className="chat-error" role="alert">
            {persona.name} couldn&apos;t reply. Please tell the research assistant.
          </p>
        )}
      </div>

      <form className="composer-row" onSubmit={handleSubmit}>
        <input
          className="composer"
          type="text"
          placeholder={
            roundClosed
              ? 'Chat opens again next round'
              : limitReached
                ? 'Message limit reached for this round'
                : 'Type a message...'
          }
          aria-label={`Message ${persona.name}`}
          autoComplete="off"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={disabled}
        />
        <button className="send-btn" type="submit" disabled={disabled || !draft.trim()}>
          Send
        </button>
      </form>
      <MessageLimit limit={messageLimit} />
    </aside>
  )
}

function IncomingMessage({ persona, text }: { persona: Persona; text: string }): JSX.Element {
  return (
    <div className="msg-in">
      <div className="avatar" aria-hidden="true">
        {persona.avatar}
      </div>
      <div>
        <div className="name">{persona.name}</div>
        <div className="bubble-in">{text}</div>
      </div>
    </div>
  )
}

