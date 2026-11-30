import { http, HttpResponse } from 'msw'
import { nfts } from './fixtures'
import { addEth, multiplyEth, percentageEth, subtractEth } from './lib/eth'
import type { CartItem, OrderRecord, Quote, WalletRecord } from './api'
import { broadcastSocketEvent, clearSocketSessions } from './mockSocket'

const cartPrefix = 'kurio-cart:'
const walletsPrefix = 'kurio-wallets:'
const nftStateKey = 'kurio-user-nft-state'
const ordersKey = 'kurio-user-orders'
const scenarioKey = 'kurio-user-scenario'
const sessionKey = 'kurio-user-session'
const sessionExpiryKey = 'kurio-user-session-expires'
const SESSION_TTL = 30 * 60_000
type Scenario =
  | 'normal'
  | 'slow'
  | 'variable-latency'
  | 'network-error'
  | 'http-500'
  | 'expire-session'
  | 'price-change'
  | 'sold-out'
  | 'timeout-after-order'
  | 'payment-declined'
  | 'pending-order'
type NftState = { price: string; available: number; version: number }
type ScenarioState = { name: Scenario }
type MarketplaceOrder = OrderRecord & {
  idempotencyKey: string
  payloadHash: string
  ownerUserId: string
  inventoryApplied?: boolean
}
let latencySequence = 0

const jsonError = (
  status: number,
  code: string,
  message: string,
  extra: Record<string, unknown> = {}
) => HttpResponse.json({ code, message, ...extra }, { status })
function parse<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value ? (JSON.parse(value) as T) : fallback
  } catch {
    return fallback
  }
}
function write<T>(key: string, value: T) {
  localStorage.setItem(key, JSON.stringify(value))
}
function scenario(): Scenario {
  return parse<ScenarioState>(scenarioKey, { name: 'normal' }).name
}
function setScenario(name: Scenario) {
  write(scenarioKey, { name })
}
function currentSession() {
  const id = localStorage.getItem(sessionKey)
  const expiry = Number(localStorage.getItem(sessionExpiryKey) || 0)
  if (id && expiry && Date.now() > expiry) {
    localStorage.removeItem(sessionKey)
    localStorage.removeItem(sessionExpiryKey)
    return null
  }
  return id
}
function owner(request: Request) {
  return currentSession() ?? `guest:${request.headers.get('x-guest-id') ?? 'anonymous'}`
}
function userCart(id: string) {
  return parse<CartItem[]>(`${cartPrefix}${id}`, [])
}
function saveCart(id: string, items: CartItem[]) {
  write(`${cartPrefix}${id}`, items)
}
function requestedCartItems(cart: CartItem[], items?: CartItem[]) {
  if (items === undefined) return cart
  if (!Array.isArray(items) || items.length === 0) return null
  const selected: CartItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const available = cart.find((line) => line.nftId === item.nftId)
    if (
      !available ||
      seen.has(item.nftId) ||
      !Number.isSafeInteger(item.quantity) ||
      item.quantity < 1 ||
      item.quantity > available.quantity
    )
      return null
    seen.add(item.nftId)
    selected.push({ nftId: item.nftId, quantity: item.quantity })
  }
  return selected
}
function nftStates(): Record<string, NftState> {
  return parse(nftStateKey, {})
}
export function nftSnapshot(id: string) {
  const nft = nfts.find((item) => item.id === id)
  if (!nft) return null
  const state = nftStates()[id]
  return {
    ...nft,
    price: state?.price ?? nft.price,
    editions: state?.available ?? nft.editions,
    version: state?.version ?? 1,
  }
}
function inventoryVersion() {
  return Object.values(nftStates()).reduce((sum, item) => sum + item.version, 1)
}
function walletRows(userId: string) {
  const key = `${walletsPrefix}${userId}`
  const existing = localStorage.getItem(key)
  if (existing) return parse<WalletRecord[]>(key, [])
  if (userId === 'user-alex' || userId === 'user-marina') {
    const displayName = userId === 'user-alex' ? 'Alex Morgan' : 'Marina Silva'
    const seeded: WalletRecord[] = [
      {
        id: `${userId}-wallet-main`,
        displayName,
        profileName: displayName,
        alias: 'Carteira principal',
        network: 'Ethereum',
        address:
          userId === 'user-alex'
            ? '0xA11CE00000000000000000000000000000000001'
            : '0xB0B1A00000000000000000000000000000000001',
        type: 'MetaMask',
        ensName: userId === 'user-alex' ? 'alexmorgan.eth' : 'marinasilva.eth',
        referralCode: userId === 'user-alex' ? 'ALEX-INVITE' : 'MARINA-INVITE',
        email: userId === 'user-alex' ? 'alex.morgan@email.com' : 'marina.silva@email.com',
        sameAsPrimary: false,
        primary: true,
      },
    ]
    write(key, seeded)
    return seeded
  }
  return []
}
function validWalletAddress(network: string, address: string) {
  return network === 'Solana'
    ? /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(address)
    : /^0x[a-fA-F0-9]{40}$/.test(address)
}
function walletFieldErrors(wallet: Partial<WalletRecord>, rows: WalletRecord[]) {
  const errors: Record<string, string> = {}
  if (!wallet.displayName?.trim()) errors.displayName = 'Informe o nome de exibição.'
  else if (wallet.displayName.trim().length > 50)
    errors.displayName = 'Use no máximo 50 caracteres.'
  if (!wallet.alias?.trim()) errors.alias = 'Informe o apelido da carteira.'
  if (!wallet.profileName?.trim()) errors.profileName = 'Informe o nome do perfil.'
  if (!wallet.network || !['Ethereum', 'Polygon', 'Solana'].includes(wallet.network))
    errors.network = 'Selecione uma rede válida.'
  if (!wallet.address?.trim()) errors.address = 'Informe o endereço da carteira.'
  else if (!validWalletAddress(wallet.network ?? '', wallet.address.trim()))
    errors.address =
      wallet.network === 'Solana'
        ? 'Informe um endereço Solana válido.'
        : 'Informe um endereço EVM válido com 40 caracteres hexadecimais.'
  if (!wallet.type || !['MetaMask', 'WalletConnect', 'Coinbase Wallet'].includes(wallet.type))
    errors.type = 'Selecione um tipo de carteira válido.'
  if (!wallet.referralCode?.trim()) errors.referralCode = 'Informe o código de indicação.'
  if (!wallet.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wallet.email.trim()))
    errors.email = 'Informe um e-mail válido.'
  if (!wallet.ensName?.trim()) errors.ensName = 'Informe o nome ENS.'
  else if (!/^(?:[a-z0-9-]+\.)+eth$/i.test(wallet.ensName.trim()))
    errors.ensName = 'Informe um nome ENS válido terminado em .eth.'
  if (typeof wallet.sameAsPrimary !== 'boolean')
    errors.sameAsPrimary = 'Informe se os dados de perfil serão iguais aos da carteira principal.'
  if (wallet.sameAsPrimary && wallet.primary)
    errors.sameAsPrimary = 'A opção para copiar dados vale somente para carteiras secundárias.'
  if (wallet.sameAsPrimary && !rows.some((item) => item.primary))
    errors.sameAsPrimary = 'Cadastre uma carteira principal antes de reutilizar seus dados.'
  return errors
}
function copyPrimaryProfile(
  wallet: Partial<WalletRecord>,
  rows: WalletRecord[]
): Partial<WalletRecord> {
  if (!wallet.sameAsPrimary || wallet.primary) return wallet
  const primary = rows.find((item) => item.primary)
  if (!primary) return wallet
  return {
    ...wallet,
    displayName: primary.displayName,
    profileName: primary.profileName ?? primary.displayName,
    referralCode: primary.referralCode ?? '',
    email: primary.email ?? '',
    ensName: primary.ensName ?? '',
  }
}
function quoteFor(items: CartItem[], couponCode: string | null): Quote {
  const lines = items.flatMap((item) => {
    const nft = nftSnapshot(item.nftId)
    return nft
      ? [
          {
            nftId: nft.id,
            name: nft.name,
            artist: nft.artist,
            image: nft.image,
            network: nft.network,
            tokenId: nft.tokenId,
            quantity: item.quantity,
            price: nft.price,
            lineTotal: multiplyEth(nft.price, item.quantity),
            available: nft.editions,
          },
        ]
      : []
  })
  const subtotal = addEth(...lines.map((item) => item.lineTotal))
  const discount = couponCode === 'KURIO10' ? percentageEth(subtotal, 10) : '0'
  const networkFee = items.length ? '0.016' : '0'
  return {
    items: lines,
    subtotal,
    discount,
    networkFee,
    total: addEth(subtractEth(subtotal, discount), networkFee),
    couponCode,
    version: inventoryVersion(),
    changes: [],
  }
}
export async function pauseForScenario() {
  const active = scenario()
  if (active === 'slow') await new Promise((resolve) => setTimeout(resolve, 1800))
  else if (active === 'variable-latency') {
    const delay = 100 + (latencySequence++ % 5) * 173
    await new Promise((resolve) => setTimeout(resolve, delay))
  }
}
export function networkFault() {
  if (scenario() === 'network-error') return HttpResponse.error()
  if (scenario() === 'http-500')
    return jsonError(
      503,
      'SERVICE_UNAVAILABLE',
      'Serviço de simulação temporariamente indisponível.'
    )
  return null
}
function clearOrderForClient(order: MarketplaceOrder): OrderRecord {
  const { idempotencyKey: _key, payloadHash: _hash, ownerUserId: _owner, ...publicOrder } = order
  void _key
  void _hash
  void _owner
  return publicOrder
}
function finalizeOrder(order: MarketplaceOrder) {
  if (order.status !== 'confirmed' || order.inventoryApplied) return
  const userId = order.ownerUserId
  const current = userCart(userId)
  const remaining = [...current]
  for (const purchased of order.quote.items) {
    const index = remaining.findIndex((item) => item.nftId === purchased.nftId)
    if (index >= 0) {
      remaining[index].quantity -= purchased.quantity
      if (remaining[index].quantity <= 0) remaining.splice(index, 1)
    }
  }
  saveCart(userId, remaining)
  const states = nftStates()
  for (const purchased of order.quote.items) {
    const nft = nftSnapshot(purchased.nftId)
    if (!nft) continue
    const state = {
      price: nft.price,
      available: Math.max(0, nft.editions - purchased.quantity),
      version: nft.version + 1,
    }
    states[purchased.nftId] = state
    broadcastSocketEvent('nft.updated', { id: purchased.nftId, ...state })
  }
  write(nftStateKey, states)
  order.inventoryApplied = true
  const orders = parse<MarketplaceOrder[]>(ordersKey, [])
  write(
    ordersKey,
    orders.map((item) => (item.id === order.id ? order : item))
  )
}
function migrateGuestCart(request: Request, userId: string) {
  const guestId = request.headers.get('x-guest-id')
  if (!guestId) return
  const guest = `guest:${guestId}`
  const old = userCart(guest)
  if (!old.length) return
  const merged = [...userCart(userId)]
  for (const line of old) {
    const nft = nftSnapshot(line.nftId)
    if (!nft) continue
    const existing = merged.find((item) => item.nftId === line.nftId)
    const quantity = Math.min(nft.editions, (existing?.quantity ?? 0) + line.quantity)
    if (existing) existing.quantity = quantity
    else if (quantity) merged.push({ ...line, quantity })
  }
  saveCart(userId, merged)
  saveCart(guest, [])
}

export const marketplaceHandlers = [
  http.get('/api/cart', async ({ request }) => {
    const fault = networkFault()
    if (fault) return fault
    await pauseForScenario()
    return HttpResponse.json({ items: userCart(owner(request)) })
  }),
  http.post('/api/cart/items', async ({ request }) => {
    const id = owner(request)
    const body = (await request.json()) as { nftId?: string; quantity?: number }
    const nft = body.nftId ? nftSnapshot(body.nftId) : null
    if (!nft) return jsonError(404, 'NOT_FOUND', 'NFT não encontrado.')
    const quantity = body.quantity ?? 1
    if (!Number.isSafeInteger(quantity) || quantity < 1)
      return jsonError(422, 'VALIDATION_ERROR', 'A quantidade deve ser um inteiro positivo.')
    const cart = userCart(id)
    const current = cart.find((item) => item.nftId === nft.id)?.quantity ?? 0
    if (current + quantity > nft.editions)
      return jsonError(409, 'OUT_OF_STOCK', 'A quantidade excede as edições disponíveis.', {
        available: nft.editions,
      })
    if (current) cart.find((item) => item.nftId === nft.id)!.quantity += quantity
    else cart.push({ nftId: nft.id, quantity })
    saveCart(id, cart)
    return HttpResponse.json({ items: cart }, { status: 201 })
  }),
  http.put('/api/cart/items/:id', async ({ request, params }) => {
    const id = owner(request)
    const body = (await request.json()) as { quantity?: number }
    const nft = nftSnapshot(String(params.id))
    const quantity = body.quantity
    if (!nft) return jsonError(404, 'NOT_FOUND', 'NFT não encontrado.')
    if (!Number.isSafeInteger(quantity) || !quantity || quantity < 1)
      return jsonError(422, 'VALIDATION_ERROR', 'A quantidade deve ser um inteiro positivo.')
    if (quantity > nft.editions)
      return jsonError(409, 'OUT_OF_STOCK', 'A quantidade excede as edições disponíveis.', {
        available: nft.editions,
      })
    const cart = userCart(id)
    const index = cart.findIndex((item) => item.nftId === nft.id)
    if (index < 0) return jsonError(404, 'NOT_FOUND', 'O item não está no carrinho.')
    cart[index].quantity = quantity
    saveCart(id, cart)
    return HttpResponse.json({ items: cart })
  }),
  http.delete('/api/cart/items/:id', ({ request, params }) => {
    const id = owner(request)
    const cart = userCart(id).filter((item) => item.nftId !== String(params.id))
    saveCart(id, cart)
    return HttpResponse.json({ items: cart })
  }),
  http.post('/api/quote', async ({ request }) => {
    const fault = networkFault()
    if (fault) return fault
    const body = (await request.json()) as { couponCode?: string; items?: CartItem[] }
    const code = body.couponCode?.trim().toUpperCase() || null
    if (code && code !== 'KURIO10')
      return jsonError(
        422,
        'INVALID_COUPON',
        code === 'EXPIRED' ? 'Este cupom expirou.' : 'Cupom inválido.'
      )
    const selected = requestedCartItems(userCart(owner(request)), body.items)
    if (!selected)
      return jsonError(422, 'INVALID_ORDER_ITEMS', 'Selecione quantidades que estejam no carrinho.')
    const quote = quoteFor(selected, code)
    const changes = quote.items.flatMap((line) => {
      if (line.quantity > line.available)
        return [{ nftId: line.nftId, reason: 'availability' as const }]
      return []
    })
    quote.changes = changes
    return HttpResponse.json(quote)
  }),
  http.get('/api/wallets', () => {
    const id = currentSession()
    return id
      ? HttpResponse.json(walletRows(id))
      : jsonError(401, 'UNAUTHORIZED', 'Faça login para acessar suas carteiras.')
  }),
  http.post('/api/wallets', async ({ request }) => {
    const userId = currentSession()
    if (!userId) return jsonError(401, 'UNAUTHORIZED', 'Faça login para salvar uma carteira.')
    const body = (await request.json()) as Omit<WalletRecord, 'id'>
    const rows = walletRows(userId)
    const normalized = copyPrimaryProfile(body, rows)
    const errors = walletFieldErrors(normalized, rows)
    if (Object.keys(errors).length)
      return jsonError(422, 'VALIDATION_ERROR', 'Revise os campos da carteira.', {
        fieldErrors: errors,
      })
    if (rows.some((item) => item.address.toLowerCase() === normalized.address?.toLowerCase()))
      return jsonError(409, 'WALLET_CONFLICT', 'Esta carteira já foi cadastrada.', {
        fieldErrors: { address: 'Este endereço já pertence a outra carteira.' },
      })
    const wallet: WalletRecord = {
      ...(normalized as Omit<WalletRecord, 'id'>),
      id: `wallet-${crypto.randomUUID()}`,
      primary: rows.length === 0 || Boolean(normalized.primary),
    }
    if (wallet.primary) rows.forEach((item) => (item.primary = false))
    rows.push(wallet)
    write(`${walletsPrefix}${userId}`, rows)
    return HttpResponse.json(wallet, { status: 201 })
  }),
  http.put('/api/wallets/:id', async ({ request, params }) => {
    const userId = currentSession()
    if (!userId) return jsonError(401, 'UNAUTHORIZED', 'Faça login para editar uma carteira.')
    const rows = walletRows(userId)
    const index = rows.findIndex((item) => item.id === String(params.id))
    if (index < 0) return jsonError(404, 'NOT_FOUND', 'Carteira não encontrada.')
    const body = (await request.json()) as Partial<WalletRecord>
    const updated = copyPrimaryProfile({ ...rows[index], ...body }, rows)
    const errors = walletFieldErrors(updated, rows)
    if (Object.keys(errors).length)
      return jsonError(422, 'VALIDATION_ERROR', 'Revise os campos da carteira.', {
        fieldErrors: errors,
      })
    if (
      rows.some(
        (item, i) => i !== index && item.address.toLowerCase() === updated.address?.toLowerCase()
      )
    )
      return jsonError(409, 'WALLET_CONFLICT', 'Esta carteira já foi cadastrada.', {
        fieldErrors: { address: 'Este endereço já pertence a outra carteira.' },
      })
    if (
      rows[index].primary &&
      !updated.primary &&
      !rows.some((item, i) => i !== index && item.primary)
    )
      return jsonError(409, 'PRIMARY_WALLET', 'Mantenha uma carteira principal.')
    rows[index] = updated as WalletRecord
    if (rows[index].primary)
      rows.forEach((item, i) => {
        if (i !== index) item.primary = false
      })
    write(`${walletsPrefix}${userId}`, rows)
    return HttpResponse.json(rows[index])
  }),
  http.delete('/api/wallets/:id', ({ params }) => {
    const userId = currentSession()
    if (!userId) return jsonError(401, 'UNAUTHORIZED', 'Faça login para remover uma carteira.')
    const rows = walletRows(userId)
    const found = rows.find((item) => item.id === String(params.id))
    if (!found) return jsonError(404, 'NOT_FOUND', 'Carteira não encontrada.')
    if (found.primary && rows.length > 1)
      return jsonError(409, 'PRIMARY_WALLET', 'Defina outra carteira principal antes de removê-la.')
    write(
      `${walletsPrefix}${userId}`,
      rows.filter((item) => item.id !== found.id)
    )
    return HttpResponse.json({ deleted: true })
  }),
  http.post('/api/orders', async ({ request }) => {
    const userId = currentSession()
    if (!userId)
      return jsonError(401, 'UNAUTHORIZED', 'Sua sessão expirou. Entre novamente para continuar.')
    const fault = networkFault()
    if (fault) return fault
    const key = request.headers.get('idempotency-key')
    if (!key)
      return jsonError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A chave de idempotência é obrigatória.')
    const body = (await request.json()) as {
      quoteVersion: number
      couponCode?: string
      items?: CartItem[]
      walletId: string
      network: string
      collector: OrderRecord['collector']
      payment: 'confirmed' | 'declined'
    }
    const orders = parse<MarketplaceOrder[]>(ordersKey, [])
    const payloadHash = JSON.stringify(body)
    const replay = orders.find(
      (order) => order.idempotencyKey === key && order.ownerUserId === userId
    )
    if (replay)
      return replay.payloadHash === payloadHash
        ? HttpResponse.json(clearOrderForClient(replay))
        : jsonError(409, 'IDEMPOTENCY_CONFLICT', 'A chave já foi usada com dados diferentes.')
    const wallet = walletRows(userId).find((item) => item.id === body.walletId)
    if (!wallet) return jsonError(422, 'WALLET_REQUIRED', 'Selecione uma carteira cadastrada.')
    const collectorErrors: Record<string, string> = {}
    if (body.collector.displayName.trim().length < 2)
      collectorErrors.displayName = 'Informe um nome com pelo menos 2 caracteres.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.collector.email.trim()))
      collectorErrors.email = 'Informe um e-mail válido.'
    if (
      body.collector.username !== undefined &&
      !/^[a-zA-Z0-9_]{3,30}$/.test(body.collector.username.trim())
    )
      collectorErrors.username = 'Use de 3 a 30 letras, números ou sublinhados.'
    if (
      body.collector.network !== undefined &&
      (!['Ethereum', 'Polygon', 'Solana'].includes(body.collector.network) ||
        body.collector.network !== body.network)
    )
      collectorErrors.network = 'A rede precisa corresponder à carteira selecionada.'
    if (body.collector.profileName !== undefined && !body.collector.profileName.trim())
      collectorErrors.profileName = 'Informe o nome do perfil.'
    if (
      body.collector.walletAddress !== undefined &&
      (!validWalletAddress(body.network, body.collector.walletAddress) ||
        body.collector.walletAddress.toLowerCase() !== wallet.address.toLowerCase())
    )
      collectorErrors.walletAddress = 'O endereço precisa corresponder à carteira selecionada.'
    if (body.collector.walletType !== undefined && body.collector.walletType !== wallet.type)
      collectorErrors.walletType = 'O tipo precisa corresponder à carteira selecionada.'
    if (body.collector.referralCode !== undefined && !body.collector.referralCode.trim())
      collectorErrors.referralCode = 'Informe o código de indicação.'
    if (
      body.collector.ensName !== undefined &&
      !/^(?:[a-z0-9-]+\.)+eth$/i.test(body.collector.ensName.trim())
    )
      collectorErrors.ensName = 'Informe um nome ENS válido terminado em .eth.'
    if (
      body.collector.secondaryWallet?.trim() &&
      !(
        /^(?:[a-z0-9-]+\.)+eth$/i.test(body.collector.secondaryWallet.trim()) ||
        /^0x[a-fA-F0-9]{40}$/.test(body.collector.secondaryWallet.trim()) ||
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(body.collector.secondaryWallet.trim())
      )
    )
      collectorErrors.secondaryWallet = 'Informe um endereço de carteira ou nome ENS válido.'
    if (Object.keys(collectorErrors).length)
      return jsonError(422, 'VALIDATION_ERROR', 'Revise os dados do colecionador.', {
        fieldErrors: collectorErrors,
      })
    if (scenario() === 'expire-session') {
      localStorage.removeItem(sessionKey)
      localStorage.removeItem(sessionExpiryKey)
      return jsonError(401, 'UNAUTHORIZED', 'Sua sessão expirou. Entre novamente para continuar.')
    }
    if (scenario() === 'price-change' || scenario() === 'sold-out') {
      const first = userCart(`user:${userId}`)[0] ?? userCart(userId)[0]
      if (first) {
        const active = scenario()
        const states = nftStates()
        const current = nftSnapshot(first.nftId)
        states[first.nftId] = {
          price:
            active === 'price-change'
              ? addEth(current?.price ?? '0.01', '0.10')
              : (current?.price ?? '0.01'),
          available: active === 'sold-out' ? 0 : (current?.editions ?? 0),
          version: (current?.version ?? 0) + 1,
        }
        write(nftStateKey, states)
        broadcastSocketEvent('nft.updated', {
          id: first.nftId,
          price: states[first.nftId].price,
          available: states[first.nftId].available,
          version: states[first.nftId].version,
        })
        setScenario('normal')
      }
    }
    const cart = userCart(userId)
    if (!cart.length) return jsonError(409, 'EMPTY_CART', 'O carrinho está vazio.')
    const selected = requestedCartItems(cart, body.items)
    if (!selected)
      return jsonError(422, 'INVALID_ORDER_ITEMS', 'Selecione quantidades que estejam no carrinho.')
    const quote = quoteFor(selected, body.couponCode?.toUpperCase() ?? null)
    const unavailable = quote.items.find((item) => item.quantity > item.available)
    if (unavailable)
      return jsonError(
        409,
        'OUT_OF_STOCK',
        'A disponibilidade mudou. Atualize o carrinho antes de pagar.',
        { nftId: unavailable.nftId, quote }
      )
    if (body.quoteVersion !== quote.version)
      return jsonError(
        409,
        'QUOTE_CHANGED',
        'Preço, disponibilidade ou taxas mudaram. Revise o novo total antes de confirmar.',
        { quote }
      )
    const pending = scenario() === 'pending-order' || scenario() === 'timeout-after-order'
    const declined = body.payment === 'declined' || scenario() === 'payment-declined'
    const order: MarketplaceOrder = {
      id: `K-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      status: pending ? 'pending' : declined ? 'declined' : 'confirmed',
      transactionId: `0x${crypto.randomUUID().replaceAll('-', '')}`,
      createdAt: new Date().toISOString(),
      quote,
      wallet,
      network: body.network,
      collector: body.collector,
      version: 1,
      idempotencyKey: key,
      payloadHash,
      ownerUserId: userId,
      failureReason: declined ? 'Pagamento recusado pela carteira simulada.' : undefined,
    }
    orders.push(order)
    write(ordersKey, orders)
    broadcastSocketEvent('order.updated', {
      id: order.id,
      userId,
      status: order.status,
      version: order.version,
      transactionId: order.transactionId,
    })
    finalizeOrder(order)
    if (scenario() === 'timeout-after-order') return HttpResponse.error()
    if (scenario() === 'slow') await new Promise((resolve) => setTimeout(resolve, 1800))
    return HttpResponse.json(clearOrderForClient(order), { status: 201 })
  }),
  http.get('/api/orders/by-key/:key', ({ params }) => {
    const userId = currentSession()
    if (!userId) return jsonError(401, 'UNAUTHORIZED', 'Faça login para recuperar o pedido.')
    const order = parse<MarketplaceOrder[]>(ordersKey, []).find(
      (item) => item.idempotencyKey === String(params.key) && item.ownerUserId === userId
    )
    return order
      ? HttpResponse.json(clearOrderForClient(order))
      : jsonError(404, 'NOT_FOUND', 'Ainda não há pedido criado para esta tentativa.')
  }),
  http.get('/api/orders/:id', ({ params }) => {
    const userId = currentSession()
    if (!userId) return jsonError(401, 'UNAUTHORIZED', 'Faça login para consultar o pedido.')
    const orders = parse<MarketplaceOrder[]>(ordersKey, [])
    const order = orders.find((item) => item.id === String(params.id))
    if (!order || order.ownerUserId !== userId)
      return jsonError(404, 'NOT_FOUND', 'Pedido não encontrado.')
    if (order.status === 'pending' && Date.now() - Date.parse(order.createdAt) > 2500) {
      order.status = scenario() === 'payment-declined' ? 'declined' : 'confirmed'
      order.version++
      if (order.status === 'declined')
        order.failureReason = 'Pagamento recusado pela carteira simulada.'
      write(ordersKey, orders)
      broadcastSocketEvent('order.updated', {
        id: order.id,
        userId: order.ownerUserId,
        status: order.status,
        version: order.version,
        transactionId: order.transactionId,
      })
      finalizeOrder(order)
    }
    return HttpResponse.json(clearOrderForClient(order))
  }),
  http.post('/api/nfts/:id', async ({ request, params }) => {
    const body = (await request.json()) as { price?: string; available?: number }
    const nft = nftSnapshot(String(params.id))
    if (!nft) return jsonError(404, 'NOT_FOUND', 'NFT não encontrado.')
    if (body.price !== undefined && !/^\d+(?:\.\d{1,18})?$/.test(body.price))
      return jsonError(422, 'INVALID_PRICE', 'Preço ETH inválido.')
    if (
      body.available !== undefined &&
      (!Number.isSafeInteger(body.available) || body.available < 0)
    )
      return jsonError(422, 'INVALID_AVAILABILITY', 'Disponibilidade inválida.')
    const states = nftStates()
    const state = {
      price: body.price ?? nft.price,
      available: body.available ?? nft.editions,
      version: nft.version + 1,
    }
    states[nft.id] = state
    write(nftStateKey, states)
    const event = { id: nft.id, ...state }
    broadcastSocketEvent('nft.updated', event)
    return HttpResponse.json(event)
  }),
  http.post('/api/scenario', async ({ request }) => {
    const body = (await request.json()) as { name?: Scenario }
    const allowed: Scenario[] = [
      'normal',
      'slow',
      'variable-latency',
      'network-error',
      'http-500',
      'expire-session',
      'price-change',
      'sold-out',
      'timeout-after-order',
      'payment-declined',
      'pending-order',
    ]
    if (!body.name || !allowed.includes(body.name))
      return jsonError(422, 'INVALID_SCENARIO', 'Cenário desconhecido.')
    setScenario(body.name)
    if (body.name === 'expire-session') invalidateSession()
    return HttpResponse.json({ name: body.name })
  }),
  http.post('/api/reset', () => {
    for (const key of Object.keys(localStorage))
      if (
        key.startsWith('kurio-user-') ||
        key.startsWith(cartPrefix) ||
        key.startsWith(walletsPrefix)
      )
        localStorage.removeItem(key)
    clearSocketSessions()
    setScenario('normal')
    return HttpResponse.json({ reset: true })
  }),
]

export function sessionExpiryResponse() {
  const id = currentSession()
  return id ? { authenticated: true, userId: id } : { authenticated: false }
}
export function setSession(userId: string, request: Request) {
  localStorage.setItem(sessionKey, userId)
  localStorage.setItem(sessionExpiryKey, String(Date.now() + SESSION_TTL))
  migrateGuestCart(request, userId)
}
export function invalidateSession() {
  localStorage.removeItem(sessionKey)
  localStorage.removeItem(sessionExpiryKey)
}
