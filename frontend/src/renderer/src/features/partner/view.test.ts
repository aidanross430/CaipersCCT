import { describe, it, expect } from 'vitest'
import type { RoundConfig, RoundResponse, SessionData } from '../../../../shared/types'
import { initialSession } from '../cct/session'
import { startRound, flipCard } from '../cct/scoring'
import { buildView } from './view'

const config: RoundConfig = {
  roundIndex: 2,
  blockIndex: 1,
  gainAmount: 10,
  lossAmount: 250,
  numberLossCards: 1,
  totalCards: 32,
  fillerLossPositions: [7],
  riggedLossFlip: null,
  roundType: 'filler'
}

// The design fields a RoundResponse copies from its round's config
const design = (roundIndex: number): Omit<RoundResponse, 'block' | 'flips' | 'endReason' | 'actualLossFlip' | 'gainCardsFlipped' | 'trialScore' | 'roundScore'> => ({
  roundIndex,
  practice: false,
  blockIndex: config.blockIndex,
  roundType: config.roundType,
  gainAmount: config.gainAmount,
  lossAmount: config.lossAmount,
  numberLossCards: config.numberLossCards,
  fillerLossPositions: config.fillerLossPositions,
  riggedLossFlip: config.riggedLossFlip
})

const session: SessionData = {
  ...initialSession,
  phase: 'task',
  block: 'advised',
  roundConfigs: [config, config, config, config],
  roundResponses: [
    { ...design(0), block: 'solo', flips: [], endReason: 'stopped', actualLossFlip: null, gainCardsFlipped: 3, trialScore: 30, roundScore: 30 },
    { ...design(1), block: 'solo', flips: [], endReason: 'loss', actualLossFlip: 2, gainCardsFlipped: 1, trialScore: -210, roundScore: -240 }
  ]
}

describe('buildView', () => {
  it('fills the header numbers from the session', () => {
    const view = buildView(session, null)
    expect(view).toMatchObject({ phase: 'task', block: 'advised', roundNumber: 3, totalRounds: 4, trialScore: -210 })
  })

  it('shows no round, break or chat when the Task page is not on screen', () => {
    expect(buildView(session, null)).toMatchObject({
      betweenRounds: false,
      round: null,
      upcoming: null,
      chat: [],
      counts: { participant: 0, partner: 0 },
      limits: { min: null, max: null }
    })
  })

  it('passes on only the two message counts', () => {
    const counts = { participant: 3, partner: 2, extra: 'not sent' }
    const view = buildView(session, {
      round: null,
      betweenRounds: false,
      upcoming: null,
      chat: [],
      counts,
      limits: { min: null, max: null }
    })
    expect(view.counts).toEqual({ participant: 3, partner: 2 })
  })

  it('passes on the message limits, and null when the Task page is not on screen', () => {
    const max = { participant: 5, partner: 4, extra: 'not sent' }
    const view = buildView(session, {
      round: null,
      betweenRounds: false,
      upcoming: null,
      chat: [],
      counts: { participant: 0, partner: 0 },
      limits: { min: null, max }
    })
    expect(view.limits).toEqual({ min: null, max: { participant: 5, partner: 4 } })
    expect(buildView(session, null).limits).toEqual({ min: null, max: null })
  })

  it('never includes the loss positions or rigging', () => {
    const round = flipCard(startRound(config, 0), 3, 100)
    const view = buildView(session, {
      round,
      betweenRounds: true,
      upcoming: { round: config, advice: { condition: 'risky' } },
      chat: [],
      counts: { participant: 0, partner: 0 },
      limits: { min: null, max: null }
    })
    // What actually goes over IPC and the network is the JSON
    const json = JSON.stringify(view)
    for (const key of ['fillerLossPositions', 'rigged', 'riggedLossFlip', 'lastEventAt']) {
      expect(json).not.toContain(key)
    }
    expect(view.round?.flips).toHaveLength(1)
    expect(view.upcoming?.advice.condition).toBe('risky')
  })
})
