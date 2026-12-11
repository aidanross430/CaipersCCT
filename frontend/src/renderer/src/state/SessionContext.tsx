import { createContext, useContext, useEffect, useReducer, useRef, useState, type ReactNode } from 'react'
import { RoundResponse, SessionData, ChatMessage } from '../../../shared/types'
import { sessionReducer, initialSession } from '../features/cct/session'
import { useOptions } from './optionsContext'
import { buildRoundConfigs, chooseBlockOrder } from '../features/cct/design'
import { buildView, type LiveTask } from '../features/partner/view'


// This file is responsible for handling data flow to the main process
// it should call the window.api.* endpoints to transfer each trial's
// number of cards selected, gain/loss, and eventually advice provided.

type SessionContextValue = {
    session: SessionData,
    startSession: (participantId: string) => void
    completeRound: (response: RoundResponse) => void
    savePracticeRound: (response: RoundResponse) => void  // saves a practice round to disk only
    completePractice: () => void                          // practice is over: on to the first block
    finishSession: () => void
    completeBlock: () => void
    completeInterlude: () => void
    saveMessage: (message: ChatMessage) => void
    saveError: string | null    // message from the last failed save, or null if none failed
    setLiveTask: (live: LiveTask | null) => void  // Task reports its round, break and chat for the proctor view
    partnerName: string | null  // the name the proctor typed, or null if none has arrived
}

const SessionContext = createContext<SessionContextValue | null>(null)

// Holds the state and wraps App
export function SessionProvider({ children }: {children: ReactNode}) {
    const [session, dispatch] = useReducer(sessionReducer, initialSession)
    const sessionIdRef = useRef<string | null>(null)
    const [saveError, setSaveError] = useState<string | null>(null)
    const options = useOptions()
    const [liveTask, setLiveTask] = useState<LiveTask | null>(null)

    // The proctor's view of the task, sent whole on every change. Published from here, not from
    // Task, so there's one publisher that keeps going on the pages Task isn't on (interlude,
    // complete). Main drops it when there's no human partner this session
    useEffect(() => {
        window.api.publishView(buildView(session, liveTask))
    }, [session, liveTask])

    // The proctor's name. Kept here, not in Task, because the proctor sends it as soon as they
    // connect, usually while the participant is still on the Welcome page. Asks main once (it
    // keeps the last one, in case it arrived before this window loaded) and then listens, like
    // usePartnerStatus. The last one received wins (it's sent again on every reconnection)
    const [partnerName, setPartnerName] = useState<string | null>(null)
    useEffect(() => {
        // A push can land while the ask is still pending; it's newer, so it wins
        let pushed = false
        const unsubscribe = window.api.onPartnerMessage((message) => {
            if (message.type !== 'name') return
            pushed = true
            setPartnerName(message.name)
        })
        window.api.getPartnerName().then((name) => {
            if (!pushed && name !== null) setPartnerName(name)
        })
        return unsubscribe
    }, [])

    // Action Definitions
    const startSession = async (participantId: string): Promise<void> => {
        const seed = crypto.getRandomValues(new Uint32Array(1))[0]
        const roundConfigs = buildRoundConfigs(options.design, seed)
        const now = new Date()
        const sessionStart = now.toISOString() // In UTC
        const localDate = now.toLocaleDateString('en-US')
        // The display condition comes from Chat.config.json, so it's set per computer/folder
        const trialConfig = {
            ...initialSession.trialConfig,
            designSeed: seed,
            perceivedPartner: options.chat.perceivedPartner,
            actualPartner: options.chat.actualPartner,
            blockOrder: chooseBlockOrder(options.design.blockOrder)
        }

        try {
            sessionIdRef.current = await window.api.startSession({
                participantId, trialConfig, roundConfigs, sessionStart, localDate
            })
        dispatch({type: 'START', participantId, trialConfig, roundConfigs, sessionStart, localDate})
        } catch (err) {
            setSaveError((err as Error).message)
        }
        
    }
    const completeRound = (response: RoundResponse): void => {
        dispatch({ type: 'ROUND_COMPLETE', response})
        const id = sessionIdRef.current
        if (!id) {
            setSaveError('No active session, round not saved')
            return
        }
        window.api.saveRound(id, response).catch((err) => setSaveError(err.message))
    }
    // A practice round goes to rounds.jsonl like any other (its practice flag sets it apart), but
    // not into session.roundResponses: Task counts those for the round number, the block
    // boundaries and the total score, none of which practice may change
    const savePracticeRound = (response: RoundResponse): void => {
        const id = sessionIdRef.current
        if (!id) {
            setSaveError('No active session, practice round not saved')
            return
        }
        window.api.saveRound(id, response).catch((err) => setSaveError(err.message))
    }
    const completePractice = (): void => {
        dispatch({ type: 'PRACTICE_COMPLETE' })
    }
    const finishSession = (): void => {
        dispatch({ type: 'FINISH'})
        const id = sessionIdRef.current
        if (!id) {
            setSaveError('No active session, results file could not be written')
            return
        }
        window.api.terminateSession(id).catch((err) => setSaveError(err.message))
    }
    const completeInterlude = (): void => {
        dispatch({ type: 'INTERLUDE_COMPLETE' })
    }
    const completeBlock = (): void => {
        dispatch({ type: 'BLOCK_COMPLETE' })
    }
    const saveMessage = (message: ChatMessage): void => {
        const id = sessionIdRef.current
        if (!id) return setSaveError('No active session, message not saved')
        window.api.saveMessage(id, message).catch((err: Error) => setSaveError(err.message))
    }

    return (
        <SessionContext.Provider value={{session, startSession, completeRound, savePracticeRound, completePractice, finishSession, completeBlock, completeInterlude, saveMessage, saveError, setLiveTask, partnerName}}>
            {children}
        </SessionContext.Provider>
    )
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext)
  if (!context) throw new Error('useSession must be used inside <SessionProvider>')
  return context
}