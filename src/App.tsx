import { createContext, type KeyboardEvent, useContext, useEffect, useRef, useState } from 'react'
import {
  Link,
  Outlet,
  RootRoute,
  Route,
  Router,
  RouterProvider,
  redirect,
  useNavigate,
  useParams,
  useSearch,
} from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addCartItem,
  addFavorite,
  deleteCartItem,
  getCart,
  getFavorites,
  getFeaturedCollections,
  getNfts,
  getSession,
  loginAccount,
  logoutAccount,
  registerAccount,
  removeFavorite,
  setCartQuantity,
  type AuthPayload,
  type CartItem,
  type NftListResponse,
  type OrderRecord,
  type SessionResponse,
} from './api'
import ProfileScreen from './components/ProfileScreen'
import CartScreen from './components/CartScreen'
import CheckoutScreen from './components/CheckoutScreen'
import ConfirmationScreen from './components/ConfirmationScreen'
import FeaturedCollectionHero from './components/FeaturedCollectionHero'
import NftDetailScreen from './components/NftDetailScreen'
import WalletScreen from './components/WalletScreen'
import SiteFooter from './components/SiteFooter'
import { getMarketplaceSocket } from './socket'
import { nftCategories, type Nft } from './domain'
import { imageUrl } from './imageUrl'
import { addEth, multiplyEth, percentageEth, subtractEth } from './lib/eth'
import type { Quote } from './api'
import {
  Heart,
  Search,
  ShoppingCart,
  UserRound,
  ArrowRight,
  SlidersHorizontal,
  X,
  Menu,
  Check,
  Sparkles,
} from 'lucide-react'
import './App.css'

const categories = nftCategories
const photo = imageUrl
const emptyFavorites: string[] = []
function go(path: string) {
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

type HomeSearch = {
  tab: 'all' | 'new' | 'trending'
  q?: string
  category?: string
  collection?: string
  network?: string
  sort: 'recent' | 'price'
  page: number
  minPrice: number
  maxPrice: number
}
type Ctx = {
  cart: Record<string, number>
  add: (n: Nft, quantity?: number) => Promise<boolean>
  update: (id: string, quantity: number) => void
  remove: (id: string) => void
  favorites: string[]
  toggle: (id: string) => void
  auth: boolean
  flash: (s: string) => void
}
const AppContext = createContext<Ctx | undefined>(undefined)
function validateHomeSearch(search: Record<string, unknown>): HomeSearch {
  const tab = search.tab === 'new' || search.tab === 'trending' ? search.tab : 'all'
  const sort = search.sort === 'price' ? 'price' : 'recent'
  const page =
    Number.isInteger(Number(search.page)) && Number(search.page) > 0 ? Number(search.page) : 1
  const minPrice = Number.isFinite(Number(search.minPrice))
    ? Math.max(0, Number(search.minPrice))
    : 0.02
  const maxPrice = Number.isFinite(Number(search.maxPrice))
    ? Math.max(minPrice, Number(search.maxPrice))
    : 12.3
  return {
    tab,
    sort,
    page,
    minPrice,
    maxPrice,
    q: typeof search.q === 'string' ? search.q : undefined,
    category: typeof search.category === 'string' ? search.category : undefined,
    collection: typeof search.collection === 'string' ? search.collection : undefined,
    network: typeof search.network === 'string' ? search.network : undefined,
  }
}
function preserveHomeSearch(search: Partial<HomeSearch>): HomeSearch {
  return {
    tab: search.tab ?? 'all',
    sort: search.sort ?? 'recent',
    page: search.page ?? 1,
    minPrice: search.minPrice ?? 0.02,
    maxPrice: search.maxPrice ?? 12.3,
    q: search.q,
    category: search.category,
    collection: search.collection,
    network: search.network,
  }
}

function Layout() {
  const queryClient = useQueryClient()
  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 30_000,
    retry: 1,
  })
  const auth = Boolean(sessionQuery.data?.authenticated)
  const userId = sessionQuery.data?.user?.id
  const cartOwner = userId ?? 'visitor'
  const cartKey = ['cart', cartOwner] as const
  const cartQuery = useQuery({ queryKey: cartKey, queryFn: getCart, staleTime: 0, retry: 1 })
  const cart = Object.fromEntries(
    (cartQuery.data ?? []).map((item) => [item.nftId, item.quantity])
  ) as Record<string, number>
  const favoritesQuery = useQuery({
    queryKey: ['favorites', userId],
    queryFn: getFavorites,
    enabled: auth && Boolean(userId),
    retry: 1,
  })
  const favorites = favoritesQuery.data ?? emptyFavorites
  const displayName =
    sessionQuery.data?.user?.displayName?.trim() ||
    sessionQuery.data?.user?.username?.trim() ||
    'Perfil'
  const [modal, setModal] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [toast, setToast] = useState('')
  const [activeNav, setActiveNav] = useState('Início')
  const eventVersions = useRef(new Map<string, number>())
  const count = Object.values(cart).reduce((a, b) => a + b, 0)
  const flash = (s: string) => {
    setToast(s)
    window.setTimeout(() => setToast(''), 2600)
  }
  const cartMutation = useMutation({
    mutationFn: ({
      action,
      id,
      quantity,
    }: {
      action: 'add' | 'set' | 'remove'
      id: string
      quantity?: number
    }) =>
      action === 'add'
        ? addCartItem(id, quantity ?? 1)
        : action === 'set'
          ? setCartQuantity(id, quantity ?? 1)
          : deleteCartItem(id),
    onMutate: async ({ action, id, quantity }) => {
      await queryClient.cancelQueries({ queryKey: cartKey })
      const previous = queryClient.getQueryData<CartItem[]>(cartKey) ?? []
      const next = previous.filter((item) => item.nftId !== id)
      if (action === 'add') {
        const current = previous.find((item) => item.nftId === id)
        next.push({ nftId: id, quantity: (current?.quantity ?? 0) + (quantity ?? 1) })
      } else if (action === 'set' && quantity) next.push({ nftId: id, quantity })
      queryClient.setQueryData(cartKey, next)
      return { previous }
    },
    onError: () =>
      flash('Não foi possível atualizar o carrinho. Confira a disponibilidade e tente novamente.'),
    onSuccess: (items) => {
      queryClient.setQueryData(cartKey, items)
      localStorage.setItem(
        'kurio-cart',
        JSON.stringify(Object.fromEntries(items.map((item) => [item.nftId, item.quantity])))
      )
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: cartKey, exact: true })
    },
  })
  const add = async (n: Nft, quantity = 1) => {
    const current = cart[n.id] ?? 0
    if (!Number.isSafeInteger(quantity) || quantity < 1 || current + quantity > n.editions) {
      flash('Não há edições suficientes disponíveis desta obra.')
      return false
    }
    try {
      await cartMutation.mutateAsync({ action: 'add', id: n.id, quantity })
      return true
    } catch {
      return false
    }
  }
  const update = (id: string, quantity: number) =>
    cartMutation.mutate({ action: 'set', id, quantity })
  const remove = (id: string) => cartMutation.mutate({ action: 'remove', id })
  const favoriteMutation = useMutation({
    mutationFn: ({ id, wasFavorite }: { id: string; wasFavorite: boolean }) =>
      wasFavorite ? removeFavorite(id) : addFavorite(id),
    onMutate: async ({ id, wasFavorite }) => {
      if (!userId) return
      const key = ['favorites', userId] as const
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<string[]>(key) ?? []
      queryClient.setQueryData<string[]>(
        key,
        wasFavorite
          ? previous.filter((item) => item !== id)
          : Array.from(new Set([...previous, id]))
      )
      return { key, previous }
    },
    onError: (_error, _variables, context) => {
      if (context) queryClient.setQueryData(context.key, context.previous)
      flash('Não foi possível atualizar os favoritos. Tente novamente.')
    },
    onSuccess: (ids) => {
      if (userId) queryClient.setQueryData(['favorites', userId], ids)
    },
    onSettled: (_data, _error, _variables, context) => {
      if (context) void queryClient.invalidateQueries({ queryKey: context.key, exact: true })
    },
  })
  const toggle = (id: string) => {
    if (!auth) {
      setModal(true)
      flash('Entre para salvar NFTs nos favoritos.')
      return
    }
    favoriteMutation.mutate({ id, wasFavorite: favorites.includes(id) })
  }
  const authenticate = useMutation({
    mutationFn: ({ signup, ...payload }: { signup: boolean } & AuthPayload) =>
      signup ? registerAccount(payload) : loginAccount(payload),
    onSuccess: (session) => {
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' })
      queryClient.setQueryData(['session'], session)
      localStorage.removeItem('kurio-user')
      setModal(false)
      flash(`Bem-vindo, ${session.user?.displayName || session.user?.username || 'colecionador'}`)
      const resume = localStorage.getItem('kurio-resume-path')
      if (resume === '/checkout') {
        localStorage.removeItem('kurio-resume-path')
        void router.navigate({ to: '/checkout' })
      } else if (resume === '/wallets') {
        localStorage.removeItem('kurio-resume-path')
        void router.navigate({ to: '/wallets' })
      } else if (resume?.startsWith('/orders/')) {
        localStorage.removeItem('kurio-resume-path')
        const id = resume.split('/')[2]
        if (id)
          void router.navigate({ to: '/orders/$orderId/confirmation', params: { orderId: id } })
      }
    },
    onError: () => flash('Não foi possível autenticar. Confira os dados e tente novamente.'),
  })
  useEffect(() => {
    const onLogout = () => {
      void logoutAccount().finally(() => {
        queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== 'session' })
        queryClient.setQueryData<SessionResponse>(['session'], { authenticated: false })
        localStorage.removeItem('kurio-user')
        go('/')
      })
    }
    window.addEventListener('kurio-logout', onLogout)
    return () => window.removeEventListener('kurio-logout', onLogout)
  }, [queryClient])
  useEffect(() => {
    const onToast = (event: Event) => flash((event as CustomEvent<string>).detail)
    window.addEventListener('kurio-toast', onToast)
    return () => window.removeEventListener('kurio-toast', onToast)
  }, [])
  useEffect(() => {
    const openAuth = () => setModal(true)
    window.addEventListener('kurio-auth-request', openAuth)
    return () => window.removeEventListener('kurio-auth-request', openAuth)
  }, [])
  useEffect(() => {
    if (
      import.meta.env.VITE_E2E === 'true' &&
      !new URLSearchParams(window.location.search).has('socket-test')
    )
      return
    if (!import.meta.env.DEV && import.meta.env.VITE_MOCKS !== 'true') return
    const versions = eventVersions.current
    const socket = getMarketplaceSocket(userId)
    const onNftUpdated = (event: {
      id: string
      price: string
      available: number
      version: number
    }) => {
      const key = `nft:${event.id}`
      if ((versions.get(key) ?? 0) >= event.version) return
      versions.set(key, event.version)
      const previousNft = queryClient.getQueryData<Nft>(['nft', event.id])
      const cachedQuotes = queryClient.getQueriesData<Quote>({ queryKey: ['quote'] })
      const previousLine = cachedQuotes
        .map(([, quote]) => quote?.items.find((item) => item.nftId === event.id))
        .find(Boolean)
      queryClient.setQueryData<Nft>(['nft', event.id], (previous) =>
        previous ? { ...previous, price: event.price, editions: event.available } : previous
      )
      for (const query of queryClient.getQueryCache().findAll({ queryKey: ['nfts'] }))
        queryClient.setQueryData(query.queryKey, (previous: unknown) => {
          if (!previous || typeof previous !== 'object' || !('items' in previous)) return previous
          const data = previous as NftListResponse
          return {
            ...data,
            items: data.items.map((item) =>
              item.id === event.id
                ? { ...item, price: event.price, editions: event.available }
                : item
            ),
          }
        })
      queryClient.setQueriesData<Quote>({ queryKey: ['quote'] }, (previous) => {
        if (!previous || !previous.items.some((item) => item.nftId === event.id)) return previous
        const items = previous.items.map((item) =>
          item.nftId === event.id
            ? {
                ...item,
                price: event.price,
                available: event.available,
                lineTotal: multiplyEth(event.price, item.quantity),
              }
            : item
        )
        const subtotal = addEth(...items.map((item) => item.lineTotal))
        const discount = previous.couponCode === 'KURIO10' ? percentageEth(subtotal, 10) : '0'
        const changes = previous.changes.filter((change) => change.nftId !== event.id)
        if (
          previousLine &&
          (previousLine.price !== event.price || previousLine.available !== event.available)
        )
          changes.push({
            nftId: event.id,
            reason: previousLine.price !== event.price ? 'price' : 'availability',
            previous:
              previousLine.price !== event.price
                ? previousLine.price
                : String(previousLine.available),
            current: previousLine.price !== event.price ? event.price : String(event.available),
          })
        return {
          ...previous,
          items,
          subtotal,
          discount,
          total: addEth(subtractEth(subtotal, discount), previous.networkFee),
          version: Math.max(previous.version, event.version),
          changes,
        }
      })
      window.dispatchEvent(
        new CustomEvent('kurio-nft-updated', {
          detail: {
            ...event,
            previousPrice: previousNft?.price ?? previousLine?.price,
            previousAvailable: previousNft?.editions ?? previousLine?.available,
          },
        })
      )
      void queryClient.invalidateQueries({ queryKey: ['nfts'] })
      void queryClient.invalidateQueries({ queryKey: ['cart'] })
      void queryClient.invalidateQueries({ queryKey: ['quote'] })
      flash('Preço ou disponibilidade de uma obra foi atualizado.')
    }
    const onOrderUpdated = (event: {
      id: string
      userId: string
      status: OrderRecord['status']
      version: number
      transactionId: string
    }) => {
      if (event.userId !== userId) return
      const key = `order:${event.id}`
      if ((versions.get(key) ?? 0) >= event.version) return
      versions.set(key, event.version)
      queryClient.setQueryData<OrderRecord>(['order', event.id], (previous) =>
        previous && previous.version < event.version
          ? {
              ...previous,
              status: event.status,
              version: event.version,
              transactionId: event.transactionId,
            }
          : previous
      )
    }
    const onReconnect = () => {
      void queryClient.invalidateQueries({ queryKey: ['nfts'] })
      void queryClient.invalidateQueries({ queryKey: ['cart'] })
      void queryClient.invalidateQueries({ queryKey: ['quote'] })
      void queryClient.invalidateQueries({ queryKey: ['order'] })
    }
    socket.on('nft.updated', onNftUpdated)
    socket.on('order.updated', onOrderUpdated)
    socket.io.on('reconnect', onReconnect)
    return () => {
      socket.off('nft.updated', onNftUpdated)
      socket.off('order.updated', onOrderUpdated)
      socket.io.off('reconnect', onReconnect)
      versions.clear()
    }
  }, [queryClient, userId])
  return (
    <AppContext.Provider value={{ cart, add, update, remove, favorites, toggle, auth, flash }}>
      <div className="app">
        <header className="header">
          <Link
            to="/"
            search={(previous) => preserveHomeSearch(previous)}
            className="brand"
            onClick={() => setActiveNav('Início')}
          >
            KURIO<span>®</span>
          </Link>
          <button
            className="mobile-menu icon-btn"
            onClick={() => setMobile(!mobile)}
            aria-label="Abrir menu"
          >
            <Menu />
          </button>
          <nav className={mobile ? 'nav open' : 'nav'}>
            <Link
              to="/"
              search={(previous) => preserveHomeSearch(previous)}
              className="nav-item"
              data-nav-active={activeNav === 'Início'}
              onClick={() => {
                setActiveNav('Início')
                setMobile(false)
              }}
            >
              Início
            </Link>
            <Link
              to="/mercado"
              className="nav-item"
              data-nav-active={activeNav === 'Mercado'}
              onClick={() => {
                setActiveNav('Mercado')
                setMobile(false)
              }}
            >
              Mercado
            </Link>
            <Link
              to="/"
              search={(previous) => preserveHomeSearch(previous)}
              hash="creators"
              className="nav-item"
              data-nav-active={activeNav === 'Criadores'}
              onClick={() => {
                setActiveNav('Criadores')
                setMobile(false)
              }}
            >
              Criadores
            </Link>
            <Link
              to="/"
              search={(previous) => preserveHomeSearch(previous)}
              hash="journal"
              className="nav-item"
              data-nav-active={activeNav === 'Aprenda'}
              onClick={() => {
                setActiveNav('Aprenda')
                setMobile(false)
              }}
            >
              Aprenda
            </Link>
          </nav>
          <div className="head-actions">
            <button
              className="icon-btn"
              aria-label="Buscar"
              onClick={() => document.querySelector<HTMLInputElement>('#search')?.focus()}
            >
              <Search />
            </button>
            <Link to="/carrinho" className="cart-link" aria-label={`Carrinho, ${count} itens`}>
              <ShoppingCart />
              <b>{count}</b>
            </Link>
            {auth ? (
              <Link
                to="/profile"
                className="account-btn"
                aria-label={`Perfil de ${displayName}`}
                title={displayName}
              >
                <UserRound />
                <span className="account-name">{displayName}</span>
              </Link>
            ) : (
              <button className="login-btn" onClick={() => setModal(true)}>
                ↪ Entrar
              </button>
            )}
          </div>
        </header>
        <Outlet />
        <Footer />
        <AuthDialog
          open={modal}
          close={() => setModal(false)}
          success={(payload) => authenticate.mutate(payload)}
        />
        {toast && (
          <div className="toast" role="status">
            <Check size={17} />
            {toast}
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
const rootRoute = new RootRoute({
  component: Layout,
  notFoundComponent: () => (
    <main className="simple-page empty">
      <span className="eyebrow">ERRO 404</span>
      <h1>Página não encontrada</h1>
      <p>O endereço pode ter mudado ou não existe.</p>
      <Link
        className="button primary"
        to="/"
        search={{ tab: 'all', sort: 'recent', page: 1, minPrice: 0.02, maxPrice: 12.3 }}
      >
        Voltar ao início
      </Link>
    </main>
  ),
})
const homeRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/',
  validateSearch: validateHomeSearch,
  component: Home,
})
const detailRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/nfts/$nftId',
  component: Detail,
})
const marketRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/mercado',
  beforeLoad: () => {
    throw redirect({ to: '/nfts/$nftId', params: { nftId: 'emerald-ape' } })
  },
})
const cartRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/carrinho',
  component: CartScreen,
})
const cartAliasRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/cart',
  beforeLoad: () => {
    throw redirect({ to: '/carrinho' })
  },
})
const checkoutRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/checkout',
  component: CheckoutScreen,
})
const paymentAliasRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/pagamento',
  beforeLoad: () => {
    throw redirect({ to: '/checkout' })
  },
})
const confirmRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/orders/$orderId/confirmation',
  component: ConfirmationScreen,
})
const profileRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/profile',
  component: ProfileScreen,
})
const walletsRoute = new Route({
  getParentRoute: () => rootRoute,
  path: '/wallets',
  component: WalletScreen,
})
const routeTree = rootRoute.addChildren([
  homeRoute,
  detailRoute,
  marketRoute,
  cartRoute,
  cartAliasRoute,
  checkoutRoute,
  paymentAliasRoute,
  confirmRoute,
  profileRoute,
  walletsRoute,
])
const router = new Router({ routeTree, defaultPreload: 'intent' })
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
function App() {
  return <RouterProvider router={router} />
}

function Home() {
  const searchState = useSearch({ from: '/' })
  const navigate = useNavigate({ from: '/' })
  const { tab, page, minPrice, maxPrice, sort } = searchState
  const search = searchState.q ?? ''
  const category = searchState.category ?? ''
  const collection = searchState.collection ?? ''
  const network = searchState.network ?? ''
  const updateSearch = (patch: Partial<HomeSearch>, replace = false) =>
    void navigate({ search: (previous) => ({ ...previous, ...patch }), replace })
  const catalog = useQuery({
    queryKey: [
      'nfts',
      { tab, search, category, collection, network, sort, page, minPrice, maxPrice },
    ],
    queryFn: ({ signal }) =>
      getNfts(
        { tab, q: search, category, collection, network, sort, page, minPrice, maxPrice },
        signal
      ),
    staleTime: 30_000,
    retry: 1,
  })
  const featuredQuery = useQuery({
    queryKey: ['featured-collections'],
    queryFn: getFeaturedCollections,
    staleTime: 5 * 60_000,
    retry: 1,
  })
  const [featuredSlide, setFeaturedSlide] = useState(0)
  const routeSlide = featuredQuery.data?.findIndex((item) => item.id === collection) ?? -1
  const activeFeaturedSlide = routeSlide >= 0 ? routeSlide : featuredSlide
  const selectFeaturedSlide = (index: number) => {
    setFeaturedSlide(index)
    if (collection) {
      const selected = featuredQuery.data?.[index]
      if (selected) updateSearch({ collection: selected.id, page: 1 })
    }
  }
  const list = catalog.data?.items ?? []
  const collectionCount = (name: string) =>
    catalog.isLoading ? '…' : catalog.isError ? '—' : (catalog.data?.collectionCounts[name] ?? 0)
  const allCount = catalog.isLoading ? '…' : catalog.isError ? '—' : (catalog.data?.totalAll ?? 0)
  const totalPages = Math.max(
    1,
    Math.ceil((catalog.data?.total ?? 0) / (catalog.data?.pageSize ?? 3))
  )
  const pageStart = Math.max(1, Math.min(page, totalPages - 2))
  const pageNumbers = [pageStart, pageStart + 1, pageStart + 2]
  const selectTab = (next: HomeSearch['tab']) => updateSearch({ tab: next, page: 1 })
  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const order: HomeSearch['tab'][] = ['all', 'new', 'trending']
    const current = order.indexOf(tab)
    const next =
      event.key === 'ArrowRight'
        ? order[(current + 1) % order.length]
        : event.key === 'ArrowLeft'
          ? order[(current + order.length - 1) % order.length]
          : event.key === 'Home'
            ? order[0]
            : event.key === 'End'
              ? order[order.length - 1]
              : undefined
    if (!next) return
    event.preventDefault()
    selectTab(next)
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-catalog-tab="${next}"]`)?.focus()
    )
  }
  return (
    <main>
      <FeaturedCollectionHero
        collections={featuredQuery.data ?? []}
        activeIndex={activeFeaturedSlide}
        selectedCollectionId={collection}
        loading={featuredQuery.isLoading}
        error={featuredQuery.isError}
        onSelect={selectFeaturedSlide}
        onClearCollection={() => updateSearch({ collection: undefined, page: 1 })}
      />
      <section id="market" className="market">
        <aside className="filters">
          <div className="filter-title">
            <h3>Coleções</h3>
            <SlidersHorizontal size={17} />
          </div>
          <button
            className={!category ? 'filter active-filter' : 'filter'}
            onClick={() => {
              updateSearch({ category: undefined, page: 1 })
            }}
          >
            Todas as obras <span>({allCount})</span>
          </button>
          {categories.map((c) => (
            <button
              key={c}
              className={category === c ? 'filter active-filter' : 'filter'}
              onClick={() => {
                updateSearch({ category: category === c ? undefined : c, page: 1 })
              }}
            >
              {c}
              <span>({collectionCount(c)})</span>
            </button>
          ))}
          <h3 className="filter-heading">Faixa de preço</h3>
          <div className="price-inputs">
            <label>
              De
              <input
                aria-label="Preço mínimo em ETH"
                type="number"
                min="0"
                max={maxPrice}
                step="0.01"
                value={minPrice}
                onChange={(e) => {
                  const value = Number(e.target.value)
                  updateSearch({ minPrice: value, maxPrice: Math.max(maxPrice, value), page: 1 })
                }}
              />
            </label>
            <label>
              Até
              <input
                aria-label="Preço máximo em ETH"
                type="number"
                min={minPrice}
                max="12.30"
                step="0.01"
                value={maxPrice}
                onChange={(e) =>
                  updateSearch({ maxPrice: Math.max(minPrice, Number(e.target.value)), page: 1 })
                }
              />
            </label>
          </div>
          <p className="filter-note">
            Preço: {minPrice.toFixed(2).replace('.', ',')} – {maxPrice.toFixed(2).replace('.', ',')}{' '}
            ETH
          </p>
          <button className="small-button" onClick={() => updateSearch({ page: 1 })}>
            Aplicar
          </button>
          <h3 className="filter-heading network-heading">Rede</h3>
          {['Ethereum', 'Polygon', 'Solana'].map((x, i) => (
            <button
              key={x}
              className={network === x ? 'filter active-filter' : 'filter'}
              onClick={() => {
                updateSearch({ network: network === x ? undefined : x, page: 1 })
              }}
            >
              {x}
              <span>({[119, 78, 86][i]})</span>
            </button>
          ))}
          <div className="feature-card">
            <span>NFT EM DESTAQUE</span>
            <h3>
              Uma nova
              <br />
              perspectiva.
            </h3>
            <div className="feature-orb">✳</div>
            <b>Peças com história.</b>
            <p>Descubra a próxima obra da sua coleção.</p>
            <a href="#market">Explorar →</a>
          </div>
        </aside>
        <div className="catalog">
          <div className="catalog-top">
            <div
              className="tabs"
              role="tablist"
              aria-label="Filtros do catálogo"
              onKeyDown={handleTabKeyDown}
            >
              <button
                type="button"
                role="tab"
                id="catalog-tab-all"
                data-catalog-tab="all"
                aria-selected={tab === 'all'}
                tabIndex={tab === 'all' ? 0 : -1}
                className={tab === 'all' ? 'selected' : ''}
                onClick={() => selectTab('all')}
              >
                Todos os NFTs
              </button>
              <button
                type="button"
                role="tab"
                id="catalog-tab-new"
                data-catalog-tab="new"
                aria-selected={tab === 'new'}
                tabIndex={tab === 'new' ? 0 : -1}
                className={tab === 'new' ? 'selected' : ''}
                onClick={() => selectTab('new')}
              >
                Novos lançamentos
              </button>
              <button
                type="button"
                role="tab"
                id="catalog-tab-trending"
                data-catalog-tab="trending"
                aria-selected={tab === 'trending'}
                tabIndex={tab === 'trending' ? 0 : -1}
                className={tab === 'trending' ? 'selected' : ''}
                onClick={() => selectTab('trending')}
              >
                Em alta
              </button>
            </div>
            <label className="sort-label">
              Ordenar por{' '}
              <select
                value={sort}
                onChange={(e) => {
                  updateSearch({ sort: e.target.value as HomeSearch['sort'], page: 1 })
                }}
              >
                <option value="recent">Listados recentemente</option>
                <option value="price">Menor preço</option>
              </select>
            </label>
          </div>
          <div className="search-row">
            <label className="searchbox">
              <Search size={18} />
              <input
                id="search"
                placeholder="Buscar por obra ou criador..."
                value={search}
                onChange={(e) => {
                  updateSearch({ q: e.target.value || undefined, page: 1 }, true)
                }}
              />
              <kbd>⌘ K</kbd>
            </label>
            <button className="mobile-filter">
              <SlidersHorizontal size={17} /> Filtros
            </button>
          </div>
          {catalog.isLoading ? (
            <div className="nft-grid" aria-label="Carregando obras">
              {Array.from({ length: 6 }, (_, i) => (
                <div className="skeleton-card" key={i}>
                  <div className="skeleton-image" />
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              ))}
            </div>
          ) : catalog.isError ? (
            <div className="empty">
              <h3>Não foi possível carregar as obras</h3>
              <p>Verifique sua conexão e tente novamente.</p>
              <button className="small-button" onClick={() => void catalog.refetch()}>
                Tentar novamente
              </button>
            </div>
          ) : list.length ? (
            <div className="nft-grid">
              {list.map((n, i) => (
                <NftCard key={n.id} nft={n} index={i} />
              ))}
            </div>
          ) : (
            <div className="empty">
              <Sparkles />
              <h3>Nenhuma obra encontrada</h3>
              <p>Tente ajustar sua busca ou seus filtros.</p>
              <button
                className="small-button"
                onClick={() => {
                  updateSearch({ q: undefined, category: undefined, network: undefined, page: 1 })
                }}
              >
                Limpar filtros
              </button>
            </div>
          )}
          <div className="pagination">
            <span>
              Mostrando {list.length} de {catalog.data?.total ?? 0} obras · Página {page}
            </span>
            <div>
              <button
                aria-label="Primeira página"
                disabled={page === 1}
                onClick={() => updateSearch({ page: 1 })}
              >
                &laquo;
              </button>
              <button
                aria-label="Página anterior"
                disabled={page === 1}
                onClick={() => updateSearch({ page: Math.max(1, page - 1) })}
              >
                ‹
              </button>
              {pageNumbers.map((number) => (
                <button
                  key={number}
                  className={number === page ? 'page-current' : ''}
                  aria-current={number === page ? 'page' : undefined}
                  disabled={number > totalPages}
                  onClick={() => updateSearch({ page: number })}
                >
                  {number}
                </button>
              ))}
              <button
                aria-label="Próxima página"
                disabled={page >= totalPages}
                onClick={() => updateSearch({ page: Math.min(totalPages, page + 1) })}
              >
                ›
              </button>
              <button
                aria-label="Última página"
                disabled={page >= totalPages}
                onClick={() => updateSearch({ page: totalPages })}
              >
                &raquo;
              </button>
            </div>
          </div>
        </div>
      </section>
      <section className="editorial" id="creators">
        <div className="editorial-card">
          <div className="editorial-art art-one">✳</div>
          <div>
            <span>EDIÇÕES LIMITADAS</span>
            <h2>
              Lançamentos gênesis
              <br />
              de edição limitada
            </h2>
            <p>Colecione edições escassas diretamente dos criadores antes da revelação pública.</p>
            <a className="text-link" href="#market">
              Explorar lançamentos →
            </a>
          </div>
        </div>
        <div className="editorial-card">
          <div className="editorial-art art-two">◉</div>
          <div>
            <span>CURADORIA KURIO</span>
            <h2>
              Arte digital selecionada
              <br />e muito mais
            </h2>
            <p>
              Explore novos artistas, coleções verificadas e obras digitais que definem a cultura.
            </p>
            <a className="text-link" href="#market">
              Conhecer artistas →
            </a>
          </div>
        </div>
      </section>
      <Journal />
    </main>
  )
}
function NftCard({ nft, index }: { nft: Nft; index: number }) {
  const ctx = useCtx()
  return (
    <article className="nft-card">
      <Link
        to="/nfts/$nftId"
        params={{ nftId: nft.id }}
        className="nft-image"
        style={{ '--art-hue': `${index * 39}deg` } as React.CSSProperties}
      >
        <img
          src={photo(nft.image)}
          alt={`Retrato artístico de ${nft.name}, criado por ${nft.artist}`}
          width={900}
          height={990}
          loading={index < 3 ? 'eager' : 'lazy'}
          decoding="async"
        />
        {nft.badge && <span className="badge">{nft.badge}</span>}
        <span className="image-overlay">
          Ver obra <ArrowRight size={15} />
        </span>
      </Link>
      <div className="card-info">
        <div>
          <span className="artist-name">{nft.artist}</span>
          <Link to="/nfts/$nftId" params={{ nftId: nft.id }} className="nft-name">
            {nft.name}
          </Link>
        </div>
        <button
          className={ctx.favorites.includes(nft.id) ? 'heart-btn is-fav' : 'heart-btn'}
          aria-label="Adicionar aos favoritos"
          onClick={() => ctx.toggle(nft.id)}
        >
          <Heart size={18} fill={ctx.favorites.includes(nft.id) ? 'currentColor' : 'none'} />
        </button>
      </div>
      <div className="card-bottom">
        <div>
          <small>PREÇO ATUAL</small>
          <b>
            {nft.price} <em>ETH</em>
          </b>
        </div>
        <button
          className="add-cart"
          aria-label={`Adicionar ${nft.name} ao carrinho`}
          onClick={() => ctx.add(nft)}
        >
          <ShoppingCart size={17} />
        </button>
      </div>
    </article>
  )
}
function Detail() {
  const { nftId } = useParams({ from: '/nfts/$nftId' })
  const { cart, add, favorites, toggle, auth, flash } = useCtx()
  return (
    <NftDetailScreen
      key={nftId}
      nftId={nftId}
      cart={cart}
      add={add}
      favorites={favorites}
      toggle={toggle}
      auth={auth}
      flash={flash}
    />
  )
}
function useCtx() {
  return (
    useContext(AppContext) ?? {
      cart: {},
      add: async () => false,
      update: () => {},
      remove: () => {},
      favorites: emptyFavorites,
      toggle: () => {},
      auth: false,
      flash: () => {},
    }
  )
}
function AuthDialog({
  open,
  close,
  success,
}: {
  open: boolean
  close: () => void
  success: (payload: AuthPayload & { signup: boolean }) => void
}) {
  const [signup, setSignup] = useState(false)
  if (!open) return null
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section
        className="auth-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-heading"
      >
        <button className="modal-close" onClick={close} aria-label="Fechar">
          <X />
        </button>
        <div className="modal-tabs">
          <button className={!signup ? 'tab-active' : ''} onClick={() => setSignup(false)}>
            Entrar
          </button>
          <span>/</span>
          <button className={signup ? 'tab-active' : ''} onClick={() => setSignup(true)}>
            Criar conta
          </button>
        </div>
        <h2 id="auth-heading">{signup ? 'Sua coleção começa aqui.' : 'Boas-vindas de volta.'}</h2>
        <p>
          {signup
            ? 'Crie seu perfil de colecionador e descubra novas obras.'
            : 'Entre para gerenciar sua carteira, coleção e perfil.'}
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const fields = new FormData(e.currentTarget)
            success({
              signup,
              email: String(fields.get('email') ?? ''),
              password: String(fields.get('password') ?? ''),
              username: String(fields.get('username') ?? ''),
            })
          }}
        >
          {signup && (
            <label className="field-label">
              Nome de usuário
              <input name="username" required placeholder="Seu nome" />
            </label>
          )}
          <label className="field-label">
            E-mail
            <input name="email" required type="email" placeholder="voce@email.com" />
          </label>
          <label className="field-label">
            Senha
            <input
              name="password"
              required
              type="password"
              minLength={8}
              placeholder="Mínimo de 8 caracteres"
            />
          </label>
          <button className="button primary full">
            {signup ? 'Criar conta' : 'Entrar'} <ArrowRight size={16} />
          </button>
        </form>
        <div className="or-divider">ou continue com</div>
        <button
          className="social-login"
          onClick={() =>
            success({ signup: false, email: 'alex.morgan@email.com', password: '12345678' })
          }
        >
          Google · Continuar com Google
        </button>
        <p className="auth-foot">
          Ao continuar, você aceita os <a>Termos de uso</a> e a <a>Política de privacidade</a>.
        </p>
      </section>
    </div>
  )
}
function Journal() {
  const posts = [
    {
      image: '/portraits/portrait-01.svg',
      title: 'Como funciona a propriedade de NFTs',
      description: 'Aprenda a colecionar, negociar e verificar ativos digitais.',
      date: '13 SET 2026',
      dateISO: '2026-09-13',
      reading: '4 MIN',
    },
    {
      image: '/portraits/portrait-05.svg',
      title: '10 artistas digitais para acompanhar',
      description: 'Conheça criadores que moldam a cultura digital.',
      date: '08 SET 2026',
      dateISO: '2026-09-08',
      reading: '6 MIN',
    },
    {
      image: '/portraits/portrait-08.svg',
      title: 'Raridade, atributos e procedência',
      description: 'Entenda raridade, proveniência e direitos autorais.',
      date: '02 SET 2026',
      dateISO: '2026-09-02',
      reading: '5 MIN',
    },
    {
      image: '/portraits/portrait-09.svg',
      title: 'Como proteger sua carteira',
      description: 'Proteja sua carteira, seus ativos e sua identidade.',
      date: '27 AGO 2026',
      dateISO: '2026-08-27',
      reading: '4 MIN',
    },
  ]
  return (
    <section className="journal" id="journal" aria-labelledby="journal-title">
      <span className="eyebrow">DIÁRIO DA CUNHAGEM</span>
      <h2 id="journal-title">Ideias que movem a cultura digital</h2>
      <p>
        Histórias, guias e insights para colecionadores sobre o universo da propriedade digital.
      </p>
      <div className="journal-grid">
        {posts.map((post) => (
          <article key={post.title}>
            <img
              src={photo(post.image)}
              alt={`Retrato editorial para ${post.title}`}
              width={900}
              height={990}
              loading="lazy"
              decoding="async"
            />
            <div>
              <small>
                <time dateTime={post.dateISO}>{post.date}</time> · LEITURA DE {post.reading}
              </small>
              <h3>{post.title}</h3>
              <p>{post.description}</p>
              <a href="#journal" aria-label={`Ler mais: ${post.title}`}>
                Ler mais →
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
function Footer() {
  return <SiteFooter />
}
export default App
