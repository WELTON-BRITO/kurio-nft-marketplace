import { http, HttpResponse } from 'msw'
import { setupWorker } from 'msw/browser'
import { featuredCollections, nfts } from './fixtures'
import { nftCategories } from './domain'
import {
  marketplaceHandlers,
  invalidateSession,
  networkFault,
  nftSnapshot,
  pauseForScenario,
  setSession,
} from './mockMarketplace'
import { socketHandlers } from './mockSocket'

const PAGE_SIZE = 3
type MarketplaceUser = {
  id: string
  username: string
  displayName: string
  email: string
  ensName: string
  walletAlias: string
  avatar?: string
}
const sessionKey = 'kurio-user-session'
const profilesKey = 'kurio-user-profiles'
const favoritesKey = 'kurio-user-favorites'
const passwordKey = 'kurio-user-password-digests'
function profiles(): MarketplaceUser[] {
  const stored = localStorage.getItem(profilesKey)
  if (stored) {
    const users = JSON.parse(stored) as Partial<MarketplaceUser>[]
    const normalized = users.map((user) => ({
      id: user.id ?? `user-${crypto.randomUUID()}`,
      username: user.username ?? user.email?.split('@')[0] ?? 'colecionador',
      displayName: user.displayName ?? user.username ?? 'Colecionador',
      email: user.email ?? '',
      ensName: user.ensName ?? `${user.username ?? 'colecionador'}.eth`,
      walletAlias: user.walletAlias ?? 'Carteira principal',
      avatar: user.avatar,
    }))
    storeProfiles(normalized)
    return normalized
  }
  return [
    {
      id: 'user-alex',
      username: 'alexmorgan',
      displayName: 'Alex Morgan',
      email: 'alex.morgan@email.com',
      ensName: 'alexmorgan.eth',
      walletAlias: 'Carteira principal',
    },
    {
      id: 'user-marina',
      username: 'marinasilva',
      displayName: 'Marina Silva',
      email: 'marina.silva@email.com',
      ensName: 'marinasilva.eth',
      walletAlias: 'Carteira principal',
    },
  ]
}
function storeProfiles(users: MarketplaceUser[]) {
  localStorage.setItem(profilesKey, JSON.stringify(users))
}
function sessionResponse() {
  const id = localStorage.getItem(sessionKey)
  const expires = Number(localStorage.getItem('kurio-user-session-expires') ?? 0)
  if (id && expires && Date.now() > expires) invalidateSession()
  const activeId = localStorage.getItem(sessionKey)
  const user = profiles().find((item) => item.id === activeId)
  return user ? { authenticated: true, user } : { authenticated: false }
}
function favoriteStore(): Record<string, string[]> {
  try {
    return JSON.parse(localStorage.getItem(favoritesKey) ?? '{}') as Record<string, string[]>
  } catch {
    return {}
  }
}
function favoriteResponse() {
  const session = sessionResponse()
  return session.authenticated && session.user
    ? { userId: session.user.id, ids: favoriteStore()[session.user.id] ?? [] }
    : null
}
async function passwordDigest(password: string) {
  const bytes = new TextEncoder().encode(`kurio-account-v1:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}
function passwordStore() {
  try {
    return JSON.parse(localStorage.getItem(passwordKey) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

export const worker = setupWorker(
  http.get('/api/session', () => HttpResponse.json(sessionResponse())),
  http.post('/api/session/login', async ({ request }) => {
    const body = (await request.json()) as { email?: string; password?: string }
    if (!body.email || !body.password)
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Informe e-mail e senha.' },
        { status: 400 }
      )
    const user = profiles().find((item) => item.email.toLowerCase() === body.email!.toLowerCase())
    if (!user)
      return HttpResponse.json(
        {
          code: 'INVALID_CREDENTIALS',
          message: 'Conta não encontrada. Crie uma conta para continuar.',
        },
        { status: 401 }
      )
    const hashes = passwordStore()
    const expected =
      hashes[user.id] ?? '77be483b335a7fd2b098ebff66f4faa7bd9d3ffc87285f978d8e8999f6e1bc9d'
    if ((await passwordDigest(body.password)) !== expected)
      return HttpResponse.json(
        { code: 'INVALID_CREDENTIALS', message: 'E-mail ou senha incorretos.' },
        { status: 401 }
      )
    setSession(user.id, request)
    return HttpResponse.json({ authenticated: true, user })
  }),
  http.post('/api/session/register', async ({ request }) => {
    const body = (await request.json()) as { email?: string; password?: string; username?: string }
    if (!body.email || !body.password || !body.username)
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Preencha todos os campos.' },
        { status: 400 }
      )
    const users = profiles()
    if (users.some((item) => item.email.toLowerCase() === body.email!.toLowerCase()))
      return HttpResponse.json(
        { code: 'CONFLICT', message: 'Este e-mail já possui uma conta.' },
        { status: 409 }
      )
    const username = body.username.trim()
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim()) ||
      !/^[a-zA-Z0-9_]{3,30}$/.test(username) ||
      body.password.length < 8
    )
      return HttpResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Revise o e-mail, nome de usuário e senha (mínimo de 8 caracteres).',
        },
        { status: 422 }
      )
    if (users.some((item) => item.username.toLowerCase() === username.toLowerCase()))
      return HttpResponse.json(
        { code: 'CONFLICT', message: 'Este nome de usuário já está em uso.' },
        { status: 409 }
      )
    const user: MarketplaceUser = {
      id: `user-${crypto.randomUUID()}`,
      username,
      displayName: username,
      email: body.email.trim(),
      ensName: `${username}.eth`,
      walletAlias: 'Carteira principal',
    }
    users.push(user)
    storeProfiles(users)
    const hashes = passwordStore()
    hashes[user.id] = await passwordDigest(body.password)
    localStorage.setItem(passwordKey, JSON.stringify(hashes))
    setSession(user.id, request)
    return HttpResponse.json({ authenticated: true, user }, { status: 201 })
  }),
  http.post('/api/session/logout', () => {
    invalidateSession()
    return HttpResponse.json({ authenticated: false })
  }),
  http.get('/api/profile', () => {
    const response = sessionResponse()
    return response.authenticated
      ? HttpResponse.json(response.user)
      : HttpResponse.json(
          { code: 'UNAUTHORIZED', message: 'Faça login para continuar.' },
          { status: 401 }
        )
  }),
  http.put('/api/profile', async ({ request }) => {
    const response = sessionResponse()
    if (!response.authenticated || !response.user)
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Faça login para continuar.' },
        { status: 401 }
      )
    const body = (await request.json()) as {
      displayName?: string
      username?: string
      email?: string
      ensName?: string
      walletAlias?: string
      avatar?: string
      currentPassword?: string
      newPassword?: string
      confirmPassword?: string
    }
    const fieldErrors: Record<string, string> = {}
    const displayName = body.displayName?.trim() ?? ''
    const username = body.username?.trim() ?? ''
    const email = body.email?.trim() ?? ''
    const ensName = body.ensName?.trim() ?? ''
    const walletAlias = body.walletAlias?.trim() ?? ''
    if (!displayName) fieldErrors.displayName = 'Informe seu nome de exibição.'
    else if (displayName.length > 50) fieldErrors.displayName = 'Use no máximo 50 caracteres.'
    if (!username) fieldErrors.username = 'Informe seu nome de usuário.'
    else if (!/^[a-zA-Z0-9_]{3,30}$/.test(username))
      fieldErrors.username = 'Use de 3 a 30 letras, números ou sublinhados.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fieldErrors.email = 'Informe um e-mail válido.'
    if (!ensName) fieldErrors.ensName = 'Informe seu nome ENS.'
    if (!walletAlias) fieldErrors.walletAlias = 'Informe o apelido da carteira.'
    const users = profiles()
    if (
      users.some(
        (item) =>
          item.id !== response.user!.id && item.username.toLowerCase() === username.toLowerCase()
      )
    )
      fieldErrors.username = 'Este nome de usuário já está em uso.'
    if (
      users.some(
        (item) => item.id !== response.user!.id && item.email.toLowerCase() === email.toLowerCase()
      )
    )
      fieldErrors.email = 'Este e-mail já está em uso.'
    const passwordChange = Boolean(body.currentPassword || body.newPassword || body.confirmPassword)
    if (passwordChange) {
      const hashes = passwordStore()
      const expected =
        hashes[response.user.id] ??
        '77be483b335a7fd2b098ebff66f4faa7bd9d3ffc87285f978d8e8999f6e1bc9d'
      if ((await passwordDigest(body.currentPassword ?? '')) !== expected)
        fieldErrors.currentPassword = 'A senha atual está incorreta.'
      if (!body.newPassword || body.newPassword.length < 8)
        fieldErrors.newPassword = 'A nova senha deve ter pelo menos 8 caracteres.'
      if (body.newPassword !== body.confirmPassword)
        fieldErrors.confirmPassword = 'As senhas não coincidem.'
    }
    if (Object.keys(fieldErrors).length)
      return HttpResponse.json(
        { code: 'VALIDATION_ERROR', message: 'Revise os campos destacados.', fieldErrors },
        { status: 400 }
      )
    const user = {
      ...response.user,
      displayName,
      username,
      email,
      ensName,
      walletAlias,
      avatar: body.avatar ?? response.user.avatar,
    }
    const nextUsers = users.map((item) => (item.id === response.user!.id ? user : item))
    storeProfiles(nextUsers)
    if (passwordChange && body.newPassword) {
      const hashes = passwordStore()
      hashes[user.id] = await passwordDigest(body.newPassword)
      localStorage.setItem(passwordKey, JSON.stringify(hashes))
    }
    return HttpResponse.json(user)
  }),
  http.get('/api/favorites', () => {
    const favorites = favoriteResponse()
    return favorites
      ? HttpResponse.json({ ids: favorites.ids })
      : HttpResponse.json(
          { code: 'UNAUTHORIZED', message: 'Faça login para acessar seus favoritos.' },
          { status: 401 }
        )
  }),
  http.post('/api/favorites', async ({ request }) => {
    const favorites = favoriteResponse()
    if (!favorites)
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Faça login para acessar seus favoritos.' },
        { status: 401 }
      )
    const body = (await request.json()) as { nftId?: string }
    if (!body.nftId || !nfts.some((item) => item.id === body.nftId))
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'NFT não encontrado.' },
        { status: 404 }
      )
    const store = favoriteStore()
    store[favorites.userId] = Array.from(new Set([...favorites.ids, body.nftId]))
    localStorage.setItem(favoritesKey, JSON.stringify(store))
    return HttpResponse.json({ ids: store[favorites.userId] })
  }),
  http.delete('/api/favorites/:id', ({ params }) => {
    const favorites = favoriteResponse()
    if (!favorites)
      return HttpResponse.json(
        { code: 'UNAUTHORIZED', message: 'Faça login para acessar seus favoritos.' },
        { status: 401 }
      )
    const store = favoriteStore()
    store[favorites.userId] = favorites.ids.filter((id) => id !== String(params.id))
    localStorage.setItem(favoritesKey, JSON.stringify(store))
    return HttpResponse.json({ ids: store[favorites.userId] })
  }),
  http.get('/api/nfts', async ({ request }) => {
    const fault = networkFault()
    if (fault) return fault
    const url = new URL(request.url)
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    const category = url.searchParams.get('category')
    const network = url.searchParams.get('network')
    const collection = url.searchParams.get('collection')
    const sort = url.searchParams.get('sort')
    const tab = url.searchParams.get('tab') ?? 'all'
    const minPrice = Math.max(0, Number(url.searchParams.get('minPrice') ?? 0.02))
    const maxPrice = Math.max(minPrice, Number(url.searchParams.get('maxPrice') ?? 12.3))
    const page = Math.max(1, Number(url.searchParams.get('page') ?? 1))
    const selectedCollection = featuredCollections.find((item) => item.id === collection)
    const contextual = nfts
      .map((n) => nftSnapshot(n.id)!)
      .filter(
        (n) =>
          (!q || `${n.name} ${n.artist}`.toLowerCase().includes(q)) &&
          (!collection || Boolean(selectedCollection?.nftIds.includes(n.id))) &&
          (!network || n.network === network) &&
          Number(n.price) >= minPrice &&
          Number(n.price) <= maxPrice &&
          (tab !== 'new' || n.isNew) &&
          (tab !== 'trending' || (n.trendingScore ?? 0) >= 65)
      )
    const collectionCounts = Object.fromEntries(
      nftCategories.map((name) => [name, contextual.filter((n) => n.category === name).length])
    )
    const filtered = category ? contextual.filter((n) => n.category === category) : contextual
    if (sort === 'price') filtered.sort((a, b) => Number(a.price) - Number(b.price))
    else if (tab === 'trending')
      filtered.sort((a, b) => (b.trendingScore ?? 0) - (a.trendingScore ?? 0))
    await pauseForScenario()
    return HttpResponse.json({
      items: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      total: filtered.length,
      page,
      pageSize: PAGE_SIZE,
      collectionCounts,
      totalAll: contextual.length,
    })
  }),
  http.get('/api/nfts/:id', ({ params }) => {
    const fault = networkFault()
    if (fault) return fault
    const nft = nftSnapshot(String(params.id))
    return nft
      ? HttpResponse.json(nft)
      : HttpResponse.json({ code: 'NOT_FOUND', message: 'NFT não encontrado' }, { status: 404 })
  }),
  http.get('/api/nfts/:id/reviews', ({ params }) => {
    const fault = networkFault()
    if (fault) return fault
    const nft = nftSnapshot(String(params.id))
    if (!nft)
      return HttpResponse.json(
        { code: 'NOT_FOUND', message: 'NFT não encontrado' },
        { status: 404 }
      )
    const items = [
      {
        id: `${nft.id}-review-1`,
        author: 'Marina S.',
        rating: 5,
        date: '2026-11-18',
        comment:
          'Uma peça muito bem resolvida; as cores e os detalhes funcionam ainda melhor de perto.',
      },
      {
        id: `${nft.id}-review-2`,
        author: 'Alex M.',
        rating: 5,
        date: '2026-10-29',
        comment: 'Adorei a identidade da obra e a apresentação da edição na coleção.',
      },
      {
        id: `${nft.id}-review-3`,
        author: 'Luna P.',
        rating: 4,
        date: '2026-10-12',
        comment: 'Retrato marcante e ótima qualidade visual.',
      },
    ]
    return HttpResponse.json({ items, total: items.length, rating: nft.rating ?? 4.8 })
  }),
  http.get('/api/collections/featured', () => {
    const fault = networkFault()
    if (fault) return fault
    return HttpResponse.json(featuredCollections)
  }),
  ...marketplaceHandlers,
  ...socketHandlers
)

export async function startMocks() {
  if (import.meta.env.DEV || import.meta.env.VITE_MOCKS === 'true') await worker.start()
}
