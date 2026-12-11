// Loads the Options/ folder next to the app: the design and chat configs and the prompt
// templates. Runs once at startup, in the main process (the renderer can't read files).
//
//  1. Any file missing from Options/ is copied in from the defaults bundled with the app,
//     so the first launch creates a complete, editable set
//  2. Every file is read and checked. All problems are collected, so a researcher can fix
//     everything in one go rather than one error per launch
//  3. If anything is wrong, loadOptions throws an OptionsError and the app refuses to start

import { constants } from 'fs'
import { access, copyFile, mkdir, readFile } from 'fs/promises'
import { createHash } from 'crypto'
import { join } from 'path'
import {
  ADVICE_CONDITIONS,
  BLOCK_ORDER_SETTINGS,
  DISPLAY_CONDITIONS,
  PARTNER_CONDITIONS,
  CONFIG_FILES,
  PROMPT_FILES,
  PROMPT_PLACEHOLDERS,
  type ChatConfig,
  type DesignConfig,
  type Options
} from '../shared/options'
import { isInt, isObject, show } from '../shared/check'
import { relayUrlProblem } from '../shared/partner/relay'

// Thrown when Options/ has problems. message lists every problem, one per line
export class OptionsError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('\n'))
    this.name = 'OptionsError'
  }
}

export async function loadOptions(optionsDir: string, defaultsDir: string): Promise<Options> {
  // 1. Fill in anything missing from the bundled defaults. Existing files are never touched
  await mkdir(optionsDir, { recursive: true })
  for (const file of [...Object.values(CONFIG_FILES), ...Object.values(PROMPT_FILES)]) {
    await copyIfMissing(join(defaultsDir, file), join(optionsDir, file))
  }

  // 2. Read and check everything, collecting problems as "File: problem"
  const problems: string[] = []
  const report = (file: string, found: string[]): void => {
    for (const p of found) problems.push(`${file}: ${p}`)
  }

  const design = await readJson(join(optionsDir, CONFIG_FILES.design))
  if (design.error) report(CONFIG_FILES.design, [design.error])
  else report(CONFIG_FILES.design, validateDesignConfig(design.value))

  const chat = await readJson(join(optionsDir, CONFIG_FILES.chat))
  if (chat.error) report(CONFIG_FILES.chat, [chat.error])
  else report(CONFIG_FILES.chat, validateChatConfig(chat.value))

  // style.md was split in two. Copying in the defaults above won't touch an old style.md, so
  // without this a researcher's edits to it would be silently ignored in favour of the default
  // style.ai.md. Refuse to start until they've been moved over
  if (await exists(join(optionsDir, RETIRED_STYLE_FILE))) {
    report(RETIRED_STYLE_FILE, [
      `has been split into ${PROMPT_FILES.styleHuman} (used when participants are told their partner is a person) ` +
        `and ${PROMPT_FILES.styleAi} (told it's an AI). Move any edits into those files, then delete ${RETIRED_STYLE_FILE}`
    ])
  }

  const prompts = {} as Options['prompts']
  for (const [key, file] of Object.entries(PROMPT_FILES) as [keyof Options['prompts'], string][]) {
    prompts[key] = await readFile(join(optionsDir, file), 'utf8')
    report(file, validateTemplate(prompts[key]))
  }

  // 3. Refuse to continue with a broken setup
  if (problems.length > 0) throw new OptionsError(problems)
  return {
    design: design.value as DesignConfig,
    chat: chat.value as ChatConfig,
    prompts
  }
}

// A short fingerprint of the options, stored in every session.json. Sessions with the same
// hash ran with identical settings and wording, which makes them easy to group in analysis
export function optionsHash(options: Options): string {
  return createHash('sha256').update(JSON.stringify(options)).digest('hex').slice(0, 12)
}

// The single style template from before the perceived-partner split
const RETIRED_STYLE_FILE = 'style.md'

async function exists(path: string): Promise<boolean> {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function copyIfMissing(from: string, to: string): Promise<void> {
  try {
    // COPYFILE_EXCL: fail rather than overwrite, so an edited file is never replaced
    await copyFile(from, to, constants.COPYFILE_EXCL)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  }
}

async function readJson(path: string): Promise<{ value?: unknown; error?: string }> {
  const text = await readFile(path, 'utf8')
  try {
    return { value: JSON.parse(text) }
  } catch (err) {
    return { error: `isn't valid JSON (${(err as Error).message})` }
  }
}

// ---------------------------------------------------------------------------------------
// Checks. Each takes whatever was in the file (unknown, since it's untrusted) and returns a
// list of problems in plain language; an empty list means it's fine
// ---------------------------------------------------------------------------------------

const DESIGN_KEYS = [
  'totalCards',
  'gainAmounts',
  'lossAmounts',
  'lossCardCounts',
  'repititionsPerConditionPerBlock',
  'numFillerRoundsPerBlock',
  'riggedLossCardWindow',
  'blockOrder'
]

export function validateDesignConfig(value: unknown): string[] {
  if (!isObject(value)) return ['must be a JSON object, { ... }']
  const problems = unknownKeys(value, DESIGN_KEYS)

  const {
    totalCards,
    gainAmounts,
    lossAmounts,
    lossCardCounts,
    repititionsPerConditionPerBlock,
    numFillerRoundsPerBlock,
    riggedLossCardWindow,
    blockOrder
  } = value

  if (!isInt(totalCards) || totalCards < 2) problems.push(`totalCards must be a whole number of at least 2 (got ${show(totalCards)})`)
  problems.push(...positiveList('gainAmounts', gainAmounts))
  problems.push(...positiveList('lossAmounts', lossAmounts))

  const countProblems = positiveList('lossCardCounts', lossCardCounts, true)
  problems.push(...countProblems)
  if (countProblems.length === 0 && isInt(totalCards)) {
    for (const count of lossCardCounts as number[]) {
      if (count >= totalCards) problems.push(`lossCardCounts: ${count} loss cards leaves no gain cards out of ${totalCards}`)
    }
  }

  if (!isInt(repititionsPerConditionPerBlock) || repititionsPerConditionPerBlock < 1) {
    problems.push(`repititionsPerCondition must be a whole number of at least 1 (got ${show(repititionsPerConditionPerBlock)})`)
  }

  if (!isInt(numFillerRoundsPerBlock) || numFillerRoundsPerBlock < 0) {
    problems.push(`numFillerRoundsPerBlock must be an integer, 0 or greater. (got ${show(numFillerRoundsPerBlock)})`)
  }

  // The window can't reach back past flip 1. The tightest round is the one with the most loss
  // cards: its loss can fall on flips 1 to (totalCards - mostLossCards + 1)
  if (!isInt(riggedLossCardWindow) || riggedLossCardWindow < 1) {
    problems.push(`riggedLossCardWindow must be a whole number of at least 1 (got ${show(riggedLossCardWindow)})`)
  } else if (countProblems.length === 0 && isInt(totalCards)) {
    const maxWindow = totalCards - Math.max(...(lossCardCounts as number[])) + 1
    if (riggedLossCardWindow > maxWindow) {
      problems.push(`riggedLossCardWindow can be at most ${maxWindow} with ${totalCards} cards and up to ${Math.max(...(lossCardCounts as number[]))} loss cards (got ${riggedLossCardWindow})`)
    }
  }

  if (!BLOCK_ORDER_SETTINGS.includes(blockOrder as never)) {
    problems.push(`blockOrder must be one of ${BLOCK_ORDER_SETTINGS.map((o) => `"${o}"`).join(', ')} (got ${show(blockOrder)})`)
  }

  return problems
}

const CHAT_KEYS = [
  'riskyFlips',
  'safeFlips',
  'adviceCondition',
  'perceivedPartner',
  'actualPartner',
  'personas',
  'greeting',
  'readDelayMs',
  'typingDelayMs',
  'typingMsPerChar',
  'relayUrl',
  'minMessagesPerRound',
  'maxMessagesPerRound'
]

export function validateChatConfig(value: unknown): string[] {
  if (!isObject(value)) return ['must be a JSON object, { ... }']
  const problems = unknownKeys(value, CHAT_KEYS)
  const {
    riskyFlips,
    safeFlips,
    adviceCondition,
    perceivedPartner,
    actualPartner,
    personas,
    greeting,
    readDelayMs,
    typingDelayMs,
    typingMsPerChar,
    relayUrl,
    minMessagesPerRound,
    maxMessagesPerRound
  } = value

  if (!isInt(riskyFlips) || riskyFlips < 0) problems.push(`riskyFlips must be a whole number of 0 or more (got ${show(riskyFlips)})`)
  if (!isInt(safeFlips) || safeFlips < 0) problems.push(`safeFlips must be a whole number of 0 or more (got ${show(safeFlips)})`)
  if (!ADVICE_CONDITIONS.includes(adviceCondition as never)) {
    problems.push(`adviceCondition must be one of ${ADVICE_CONDITIONS.map((c) => `"${c}"`).join(', ')} (got ${show(adviceCondition)})`)
  }
  // Who participants are told they're chatting with, and who actually replies. Independent,
  // so any combination is allowed
  if (!DISPLAY_CONDITIONS.includes(perceivedPartner as never)) {
    problems.push(`perceivedPartner must be one of ${DISPLAY_CONDITIONS.map((c) => `"${c}"`).join(', ')} (got ${show(perceivedPartner)})`)
  }
  if (!PARTNER_CONDITIONS.includes(actualPartner as never)) {
    problems.push(`actualPartner must be one of ${PARTNER_CONDITIONS.map((c) => `"${c}"`).join(', ')} (got ${show(actualPartner)})`)
  }

  if (!isObject(personas)) {
    problems.push('personas must be an object with "human" and "ai" entries')
  } else {
    problems.push(...unknownKeys(personas, ['human', 'ai'], 'personas.'))
    for (const which of ['human', 'ai']) {
      const persona = personas[which]
      if (!isObject(persona)) {
        problems.push(`personas.${which} is missing (it needs a "name" and an "avatar")`)
        continue
      }
      if (typeof persona.name !== 'string' || persona.name.trim() === '') problems.push(`personas.${which}.name must be some text`)
      if (typeof persona.avatar !== 'string' || persona.avatar.length < 1 || persona.avatar.length > 3) {
        problems.push(`personas.${which}.avatar must be 1 to 3 characters (it's shown in a small circle)`)
      }
    }
  }

  if (typeof greeting !== 'string') problems.push(`greeting must be text (got ${show(greeting)})`)
  problems.push(...delayRange('readDelayMs', readDelayMs))
  problems.push(...delayRange('typingDelayMs', typingDelayMs))
  // Optional: left out, the typing delay is random within typingDelayMs
  if (typingMsPerChar !== undefined && (typeof typingMsPerChar !== 'number' || !Number.isFinite(typingMsPerChar) || typingMsPerChar < 0)) {
    problems.push(`typingMsPerChar must be a number of 0 or more, milliseconds per character (got ${show(typingMsPerChar)})`)
  }

  // Both optional: left out means no minimum / no maximum
  const minProblems = messageCountsProblems('minMessagesPerRound', minMessagesPerRound)
  const maxProblems = messageCountsProblems('maxMessagesPerRound', maxMessagesPerRound)
  problems.push(...minProblems, ...maxProblems)
  // A maximum below the minimum would leave Stop disabled for the whole round
  if (isObject(minMessagesPerRound) && isObject(maxMessagesPerRound) && minProblems.length === 0 && maxProblems.length === 0) {
    for (const side of ['participant', 'partner']) {
      const min = minMessagesPerRound[side] as number
      const max = maxMessagesPerRound[side] as number
      if (max < min) problems.push(`maxMessagesPerRound.${side} (${max}) is below minMessagesPerRound.${side} (${min})`)
    }
  }

  // Only a student partner goes through the relay, so an LLM setup can leave relayUrl out or
  // empty. Anything that is filled in is still checked, so a typo doesn't wait to surface until
  // the condition is switched to "student"
  const RELAY_URL_EXAMPLE = '"wss://relay.example.org/v1"'
  if (relayUrl !== undefined && typeof relayUrl !== 'string') {
    problems.push(`relayUrl must be text, e.g. ${RELAY_URL_EXAMPLE} (got ${show(relayUrl)})`)
  } else if (relayUrl !== undefined && relayUrl.trim() !== '') {
    const problem = relayUrlProblem(relayUrl)
    if (problem) problems.push(`relayUrl ${problem}`)
  } else if (actualPartner === 'student') {
    problems.push(`relayUrl is needed when actualPartner is "student": the relay's address, e.g. ${RELAY_URL_EXAMPLE}`)
  }
  return problems
}

// Checks a prompt template: it must have some text besides comments, and only use known
// {{placeholders}}. Mirrors how prompt.ts fills templates
export function validateTemplate(template: string): string[] {
  const text = template.replace(/<!--[\s\S]*?-->/g, '')
  if (text.trim() === '') return ['is empty (comments don\'t count)']

  const problems: string[] = []
  const known: readonly string[] = PROMPT_PLACEHOLDERS
  for (const [, name] of text.matchAll(/\{\{(\w+)\}\}/g)) {
    if (!known.includes(name)) {
      problems.push(`uses {{${name}}}, which isn't a known placeholder. Known: ${PROMPT_PLACEHOLDERS.join(', ')}`)
    }
  }
  // Anything left that looks like a placeholder but isn't one, e.g. "{{ gainAmount}" or "{gainAmount}}"
  if (text.replace(/\{\{\w+\}\}/g, '').match(/\{\{|\}\}/)) {
    problems.push('has a malformed placeholder: write placeholders exactly like {{gainAmount}}')
  }
  return problems
}

// --- small helpers ---

// An optional { "participant": n, "partner": n } of whole numbers of 0 or more
function messageCountsProblems(name: string, v: unknown): string[] {
  if (v === undefined) return []
  if (!isObject(v)) return [`${name} must be an object, e.g. { "participant": 1, "partner": 1 } (got ${show(v)})`]
  const problems = unknownKeys(v, ['participant', 'partner'], `${name}.`)
  for (const side of ['participant', 'partner']) {
    if (!isInt(v[side]) || (v[side] as number) < 0) problems.push(`${name}.${side} must be a whole number of 0 or more (got ${show(v[side])})`)
  }
  return problems
}

// Unexpected keys are usually typos ("roundRigged"), which would otherwise be silently ignored
function unknownKeys(obj: Record<string, unknown>, allowed: string[], prefix = ''): string[] {
  return Object.keys(obj)
    .filter((k) => !allowed.includes(k))
    .map((k) => `unknown setting "${prefix}${k}" (expected: ${allowed.join(', ')})`)
}

function positiveList(name: string, v: unknown, wholeNumbers = false): string[] {
  if (!Array.isArray(v) || v.length === 0) return [`${name} must be a non-empty list, e.g. [10, 30] (got ${show(v)})`]
  const problems: string[] = []
  const valid = wholeNumbers ? (x: unknown) => isInt(x) && x > 0 : (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0
  if (!v.every(valid)) problems.push(`${name} must contain only ${wholeNumbers ? 'whole numbers' : 'numbers'} above 0 (got ${show(v)})`)
  // A repeated value silently runs that condition twice and unbalances the design
  if (new Set(v).size !== v.length) problems.push(`${name} lists the same value more than once (got ${show(v)})`)
  return problems
}

function delayRange(name: string, v: unknown): string[] {
  if (
    !Array.isArray(v) ||
    v.length !== 2 ||
    !v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0)
  ) {
    return [`${name} must be [min, max] in milliseconds, e.g. [600, 1500] (got ${show(v)})`]
  }
  return v[0] > v[1] ? [`${name}: min (${v[0]}) is larger than max (${v[1]})`] : []
}
