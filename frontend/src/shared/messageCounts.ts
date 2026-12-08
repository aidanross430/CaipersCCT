// Counts chat messages per round, for the data export (rounds.csv) and, later, message limits.
// Counts are always worked out from the message list rather than kept as a separate tally, so
// they can never disagree with messages.jsonl.
// Shared by main (storage.ts) and the renderer (useChat), so no Node or DOM imports in this file.

import type { ChatMessage } from './types'

// How many messages each side sent in one round
export type MessageCounts = {
  participant: number // sent by the participant
  partner: number // sent by the advice giver: the LLM or the student proctor
}

export const emptyCounts = (): MessageCounts => ({ participant: 0, partner: 0 })

// Which count a message adds to. 'system' records (failed replies, proctor messages that arrived
// while the chat was closed) are logged events, not chat, so they count for neither side
function sideOf(message: ChatMessage): keyof MessageCounts | null {
  switch (message.sender) {
    case 'participant':
      return 'participant'
    case 'advice_giver':
      return 'partner'
    case 'system':
      return null
  }
}

// The counts for one round. Messages from other rounds are ignored, so the whole message list
// can be passed in
export function countMessages(messages: readonly ChatMessage[], roundIndex: number): MessageCounts {
  const counts = emptyCounts()
  for (const message of messages) {
    if (message.roundIndex !== roundIndex) continue
    const side = sideOf(message)
    if (side) counts[side]++
  }
  return counts
}

// The counts for every round in one pass, keyed by roundIndex, for building rounds.csv. A round
// with no messages has no entry: use countsFor() to read it as zeros
export function countMessagesByRound(messages: readonly ChatMessage[]): Map<number, MessageCounts> {
  const byRound = new Map<number, MessageCounts>()
  for (const message of messages) {
    const side = sideOf(message)
    if (!side) continue
    let counts = byRound.get(message.roundIndex)
    if (!counts) {
      counts = emptyCounts()
      byRound.set(message.roundIndex, counts)
    }
    counts[side]++
  }
  return byRound
}

// Has each side sent at least its minimum this round? failedReplies counts toward the partner's
// minimum: an LLM reply that failed (logged as a system record) shouldn't leave the participant
// unable to move on. No minimum (undefined) is always met
export function minimumMet(
  counts: MessageCounts,
  minimum: MessageCounts | undefined,
  failedReplies = 0
): boolean {
  if (!minimum) return true
  return (
    counts.participant >= minimum.participant && counts.partner + failedReplies >= minimum.partner
  )
}

// Reads one round from countMessagesByRound's result, treating a missing round as no messages
export function countsFor(byRound: Map<number, MessageCounts>, roundIndex: number): MessageCounts {
  return byRound.get(roundIndex) ?? emptyCounts()
}
