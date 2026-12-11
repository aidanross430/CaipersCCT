import type { AdviceCondition, TrialConfig } from "./types"
import type { MessageCounts } from "./messageCounts"

// Holds all of the options imported from files to run the test.
export type Options = {
  design: DesignConfig
  chat: ChatConfig
  // styleHuman / styleAi: the LLM's voice, picked by trialConfig.perceivedPartner (who the
  // participant is told they're chatting with). Only used when actualPartner is 'llm'
  prompts: { styleHuman: string; styleAi: string; rules: string; situation: string }
}

// The files in the Options/ folder. Shared so the loader (main) and anything that reports
// on options agree on the names
export const CONFIG_FILES = {
  design: 'Design.config.json',
  chat: 'Chat.config.json'
} as const

export const PROMPT_FILES = {
  styleHuman: 'style.human.md',
  styleAi: 'style.ai.md',
  rules: 'rules.md',
  situation: 'situation.md'
} as const satisfies Record<keyof Options['prompts'], string>

// The {{placeholders}} prompt templates may use. prompt.ts fills exactly these (its values
// object is typed against this list), and the loader rejects templates using any other name,
// so a typo in a template stops the app at startup instead of failing mid-session
export const PROMPT_PLACEHOLDERS = [
  'partnerName',
  'roundNumber',
  'gainAmount',
  'lossAmount',
  'numberLossCards',
  'totalCards',
  'totalScore',
  'cardsTurned',
  'roundScore'
] as const
export type PromptPlaceholder = (typeof PROMPT_PLACEHOLDERS)[number]

// Every advice condition, for checking Chat.config.json at runtime
export const ADVICE_CONDITIONS = ['risky', 'optimal', 'safe'] as const satisfies readonly AdviceCondition[]

// Every display condition: Do participants think they are talking to an AI or Human
export const DISPLAY_CONDITIONS = ['human', 'ai'] as const satisfies readonly TrialConfig['perceivedPartner'][]

// The actual partner condition: Who are participants actually talking to?
export const PARTNER_CONDITIONS = ['student', 'llm'] as const satisfies readonly TrialConfig['actualPartner'][]

// The choices for Design.config.json's blockOrder. random picks one of the other two per session
export const BLOCK_ORDER_SETTINGS = ['solo_first', 'advised_first', 'random'] as const
export type BlockOrderSetting = (typeof BLOCK_ORDER_SETTINGS)[number]

// The configuration across the entire trial
export type DesignConfig = {
  totalCards: number                 // 32
  gainAmounts: number[]              // e.g. [10, 20, 30] 
  lossAmounts: number[]              // e.g. [250, 500, 750]
  lossCardCounts: number[]           // e.g. [1, 2, 3]
  repititionsPerConditionPerBlock: number
  // practiceRounds: Omit<RoundConfig, 'roundIndex'>[]   // listed explicitly, not generated
  numFillerRoundsPerBlock: number
riggedLossCardWindow: number         // rigged rounds put the loss on one of the last N flips it could fall on (1 = always the last)
  blockOrder: BlockOrderSetting      // which block comes first: "solo_first", "advised_first" or "random"
}


// How the chat partner is shown to the participant. Which one is used comes from
// trialConfig.perceivedPartner
export type Persona = {
    name: string
    avatar: string      // short text shown in the round avatar
}

// The options for the chat feature
export type ChatConfig = {
    riskyFlips: number,
    safeFlips: number,
    adviceCondition: AdviceCondition            // which advice policy the partner follows
    perceivedPartner: TrialConfig['perceivedPartner']  // "human" or "ai": who participants are told they're chatting with
    actualPartner: TrialConfig['actualPartner']
    personas: Record<'human' | 'ai', Persona>
    greeting: string                            // first message shown in the chat
    readDelayMs: [number, number]               // "is typing..." appears after a random delay in this range, as if reading the message first
    // Then "is typing..." shows for this long before the reply appears (longer if the reply
    // itself takes longer to arrive). With typingMsPerChar, it's the reply's length times that,
    // kept within this [min, max]; without it, a random time in this range
    typingDelayMs: [number, number]
    // Milliseconds of "typing" per character of the LLM's reply, so longer replies take longer.
    // Optional: missing means typingDelayMs is a random delay instead
    typingMsPerChar?: number
    // The relay that carries the chat to the proctor, e.g. "wss://relay.example.org/v1".
    // Needed only when actualPartner is "student"; may be missing or "" otherwise.
    // Its access key is in relay-key.txt (relayKey.ts), never here
    relayUrl?: string
    // The fewest messages each side must send in a round (advised block) before the participant
    // can press "Stop and keep points". A failed LLM reply counts toward the partner's minimum.
    // Rounds that end on a loss card or with every gain card turned move on regardless.
    // Missing means no minimum
    minMessagesPerRound?: MessageCounts
    // The most messages each side may send in a round: once a side reaches it, their Send button
    // is disabled until the next round. The partner maximum applies to a student partner (an LLM
    // replies once per participant message, so the participant maximum already caps it).
    // Missing means no maximum
    maxMessagesPerRound?: MessageCounts
}
