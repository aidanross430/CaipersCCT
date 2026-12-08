import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react'
import type { AdviceCondition, ChatMessage, RoundConfig, TrialConfig } from '../../../../shared/types'
import type { ChatConfig, Options, Persona } from '../../../../shared/options'
import { chatReducer, initialChatState } from './conversation'
import { requestPartnerReply, toProctorMessage, type ReplyOutcome } from './reply'
import type { RoundProgress } from './prompt'
import {
  countMessages,
  maximumReached,
  minimumMet,
  type MessageCounts
} from '../../../../shared/messageCounts'

// What does the chat need from the task page?
export type UseChatOptions = {
  round: RoundConfig | null                     // the round being played, while the chat is open; null when it's closed
  adviceCondition: AdviceCondition
  perceivedPartner: TrialConfig['perceivedPartner']
  actualPartner: TrialConfig['actualPartner']
  persona: Persona
  totalScoreBefore: number                      // total from earlier rounds
  progress: RoundProgress                       // cards turned and round score so far, for the prompt
  saveMessage: (message: ChatMessage) => void   // from SessionContext; saves to disk
  chat: ChatConfig                              // from Chat.config.json
  prompts: Options['prompts']                   // the templates from Options/
}

// What does the chat send back to the task page
export type UseChat = {
  messages: ChatMessage[]
  counts: MessageCounts   // messages each side has sent this round (zeros while the chat is closed)
  minimumMet: boolean     // both sides have sent Chat.config.json's minMessagesPerRound this round (true while closed)
  partnerTyping: boolean
  error: string | null   // set when the last reply failed; cleared when the participant sends again
  send: (text: string) => void
}

// Connects the pure chat logic (conversation.ts, advice.ts) to React: keeps the message
// list and waits a "typing" delay before each reply. The chat happens during a round (advised
// block only), beside the cards, and starts empty each round; a reply that arrives after the
// participant has left that round is dropped.
// Call it from a component that stays mounted for the whole task (Task), so replies still
// pending when a round changes can be recognised as stale.
export function useChat(options: UseChatOptions,): UseChat {
  const [state, dispatch] = useReducer(chatReducer, initialChatState)

  const optionsRef = useRef(options)
  useEffect(() => { optionsRef.current = options })

  const messagesRef = useRef(state.messages)
  useEffect(() => {messagesRef.current = state.messages}, [state.messages])

  // only response to the latest request, so keep track of which request we're on
  const latestRequest = useRef(0)

  // False once the page has closed, so a reply that arrives afterwards is ignored.
  // Set back to true in the effect because StrictMode mounts, unmounts and remounts in dev
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const send = useCallback(
    (text: string): void => {
      const trimmed = text.trim()
      const options = optionsRef.current
      const round = options.round

      // Format the text and message data struct sent to the llm
      if (!trimmed || !round) return
      // Over this round's maximum: the Send button is disabled too, this covers a second send
      // before it re-renders. messagesRef is kept up to date as each message is added (below)
      const sentSoFar = countMessages(messagesRef.current, round.roundIndex)
      if (maximumReached(sentSoFar, options.chat.maxMessagesPerRound, 'participant')) return
      const participantMessage: ChatMessage = {
        sender: 'participant',
        text: trimmed,
        sentAt: new Date().toISOString(),
        roundIndex: round.roundIndex
      }

      // Add the message to the chat and save it. Only the LLM owes a reply per message; a
      // student replies whenever they choose, so nothing is counted for them
      const isLlm = options.actualPartner === 'llm'
      dispatch({
        type: 'SEND',
        message: participantMessage,
        awaitReply: isLlm
      })
      options.saveMessage(participantMessage)
      // Updated now rather than waiting for the render, so a second send straight after this one
      // sees this message, both for the maximum check and in the LLM's history
      const history = [...messagesRef.current, participantMessage]
      messagesRef.current = history

      // Student partner: they see this message through the proctor view Task publishes, and
      // their reply arrives through the onPartnerMessage effect below. Nothing to request here
      if (!isLlm) return

      // LLM partner: ask for one reply, with the fake read and typing delays
      const requestId = ++latestRequest.current

      // The partner "reads" the message for a moment before "is typing..." appears
      const [readMin, readMax] = options.chat.readDelayMs
      const readDelay = readMin + Math.random() * (readMax - readMin)
      setTimeout(() => {
        // Only for the latest message: a newer one starts its own read delay
        if (mounted.current && requestId === latestRequest.current) dispatch({ type: 'TYPING_START' })
      }, readDelay)

      void requestPartnerReply(
        {
          chatReply: window.api.chatReply,
          // requestPartnerReply waits this out as the minimum typing time. Adding the read
          // delay means a fast reply still shows "is typing..." for a moment first
          sleep: (ms) => new Promise((resolve) => setTimeout(resolve, readDelay + ms))
        },
        { ...options, round, history }
      )
        // requestPartnerReply turns API errors into a 'failed' outcome itself, but anything
        // thrown outside that (e.g. a template typo in buildPrompt) would otherwise leave
        // "..." showing forever. Treat it as a failed reply too
        .catch((err: unknown): ReplyOutcome => ({ kind: 'failed', error: String(err) }))
        .then((outcome) => {
          if (!mounted.current) return  // the user went past the page
          // A newer message is waiting on its own reply, or the participant moved on from the
          // round before this reply arrived: they never see it, so it isn't shown or saved
          const roundLeft = optionsRef.current.round?.roundIndex !== participantMessage.roundIndex
          if (requestId !== latestRequest.current || roundLeft) {
            dispatch({ type: 'CANCEL_REPLY' })
            return
          }
          if (outcome.kind === 'failed') {
            dispatch({ type: 'REPLY_FAILED', error: outcome.error, roundIndex: participantMessage.roundIndex })
            // Logged so the data shows which messages went unanswered and why, without
            // relying on anyone noticing. Never added to the chat state, so it isn't shown as
            // a bubble or sent to the model as part of the history
            optionsRef.current.saveMessage({
              sender: 'system',
              text: '',
              sentAt: new Date().toISOString(),
              roundIndex: participantMessage.roundIndex,
              error: outcome.error
            })
            return
          }
          dispatch({ type: 'REPLY', message: outcome.message })
          optionsRef.current.saveMessage(outcome.message)
        })
    }, [])

  // Student partner: their chat and typing arrive from main (the partner link), not as a reply
  // to a request, so listen for them for as long as the task page is up. The unsubscribe that
  // onPartnerMessage returns is the effect's cleanup
  const { actualPartner } = options
  useEffect(() => {
    if (actualPartner !== 'student') return
    return window.api.onPartnerMessage((partnerMessage) => {
      const { round, adviceCondition, saveMessage, chat } = optionsRef.current

      if (partnerMessage.type === 'typing') {
        dispatch({ type: 'PARTNER_TYPING', isTyping: partnerMessage.isTyping })
        return
      }

      // The proctor's name isn't chat (not used by the participant app yet)
      if (partnerMessage.type !== 'chat') return

      if (!round) {
        // The chat is closed (the break screen, the solo block, between pages), so the
        // participant would never see this. Save it as a system record (roundIndex -1: it
        // belongs to no round's chat) so nothing the student typed silently disappears
        saveMessage({
          sender: 'system',
          text: partnerMessage.text,
          sentAt: new Date().toISOString(),
          roundIndex: -1,
          error: 'Student message arrived while the chat was closed'
        })
        return
      }
      // The proctor's Send button is disabled at the maximum, but their count arrives a view
      // behind, so a quick second message can still get here. Not shown; logged like the above
      const counts = countMessages(messagesRef.current, round.roundIndex)
      if (maximumReached(counts, chat.maxMessagesPerRound, 'partner')) {
        saveMessage({
          sender: 'system',
          text: partnerMessage.text,
          sentAt: new Date().toISOString(),
          roundIndex: round.roundIndex,
          error: "Student message was over the round's message maximum"
        })
        return
      }
      const message = toProctorMessage(partnerMessage.text, round, adviceCondition)
      dispatch({ type: 'PARTNER_MESSAGE', message })
      saveMessage(message)
      messagesRef.current = [...messagesRef.current, message] // see send(): counted straight away
    })
  }, [actualPartner])

  // A student whose connection drops mid-message never sends "stopped typing", so clear the
  // indicator whenever the link is anything but connected ('waiting' or 'disconnected')
  useEffect(() => {
    if (actualPartner !== 'student') return
    return window.api.onPartnerStatus((status) => {
      if (status.state !== 'connected') dispatch({ type: 'PARTNER_TYPING', isTyping: false })
    })
  }, [actualPartner])

  // The chat shows only the current round: it starts empty each round. Every message is
  // still kept in state and saved to disk; this only changes what's displayed
  const currentRound = options.round?.roundIndex
  const sentThisRound = state.lastSendRound === currentRound

  // A student who was typing when the round ended may never send "stopped typing" for it,
  // so clear their indicator whenever the chat's round changes (opens, closes, or moves on)
  useEffect(() => {
    if (actualPartner === 'student') dispatch({ type: 'PARTNER_TYPING', isTyping: false })
  }, [actualPartner, currentRound])
  // Memoized so the list only changes when a message does: Task passes it to an effect (the
  // proctor view), and a new array every render would re-run that effect every render
  const messages = useMemo(
    () => state.messages.filter((m) => m.roundIndex === currentRound),
    [state.messages, currentRound]
  )
  // How many messages each side has sent this round, for the proctor view and message limits.
  // messages already holds only this round; a closed chat has none, so it counts as zeros
  const counts = useMemo(
    () => (currentRound === undefined ? { participant: 0, partner: 0 } : countMessages(messages, currentRound)),
    [messages, currentRound]
  )
  // A closed chat has no minimum to meet: the gate only applies while a round's chat is open
  const failedReplies =
    currentRound === undefined ? 0 : state.failedReplyRounds.filter((r) => r === currentRound).length
  const minimum = options.chat.minMessagesPerRound
  return {
    messages,
    counts,
    minimumMet: currentRound === undefined || minimumMet(counts, minimum, failedReplies),
    partnerTyping:
      actualPartner === 'student'
        ? // the student's own typing signal, only while the chat is open
          state.proctorTyping && currentRound !== undefined
        : // LLM: a reply still pending from the previous round is discarded when it arrives,
          // so don't show "..." or that round's error in the new round's empty chat
          state.pendingReplies > 0 && state.typingVisible && sentThisRound,
    error: sentThisRound ? state.error : null,
    send
  }
}
