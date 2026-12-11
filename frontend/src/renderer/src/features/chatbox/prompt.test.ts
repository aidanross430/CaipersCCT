import { describe, it, expect } from 'vitest'
import type { ChatMessage, RoundConfig } from '../../../../shared/types'
import { buildPrompt, toTurns, type PromptInput } from './prompt'

const round: RoundConfig = {
  roundIndex: 0,
  blockIndex: 1,
  gainAmount: 10,
  lossAmount: 250,
  numberLossCards: 1,
  totalCards: 32,
  fillerLossPositions: [],
  riggedLossFlip: 32,
  roundType: 'rigged'
}

const input: PromptInput = {
  persona: { name: 'Pat', avatar: 'P' },
  perceivedPartner: 'ai',
  round,
  totalScore: 0,
  progress: { cardsTurned: 0, roundScore: 0 },
  history: [],
  prompts: {
    styleHuman: 'HUMAN STYLE for {{partnerName}}',
    styleAi: 'AI STYLE for {{partnerName}}',
    rules: 'RULES',
    situation: 'SITUATION'
  }
}

describe('buildPrompt style', () => {
  it('uses style.human.md when the participant is told their partner is a person', () => {
    const { system } = buildPrompt({ ...input, perceivedPartner: 'human' })
    expect(system).toContain('HUMAN STYLE for Pat')
    expect(system).not.toContain('AI STYLE')
  })

  it('uses style.ai.md when the participant is told their partner is an AI', () => {
    const { system } = buildPrompt({ ...input, perceivedPartner: 'ai' })
    expect(system).toContain('AI STYLE for Pat')
    expect(system).not.toContain('HUMAN STYLE')
  })

  it('keeps the style first, then the rules and situation', () => {
    expect(buildPrompt(input).system).toBe('AI STYLE for Pat\n\nRULES\n\nSITUATION')
  })
})

describe('toTurns', () => {
  const msg = (sender: ChatMessage['sender'], text: string, roundIndex: number): ChatMessage => ({
    sender,
    text,
    roundIndex,
    sentAt: '2026-01-01T00:00:00.000Z'
  })

  it("sends every round's messages, labelling the participant's with their round", () => {
    const history = [
      msg('participant', 'hi', 0),
      msg('advice_giver', 'keep going', 0),
      msg('participant', 'again?', 1)
    ]
    expect(toTurns(history, 1)).toEqual([
      { role: 'user', content: '[Round 1] hi' },
      { role: 'assistant', content: 'keep going' },
      { role: 'user', content: '[Round 2] again?' }
    ])
  })

  it('leaves out system records', () => {
    const history = [msg('participant', 'hi', 0), msg('system', '', 0)]
    expect(toTurns(history, 0)).toEqual([{ role: 'user', content: '[Round 1] hi' }])
  })

  it('starts with a user turn', () => {
    const history = [msg('advice_giver', 'hello', 0), msg('participant', 'hi', 0)]
    expect(toTurns(history, 0)[0].role).toBe('user')
  })
})
