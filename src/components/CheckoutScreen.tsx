import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { ShieldCheck, UserRound } from 'lucide-react'
import {
  createOrder,
  getCart,
  getOrderByIdempotencyKey,
  getQuote,
  getSession,
  getWallets,
  type CartItem,
  type Quote,
  type WalletRecord,
} from '../api'
import { formatEth } from '../lib/eth'
import { imageUrl } from '../imageUrl'
import '../checkout.css'

type Collector = {
  displayName: string
  username: string
  network: string
  profileName: string
  walletAddress: string
  secondaryWallet: string
  walletType: WalletRecord['type']
  referralCode: string
  email: string
  ensName: string
  useOtherWallet: boolean
  note: string
}
type CollectorErrors = Partial<Record<keyof Collector, string>>
type OrderInput = {
  quoteVersion: number
  couponCode?: string
  items: CartItem[]
  walletId: string
  network: string
  collector: Collector
  payment: 'confirmed' | 'declined'
}
const requestKey = 'kurio-pending-order-key'
const requestIdKey = 'kurio-pending-order-id'

function remainingCartItems(current: CartItem[] | undefined, quote: Quote) {
  if (!current) return current
  const purchased = new Map(quote.items.map((item) => [item.nftId, item.quantity]))
  return current.flatMap((item) => {
    const quantity = item.quantity - (purchased.get(item.nftId) ?? 0)
    return quantity > 0 ? [{ ...item, quantity }] : []
  })
}

function quoteChanged(before: Quote, after: Quote) {
  return (
    before.version !== after.version ||
    before.couponCode !== after.couponCode ||
    before.subtotal !== after.subtotal ||
    before.discount !== after.discount ||
    before.networkFee !== after.networkFee ||
    before.total !== after.total ||
    before.items.length !== after.items.length ||
    after.items.some((item, index) => {
      const previous = before.items[index]
      return (
        !previous ||
        item.nftId !== previous.nftId ||
        item.quantity !== previous.quantity ||
        item.price !== previous.price ||
        item.lineTotal !== previous.lineTotal ||
        item.available !== previous.available
      )
    })
  )
}

export default function CheckoutScreen() {
  const client = useQueryClient()
  const navigate = useNavigate({ from: '/checkout' })
  const session = useQuery({
    queryKey: ['session'],
    queryFn: getSession,
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const userId = session.data?.user?.id
  const [walletId, setWalletId] = useState('')
  const [network, setNetwork] = useState('')
  const [connection, setConnection] = useState<'disconnected' | 'connected' | 'rejected'>(
    'disconnected'
  )
  const [payment, setPayment] = useState<'confirmed' | 'declined'>('confirmed')
  const [needsReview, setNeedsReview] = useState(false)
  const [message, setMessage] = useState('')
  const [validating, setValidating] = useState(false)
  const [collectorErrors, setCollectorErrors] = useState<CollectorErrors>({})
  const [lastPayload, setLastPayload] = useState<OrderInput>()
  const [collectorFields, setCollectorFields] = useState<Partial<Collector>>({ note: '' })
  const [useOtherWallet, setUseOtherWallet] = useState(false)
  const [couponInput, setCouponInput] = useState(
    () => localStorage.getItem('kurio-active-coupon') ?? ''
  )
  const [appliedCoupon, setAppliedCoupon] = useState<string | undefined>(
    () => localStorage.getItem('kurio-active-coupon') ?? undefined
  )
  const [couponError, setCouponError] = useState('')
  const cart = useQuery({
    queryKey: ['cart', userId ?? 'visitor'],
    queryFn: getCart,
    enabled: session.isFetched && Boolean(userId),
  })
  const quote = useQuery({
    queryKey: ['quote', userId, appliedCoupon ?? ''],
    queryFn: () => getQuote(appliedCoupon, cart.data),
    enabled: Boolean(userId) && cart.isSuccess,
    retry: false,
  })
  const wallets = useQuery({
    queryKey: ['wallets', userId],
    queryFn: getWallets,
    enabled: Boolean(userId),
  })
  const quoteData = quote.data as Quote | undefined
  const selected =
    wallets.data?.find((item) => item.id === walletId) ??
    wallets.data?.find((item) => item.primary) ??
    wallets.data?.[0]
  const selectedWalletId = selected?.id ?? ''
  const selectedNetwork = walletId === selected?.id && network ? network : (selected?.network ?? '')
  const collector: Collector = {
    displayName: collectorFields.displayName ?? session.data?.user?.displayName ?? '',
    username: collectorFields.username ?? session.data?.user?.username ?? '',
    network: collectorFields.network ?? selectedNetwork,
    profileName:
      collectorFields.profileName ?? selected?.profileName ?? session.data?.user?.displayName ?? '',
    walletAddress: collectorFields.walletAddress ?? selected?.address ?? '',
    secondaryWallet:
      collectorFields.secondaryWallet ?? wallets.data?.find((item) => !item.primary)?.address ?? '',
    walletType: collectorFields.walletType ?? selected?.type ?? 'MetaMask',
    referralCode: collectorFields.referralCode ?? selected?.referralCode ?? '',
    email: collectorFields.email ?? session.data?.user?.email ?? '',
    ensName: collectorFields.ensName ?? selected?.ensName ?? session.data?.user?.ensName ?? '',
    useOtherWallet: useOtherWallet || Boolean(selected && !selected.primary),
    note: collectorFields.note ?? '',
  }
  const couponMutation = useMutation({
    mutationFn: (code: string | undefined) => getQuote(code, cart.data),
    onSuccess: (result, code) => {
      const normalized = result.couponCode ?? undefined
      setAppliedCoupon(normalized)
      setCouponInput(normalized ?? '')
      setCouponError(
        normalized
          ? `Cupom ${normalized} aplicado.`
          : code
            ? 'Cupom aplicado sem desconto.'
            : 'Cupom removido.'
      )
      if (normalized) localStorage.setItem('kurio-active-coupon', normalized)
      else localStorage.removeItem('kurio-active-coupon')
      client.setQueryData(['quote', userId, normalized ?? ''], result)
    },
    onError: (error) =>
      setCouponError(
        axios.isAxiosError<{ message?: string }>(error)
          ? (error.response?.data?.message ?? 'Não foi possível validar o cupom.')
          : 'Não foi possível validar o cupom.'
      ),
  })
  const order = useMutation({
    mutationFn: async ({ key, payload }: { key: string; payload: OrderInput }) => {
      try {
        return await getOrderByIdempotencyKey(key)
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404)
          return createOrder(payload, key)
        throw error
      }
    },
    onSuccess: async (result) => {
      localStorage.setItem(requestIdKey, result.id)
      if (result.status !== 'pending') {
        localStorage.removeItem(requestKey)
        localStorage.removeItem(requestIdKey)
      }
      if (result.status === 'confirmed') {
        const cartKey = ['cart', userId ?? 'visitor'] as const
        client.setQueryData<CartItem[]>(cartKey, (current) =>
          remainingCartItems(current, result.quote)
        )
        void client.invalidateQueries({ queryKey: cartKey, exact: true })
        localStorage.removeItem('kurio-active-coupon')
      }
      await navigate({ to: '/orders/$orderId/confirmation', params: { orderId: result.id } })
    },
    onError: (error) => {
      const data = axios.isAxiosError(error)
        ? (error.response?.data as
            | { message?: string; code?: string; quote?: Quote; fieldErrors?: CollectorErrors }
            | undefined)
        : undefined
      setMessage(
        data?.message ??
          'Não foi possível confirmar. Tente novamente; a mesma chave recupera o mesmo pedido.'
      )
      if (data?.fieldErrors) setCollectorErrors(data.fieldErrors)
      if ((data?.code === 'QUOTE_CHANGED' || data?.code === 'OUT_OF_STOCK') && data.quote) {
        client.setQueryData(['quote', userId, appliedCoupon ?? ''], data.quote)
        setNeedsReview(true)
      }
      if (data?.code === 'UNAUTHORIZED') {
        localStorage.setItem('kurio-resume-path', '/checkout')
        window.dispatchEvent(new Event('kurio-auth-request'))
      }
    },
  })
  useEffect(() => {
    const key = localStorage.getItem(requestKey)
    if (!userId || !key) return
    let active = true
    void getOrderByIdempotencyKey(key)
      .then(async (recovered) => {
        if (!active) return
        localStorage.setItem(requestIdKey, recovered.id)
        if (recovered.status !== 'pending') {
          localStorage.removeItem(requestKey)
          localStorage.removeItem(requestIdKey)
        }
        if (recovered.status === 'confirmed') {
          const cartKey = ['cart', userId] as const
          client.setQueryData<CartItem[]>(cartKey, (current) =>
            remainingCartItems(current, recovered.quote)
          )
          await client.invalidateQueries({ queryKey: cartKey, exact: true })
          localStorage.removeItem('kurio-active-coupon')
        }
        await navigate({ to: '/orders/$orderId/confirmation', params: { orderId: recovered.id } })
      })
      .catch(() => {
        if (active)
          setMessage(
            'Não foi possível recuperar o estado do pedido. Tente novamente; a chave de idempotência impede duplicar a compra.'
          )
      })
    return () => {
      active = false
    }
  }, [client, navigate, userId])
  if (session.isLoading)
    return (
      <main className="simple-page">
        <p role="status">Carregando sessão…</p>
      </main>
    )
  if (!session.data?.authenticated)
    return (
      <main className="simple-page empty">
        <UserRound />
        <h1>Entre para continuar a compra</h1>
        <p>Seu carrinho será preservado ao voltar do login.</p>
        <button
          className="button primary"
          onClick={() => {
            localStorage.setItem('kurio-resume-path', '/checkout')
            window.dispatchEvent(new Event('kurio-auth-request'))
          }}
        >
          Entrar
        </button>
        <Link to="/cart">Voltar ao carrinho</Link>
      </main>
    )
  if (cart.isLoading || quote.isLoading || wallets.isLoading)
    return (
      <main className="simple-page">
        <div className="cart-skeleton" role="status" aria-label="Carregando pedido">
          <i />
          <i />
          <i />
        </div>
      </main>
    )
  if (!cart.data?.length)
    return (
      <main className="simple-page empty">
        <h1>Seu carrinho está vazio</h1>
        <Link to="/cart">Voltar ao carrinho</Link>
      </main>
    )
  if (cart.isError || quote.isError || wallets.isError || !quoteData)
    return (
      <main className="simple-page empty" role="alert">
        Não foi possível preparar o pagamento. Revise o carrinho e tente novamente.
      </main>
    )
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setMessage('')
    if (validating || order.isPending) return
    const fieldErrors: CollectorErrors = {}
    if (collector.displayName.trim().length < 2)
      fieldErrors.displayName = 'Informe um nome com pelo menos 2 caracteres.'
    if (!/^[a-zA-Z0-9_]{3,30}$/.test(collector.username.trim()))
      fieldErrors.username = 'Use de 3 a 30 letras, números ou sublinhados.'
    if (!['Ethereum', 'Polygon', 'Solana'].includes(collector.network))
      fieldErrors.network = 'Selecione uma rede válida.'
    if (!collector.profileName.trim()) fieldErrors.profileName = 'Informe o nome do perfil.'
    if (
      !selected ||
      !collector.walletAddress ||
      collector.walletAddress.toLowerCase() !== selected.address.toLowerCase()
    )
      fieldErrors.walletAddress = 'Selecione uma carteira cadastrada válida.'
    if (
      collector.secondaryWallet.trim() &&
      !(
        /^(?:[a-z0-9-]+\.)+eth$/i.test(collector.secondaryWallet.trim()) ||
        /^0x[a-fA-F0-9]{40}$/.test(collector.secondaryWallet.trim()) ||
        /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(collector.secondaryWallet.trim())
      )
    )
      fieldErrors.secondaryWallet = 'Informe uma carteira ou nome ENS válido.'
    if (!collector.walletType) fieldErrors.walletType = 'Selecione um tipo de carteira.'
    if (!collector.referralCode.trim()) fieldErrors.referralCode = 'Informe o código de indicação.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(collector.email.trim()))
      fieldErrors.email = 'Informe um e-mail válido.'
    if (!/^(?:[a-z0-9-]+\.)+eth$/i.test(collector.ensName.trim()))
      fieldErrors.ensName = 'Informe um nome ENS válido terminado em .eth.'
    setCollectorErrors(fieldErrors)
    if (Object.keys(fieldErrors).length) {
      setMessage('Revise os dados do colecionador antes de continuar.')
      return
    }
    if (!selected) {
      setMessage('Selecione uma carteira cadastrada.')
      return
    }
    if (connection !== 'connected') {
      setMessage('Conecte a carteira antes de confirmar.')
      return
    }
    setValidating(true)
    try {
      const latest = await client.fetchQuery({
        queryKey: ['quote', userId, appliedCoupon ?? ''],
        queryFn: () => getQuote(appliedCoupon, cart.data),
        staleTime: 0,
        retry: false,
      })
      const unavailable = latest.items.some((item) => item.available < item.quantity)
      if (quoteChanged(quoteData, latest) || unavailable) {
        client.setQueryData(['quote', userId, appliedCoupon ?? ''], latest)
        setNeedsReview(true)
        setMessage(
          unavailable
            ? 'A disponibilidade mudou e não cobre a quantidade no carrinho. Ajuste as quantidades antes de confirmar.'
            : 'Preço, disponibilidade ou taxas mudaram. Revise o novo resumo e confirme novamente.'
        )
        return
      }
      setNeedsReview(false)
      let key = localStorage.getItem(requestKey)
      if (!key) {
        key = crypto.randomUUID()
        localStorage.setItem(requestKey, key)
      }
      const payload: OrderInput = {
        quoteVersion: latest.version,
        couponCode: appliedCoupon,
        items: latest.items.map((item) => ({ nftId: item.nftId, quantity: item.quantity })),
        walletId: selectedWalletId,
        network: selectedNetwork,
        collector,
        payment,
      }
      setLastPayload(payload)
      order.mutate({ key, payload })
    } catch (error) {
      const data = axios.isAxiosError(error)
        ? (error.response?.data as { message?: string; code?: string; quote?: Quote } | undefined)
        : undefined
      setMessage(
        data?.message ??
          'Não foi possível revalidar o pedido por uma falha de rede. Tente novamente; seu carrinho foi mantido.'
      )
      if (!data?.quote) client.setQueryData(['quote', userId, appliedCoupon ?? ''], quoteData)
      if (data?.code === 'QUOTE_CHANGED' && data.quote) {
        client.setQueryData(['quote', userId, appliedCoupon ?? ''], data.quote)
        setNeedsReview(true)
      }
      if (data?.code === 'UNAUTHORIZED') {
        localStorage.setItem('kurio-resume-path', '/checkout')
        window.dispatchEvent(new Event('kurio-auth-request'))
      }
    } finally {
      setValidating(false)
    }
  }
  const connect = () => {
    setConnection(connection === 'connected' ? 'disconnected' : 'connected')
    setMessage('')
  }
  const setCollectorField = (key: keyof Collector, value: string | boolean) => {
    setCollectorFields((current) => ({ ...current, [key]: value }))
    setCollectorErrors((current) => ({ ...current, [key]: undefined }))
    setMessage('')
  }
  const selectWallet = (item: WalletRecord) => {
    setWalletId(item.id)
    setNetwork(item.network)
    setUseOtherWallet(!item.primary)
    setCollectorFields((current) => ({
      ...current,
      profileName: item.profileName ?? item.displayName,
      walletAddress: item.address,
      walletType: item.type,
      referralCode: item.referralCode ?? '',
      ensName: item.ensName ?? current.ensName,
    }))
    setConnection('disconnected')
  }
  const walletField = (
    key: Extract<
      keyof Collector,
      | 'displayName'
      | 'username'
      | 'profileName'
      | 'walletAddress'
      | 'secondaryWallet'
      | 'referralCode'
      | 'email'
    >,
    label: string,
    type = 'text',
    readOnly = false
  ) => {
    const error = collectorErrors[key]
    return (
      <label className="field-label" htmlFor={`checkout-${key}`}>
        {label}
        {key !== 'secondaryWallet' && ' *'}
        <input
          id={`checkout-${key}`}
          type={type}
          required={key !== 'secondaryWallet'}
          readOnly={readOnly}
          value={collector[key]}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `checkout-error-${key}` : undefined}
          onChange={(event) => setCollectorField(key, event.target.value)}
        />
        {error && (
          <small id={`checkout-error-${key}`} className="form-error" role="alert">
            {error}
          </small>
        )}
      </label>
    )
  }
  const marketSearch = {
    tab: 'all' as const,
    sort: 'recent' as const,
    page: 1,
    minPrice: 0.02,
    maxPrice: 12.3,
  }
  const applyCoupon = () => {
    setCouponError('')
    couponMutation.mutate(couponInput.trim() || undefined)
  }
  const chooseOtherWallet = (checked: boolean) => {
    const other = wallets.data?.find((item) => !item.primary)
    const primary = wallets.data?.find((item) => item.primary) ?? wallets.data?.[0]
    if (checked && !other) {
      setMessage('Cadastre uma carteira secundária em Carteiras para usar outra carteira.')
      return
    }
    const item = checked ? other : primary
    if (item) selectWallet(item)
  }
  const ensPrefix = collector.ensName.replace(/\.eth$/i, '')
  return (
    <main className="simple-page checkout-page">
      <nav className="checkout-breadcrumb" aria-label="Breadcrumb">
        <Link to="/" search={marketSearch}>
          Início
        </Link>
        <span aria-hidden="true">/</span>
        <Link to="/" search={marketSearch} hash="market">
          Mercado
        </Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Pagamento</span>
      </nav>
      <div className="page-title checkout-title">
        <div>
          <span className="eyebrow">QUASE LÁ</span>
          <h1>Finalizar pedido</h1>
        </div>
        <div className="steps" aria-label="Etapas do pedido">
          <Link to="/carrinho" className="done">
            1 Carrinho
          </Link>
          <span className="current" aria-current="step">
            2 Pagamento
          </span>
          <span>3 Confirmação</span>
        </div>
      </div>
      <form className="cart-layout checkout-layout" onSubmit={submit} noValidate>
        <section className="checkout-form collector-profile" aria-labelledby="collector-heading">
          <h2 id="collector-heading">Perfil do colecionador</h2>
          <div className="collector-fields">
            {walletField('displayName', 'Nome de exibição')}
            {walletField('username', 'Nome de usuário')}
            <label className="field-label" htmlFor="checkout-network">
              Rede *
              <select
                id="checkout-network"
                required
                value={selectedNetwork}
                aria-invalid={Boolean(collectorErrors.network)}
                aria-describedby={collectorErrors.network ? 'checkout-error-network' : undefined}
                onChange={(event) => {
                  const match = wallets.data?.find((item) => item.network === event.target.value)
                  if (match) selectWallet(match)
                  setCollectorErrors((current) => ({ ...current, network: undefined }))
                }}
              >
                {Array.from(new Set((wallets.data ?? []).map((item) => item.network))).map(
                  (item) => (
                    <option key={item}>{item}</option>
                  )
                )}
              </select>
              {collectorErrors.network && (
                <small id="checkout-error-network" className="form-error" role="alert">
                  {collectorErrors.network}
                </small>
              )}
            </label>
            {walletField('profileName', 'Nome do perfil')}
            {walletField('walletAddress', 'Endereço da carteira', 'text', true)}
            {walletField('secondaryWallet', 'ENS ou carteira secundária (opcional)')}
            <label className="field-label" htmlFor="checkout-walletType">
              Tipo de carteira *
              <input
                id="checkout-walletType"
                required
                readOnly
                value={collector.walletType}
                aria-invalid={Boolean(collectorErrors.walletType)}
                aria-describedby={
                  collectorErrors.walletType ? 'checkout-error-walletType' : undefined
                }
              />
              {collectorErrors.walletType && (
                <small id="checkout-error-walletType" className="form-error" role="alert">
                  {collectorErrors.walletType}
                </small>
              )}
            </label>
            {walletField('referralCode', 'Código de indicação')}
            {walletField('email', 'E-mail', 'email')}
            <label className="field-label" htmlFor="checkout-ensName">
              Nome ENS *
              <div className="ens-field">
                <input
                  id="checkout-ensName"
                  required
                  value={ensPrefix}
                  aria-invalid={Boolean(collectorErrors.ensName)}
                  aria-describedby={collectorErrors.ensName ? 'checkout-error-ensName' : undefined}
                  onChange={(event) => setCollectorField('ensName', `${event.target.value}.eth`)}
                />
                <select
                  aria-label="Sufixo ENS"
                  value=".eth"
                  onChange={(event) =>
                    setCollectorField('ensName', `${ensPrefix}${event.target.value}`)
                  }
                >
                  <option value=".eth">.eth</option>
                </select>
              </div>
              {collectorErrors.ensName && (
                <small id="checkout-error-ensName" className="form-error" role="alert">
                  {collectorErrors.ensName}
                </small>
              )}
            </label>
            <label className="collector-note field-label" htmlFor="checkout-note">
              Observação do colecionador (opcional)
              <textarea
                id="checkout-note"
                rows={3}
                value={collector.note}
                onChange={(event) => setCollectorField('note', event.target.value)}
              />
            </label>
          </div>
          <label className="use-another-wallet">
            <input
              type="checkbox"
              checked={collector.useOtherWallet}
              onChange={(event) => chooseOtherWallet(event.target.checked)}
            />{' '}
            Usar outra carteira?
          </label>
        </section>
        <aside className="summary checkout-summary">
          <h2>Seus NFTs</h2>
          {quoteData.items.map((item) => (
            <div className="summary-item checkout-summary-item" key={item.nftId}>
              <img
                src={imageUrl(item.image)}
                alt={`Retrato da obra ${item.name}`}
                width={900}
                height={990}
                decoding="async"
              />
              <span>
                {item.name}
                <small>ID do token: #{item.tokenId ?? item.nftId}</small>
                <small>
                  (x {item.quantity}) · {item.price} ETH cada
                </small>
              </span>
              <b>{formatEth(item.lineTotal)} ETH</b>
            </div>
          ))}
          <div className="checkout-coupon">
            <label htmlFor="checkout-coupon">Código promocional</label>
            <div>
              <input
                id="checkout-coupon"
                placeholder="Digite o código promocional..."
                value={couponInput}
                onChange={(event) => setCouponInput(event.target.value)}
              />
              <button type="button" disabled={couponMutation.isPending} onClick={applyCoupon}>
                {couponMutation.isPending ? 'Verificando…' : 'Aplicar'}
              </button>
            </div>
            {couponError && (
              <p
                className={couponMutation.isError ? 'form-error' : 'checkout-coupon-success'}
                role={couponMutation.isError ? 'alert' : 'status'}
              >
                {couponError}
              </p>
            )}
          </div>
          <div className="checkout-totals">
            <div>
              <span>Subtotal</span>
              <b>{formatEth(quoteData.subtotal)} ETH</b>
            </div>
            <div>
              <span>Desconto do lançamento</span>
              <b>− {formatEth(quoteData.discount)} ETH</b>
            </div>
            <div>
              <span>
                Taxa de rede <small>(Taxa estimada)</small>
              </span>
              <b>{formatEth(quoteData.networkFee)} ETH</b>
            </div>
            <div className="total">
              <span>Total</span>
              <b>{formatEth(quoteData.total)} ETH</b>
            </div>
          </div>
          <h2 className="checkout-wallet-heading">Carteira e rede</h2>
          {!wallets.data?.length ? (
            <div id="wallet-required-message" className="wallet-required" role="status">
              <p>Nenhuma carteira cadastrada. Cadastre uma para habilitar o pagamento.</p>
              <Link className="button secondary" to="/wallets">
                Cadastrar carteira
              </Link>
            </div>
          ) : (
            <>
              <div className="wallet-options">
                {wallets.data.map((item) => (
                  <label
                    className={
                      selectedWalletId === item.id ? 'wallet-option chosen' : 'wallet-option'
                    }
                    key={item.id}
                  >
                    <input
                      type="radio"
                      name="wallet"
                      value={item.id}
                      checked={selectedWalletId === item.id}
                      onChange={() => selectWallet(item)}
                    />
                    <span>
                      <b>
                        {item.alias}
                        {item.primary ? ' · Principal' : ''}
                      </b>
                      <small>
                        {item.network} · {item.address}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              <label className="field-label checkout-network-select">
                Rede de pagamento
                <select
                  value={selectedNetwork}
                  onChange={(event) => {
                    const match = wallets.data?.find((item) => item.network === event.target.value)
                    if (match) selectWallet(match)
                  }}
                >
                  {Array.from(new Set(wallets.data.map((item) => item.network))).map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
              <div className="wallet-connection">
                <span role="status">
                  Carteira{' '}
                  {connection === 'connected'
                    ? 'conectada'
                    : connection === 'rejected'
                      ? 'recusada'
                      : 'desconectada'}
                </span>
                <button type="button" className="button secondary" onClick={connect}>
                  {connection === 'connected' ? 'Desconectar' : 'Simular conexão'}
                </button>
                <button
                  type="button"
                  className="plain-btn"
                  onClick={() => {
                    setConnection('rejected')
                    setMessage('Conexão recusada pela carteira simulada.')
                  }}
                >
                  Simular recusa
                </button>
              </div>
            </>
          )}
          <fieldset className="payment-simulation">
            <legend>Resultado simulado da carteira</legend>
            <label>
              <input
                type="radio"
                name="payment-result"
                checked={payment === 'confirmed'}
                onChange={() => setPayment('confirmed')}
              />{' '}
              Aprovar
            </label>
            <label>
              <input
                type="radio"
                name="payment-result"
                checked={payment === 'declined'}
                onChange={() => setPayment('declined')}
              />{' '}
              Recusar pagamento
            </label>
          </fieldset>
          <div className="payment-callout">
            <ShieldCheck />
            <p>
              <b>Revisão final</b>
              <br />A cotação é conferida novamente antes do envio.
            </p>
          </div>
          {message && (
            <p id="checkout-message" className="form-error" role="alert">
              {message}
            </p>
          )}
          {!selected && (wallets.data?.length ?? 0) > 0 && (
            <p id="wallet-required-message" className="muted" role="status">
              Selecione uma carteira cadastrada para continuar.
            </p>
          )}
          {selected && connection !== 'connected' && (
            <p className="muted" role="status">
              Conecte a carteira selecionada para confirmar a compra.
            </p>
          )}
          {order.isError && lastPayload && !needsReview && (
            <button
              type="button"
              className="plain-btn accent"
              onClick={() => {
                setMessage('')
                const key = localStorage.getItem(requestKey)
                if (key) order.mutate({ key, payload: lastPayload })
              }}
            >
              Recuperar / tentar novamente com a mesma chave
            </button>
          )}
          {(validating || order.isPending) && (
            <p className="payment-progress" role="status" aria-live="polite">
              {validating
                ? 'Verificando preço, disponibilidade e taxas…'
                : 'Enviando pedido à carteira…'}
            </p>
          )}
          <button
            className="button primary full"
            aria-describedby={
              message ? 'checkout-message' : !selected ? 'wallet-required-message' : undefined
            }
            disabled={
              validating ||
              order.isPending ||
              !selected ||
              connection !== 'connected' ||
              wallets.isLoading
            }
          >
            {validating
              ? 'Verificando valores…'
              : order.isPending
                ? 'Enviando pedido…'
                : 'Confirmar compra'}
          </button>
          <p className="muted tiny">
            {needsReview
              ? 'O resumo foi atualizado. Clique novamente para confirmar a nova cotação.'
              : 'Você poderá revisar os valores antes da confirmação.'}
          </p>
        </aside>
      </form>
    </main>
  )
}
