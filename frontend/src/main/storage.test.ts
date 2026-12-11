import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ChatMessage, RoundResponse, SessionFile } from '../shared/types'
import type { Options } from '../shared/options'
import { appendMessage, appendRound, checkWritable, createSession, finishSession } from './storage'

const session: SessionFile = {
  participantId: 'P001',
  trialConfig: { designSeed: 1, perceivedPartner: 'ai', actualPartner: 'llm', blockOrder: ['solo', 'advised'] },
  roundConfigs: [
    {
      roundIndex: 0,
      blockIndex: 0,
      gainAmount: 10,
      lossAmount: 250,
      numberLossCards: 1,
      totalCards: 32,
      fillerLossPositions: [5],
      riggedLossFlip: null,
      roundType: 'filler'
    }
  ],
  sessionStart: '2026-10-11T12:00:00.000Z',
  localDate: '10/11/2026',
  appVersion: 'test',
  options: {
    design: {
      totalCards: 32,
      gainAmounts: [10],
      lossAmounts: [250],
      lossCardCounts: [1],
      repititionsPerConditionPerBlock: 1,
      numFillerRoundsPerBlock: 0,
      riggedLossCardWindow: 1,
      blockOrder: 'solo_first'
    },
    chat: {
      riskyFlips: 7,
      safeFlips: 7,
      adviceCondition: 'risky',
      perceivedPartner: 'ai',
      actualPartner: 'llm',
      personas: { human: { name: 'Pat', avatar: 'P' }, ai: { name: 'AI', avatar: 'AI' } },
      greeting: 'hi',
      readDelayMs: [0, 0],
      typingDelayMs: [0, 0]
    },
    prompts: { styleHuman: 'h', styleAi: 'a', rules: 'r', situation: 's' }
  } satisfies Options,
  optionsHash: 'test',
  partnerName: null
}

const round: RoundResponse = {
  roundIndex: 0,
  blockIndex: 0,
  block: 'solo',
  practice: false,
  roundType: 'filler',
  gainAmount: 10,
  lossAmount: 250,
  numberLossCards: 1,
  fillerLossPositions: [5],
  riggedLossFlip: null,
  actualLossFlip: null,
  flips: [],
  endReason: 'stopped',
  gainCardsFlipped: 0,
  trialScore: 0,
  roundScore: 0
}

const message = (text: string, sender: ChatMessage['sender'] = 'participant'): ChatMessage => ({
  sender,
  text,
  sentAt: '2026-10-11T12:00:01.000Z',
  roundIndex: 0
})

// Splits CSV text into rows, keeping quoted line breaks inside their row
function csvRows(text: string): string[] {
  const rows: string[] = []
  let current = ''
  let inQuotes = false
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes
    if (ch === '\n' && !inQuotes) {
      rows.push(current)
      current = ''
    } else current += ch
  }
  return rows
}

describe('messages.csv', () => {
  let dataDir: string
  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'cct-test-'))
  })
  afterEach(async () => {
    await rm(dataDir, { recursive: true })
  })

  it('writes one row per message, with advice only on partner rows', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await appendMessage(dir, message('how many?'))
    await appendMessage(dir, {
      ...message("i'd go for about 11", 'advice_giver'),
      advice: { condition: 'risky' },
      source: 'llm'
    })
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'messages.csv'), 'utf8'))
    expect(rows[0]).toBe(
      'participantId,roundIndex,sentAt,sender,text,adviceCondition,source,error'
    )
    expect(rows).toHaveLength(3)
    expect(rows[1]).toBe('P001,0,2026-10-11T12:00:01.000Z,participant,how many?,,,')
    expect(rows[2]).toBe("P001,0,2026-10-11T12:00:01.000Z,advice_giver,i'd go for about 11,risky,llm,")
  })

  it('quotes participant text containing commas, quotes and line breaks', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await appendMessage(dir, message('ok, "really"?\r\nsure'))
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'messages.csv'), 'utf8'))
    expect(rows).toHaveLength(2)
    expect(rows[1]).toBe('P001,0,2026-10-11T12:00:01.000Z,participant,"ok, ""really""?\r\nsure",,,')
  })

  it('writes a header-only messages.csv when the participant never chatted', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'messages.csv'), 'utf8'))
    expect(rows).toHaveLength(1)
  })
})

describe('rounds.csv message counts', () => {
  let dataDir: string
  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'cct-test-'))
  })
  afterEach(async () => {
    await rm(dataDir, { recursive: true })
  })

  // The last two columns of a rounds.csv row: participantMessages, partnerMessages
  const countColumns = (row: string): string[] => row.split(',').slice(-2)

  it('counts each side per round, leaving out system records', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await appendRound(dir, { ...round, roundIndex: 1 })
    await appendMessage(dir, message('how many?'))
    await appendMessage(dir, message('any tips?'))
    await appendMessage(dir, message('flip 11', 'advice_giver'))
    await appendMessage(dir, { ...message('', 'system'), error: 'timeout' })
    // a proctor message that arrived while the chat was closed belongs to no round
    await appendMessage(dir, { ...message('late', 'system'), roundIndex: -1 })
    await appendMessage(dir, { ...message('round two'), roundIndex: 1 })
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'rounds.csv'), 'utf8'))
    expect(countColumns(rows[0])).toEqual(['participantMessages', 'partnerMessages'])
    expect(rows).toHaveLength(3)
    expect(countColumns(rows[1])).toEqual(['2', '1'])
    expect(countColumns(rows[2])).toEqual(['1', '0'])
  })

  it("gives practice rounds no messages, even with a real round of the same roundIndex", async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, { ...round, practice: true, blockIndex: -1 })
    await appendRound(dir, round)
    await appendMessage(dir, message('how many?'))
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'rounds.csv'), 'utf8'))
    expect(countColumns(rows[1])).toEqual(['0', '0'])
    expect(countColumns(rows[2])).toEqual(['1', '0'])
    expect(rows[1].split(',')[4]).toBe('true') // the practice column
    expect(rows[2].split(',')[4]).toBe('false')
  })

  it('writes zeros when the participant never chatted', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await finishSession(dir)

    const rows = csvRows(await readFile(join(dir, 'rounds.csv'), 'utf8'))
    expect(countColumns(rows[1])).toEqual(['0', '0'])
  })
})

describe('checkWritable', () => {
  let root: string
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'cct-test-'))
  })
  afterEach(async () => {
    await rm(root, { recursive: true })
  })

  it('creates a missing Output folder and leaves no test file behind', async () => {
    const output = join(root, 'CaipersCCT', 'Output')
    await checkWritable(output)
    expect(await readdir(output)).toEqual([])
  })

  it('accepts an Output folder that already holds sessions', async () => {
    const output = join(root, 'Output')
    await checkWritable(output)
    await writeFile(join(output, 'existing.txt'), 'x')
    await checkWritable(output)
    expect(await readdir(output)).toEqual(['existing.txt'])
  })

  it('throws when the folder cannot be created', async () => {
    // A file where the folder should be: the folder can't be created there
    const blocked = join(root, 'Output')
    await writeFile(blocked, 'not a folder')
    await expect(checkWritable(blocked)).rejects.toThrow()
  })
})

describe('session.json partnerName', () => {
  let dataDir: string
  beforeEach(async () => {
    dataDir = await mkdtemp(join(tmpdir(), 'cct-test-'))
  })
  afterEach(async () => {
    await rm(dataDir, { recursive: true })
  })

  const readSession = async (dir: string): Promise<SessionFile> =>
    JSON.parse(await readFile(join(dir, 'session.json'), 'utf8'))

  it('keeps the name recorded at the start when none is given at the finish', async () => {
    const { dir } = await createSession(dataDir, { ...session, partnerName: 'Sam' })
    await appendRound(dir, round)
    await finishSession(dir, null)
    expect((await readSession(dir)).partnerName).toBe('Sam')
  })

  it('records a name that arrived after the start', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await finishSession(dir, 'Sam')
    const saved = await readSession(dir)
    expect(saved.partnerName).toBe('Sam')
    // Nothing else in session.json changes
    expect({ ...saved, partnerName: null }).toEqual(session)
  })

  it('stays null when no proctor name ever arrived', async () => {
    const { dir } = await createSession(dataDir, session)
    await appendRound(dir, round)
    await finishSession(dir)
    expect((await readSession(dir)).partnerName).toBeNull()
  })
})
