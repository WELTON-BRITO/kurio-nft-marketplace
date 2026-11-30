import { useEffect, useState, type FormEvent } from 'react'
import axios from 'axios'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Minus, Plus, ShieldCheck, ShoppingCart, Trash2 } from 'lucide-react'
import {
  deleteCartItem,
  getCart,
  getNfts,
  getQuote,
  getSession,
  setCartQuantity,
  type CartItem,
  type Quote,
} from '../api'
import { formatEth } from '../lib/eth'
import { imageUrl } from '../imageUrl'
import '../cart.css'

const homeSearch = {
  tab: 'all' as const,
  sort: 'recent' as const,
  page: 1,
  minPrice: 0.02,
  maxPrice: 12.3,
}
type InventoryUpdate = {
  id: string
  price: string
  available: number
  previousPrice?: string
  previousAvailable?: number
}

function apiMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<{ message?: string }>(error))
    return error.response?.data?.message ?? fallback
  return fallback
}

export default function CartScreen() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const session = useQuery({ queryKey: ['session'], queryFn: getSession })
  const owner = session.data?.user?.id ?? 'visitor'
  const cartKey = ['cart', owner] as const
  const cart = useQuery({ queryKey: cartKey, queryFn: getCart, enabled: session.isFetched })
  const [coupon, setCoupon] = useState(() => localStorage.getItem('kurio-active-coupon') ?? '')
  const [appliedCoupon, setAppliedCoupon] = useState<string | undefined>(
    () => localStorage.getItem('kurio-active-coupon') ?? undefined
  )
  const [couponFeedback, setCouponFeedback] = useState('')
  const [cartError, setCartError] = useState('')
  const [liveAlert, setLiveAlert] = useState('')
  const [authMessage, setAuthMessage] = useState('')
  const [recommendationPage, setRecommendationPage] = useState(0)
  const quote = useQuery({
    queryKey: ['quote', owner, appliedCoupon ?? ''],
    queryFn: () => getQuote(appliedCoupon),
    enabled: cart.isSuccess,
    retry: false,
  })
  const recommendations = useQuery({
    queryKey: ['cart-recommendations'],
    queryFn: async () => {
      const pages = await Promise.all(
        Array.from({ length: 5 }, (_, index) => getNfts({ tab: 'all', page: index + 1 }))
      )
      return pages.flatMap((page) => page.items)
    },
    staleTime: 60_000,
    retry: 1,
  })
  const mutation = useMutation({
    mutationFn: ({ id, quantity }: { id: string; quantity: number | null }) =>
      quantity === null ? deleteCartItem(id) : setCartQuantity(id, quantity),
    onMutate: async ({ id, quantity }) => {
      setCartError('')
      await client.cancelQueries({ queryKey: cartKey })
      const previous = client.getQueryData<CartItem[]>(cartKey) ?? []
      const optimistic =
        quantity === null
          ? previous.filter((item) => item.nftId !== id)
          : previous.map((item) => (item.nftId === id ? { ...item, quantity } : item))
      client.setQueryData(cartKey, optimistic)
      return { previous }
    },
    onError: (error, _variables, context) => {
      if (context) client.setQueryData(cartKey, context.previous)
      setCartError(apiMessage(error, 'Não foi possível atualizar o carrinho. Tente novamente.'))
    },
    onSuccess: (items) => client.setQueryData(cartKey, items),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: cartKey })
      void client.invalidateQueries({ queryKey: ['quote', owner] })
    },
  })
  const couponMutation = useMutation({
    mutationFn: (code: string | undefined) => getQuote(code),
    onSuccess: (result, code) => {
      const normalized = result.couponCode ?? undefined
      setAppliedCoupon(normalized)
      setCoupon(normalized ?? '')
      setCouponFeedback(
        normalized
          ? `Cupom ${normalized} aplicado.`
          : code
            ? 'Cupom aplicado sem desconto.'
            : 'Cupom removido.'
      )
      if (normalized) localStorage.setItem('kurio-active-coupon', normalized)
      else localStorage.removeItem('kurio-active-coupon')
      client.setQueryData(['quote', owner, normalized ?? ''], result)
    },
    onError: (error) =>
      setCouponFeedback(
        apiMessage(
          error,
          'Não foi possível validar o cupom. Verifique a conexão e tente novamente.'
        )
      ),
  })
  const quoteData = quote.data as Quote | undefined
  const lineById = new Map((quoteData?.items ?? []).map((item) => [item.nftId, item]))
  const recommendationsList = recommendations.data ?? []
  const recommendationPages = Math.max(1, Math.ceil(recommendationsList.length / 5))
  const visibleRecommendations = recommendationsList.slice(
    recommendationPage * 5,
    recommendationPage * 5 + 5
  )

  useEffect(() => {
    const onInventoryUpdate = (event: Event) => {
      const update = (event as CustomEvent<InventoryUpdate>).detail
      const line = client
        .getQueriesData<Quote>({ queryKey: ['quote'] })
        .map(([, value]) => value?.items.find((item) => item.nftId === update.id))
        .find(Boolean)
      if (!line) return
      const changes: string[] = []
      if (update.previousPrice !== undefined && update.previousPrice !== update.price)
        changes.push(
          `preço de ${formatEth(update.previousPrice)} ETH para ${formatEth(update.price)} ETH`
        )
      if (update.previousAvailable !== undefined && update.previousAvailable !== update.available)
        changes.push(`disponibilidade de ${update.previousAvailable} para ${update.available}`)
      if (changes.length)
        setLiveAlert(`${line.name}: ${changes.join(' e ')}. A cotação foi atualizada.`)
    }
    window.addEventListener('kurio-nft-updated', onInventoryUpdate)
    return () => window.removeEventListener('kurio-nft-updated', onInventoryUpdate)
  }, [client])

  const applyCoupon = (event: FormEvent) => {
    event.preventDefault()
    setCouponFeedback('')
    couponMutation.mutate(coupon.trim() || undefined)
  }
  const finalize = () => {
    if (!session.data?.authenticated) {
      localStorage.setItem('kurio-resume-path', '/checkout')
      setAuthMessage(
        'Entre ou crie uma conta para continuar. Os itens do carrinho serão preservados.'
      )
      window.dispatchEvent(new Event('kurio-auth-request'))
      return
    }
    void navigate({ to: '/checkout' })
  }

  if (cart.isLoading || session.isLoading)
    return (
      <main className="simple-page cart-page">
        <div className="cart-skeleton" role="status" aria-label="Carregando carrinho">
          <i />
          <i />
          <i />
        </div>
      </main>
    )
  if (cart.isError)
    return (
      <main className="simple-page cart-page">
        <CartBreadcrumb />
        <section className="empty">
          <h1>Não foi possível carregar o carrinho</h1>
          <p role="alert">{apiMessage(cart.error, 'Verifique sua conexão e tente novamente.')}</p>
          <button className="button primary" onClick={() => void cart.refetch()}>
            Tentar novamente
          </button>
        </section>
      </main>
    )

  const cartItems = cart.data ?? []
  const count = cartItems.reduce((sum, item) => sum + item.quantity, 0)
  const goToCatalog = (
    <Link to="/" search={homeSearch} hash="market">
      Continuar explorando
    </Link>
  )
  return (
    <main className="simple-page cart-page">
      <CartBreadcrumb />
      <div className="cart-heading">
        <div>
          <span className="eyebrow">SUA SELEÇÃO</span>
          <h1>
            Carrinho de NFTs <sup>{count}</sup>
          </h1>
        </div>
        {goToCatalog}
      </div>
      {liveAlert && (
        <p className="cart-live-alert" role="alert">
          {liveAlert}
        </p>
      )}
      {cartError && (
        <p className="cart-error" role="alert">
          {cartError}
        </p>
      )}
      {!cartItems.length ? (
        <section className="empty cart-empty" aria-labelledby="cart-empty-title">
          <ShoppingCart size={36} />
          <h2 id="cart-empty-title">Seu carrinho está vazio</h2>
          <p>Obras extraordinárias estão esperando por você.</p>
          <Link className="button primary" to="/" search={homeSearch} hash="market">
            Explorar o mercado <ArrowRight size={16} />
          </Link>
        </section>
      ) : (
        <>
          <div className="cart-layout">
            <section className="cart-list" aria-label="Itens do carrinho">
              <div className="cart-table-wrap">
                <table className="cart-table">
                  <thead>
                    <tr>
                      <th scope="col">NFTs</th>
                      <th scope="col">Preço</th>
                      <th scope="col">Edições</th>
                      <th scope="col">Total</th>
                      <th scope="col">
                        <span className="visually-hidden">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {cartItems.map((item) => {
                      const nft = lineById.get(item.nftId)
                      if (!nft) return null
                      const unavailable = item.quantity > nft.available
                      return (
                        <tr className="cart-item" key={item.nftId}>
                          <td className="cart-product">
                            <div className="cart-product-details">
                              <Link
                                to="/nfts/$nftId"
                                params={{ nftId: item.nftId }}
                                className="cart-product-image"
                              >
                                <img
                                  src={imageUrl(nft.image)}
                                  alt={`Retrato da obra ${nft.name}, de ${nft.artist}`}
                                  width={900}
                                  height={990}
                                  loading="lazy"
                                  decoding="async"
                                />
                              </Link>
                              <div>
                                <span>{nft.artist}</span>
                                <Link to="/nfts/$nftId" params={{ nftId: item.nftId }}>
                                  {nft.name}
                                </Link>
                                <small>ID do token: #{nft.tokenId ?? item.nftId}</small>
                                {unavailable && (
                                  <small className="cart-stock-error" role="alert">
                                    Disponibilidade insuficiente; reduza as edições.
                                  </small>
                                )}
                              </div>
                            </div>
                          </td>
                          <td data-label="Preço">{formatEth(nft.price)} ETH</td>
                          <td data-label="Edições">
                            <div className="qty-control">
                              <button
                                type="button"
                                aria-label={`Diminuir ${nft.name}`}
                                disabled={item.quantity <= 1 || mutation.isPending}
                                onClick={() =>
                                  mutation.mutate({ id: item.nftId, quantity: item.quantity - 1 })
                                }
                              >
                                <Minus size={14} />
                              </button>
                              <output aria-label={`Quantidade de ${nft.name}`}>
                                {item.quantity}
                              </output>
                              <button
                                type="button"
                                aria-label={`Aumentar ${nft.name}`}
                                disabled={item.quantity >= nft.available || mutation.isPending}
                                onClick={() =>
                                  mutation.mutate({ id: item.nftId, quantity: item.quantity + 1 })
                                }
                              >
                                <Plus size={14} />
                              </button>
                            </div>
                            <small className="available-count">{nft.available} disponíveis</small>
                          </td>
                          <td data-label="Total">
                            <strong>{formatEth(nft.lineTotal)} ETH</strong>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="remove-btn"
                              aria-label={`Remover ${nft.name}`}
                              disabled={mutation.isPending}
                              onClick={() => mutation.mutate({ id: item.nftId, quantity: null })}
                            >
                              <Trash2 size={17} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {quote.isLoading && !quoteData && (
                  <p className="cart-quote-loading" role="status">
                    Calculando preços e disponibilidade…
                  </p>
                )}
                {quote.isError && !quoteData && (
                  <p className="cart-error" role="alert">
                    {apiMessage(quote.error, 'Não foi possível obter a cotação atual.')}
                  </p>
                )}
              </div>
              <Link className="cart-continue-link" to="/" search={homeSearch} hash="market">
                ← Continuar explorando
              </Link>
            </section>

            <aside className="summary cart-summary" aria-labelledby="cart-summary-title">
              <h2 id="cart-summary-title">Resumo da carteira</h2>
              <form className="coupon" onSubmit={applyCoupon}>
                <label htmlFor="cart-coupon">Código promocional</label>
                <div>
                  <input
                    id="cart-coupon"
                    value={coupon}
                    onChange={(event) => setCoupon(event.target.value)}
                    placeholder="Digite o código promocional..."
                    autoComplete="off"
                  />
                  <button type="submit" disabled={couponMutation.isPending}>
                    {couponMutation.isPending ? 'Verificando…' : 'Aplicar'}
                  </button>
                </div>
              </form>
              {couponFeedback && (
                <p
                  className={couponMutation.isError ? 'cart-error' : 'cart-coupon-success'}
                  role={couponMutation.isError ? 'alert' : 'status'}
                >
                  {couponFeedback}
                </p>
              )}
              {appliedCoupon && (
                <button
                  type="button"
                  className="cart-remove-coupon"
                  onClick={() => {
                    setCoupon('')
                    setCouponFeedback('')
                    couponMutation.mutate(undefined)
                  }}
                >
                  Remover cupom {appliedCoupon}
                </button>
              )}
              {quote.isError && (
                <p className="cart-error" role="alert">
                  {apiMessage(quote.error, 'Não foi possível atualizar a cotação.')}
                </p>
              )}
              <dl className="cart-totals">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatEth(quoteData?.subtotal ?? '0')} ETH</dd>
                </div>
                <div>
                  <dt>Desconto do lançamento</dt>
                  <dd>− {formatEth(quoteData?.discount ?? '0')} ETH</dd>
                </div>
                <div>
                  <dt>
                    Taxa de rede <small>(Taxa estimada)</small>
                  </dt>
                  <dd>{formatEth(quoteData?.networkFee ?? '0')} ETH</dd>
                </div>
                <div className="cart-grand-total">
                  <dt>Total</dt>
                  <dd>{formatEth(quoteData?.total ?? '0')} ETH</dd>
                </div>
              </dl>
              {authMessage && (
                <p className="cart-auth-message" role="status">
                  {authMessage}
                </p>
              )}
              <button
                type="button"
                className="button primary full cart-finalize"
                disabled={!quoteData || quote.isLoading || mutation.isPending}
                onClick={finalize}
              >
                Conectar e finalizar <ArrowRight size={17} />
              </button>
              <p className="secure-note">
                <ShieldCheck size={15} /> Cotação simulada pela rede · valores podem mudar
              </p>
            </aside>
          </div>
        </>
      )}

      <section className="cart-recommendations" aria-labelledby="cart-recommendations-title">
        <div className="cart-recommendations-heading">
          <div>
            <span className="eyebrow">DESCOBERTAS PARA VOCÊ</span>
            <h2 id="cart-recommendations-title">Colecionadores também viram</h2>
          </div>
          <div
            className="cart-recommendation-dots"
            role="group"
            aria-label="Páginas de recomendações"
          >
            {Array.from({ length: recommendationPages }, (_, index) => (
              <button
                type="button"
                key={index}
                aria-label={`Mostrar recomendações ${index + 1}`}
                aria-pressed={recommendationPage === index}
                onClick={() => setRecommendationPage(index)}
              >
                •
              </button>
            ))}
          </div>
        </div>
        {recommendations.isLoading ? (
          <p role="status">Carregando recomendações…</p>
        ) : recommendations.isError ? (
          <p role="alert">Não foi possível carregar as recomendações.</p>
        ) : (
          <div className="cart-recommendation-grid">
            {visibleRecommendations.map((nft) => (
              <article className="cart-recommendation" key={nft.id}>
                <Link
                  to="/nfts/$nftId"
                  params={{ nftId: nft.id }}
                  className="cart-recommendation-image"
                >
                  <img
                    src={imageUrl(nft.image)}
                    alt={`Retrato artístico de ${nft.name}, criado por ${nft.artist}`}
                    width={900}
                    height={990}
                    loading="lazy"
                    decoding="async"
                  />
                </Link>
                <div>
                  <span>{nft.artist}</span>
                  <Link to="/nfts/$nftId" params={{ nftId: nft.id }}>
                    {nft.name}
                  </Link>
                  <strong>{formatEth(nft.price)} ETH</strong>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

function CartBreadcrumb() {
  return (
    <nav className="cart-breadcrumb" aria-label="Breadcrumb">
      <Link to="/" search={homeSearch}>
        Início
      </Link>
      <span aria-hidden="true">/</span>
      <Link to="/" search={homeSearch} hash="market">
        Mercado
      </Link>
      <span aria-hidden="true">/</span>
      <span aria-current="page">Carrinho</span>
    </nav>
  )
}
