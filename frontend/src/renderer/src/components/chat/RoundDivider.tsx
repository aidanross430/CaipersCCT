import type { JSX } from 'react'

// The "Round 3" line in the chat. Where they go is chatTimeline's job
export default function RoundDivider({ roundIndex }: { roundIndex: number }): JSX.Element {
  return <p className="round-divider">Round {roundIndex + 1}</p>
}
