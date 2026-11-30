import axios from 'axios'
import type { FeaturedCollection, Nft, NftReview } from './domain'

export const api = axios.create({ baseURL: '/api', timeout: 8000 })
api.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    let guestId = localStorage.getItem('kurio-guest-id')
    if (!guestId) {
      guestId = crypto.randomUUID()
      localStorage.setItem('kurio-guest-id', guestId)
    }
    config.headers.set('X-Guest-Id', guestId)
  }
  return config
})
export type CatalogParams = {
  tab?: 'all' | 'new' | 'trending'
  q?: string
  category?: string
  collection?: string
  network?: string
  sort?: string
  page?: number
  minPrice?: number
  maxPrice?: number
}
export type NftListResponse = {
  items: Nft[]
  total: number
  page: number
  pageSize: number
  collectionCounts: Record<string, number>
  totalAll: number
}
export type NftReviewsResponse = { items: NftReview[]; total: number; rating: number }
export type SessionUser = {
  id: string
  username: string
  displayName: string
  email: string
  ensName?: string
  walletAlias?: string
  avatar?: string
}
export type ProfileUpdate = {
  displayName: string
  username: string
  email: string
  ensName: string
  walletAlias: string
  avatar?: string
  currentPassword?: string
  newPassword?: string
  confirmPassword?: string
}
export type SessionResponse = { authenticated: boolean; user?: SessionUser }
export type AuthPayload = { email: string; password: string; username?: string }
export type CartItem = { nftId: string; quantity: number }
export type OrderItem = CartItem
export type Quote = {
  items: {
    nftId: string
    name: string
    artist: string
    image: string
    network: string
    tokenId?: string
    quantity: number
    price: string
    lineTotal: string
    available: number
  }[]
  subtotal: string
  discount: string
  networkFee: string
  total: string
  couponCode: string | null
  version: number
  changes: {
    nftId: string
    reason: 'price' | 'availability'
    previous?: string
    current?: string
  }[]
}
export type WalletRecord = {
  id: string
  displayName: string
  alias: string
  network: string
  address: string
  type: 'MetaMask' | 'WalletConnect' | 'Coinbase Wallet'
  ensName?: string
  profileName?: string
  referralCode?: string
  email?: string
  sameAsPrimary?: boolean
  primary: boolean
}
export type CollectorRecord = {
  displayName: string
  email: string
  note: string
  username?: string
  network?: string
  profileName?: string
  walletAddress?: string
  secondaryWallet?: string
  walletType?: WalletRecord['type']
  referralCode?: string
  ensName?: string
  useOtherWallet?: boolean
}
export type OrderRecord = {
  id: string
  status: 'pending' | 'confirmed' | 'declined'
  transactionId: string
  createdAt: string
  quote: Quote
  wallet: WalletRecord
  network: string
  collector: CollectorRecord
  version: number
  failureReason?: string
}
export async function getSession() {
  return (await api.get<SessionResponse>('/session')).data
}
export async function loginAccount(payload: AuthPayload) {
  return (await api.post<SessionResponse>('/session/login', payload)).data
}
export async function registerAccount(payload: AuthPayload) {
  return (await api.post<SessionResponse>('/session/register', payload)).data
}
export async function logoutAccount() {
  return (await api.post('/session/logout')).data
}
export async function getProfile() {
  return (await api.get<SessionUser>('/profile')).data
}
export async function saveProfile(profile: ProfileUpdate) {
  return (await api.put<SessionUser>('/profile', profile)).data
}
export async function getFavorites() {
  return (await api.get<{ ids: string[] }>('/favorites')).data.ids
}
export async function addFavorite(nftId: string) {
  return (await api.post<{ ids: string[] }>('/favorites', { nftId })).data.ids
}
export async function removeFavorite(nftId: string) {
  return (await api.delete<{ ids: string[] }>(`/favorites/${encodeURIComponent(nftId)}`)).data.ids
}
export async function getCart() {
  return (await api.get<{ items: CartItem[] }>('/cart')).data.items
}
export async function addCartItem(nftId: string, quantity = 1) {
  return (await api.post<{ items: CartItem[] }>('/cart/items', { nftId, quantity })).data.items
}
export async function setCartQuantity(nftId: string, quantity: number) {
  return (
    await api.put<{ items: CartItem[] }>(`/cart/items/${encodeURIComponent(nftId)}`, { quantity })
  ).data.items
}
export async function deleteCartItem(nftId: string) {
  return (await api.delete<{ items: CartItem[] }>(`/cart/items/${encodeURIComponent(nftId)}`)).data
    .items
}
export async function getQuote(couponCode?: string, items?: OrderItem[]) {
  return (await api.post<Quote>('/quote', { couponCode, items })).data
}
export async function getWallets() {
  return (await api.get<WalletRecord[]>('/wallets')).data
}
export async function createWallet(wallet: Omit<WalletRecord, 'id'>) {
  return (await api.post<WalletRecord>('/wallets', wallet)).data
}
export async function updateWallet(id: string, wallet: Partial<WalletRecord>) {
  return (await api.put<WalletRecord>(`/wallets/${encodeURIComponent(id)}`, wallet)).data
}
export async function deleteWallet(id: string) {
  return (await api.delete(`/wallets/${encodeURIComponent(id)}`)).data
}
export async function createOrder(
  input: {
    quoteVersion: number
    couponCode?: string
    items?: OrderItem[]
    walletId: string
    network: string
    collector: CollectorRecord
    payment: 'confirmed' | 'declined'
  },
  idempotencyKey: string
) {
  return (
    await api.post<OrderRecord>('/orders', input, {
      headers: { 'Idempotency-Key': idempotencyKey },
    })
  ).data
}
export async function getOrder(id: string) {
  return (await api.get<OrderRecord>(`/orders/${encodeURIComponent(id)}`)).data
}
export async function getOrderByIdempotencyKey(key: string) {
  return (await api.get<OrderRecord>(`/orders/by-key/${encodeURIComponent(key)}`)).data
}
export async function setScenario(
  name:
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
) {
  return (await api.post<{ name: string }>('/scenario', { name })).data
}
export async function resetMarketplace() {
  return (await api.post<{ reset: boolean }>('/reset')).data
}
export async function getNfts(params: CatalogParams, signal?: AbortSignal) {
  const response = await api.get<NftListResponse>('/nfts', { params, signal })
  return response.data
}
export async function getFeaturedCollections() {
  return (await api.get<FeaturedCollection[]>('/collections/featured')).data
}
export async function getNft(id: string, signal?: AbortSignal) {
  return (await api.get<Nft>(`/nfts/${encodeURIComponent(id)}`, { signal })).data
}
export async function getNftReviews(id: string, signal?: AbortSignal) {
  return (await api.get<NftReviewsResponse>(`/nfts/${encodeURIComponent(id)}/reviews`, { signal }))
    .data
}
