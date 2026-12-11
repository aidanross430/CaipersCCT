import type { AdviceCondition, ChatMessage, RoundConfig, TrialConfig } from '../../../../shared/types'
import type { ChatRequest, ChatResult } from '../../../../shared/ipc'
import type { ChatConfig, Options, Persona } from '../../../../shared/options'
import { buildPrompt, type RoundProgress } from './prompt'

const REPLY_TIMEOUT_MS = 12_000 // the longest a participant waits on "..."

export type ReplyOutcome =
  | { kind: 'reply'; message: ChatMessage }
  | { kind: 'failed'; error: string }

export type ReplyDeps = {
  chatReply: (request: ChatRequest) => Promise<ChatResult>
  sleep: (ms: number) => Promise<void>        // passed in so tests can skip real waiting
  now: () => number                           // milliseconds, e.g. performance.now; passed in for tests
}

export type ReplyInput = {
  round: RoundConfig                          // the round being played
  adviceCondition: AdviceCondition
  perceivedPartner: TrialConfig['perceivedPartner']
  actualPartner: TrialConfig['actualPartner']
  persona: Persona
  totalScoreBefore: number
  progress: RoundProgress                     // the round as it stood when the message was sent
  readDelay: number                           // ms the partner "reads" before "is typing..." shows
  history: ChatMessage[]                      // includes the message just sent
  chat: ChatConfig                            // from Chat.config.json
  prompts: Options['prompts']                 // the templates from Options/
}

// The advice itself is prose in situation.md; only the condition is recorded with the reply.
// Whether the participant is still in the round when the reply arrives is useChat's job
export async function requestPartnerReply(deps: ReplyDeps, input: ReplyInput): Promise<ReplyOutcome> {
  const request = buildPrompt({ ...input, totalScore: input.totalScoreBefore })

  const startedAt = deps.now()
  let result: ChatResult
  try {
    result = await withTimeout(deps.chatReply(request), REPLY_TIMEOUT_MS)
  } catch (err) {
    return { kind: 'failed', error: (err as Error).message }
  }
  const remaining = input.readDelay + typingTime(result.text, input.chat) - (deps.now() - startedAt)
  if (remaining > 0) await deps.sleep(remaining)

  // TODO: checkReply(result.text) once replyCheck.ts exists → { kind: 'failed', ... }
  return {
    kind: 'reply',
    message: {
      sender: 'advice_giver',
      text: result.text,
      sentAt: new Date().toISOString(),
      roundIndex: input.round.roundIndex,
      advice: { condition: input.adviceCondition },
      source: 'llm'
      // + model, latencyMs, promptVersion: PROMPT_VERSION, tokens once ChatMessage has those fields
    }
  }
}

// This is the human-partner condition equivalent to the above requestPartnerReply
// This one handles human replies and the above method handles llm replies
export function toProctorMessage(
  text: string, round: RoundConfig, adviceCondition: AdviceCondition
): ChatMessage {
  return {
    sender: 'advice_giver',
    text,
    sentAt: new Date().toISOString(),
    roundIndex: round.roundIndex,
    // the advice condition, so messages.csv has the same advice column as the LLM path
    advice: { condition: adviceCondition },
    source: 'student'
  }
}

// How long "is typing..." shows for this reply, depending 
export function typingTime(text: string, chat: Pick<ChatConfig, 'typingDelayMs' | 'typingMsPerChar'>): number {
  const [min, max] = chat.typingDelayMs
  if (chat.typingMsPerChar === undefined) return min + Math.random() * (max - min)
  return Math.min(Math.max(text.length * chat.typingMsPerChar, min), max)
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Reply timed out')), ms))
  ])
}
