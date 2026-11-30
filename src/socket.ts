import { io, type Socket } from 'socket.io-client'

let socket: Socket | null = null
let activeUserId: string | null = null
let initialized = false

/** One Socket.IO connection per current browser session, reused across React effect replays. */
export function getMarketplaceSocket(userId?: string) {
  const nextUserId = userId ?? null
  if (socket && initialized && activeUserId === nextUserId) return socket

  socket?.removeAllListeners()
  socket?.io.removeAllListeners()
  socket?.disconnect()

  activeUserId = nextUserId
  initialized = true
  socket = io(window.location.origin, {
    path: '/socket.io/',
    transports: ['polling'],
    upgrade: false,
    query: { userId: nextUserId ?? '' },
    reconnection: true,
    reconnectionAttempts: 8,
    reconnectionDelay: 1_000,
    reconnectionDelayMax: 5_000,
    timeout: 10_000,
  })
  return socket
}
