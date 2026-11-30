import { http, HttpResponse } from 'msw'

type PollSession = {
  sid: string
  userId: string
  queue: string[]
  connected: boolean
  waiting?: { resolve: (response: Response) => void; timer: ReturnType<typeof setTimeout> }
  pingTimer?: ReturnType<typeof setTimeout>
  pongTimer?: ReturnType<typeof setTimeout>
  awaitingPong?: boolean
}
const sessions = new Map<string, PollSession>()
const pingInterval = import.meta.env.VITE_E2E === 'true' ? 1_000 : 25_000
const pingTimeout = import.meta.env.VITE_E2E === 'true' ? 2_000 : 20_000
const text = (value: string) =>
  new HttpResponse(value, {
    status: 200,
    headers: { 'content-type': 'text/plain; charset=UTF-8', 'cache-control': 'no-store' },
  })
function closeSession(session: PollSession, packet = '1') {
  clearTimeout(session.pingTimer)
  clearTimeout(session.pongTimer)
  if (session.waiting) {
    clearTimeout(session.waiting.timer)
    session.waiting.resolve(text(packet))
    session.waiting = undefined
  }
  sessions.delete(session.sid)
}
function schedulePing(session: PollSession) {
  clearTimeout(session.pingTimer)
  session.pingTimer = setTimeout(() => {
    if (!sessions.has(session.sid)) return
    session.awaitingPong = true
    send(session, '2')
    session.pongTimer = setTimeout(() => closeSession(session), pingTimeout)
  }, pingInterval)
}
function poll(session: PollSession): Promise<Response> {
  const packet = session.queue.shift()
  if (packet) return Promise.resolve(text(packet))
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      session.waiting = undefined
      resolve(text('6'))
    }, 20000)
    session.waiting = { resolve, timer }
  })
}
function send(session: PollSession, packet: string) {
  if (session.waiting) {
    clearTimeout(session.waiting.timer)
    const waiting = session.waiting
    session.waiting = undefined
    waiting.resolve(text(packet))
  } else session.queue.push(packet)
}

/** Engine.IO v4 polling packets carrying the Socket.IO event protocol. */
export const socketHandlers = [
  http.get('/socket.io/', ({ request }) => {
    const url = new URL(request.url)
    if (url.searchParams.get('EIO') !== '4' || url.searchParams.get('transport') !== 'polling')
      return HttpResponse.json({ message: 'Unsupported Socket.IO transport.' }, { status: 400 })
    let session: PollSession | undefined
    const sid = url.searchParams.get('sid')
    if (!sid) {
      session = {
        sid: crypto.randomUUID(),
        userId: url.searchParams.get('userId') ?? '',
        queue: [],
        connected: false,
      }
      sessions.set(session.sid, session)
      schedulePing(session)
      return text(
        `0${JSON.stringify({ sid: session.sid, upgrades: [], pingInterval, pingTimeout, maxPayload: 1000000 })}`
      )
    }
    session = sessions.get(sid)
    if (!session)
      return HttpResponse.json({ message: 'Unknown Socket.IO session.' }, { status: 400 })
    return poll(session)
  }),
  http.post('/socket.io/', async ({ request }) => {
    const url = new URL(request.url)
    const sid = url.searchParams.get('sid')
    const session = sid ? sessions.get(sid) : undefined
    if (!session)
      return HttpResponse.json({ message: 'Unknown Socket.IO session.' }, { status: 400 })
    const packet = await request.text()
    if (packet === '40' || packet.startsWith('40{')) {
      session.connected = true
      send(session, `40${JSON.stringify({ sid: session.sid })}`)
    } else if (packet === '1') closeSession(session)
    else if (packet === '3') {
      if (session.awaitingPong) {
        session.awaitingPong = false
        clearTimeout(session.pongTimer)
        schedulePing(session)
      }
    } else if (packet === '2') send(session, '3')
    return text('ok')
  }),
]

export function broadcastSocketEvent(event: string, payload: unknown) {
  const targetUser =
    payload && typeof payload === 'object' && 'userId' in payload
      ? String((payload as { userId: unknown }).userId)
      : undefined
  const frame = `42${JSON.stringify([event, payload])}`
  for (const session of sessions.values())
    if (session.connected && (!targetUser || session.userId === targetUser)) send(session, frame)
}

export function clearSocketSessions() {
  for (const session of [...sessions.values()]) closeSession(session)
}
