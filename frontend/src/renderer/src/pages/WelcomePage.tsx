import { useRef, useState, type FormEvent, type JSX } from 'react'
import { useSession } from '../state/SessionContext'
import SessionCode from '../features/partner/SessionCode'

// Pictures for the welcome pages live in src/renderer/src/assets/welcome/. Import each one by
// name: the build fails if a file is renamed or missing, so a page can't silently lose its picture
import gameStartImg from '../assets/welcome/1-game-start.png'
import gameInProgressImg from '../assets/welcome/2-game-in-progress.png'
import gameOverImg from '../assets/welcome/3-game-complete.png'
import gameWinImg from '../assets/welcome/4-game-win.png'

// One screen of the welcome flow. Add, remove or reorder entries in WELCOME_PAGES to change the
// pages the participant steps through. The last page also gets the participant ID field and the
// Begin button; every earlier page gets Next. Every page after the first gets Back.
type WelcomePageContent = () => JSX.Element

function RulesPage(): JSX.Element {
  return (
    <>
      <p>
        In this game, you will be shown a set of 32 face-down cards. You will turn the cards over
        one at a time by clicking on them. Your goal is to have as many points as possible by the
        end of the game. Here is a quick summary of the rules:
      </p>
      <ol>
        <li>
          Most cards are gain cards. Each gain card you turn over adds points to your score for the
          round. The number of points for each gain card is listed at the top of your screen.
        </li>
        <li>
          Some cards are loss cards. If you turn over a loss card, the points listed at the top of
          your screen are taken away from your score, and the round ends right away.
        </li>
        <li>
          You can stop turning over cards at any time by clicking &quot;Stop and keep points.&quot;
          You keep the points you have earned in that round.
        </li>
      </ol>
      <p>
        The number of loss cards and the points gained or lost for each card change from round to
        round. Decide how many cards to turn over based on how much each card is worth, how likely
        you are to turn over a loss card, and how many points a loss card will take away.
      </p>
    </>
  )
}

// Text on the left, one picture on the right (stacks on narrow windows; see .welcome-split)
function SecondPage(): JSX.Element {
  return (
    <div className="welcome-split">
      <div className="welcome-split-text">
        <ul>
          <li>
            Every new round starts on a fresh board with no cards flipped over.
          </li>
          <li>
            Important round information, such as the point values of each card and how many loss
             cards are in this round, can be seen on the banner above the game board.
          </li>
          <li>
            To flip over a card, click the '?' card back.
          </li>
        </ul>
      </div>
      <figure className="welcome-split-image">
        <img src={gameStartImg} alt="The card game at the start of a round" />
      </figure>
    </div>
  )
}

function ThirdPage(): JSX.Element {
  return (
    <div className='welcome-split'>
      <div className='welcome-split-text'>
        <ul>
          <li>
            Each card you flip will be either a gain card or a loss card.
          </li>
          <li>
            Each gain card will add a small number of points to your total score.
          </li>
          <li>
            You can chose to continue flipping cards, or stop the round and cash in your
             points with the 'Stop and keep points' button.
          </li>
        </ul>
      </div>
      <div className='welcome-split-image'>
        <img src={gameInProgressImg} alt="The card game in the middle of a round" />
      </div>
    </div>
  )
}

function FourthPage(): JSX.Element {
  return (
    <div className='welcome-split'>
      <div className='welcome-split-text'>
        <ul>
          <li>
            If you flip over a loss card, the round is automatically over and that amount of points
             will be removed from your score.
          </li>
          <li>
            Your goal is to end with the highest possible score.
          </li>
        </ul>
      </div>
      <div className='welcome-split-image'>
        <img src={gameOverImg} alt="The card game ends with a loss card." />
      </div>
    </div>
  )
}

function FifthPage(): JSX.Element {
  return (
    <div className='welcome-split'>
      <div className='welcome-split-text'>
        <ul>
          <li>
            It is also possible that you flip over all of the gain cards in the round.
          </li>
          <li>
            If this happens the round ends with your win, and no points will be deducted.
          </li>
          <li>
            The game will start with two practice rounds to learn the task.
          </li>
        </ul>
      </div>
      <div className='welcome-split-image'>
        <img src={gameWinImg} alt="The user wins by flipping over all gain cards." />
      </div>
    </div>
  )
}

const WELCOME_PAGES: WelcomePageContent[] = [RulesPage, SecondPage, ThirdPage, FourthPage, FifthPage]

// Instructions for the hot CCT, plus the participant ID field that starts the session
export default function WelcomePage(): JSX.Element {
  const { startSession } = useSession()
  const [pageIndex, setPageIndex] = useState(0)
  // Kept here, not in the page, so it survives stepping Back and Next
  const [participantId, setParticipantId] = useState('')
  const trimmedId = participantId.trim()

  const isFirst = pageIndex === 0
  const isLast = pageIndex === WELCOME_PAGES.length - 1
  const Page = WELCOME_PAGES[pageIndex]

  // The page content scrolls inside its own box (the footer stays put), so reset that box,
  // not the window: a long page would otherwise open where the last one was scrolled to
  const bodyRef = useRef<HTMLDivElement>(null)
  const goTo = (index: number): void => {
    setPageIndex(index)
    bodyRef.current?.scrollTo(0, 0)
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault() // stop the form from reloading the page
    if (!isLast) goTo(pageIndex + 1)
    else if (trimmedId) startSession(trimmedId)
  }

  return (
    <main className="welcome welcome-flow">
      <div className="welcome-body" ref={bodyRef}>
        <h1>Card Game</h1>
        <Page />
      </div>

      {/* Pinned to the bottom of the window on every page */}
      <footer className="welcome-footer">
        <form className="actions" onSubmit={handleSubmit}>
          {/* Always mounted, so the connection status stays visible on every page */}
          <SessionCode />
          {!isFirst && (
            <button className="btn-secondary" type="button" onClick={() => goTo(pageIndex - 1)}>
              Back
            </button>
          )}
          {isLast ? (
            <>
              <label className="pid-field">
                Participant ID
                <input
                  value={participantId}
                  onChange={(e) => setParticipantId(e.target.value)}
                  autoFocus
                  autoComplete="off"
                />
              </label>
              <button className="btn-primary" type="submit" disabled={!trimmedId}>
                Begin
              </button>
            </>
          ) : (
            <button className="btn-primary" type="submit">
              Next
            </button>
          )}
        </form>
        {WELCOME_PAGES.length > 1 && (
          <p className="welcome-page-count">
            Page {pageIndex + 1} of {WELCOME_PAGES.length}
          </p>
        )}
      </footer>
    </main>
  )
}
