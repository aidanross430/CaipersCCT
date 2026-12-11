import { useEffect, useMemo, useState, type JSX } from 'react'
import { useSession } from '../state/SessionContext'
import { useOptions } from '../state/optionsContext'
import Round from '../components/Round'
import { buildPracticeRounds } from '../features/cct/design'
import { flipCard, startRound, stopRound, toRoundResponse, type RoundState } from '../features/cct/scoring'
import type { RoundResponse } from '../../../shared/types'

// The practice rounds, after the instructions and before the first block. Played solo (no chat),
// with the same board as the real rounds and a break screen between them like Task's (without a
// score). Each finished round is saved with practice: true, but kept out of session.roundResponses, so the real rounds still start at round 1 with a score of 0.
// The rounds themselves are hard-coded in design.ts (PRACTICE_LOSS_FLIPS)
export default function PracticePage(): JSX.Element | null {
  const { savePracticeRound, completePractice, setLiveTask } = useSession()
  const { design } = useOptions()
  const configs = useMemo(() => buildPracticeRounds(design), [design])

  // The practice rounds played so far. Kept here rather than in the session, see above
  const [responses, setResponses] = useState<RoundResponse[]>([])
  const [betweenRounds, setBetweenRounds] = useState(false)
  const roundNumber = responses.length
  const config = configs[roundNumber]
  const isLastRound = roundNumber === configs.length - 1
  const practiceScoreBefore = responses.at(-1)?.trialScore ?? 0

  const [round, setRound] = useState<RoundState | null>(() =>
    config ? startRound(config, performance.now()) : null
  )

  // Show the proctor the practice board too (Activity renders it for the practice phase).
  // No chat in practice, so its parts of the view are empty
  useEffect(() => {
    setLiveTask({
      round,
      betweenRounds,
      upcoming: null,
      chat: [],
      counts: { participant: 0, partner: 0 },
      limits: { min: null, max: null }
    })
  }, [setLiveTask, round, betweenRounds])
  useEffect(() => () => setLiveTask(null), [setLiveTask])

  if (!config) return null

  // The break before the next practice round, in the style of Task's, without a score
  if (betweenRounds) {
    // The round's clock starts on this click, which keeps the break out of the first flip's timing
    const handleStartRound = (): void => {
      setRound(startRound(config, performance.now()))
      setBetweenRounds(false)
    }
    return (
      <main className="trial between-rounds">
        <p className="get-ready">Get ready for practice round {roundNumber + 1}</p>
        <button className="btn-primary" type="button" onClick={handleStartRound} autoFocus>
          Start practice round {roundNumber + 1}
        </button>
      </main>
    )
  }

  // Same guard as Task: once a round is recorded, config moves on while `round` still holds the
  // finished one until the break ends, so it isn't shown or recorded twice (e.g. a double-click
  // on Next round)
  if (!round || round.config.roundIndex !== config.roundIndex) return null

  // Records the finished round, then shows the break (or, after the last round, moves on to the
  // first block's introduction)
  const handleRoundDone = (finished: RoundState): void => {
    const response = toRoundResponse(finished, practiceScoreBefore, 'solo', true)
    savePracticeRound(response)
    setResponses((r) => [...r, response])
    if (isLastRound) completePractice()
    else setBetweenRounds(true)
  }
  const handleFlip = (position: number, clickedAt: number): void => {
    setRound((r) => (r ? flipCard(r, position, clickedAt) : r))
  }
  const handleStop = (): void => {
    const stopped = stopRound(round)
    setRound(stopped)
    handleRoundDone(stopped)
  }

  return (
    <main className="trial trial-play">
      <div className="trial-badge">
        Practice round {roundNumber + 1} of {configs.length}
      </div>
      <div className="play-columns">
        <div className="play-board">
          <Round
            round={round}
            // Round labels its button "Finish" on the last round, which would wrongly suggest
            // the whole task is over, so practice always shows "Next round"
            isLastRound={false}
            onFlip={handleFlip}
            onStop={handleStop}
            onNext={() => handleRoundDone(round)}
          />
        </div>
      </div>
    </main>
  )
}
