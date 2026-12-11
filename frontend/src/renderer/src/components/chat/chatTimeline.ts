import type { ChatMessage } from '../../../../shared/types'

// One line of the chat list: a "Round N" divider, or a message
export type ChatItem =
  | { kind: 'divider'; roundIndex: number }
  | { kind: 'message'; message: ChatMessage; key: number }

// Lays out the session's chat with a divider for every round, shown from the moment the round
// starts rather than from its first message. Rounds run from firstRound (the advised block's
// first round) to the current round, so a round where nobody chatted still keeps its divider.
// currentRound: the round being played, or null between rounds (no divider for the next one yet).
// firstRound: null when it isn't known (the proctor); the earliest round seen is used instead
export function chatTimeline(
  messages: readonly ChatMessage[],
  currentRound: number | null,
  firstRound: number | null
): ChatItem[] {
  const rounds = messages.map((m) => m.roundIndex)
  if (currentRound !== null) rounds.push(currentRound)
  if (rounds.length === 0) return []
  const start = Math.min(firstRound ?? Infinity, ...rounds)
  const end = Math.max(...rounds)

  const items: ChatItem[] = []
  for (let round = start; round <= end; round++) {
    items.push({ kind: 'divider', roundIndex: round })
    messages.forEach((message, key) => {
      if (message.roundIndex === round) items.push({ kind: 'message', message, key })
    })
  }
  return items
}
