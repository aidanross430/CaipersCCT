import { type JSX } from 'react';
import { useSession } from '../state/SessionContext';

// Images for the advised block instructions.
import gameChatboxImg from '../assets/welcome/5-game-chatbox.png'

// Shown before each block: introduces the block about to start (session.block), so the text
// fits either block order. Before the first block nothing has been played yet
export default function InterludePage(): JSX.Element {
    const { session, completeInterlude } = useSession()
    const isFirstBlock = session.roundResponses.length === 0
    const advised = session.block === 'advised'
    // Who the participant is told they're chatting with, not who they actually are
    const perceivedHuman = session.trialConfig.perceivedPartner === 'human'

    // The block's instructions, the same in both layouts below
    const text = (
        <>
            <p>
            {isFirstBlock
                ? "Let's begin! "
                : "You're halfway done! For the second half, the card game's rules will remain the same. "}
            {advised
                ? perceivedHuman
                    ? 'Before each round you will be allowed to chat with your partner to strategize.'
                    : 'Before each round you will be allowed to chat with an AI assistant to strategize.'
                : 'In this half you will play on your own, without a chat partner.'}
            </p>
            {advised && (
                <ul>
                    <li>
                        You are encouraged to discuss with {perceivedHuman ? 'your partner' : 'the AI assistant'} each
                        round to find out how many cards you should flip over to maximize your points.
                    </li>
                    <li>
                        You can interact with your partner through the chatbox on the right.
                    </li>
                    <li>
                        Keep in mind, you can only send a maximum of 6 messages per round.
                    </li>
                </ul>
            )}
        </>
    )

    return (
        <main className='welcome'>
            <h1>{advised ? 'Advice' : 'Solo'}</h1>
            {/* Advice block: text beside a picture of the chatbox. Solo block: just the text */}
            {advised ? (
                <div className='welcome-split'>
                    <div className='welcome-split-text'>{text}</div>
                    <figure className='welcome-split-image'>
                        <img src={gameChatboxImg} alt="An image of the game board with the chatbox on the side." />
                    </figure>
                </div>
            ) : (
                text
            )}

            <div className='actions'>
                <button className="btn-primary" type="button" onClick={completeInterlude} autoFocus>
                    Continue
                </button>
            </div>
        </main>
    )
}