// handles all the file storage things

import { RoundResponse, SessionFile } from '../shared/types';
import { mkdir, writeFile, appendFile, readFile, rm } from 'fs/promises'
import { join } from 'path'
import { ChatMessage } from '../shared/types';
import { countMessagesByRound, countsFor } from '../shared/messageCounts';

// Creates the data folder if needed, then writes and deletes a small test file. Throws if
// either fails, so the app can refuse to start instead of failing during a participant's
// session (e.g. when the folder was unzipped into C:\Program Files)
export async function checkWritable(dataDir: string): Promise<void> {
    await mkdir(dataDir, { recursive: true })
    const probe = join(dataDir, `.write-check-${process.pid}`)
    await writeFile(probe, 'ok')
    await rm(probe)
}

export async function createSession(dataDir: string, data: SessionFile): Promise<{id, dir}> {
    // Sanitize the pid so that it works in a file name
    const safeId = data.participantId.replace(/[^A-Za-z0-9_-]/g, '_')
    // ISO time with characters Windows forbids in file names (:) swapped out
    const stamp = data.sessionStart.replace(/[:.]/g, '-')
    // Sessions saved to their pid and timestamp folder
    const id = `${safeId}_${stamp}`
    const dir = join(dataDir, id)

    // Create the base folder (if it doesn't exist) and the session folder
    await mkdir(dataDir, {recursive: true})
    await mkdir(dir)

    await writeFile(join(dir, 'session.json'), JSON.stringify(data, null, 2), {flag: 'wx'})
    return { id, dir }
}

// partnerName: the proctor's name as main knows it now. If it differs from what session.json
// recorded at the start (the proctor connected or renamed later), session.json is updated
export async function finishSession(dir: string, partnerName: string | null = null): Promise<void> {
  const session: SessionFile = JSON.parse(await readFile(join(dir, 'session.json'), 'utf8'))
  if (partnerName !== null && partnerName !== session.partnerName) {
    session.partnerName = partnerName
    await writeFile(join(dir, 'session.json'), JSON.stringify(session, null, 2))
  }
  const rounds: RoundResponse[] = (await readFile(join(dir, 'rounds.jsonl'), 'utf8'))
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line))

  // A participant who never uses the chat has no messages.jsonl; that's not an error, they
  // just get a messages.csv with only the header row
  const messages = await readOptionalJsonl<ChatMessage>(join(dir, 'messages.jsonl'))

  await writeFile(join(dir, 'rounds.csv'), buildRoundsCsv(session, rounds, messages), { flag: 'wx' })
  await writeFile(join(dir, 'flips.csv'), buildFlipsCsv(session, rounds), { flag: 'wx' })
  await writeFile(join(dir, 'messages.csv'), buildMessagesCsv(session, messages), { flag: 'wx' })
}

// Reads a .jsonl file into an array, one parsed object per line. Returns an empty array if
// the file was never created
async function readOptionalJsonl<T>(path: string): Promise<T[]> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw err
  }
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T)
}

// Creates a 'rounds csv' with one row per round. Each rounds.jsonl line already carries the
// round's design, so nothing needs looking up in session.json. The message counts are worked out
// from messages.jsonl, so they always match messages.csv (system records count for neither side)
function buildRoundsCsv(session: SessionFile, rounds: RoundResponse[], messages: ChatMessage[]): string {
    const counts = countMessagesByRound(messages)

    // Builds out the csv header
    const header = [
        'participantId', 'roundIndex', 'blockIndex', 'block', 'practice', 'roundType', 'gainAmount', 'lossAmount',
        'numberLossCards', 'fillerLossPositions', 'riggedLossFlip', 'actualLossFlip', 'endReason',
        'gainCardsFlipped', 'roundScore', 'trialScore', 'participantMessages', 'partnerMessages'
    ]

    const rows = rounds.map((r) => {
      // Practice rounds have no chat, and their roundIndex restarts at 0, so looking them up
      // would pick up the real round 0's messages
      const practice = r.practice === true // missing in sessions recorded before practice existed
      const { participant, partner } = practice ? { participant: 0, partner: 0 } : countsFor(counts, r.roundIndex)
      return [
        session.participantId, r.roundIndex, r.blockIndex, r.block, practice, r.roundType, r.gainAmount, r.lossAmount,
        r.numberLossCards, r.fillerLossPositions.join(' '), r.riggedLossFlip, r.actualLossFlip, r.endReason,
        r.gainCardsFlipped, r.roundScore, r.trialScore, participant, partner
      ]
    })

    // Creates the csv string
    return toCsv(header, rows)
}

// Builds out a csv file indicating each flip within a round
function buildFlipsCsv(session: SessionFile, rounds: RoundResponse[]): string {
    const header = [
        'participantId', 'roundIndex', 'practice', 'flipIndex', 'cardPosition', 'outcome',
        'roundScoreAfterFlip', 'msSincePreviousFlip'
    ]

    const rows = rounds.flatMap((r) =>
        r.flips.map((f) => [
        session.participantId, r.roundIndex, r.practice === true, f.flipIndex, f.cardPosition, f.outcome,
        f.roundScoreAfterFlip, f.msSincePreviousFlip
        ])
    )

    return toCsv(header, rows)
}

// Builds out a csv file with one row per chat message, from either side, in the order sent
function buildMessagesCsv(session: SessionFile, messages: ChatMessage[]): string {
    const header = [
        'participantId', 'roundIndex', 'sentAt', 'sender', 'text',
        'adviceCondition', 'source', 'error'
    ]

    // The advice column and source are only filled for partner messages, and error only for
    // system records of a failed reply; other rows leave them empty
    const rows = messages.map((m) => [
        session.participantId, m.roundIndex, m.sentAt, m.sender, m.text,
        m.advice?.condition, m.source, m.error
    ])

    return toCsv(header, rows)
}

// Csv Building Helper functions
// Quotes any value containing a comma, quote or line break. Chat text is typed by
// participants, so it can contain any of these (\r included, from Windows line breaks)
function csvCell(value: unknown): string {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

export async function appendRound(dir: string, response: RoundResponse): Promise<void> {
  await appendFile(join(dir, 'rounds.jsonl'), JSON.stringify(response) + '\n')
}

export async function appendMessage(dir: string, message: ChatMessage): Promise<void> {
  await appendFile(join(dir, 'messages.jsonl'), JSON.stringify(message) + '\n')
}

