// Types will contain typescript logic for the CCT that will need to be shared across
// electron processes. Things like TrialConfig, TrialResponse, SessionData, Participant info
// Basically, anything that will be exported or needs to be shared with the LLM/chatbox/advice engine
import type { SessionStartPayload } from "./ipc";
import type { Options } from "./options";

// What session.json holds: the start data, plus what main adds. options is the complete set
// of options this session ran with, so later edits to Options/ can never make a session
// ambiguous; optionsHash is a short fingerprint of it for grouping sessions in analysis.
// partnerName is the name the proctor typed (shown to the participant as their partner's),
// or null when no proctor name arrived (always null when the partner is the LLM). Written at
// the start, and updated at the finish in case the proctor connected after the session began
export type SessionFile = SessionStartPayload & {
    appVersion: string
    options: Options
    optionsHash: string
    partnerName: string | null
}


export type TrialConfig = {
    designSeed: number                  // The rng seed for the design
    perceivedPartner: 'human' | 'ai'    // Who do we tell the participant they are talking to?
    actualPartner: 'student' | 'llm'    // Who is the participant actually talking to
    blockOrder: BlockOrder              // The order this participant plays the blocks in
}

// The settings for each round, determining number of loss cards and each card's point worth
export type RoundConfig = {
    roundIndex: number              // what number round are we on?
    blockIndex: number              // Which block are we on?
    gainAmount: number              // how many points are each gain card worth?
    lossAmount: number              // how many points are each loss card worth?
    numberLossCards: number         // how many loss cards are in this round?
    totalCards: number               // The number of cards in this round
    fillerLossPositions: number[]         // Filler rounds only: where are the loss cards? (empty when rigged)
    riggedLossFlip: number | null    // Rigged rounds only: which flip is the loss on? (null for filler)
    roundType: 'rigged' | 'filler'  // rigged: loss decided by flip # (analysed). filler: real loss positions, not analysed
}

// Data structure for each flip the participant performs
export type CardFlip = {
    flipIndex: number              // Within the round, which flip was this?
    cardPosition: number           // Which card did the user flip?
    outcome: 'gain'|'loss'         // was the flip a gain or a loss?
    roundScoreAfterFlip: number    // What is the round's score after the flip?
    msSincePreviousFlip: number    // ms since the previous flip (or since the round started, for the first flip)
}

// helper type for round response data structure
export type RoundEndReason = 'stopped' | 'loss' | 'allGainsRevealed'

// Round Responses - this is basically the data that will be exported for each round
// in the trial
// Each line of rounds.jsonl is one of these, so it carries the round's design alongside the
// outcome: a session that ends early still has everything needed to analyse its rounds
export type RoundResponse = Pick<RoundConfig,
    'roundIndex' | 'blockIndex' | 'roundType' | 'gainAmount' | 'lossAmount' | 'numberLossCards' | 'fillerLossPositions' | 'riggedLossFlip'> & {
    block: Block               // Was this round played in the solo or advised block? Practice rounds are 'solo'
    // A practice round, played before the first block. Practice rounds have their own roundIndex
    // (0, 1, ...) and blockIndex -1, and their own trialScore that starts from 0, so they never
    // touch the main rounds' numbers or the final score. Missing in sessions recorded before
    // practice rounds existed: read it as false
    practice: boolean
    flips: CardFlip[]          // The set of flip data
    endReason: RoundEndReason  // Why did the round end?
    actualLossFlip: number | null  // The flip the participant actually lost on (both round types); null if they never hit a loss
    gainCardsFlipped: number   // How many gain cards were flipped?
    trialScore: number         // What is the trials score at the end of this round?
    roundScore: number          // The score gained or lost during this specific round
}

// For the within-subject design: the no advice block or the advice block
export type Block = 'solo' | 'advised'

// The blocks in the order they're played: blockOrder[blockIndex] is that block's type
export type BlockOrder = readonly [Block, Block]

// Which phase of the trial is the user on
// welcome -> practice -> interlude (block 1) -> task -> interlude (block 2) -> task -> complete
export type Phase = 'welcome' | 'practice' | 'task' | 'complete' | 'interlude'

// The user's sessionData
export type SessionData = {
    participantId: string               // Pid
    phase: Phase                        // The current phase the user is on
    trialConfig: TrialConfig            // The settings for the entire trial
    roundConfigs: RoundConfig[]         // The set of settings for each individual round
    roundResponses: RoundResponse[]     // The set of outcomes for each round
    localDate: string                        // Timestamp data for session (was useful for PID fixing in the past)
    sessionStart: string
    block: Block                        // For the within-subject design, is this the no advice or advice trial block?
}

// Types for the advice engine

// The advice provided to the LLM, for the round being played
export type Advice = {
    condition: AdviceCondition      // Risky, optimal, or safe
    suggestedTotalFlips: number     // How many total flips are suggested for that round
}

export type AdviceCondition = 'risky' | 'optimal' | 'safe'

// Data structure for holding a single message
export type ChatMessage = {
    sender: 'participant' | 'advice_giver' | 'system'  // 'system' = a logged event (e.g. a failed reply), never shown as a chat bubble
    text: string                            // The message sent
    sentAt: string
    roundIndex: number                      // the round the chat happened in (chat is open during rounds, advised block only)
    advice?: Pick<Advice, 'condition'>     // The advice condition this response was given under
    source?: 'llm' | 'student' | 'fallback'  // Partner messages only: who wrote the text
    error?: string                          // System records only: why the partner couldn't reply
}