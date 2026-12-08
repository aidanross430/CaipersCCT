import { describe, it, expect } from 'vitest'
import type { ChatMessage } from './types'
import {
  countMessages,
  countMessagesByRound,
  countsFor,
  maximumReached,
  messagesLeft,
  minimumMet
} from './messageCounts'

// Builds a message with only the fields that matter for counting
function msg(sender: ChatMessage['sender'], roundIndex: number): ChatMessage {
  return { sender, text: 'hi', sentAt: '2026-12-07T00:00:00.000Z', roundIndex }
}

const messages: ChatMessage[] = [
  msg('participant', 0),
  msg('advice_giver', 0),
  msg('participant', 0),
  msg('system', 0), // a failed reply: not counted
  msg('participant', 1),
  msg('system', -1) // a proctor message while the chat was closed: belongs to no round
]

describe('countMessages', () => {
  it('counts each side for the given round', () => {
    expect(countMessages(messages, 0)).toEqual({ participant: 2, partner: 1 })
  })

  it('ignores messages from other rounds', () => {
    expect(countMessages(messages, 1)).toEqual({ participant: 1, partner: 0 })
  })

  it('never counts system records', () => {
    expect(countMessages([msg('system', 0), msg('system', 0)], 0)).toEqual({
      participant: 0,
      partner: 0
    })
  })

  it('gives zeros for a round with no messages', () => {
    expect(countMessages(messages, 5)).toEqual({ participant: 0, partner: 0 })
    expect(countMessages([], 0)).toEqual({ participant: 0, partner: 0 })
  })
})

describe('countMessagesByRound', () => {
  it('agrees with countMessages for every round', () => {
    const byRound = countMessagesByRound(messages)
    for (const round of [0, 1, 5]) {
      expect(countsFor(byRound, round)).toEqual(countMessages(messages, round))
    }
  })

  it('leaves out rounds that only have system records', () => {
    expect(countMessagesByRound(messages).has(-1)).toBe(false)
  })

  it('hands out separate objects for missing rounds', () => {
    // so a caller that changes one zero result can't change another
    const byRound = countMessagesByRound([])
    const a = countsFor(byRound, 0)
    a.participant = 9
    expect(countsFor(byRound, 0)).toEqual({ participant: 0, partner: 0 })
  })
})

describe('minimumMet', () => {
  const minimum = { participant: 1, partner: 1 }

  it('is met only once both sides reach their minimum', () => {
    expect(minimumMet({ participant: 0, partner: 0 }, minimum)).toBe(false)
    expect(minimumMet({ participant: 1, partner: 0 }, minimum)).toBe(false)
    expect(minimumMet({ participant: 0, partner: 1 }, minimum)).toBe(false)
    expect(minimumMet({ participant: 1, partner: 1 }, minimum)).toBe(true)
    expect(minimumMet({ participant: 3, partner: 2 }, minimum)).toBe(true)
  })

  it('counts failed replies toward the partner only', () => {
    expect(minimumMet({ participant: 1, partner: 0 }, minimum, 1)).toBe(true)
    expect(minimumMet({ participant: 0, partner: 0 }, minimum, 1)).toBe(false)
  })

  it('is always met with no minimum', () => {
    expect(minimumMet({ participant: 0, partner: 0 }, undefined)).toBe(true)
    expect(minimumMet({ participant: 0, partner: 0 }, { participant: 0, partner: 0 })).toBe(true)
  })
})

describe('maximumReached', () => {
  const maximum = { participant: 2, partner: 3 }

  it('is reached once a side has sent its maximum, for that side only', () => {
    expect(maximumReached({ participant: 1, partner: 3 }, maximum, 'participant')).toBe(false)
    expect(maximumReached({ participant: 2, partner: 0 }, maximum, 'participant')).toBe(true)
    expect(maximumReached({ participant: 2, partner: 2 }, maximum, 'partner')).toBe(false)
    expect(maximumReached({ participant: 0, partner: 3 }, maximum, 'partner')).toBe(true)
  })

  it('is never reached with no maximum', () => {
    expect(maximumReached({ participant: 99, partner: 99 }, undefined, 'participant')).toBe(false)
  })

  it('a maximum of 0 is reached straight away', () => {
    expect(maximumReached({ participant: 0, partner: 0 }, { participant: 0, partner: 0 }, 'partner')).toBe(true)
  })
})

describe('messagesLeft', () => {
  it('counts down to 0 and never below', () => {
    expect(messagesLeft({ sent: 2, max: 5 })).toBe(3)
    expect(messagesLeft({ sent: 5, max: 5 })).toBe(0)
    expect(messagesLeft({ sent: 7, max: 5 })).toBe(0)
  })

  it('is null with no maximum', () => {
    expect(messagesLeft(null)).toBeNull()
  })
})
