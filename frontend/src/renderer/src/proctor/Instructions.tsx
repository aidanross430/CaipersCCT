import { useState, type FormEvent, type JSX } from 'react'
import { MAX_NAME_LENGTH } from '../../../shared/partner/protocol'

type InstructionsProps = {
  text: string // Options/proctor.md as written
  name: string // the proctor's name so far ('' before they've typed one)
  onDone: (name: string) => void // with the trimmed name
  doneLabel: string // "Start" when the app opens, "Back to the session" from the session screen
}

// The proctor's instructions: the human partner's copy of the advice the AI partner is given
// (situation.md, rules.md), and the name the participant will see them as. Shown when the app
// opens and from the session screen's Instructions button. Main keeps connecting in the
// background while it's open
export default function Instructions({
  text,
  name: initialName,
  onDone,
  doneLabel
}: InstructionsProps): JSX.Element {
  const [name, setName] = useState(initialName)
  const trimmed = name.trim()

  const handleSubmit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault() // stop the form from reloading the page
    if (trimmed !== '') onDone(trimmed)
  }

  return (
    <main className="welcome proctor-instructions">
      <h1>Instructions</h1>
      {parse(text).map((block, i) => {
        switch (block.kind) {
          case 'heading':
            return <h2 key={i}>{block.text}</h2>
          case 'paragraph':
            return <p key={i}>{block.text}</p>
          case 'list':
            return (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            )
        }
      })}
      <form className="actions" onSubmit={handleSubmit}>
        <label className="pid-field">
          Your name (the participant sees this as their partner&apos;s name)
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={MAX_NAME_LENGTH}
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button className="btn-primary" type="submit" disabled={trimmed === ''}>
          {doneLabel}
        </button>
      </form>
    </main>
  )
}

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }

// Just enough Markdown for proctor.md: "# " headings, "- " list items, and paragraphs separated
// by blank lines (lines within one are joined). HTML comments are dropped. Shown as text, never
// as HTML, so nothing in the file can run in the window
function parse(markdown: string): Block[] {
  const blocks: Block[] = []
  let paragraph: string[] = []
  const endParagraph = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
    paragraph = []
  }

  for (const raw of markdown.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '') {
      endParagraph()
    } else if (/^#+\s/.test(line)) {
      endParagraph()
      blocks.push({ kind: 'heading', text: line.replace(/^#+\s+/, '') })
    } else if (/^[-*]\s/.test(line)) {
      endParagraph()
      const last = blocks[blocks.length - 1]
      const item = line.replace(/^[-*]\s+/, '')
      if (last?.kind === 'list') last.items.push(item)
      else blocks.push({ kind: 'list', items: [item] })
    } else {
      paragraph.push(line)
    }
  }
  endParagraph()
  return blocks
}
