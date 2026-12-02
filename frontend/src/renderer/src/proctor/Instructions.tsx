import type { JSX } from 'react'

type InstructionsProps = {
  text: string // Options/proctor.md as written
  onDone: () => void
  doneLabel: string // "Start" when the app opens, "Back to the session" from the session screen
}

// The proctor's instructions: the human partner's copy of the advice the AI partner is given
// (situation.md, rules.md). Shown when the app opens and from the session screen's Instructions
// button. Main keeps connecting in the background while it's open
export default function Instructions({ text, onDone, doneLabel }: InstructionsProps): JSX.Element {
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
      <div className="actions">
        <button className="btn-primary" type="button" onClick={onDone} autoFocus>
          {doneLabel}
        </button>
      </div>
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
