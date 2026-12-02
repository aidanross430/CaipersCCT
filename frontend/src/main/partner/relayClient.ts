// The relay transport: a WebSocket *client* of the hosted relay (relay/), used in place of
// lanHost.ts when the proctor is on another network. Runs in main only (Node), for both apps:
//   createParticipantRelayLink   the participant app's ParticipantLink (index.ts swaps it in for
//                                createLanHost with no other changes)
//   createProctorRelayLink       the proctor client's ProctorLink (Phase 4)
// Both sit on one createRelayTransport, which owns the socket: hello, refusals, reconnecting,
// and the relay's 'peer' and 'data' frames. The links add the pairing rules on top, which are
// the same as lanHost's: the proctor sends a handshake, the participant answers welcome/rejected.
//
//   participant link ──┐                          ┌── proctor link
//                      ├─ transport ── relay ── transport ─┤
//   (pairing: answers) ┘   (hello, reconnect)     └ (pairing: asks)
import { createHash } from 'crypto'
import { WebSocket } from 'ws'
import { HEARTBEAT_INTERVAL_MS, MISSED_HEARTBEATS_BEFORE_DISCONNECT, type ParticipantLink,
  type PartnerStatus, type ProctorLink } from '../../shared/partner/link'
import { PROTOCOL_VERSION, type ProctorView, type ToParticipant, type ToProctor } from '../../shared/partner/protocol'
import { LAB_ROOM, MAX_FRAME_BYTES, RELAY_VERSION, parseFromRelay,
  type RefusedReason, type ToRelay } from '../../shared/partner/relay'
import { parseToParticipant, parseToProctor } from '../../shared/partner/validate'


export type RelayClientOptions = {
  url: string                         // wss://<host>/v1, from Options/relay.json
  token: string                       // the lab access token, from relay-key.txt. Main only
  onProblem?: (problem: string) => void  // refusals, bad frames, dropped connections
  backoffMs?: readonly number[]       // default RECONNECT_BACKOFF_MS; tests shorten it
  heartbeatMs?: number                // default HEARTBEAT_INTERVAL_MS; tests shorten it
}

// Waits between reconnect attempts. The last value repeats until a connection holds.
// The first is short because most drops are Cloud Run's 60-minute cut or a redeploy
export const RECONNECT_BACKOFF_MS = [1_000, 2_000, 5_000, 10_000] as const

// --- transport ---

// What the transport is doing. The links turn this into PartnerStatus
export type TransportState =
  | { state: 'connecting' }
  | { state: 'ready'; room: string; peerPresent: boolean }   // hello accepted
  | { state: 'retrying'; reason: string; inMs: number }       // dropped or refused; will retry
  | { state: 'stopped'; reason: string }                     // won't retry: needs a person to fix

export type TransportOptions = RelayClientOptions &
  (
    | { role: 'participant' }          // always opens LAB_ROOM, with labClaim(token)
    | { role: 'proctor'; room: string } // LAB_ROOM (main/proctor.ts)
  )

export type RelayTransport = {
  send: (payload: string) => void      // one protocol.ts message as JSON text. Dropped unless ready
  onData: (cb: (payload: string) => void) => () => void      // unsubscribe functions, as in link.ts
  onPeer: (cb: (state: 'joined' | 'left') => void) => () => void
  onState: (cb: (state: TransportState) => void) => () => void
  close: () => void                    // stops reconnecting for good
}

type Next = 
  | { then: 'now' } // reconnect immediately
  | { then: 'retry', reason: string } // back off first then reconnect
  | { then: 'stop', reason: string }  // don't reconnect


export function createRelayTransport(options: TransportOptions): RelayTransport {
  const {
    url, token, onProblem = () => {},
    backoffMs = RECONNECT_BACKOFF_MS, heartbeatMs = HEARTBEAT_INTERVAL_MS
  } = options

  // The lab's fixed room, and a claim that's the same on every launch, so a participant app
  // restarted after a crash reclaims the room instead of being refused 'room-taken' for the
  // relay's grace period
  const room = options.role === 'participant' ? LAB_ROOM : options.room
  const claim = options.role === 'participant' ? labClaim(token) : null

  const dataListeners = new Set<(payload: string) => void>()
  const peerListeners = new Set<(state: 'joined' | 'left') => void>()
  const stateListeners = new Set<(state: TransportState) => void>()

  let socket: WebSocket | null = null
  let ready = false          // true between 'ready' and this socket closing
  let attempt = 0            // retries since the last 'ready': indexes backoffMs
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let closed = false

  const setState = (s: TransportState): void => stateListeners.forEach((cb) => cb(s))

  // The hello
  function hello(): ToRelay {
    const base = { type: 'hello', relayVersion: RELAY_VERSION, room, token } as const
    return claim === null ? { ...base, role: 'proctor' } : { ...base, role: 'participant', claim }
  }

  // Connecting to the relay
  function connect(): void {
    if (closed) return
    setState({ state: 'connecting' })
    const ws = new WebSocket(url, { maxPayload: MAX_FRAME_BYTES })
    socket = ws
    let next: Next = { then: 'retry', reason: 'Lost the connection to the relay' }

    // Dead-relay watchdog: the relay pings every heartbeatMs; silence for 3 intervals = gone
    let silence: ReturnType<typeof setTimeout> | undefined
    const feed = (): void => {
      clearTimeout(silence)
      silence = setTimeout(() => ws.terminate(), heartbeatMs * (MISSED_HEARTBEATS_BEFORE_DISCONNECT + 1))
    }

    ws.on('open', () => {
      feed()
      ws.send(JSON.stringify(hello()))
    })
    ws.on('ping', feed)                      // ws sends the pong itself
    ws.on('message', (data) => {
      feed()
      const result = handleFrame(String(data))
      if (result) {
        next = result
        ws.close()
      }
    })
    ws.on('error', (err) => onProblem(`Relay connection error: ${err.message}`))  // 'close' follows
    ws.on('close', () => {
      clearTimeout(silence)
      ready = false
      if (!closed) afterClose(next)
    })

    // For parsing messages sent to/from the relay
    function handleFrame(raw: string): Next | null {
      const result = parseFromRelay(raw)
      if (!result.ok) {
        onProblem(`Bad frame from the relay: ${result.problem}`)
        return null
      }
      const frame = result.message
      // What type of frame is being recieved?
      switch (frame.type) {
        case 'ready':
          ready = true
          attempt = 0
          setState({ state: 'ready', room, peerPresent: frame.peerPresent })
          return null
        case 'peer':
          peerListeners.forEach((cb) => cb(frame.state))
          return null
        case 'data':
          dataListeners.forEach((cb) => cb(frame.payload))   // the link parses the payload
          return null
        case 'refused':
          return onRefused(frame.reason, frame.detail)
      }
    }

    // Handles which retry logic to use when the relay is refusing a frame from this client
    function onRefused(reason: RefusedReason, detail: string): Next {
      onProblem(`The relay refused this app (${reason}): ${detail}`)
      // Might fix itself: the participant comes back, a room frees up
      if (reason === 'no-such-room' || reason === 'server-full') return { then: 'retry', reason: detail }
      // bad-token, version-mismatch, bad-hello, or room-taken (LAB_ROOM held under another claim,
      // e.g. a participant app on a different lab key): retrying can't help
      return { then: 'stop', reason: detail }
    }

    // how the behavior for after a connection closes is actually defined
    function afterClose(next: Next): void {
      if (next.then === 'stop') return setState({ state: 'stopped', reason: next.reason })
      if (next.then === 'now') return connect()
      // tries to iterate the backoff to make it progressively longer if it can
      const inMs = backoffMs[Math.min(attempt++, backoffMs.length - 1)] ?? 1_000
      setState({ state: 'retrying', reason: next.reason, inMs })
      retryTimer = setTimeout(connect, inMs)
    }
  }

  // Start the connection
  connect()

  return {
    send: (payload) => {
      if (ready && socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'data', payload }))
      }
    },
    
    onData: (cb) => { dataListeners.add(cb); return () => dataListeners.delete(cb) },
    onPeer: (cb) => { peerListeners.add(cb); return () => peerListeners.delete(cb) },
    onState: (cb) => { stateListeners.add(cb); return () => stateListeners.delete(cb) },

    close: () => {
      closed = true
      clearTimeout(retryTimer)
      socket?.close(1000) // so the relay can tell the peer that you left
    }
  }
}


// The participant's room claim, derived from the lab token so it's the same on every launch and
// every machine with this key. Any participant app with the key can therefore take over LAB_ROOM,
// which is fine with one session at a time; the key already keeps everyone else out. Hashed so
// the token itself never doubles as the claim
function labClaim(token: string): string {
  return createHash('sha256').update(`caipers-room-claim:${token}`).digest('hex')
}

// Same contract as createLanHost: index.ts gets a ParticipantLink and never knows the difference
export function createParticipantRelayLink(options: RelayClientOptions): ParticipantLink {
  const { onProblem = () => {} } = options
  const transport = createRelayTransport({ ...options, role: 'participant' })

  const messageListeners = new Set<(message: ToParticipant) => void>()
  const statusListeners = new Set<(status: PartnerStatus) => void>()
  let room: string | null = null              // from 'ready'; shown on the Welcome page
  let paired = false                          // the current proctor has handshaken
  let lastView: ProctorView | null = null     // what a newly paired proctor gets first

  const emit = (s: PartnerStatus): void => statusListeners.forEach((cb) => cb(s))
  const showWaiting = (): void => {
    if (room) emit({ state: 'waiting', join: { url: options.url, code: room } })
  }
  const sendTo = (m: ToProctor): void => transport.send(JSON.stringify(m))

  // update status according to transport state
  transport.onState((s) => {
    if (s.state === 'ready') {
      room = s.room
      paired = false
      showWaiting()
    } else if (s.state === 'retrying' || s.state === 'stopped') {
      paired = false
      emit({ state: 'disconnected', reason: s.reason })
    }
  })

  // reactions to peer events (peer joins or exits)
  transport.onPeer((state) => {
    if (!paired) return
    paired = false
    if (state === 'left') emit({ state: 'disconnected', reason: 'The proctor disconnected' })
    showWaiting()
  })

  // handling data sent from the peer
  transport.onData((payload) => {
    const result = parseToParticipant(payload)
    if (!result.ok) return onProblem(`Bad message from the proctor: ${result.problem}`)

    const message = result.message
    
    // This block handles the different types of incoming messages
    if (message.type === 'handshake') {
      // Skip on an already paired client
      if (paired) return
      if (message.version !== PROTOCOL_VERSION) {
        return sendTo({
          type: 'rejected',
          reason: `Proctor and participant client protocol version mismatch. Proctor is using ${message.version}, while this client is using ${PROTOCOL_VERSION}`
        })
      }
      paired = true
      sendTo({
        type: 'welcome'
      })
      if (lastView) sendTo({ type: 'view', view: lastView })
        emit({ state: 'connected' })
        return
      }
    // handles message types 'chat' and 'typing'
    if (paired) messageListeners.forEach((cb) => cb(message))
  })

  return {
    send: (message) => {
      if (message.type === 'view') lastView = message.view
      if (paired) sendTo(message)       // dropped otherwise: the next view catches them up
    },
    onMessage: (cb) => { messageListeners.add(cb); return () => messageListeners.delete(cb) },
    onStatus: (cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb) },
    close: () => transport.close()
  }
}

// --- proctor link (Phase 4) ---

export type ProctorRelayLinkOptions = RelayClientOptions & {
  room: string                           // the code the proctor typed, already checked by isRoomCode
  // Called once when the link gives up for good: rejected by the participant (version mismatch),
  // or the transport stopped (bad key, relay version). main/proctor.ts then goes back to code
  // entry and shows the reason. Not called for drops it will retry, or for close()
  onEnded?: (reason: string) => void
}

// The proctor side: the mirror image of createParticipantRelayLink. It asks (handshake); the
// participant answers (welcome / rejected)
export function createProctorRelayLink(options: ProctorRelayLinkOptions): ProctorLink {
  const { room, onProblem = () => {}, onEnded = () => {} } = options
  const transport = createRelayTransport({ ...options, role: 'proctor', room })

  const messageListeners = new Set<(message: ToProctor) => void>()
  const statusListeners = new Set<(status: PartnerStatus) => void>()
  let paired = false      // 'welcome' received from the current participant socket
  let ended = false       // gave up for good (end) or closed: ignore everything after

  const emit = (s: PartnerStatus): void => {
    if (!ended) statusListeners.forEach((cb) => cb(s))
  }
  const showWaiting = (): void => emit({ state: 'waiting', join: { url: options.url, code: room } })
  const sendTo = (m: ToParticipant): void => transport.send(JSON.stringify(m))
  // The code is still required by validate.ts, though the relay already matched the room
  const handshake = (): void => sendTo({ type: 'handshake', version: PROTOCOL_VERSION, code: room })

  // Gives up for good: the reason goes to the status and to main, which returns to code entry
  const end = (reason: string): void => {
    if (ended) return
    emit({ state: 'disconnected', reason })
    ended = true
    paired = false
    transport.close()
    onEnded(reason)
  }

  // update status according to transport state
  transport.onState((s) => {
    if (ended) return
    if (s.state === 'ready') {
      paired = false
      showWaiting()
      // A participant socket is already in the room: ask now. Otherwise wait for 'peer joined'
      if (s.peerPresent) handshake()
    } else if (s.state === 'retrying') {
      // Includes no-such-room: the participant may not have opened the app yet, so keep
      // trying rather than going back to code entry
      paired = false
      emit({ state: 'disconnected', reason: s.reason })
    } else if (s.state === 'stopped') {
      end(s.reason) // bad key, relay version: retrying can't help
    }
  })

  // reactions to peer events (participant joins or exits)
  transport.onPeer((state) => {
    if (ended) return
    if (state === 'joined') {
      // A new participant socket (e.g. their app reconnected): it hasn't welcomed us yet
      if (paired) {
        paired = false
        showWaiting()
      }
      handshake()
      return
    }
    if (!paired) return
    paired = false
    emit({ state: 'disconnected', reason: 'The participant disconnected' })
    // The room stays open for them; they reclaim it with their claim
    showWaiting()
  })

  // handling data sent from the participant
  transport.onData((payload) => {
    if (ended) return
    const result = parseToProctor(payload)
    if (!result.ok) return onProblem(`Bad message from the participant: ${result.problem}`)

    const message = result.message
    switch (message.type) {
      case 'welcome':
        if (paired) return
        paired = true
        emit({ state: 'connected' })
        return
      case 'rejected':
        // The participant refused (protocol version): retrying would only be refused again
        onProblem(`The participant app refused this proctor: ${message.reason}`)
        end(message.reason)
        return
      case 'view':
        if (paired) messageListeners.forEach((cb) => cb(message))
        return
    }
  })

  return {
    send: (message) => {
      // Chat and typing only; the handshake is this link's job
      if (paired && message.type !== 'handshake') sendTo(message)
    },
    onMessage: (cb) => { messageListeners.add(cb); return () => messageListeners.delete(cb) },
    onStatus: (cb) => { statusListeners.add(cb); return () => statusListeners.delete(cb) },
    close: () => {
      // The proctor chose to leave: no onEnded, and no status after this
      ended = true
      paired = false
      transport.close()
    }
  }
}
