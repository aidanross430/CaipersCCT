// Holds a small state machine that keeps track of the user's progress
// throughout the entire task.
// This state machine is used by the hash router to decide which page the 
// user is on

import { SessionData, TrialConfig, RoundResponse, RoundConfig } from '../../../../shared/types';

type SessionAction = 
    | {type: 'START'; participantId: string, trialConfig: TrialConfig, roundConfigs: RoundConfig[], sessionStart:string, localDate: string}
    | {type: 'ROUND_COMPLETE'; response: RoundResponse }
    | {type: 'FINISH'}
    | {type: 'BLOCK_COMPLETE'}
    | {type: 'INTERLUDE_COMPLETE'}
    | {type: 'PRACTICE_COMPLETE'}


export const initialSession: SessionData = {
    participantId: '',
    phase: 'welcome',
    trialConfig: {
        designSeed: 0,
        perceivedPartner: 'ai',               // placeholders: replaced at START by perceivedPartner
        actualPartner: 'llm',                 //   and actualPartner from Chat.config.json
        blockOrder: ['solo', 'advised']       // placeholder: replaced at START by Design.config.json's blockOrder
    },
    roundConfigs: [],
    roundResponses: [],
    localDate: '',
    sessionStart: '',
    block: 'solo'                       // placeholder: set at START to the first block in trialConfig.blockOrder
}
// Takes the current state of the session and changes it depending on the user's action
export function sessionReducer(state: SessionData, action: SessionAction): SessionData {
    switch (action.type) {
        case "START":
            return {
                ...state,
                participantId: action.participantId,
                trialConfig: action.trialConfig,
                roundConfigs: action.roundConfigs,
                phase: 'practice',              // the practice rounds come before the first block
                localDate: action.localDate,
                sessionStart: action.sessionStart,
                block: action.trialConfig.blockOrder[0]
            }
        case "ROUND_COMPLETE":
            return {
                ...state,
                roundResponses: [...state.roundResponses, action.response]
            }
        case "FINISH":
            return {
                ...state,
                phase: 'complete'
            }
        case "BLOCK_COMPLETE":
            return {
                ...state,
                phase: 'interlude',
                // Switch now, so the interlude introduces the block that's about to start.
                // The last round of the finished block was recorded before this, under the old block
                block: state.trialConfig.blockOrder[1]
            }
        case "PRACTICE_COMPLETE":
            // Practice rounds are saved to disk but never kept in roundResponses (see the
            // Practice page), so the first block starts at round 1 with a score of 0
            return {
                ...state,
                phase: 'interlude'              // each block opens with its introduction page
            }
        case "INTERLUDE_COMPLETE":
            return {
                ...state,
                phase: 'task'
            }
    }        
}