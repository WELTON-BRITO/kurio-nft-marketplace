import { useEffect } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { ArrowRight, Check, Clock3, ExternalLink, X } from 'lucide-react'
import { getOrder } from '../api'
import { formatEth } from '../lib/eth'
import '../confirmation.css'

const requestKey = 'kurio-pending-order-key'
const requestIdKey = 'kurio-pending-order-id'
const homeSearch = {
  tab: 'all' as const,
  sort: 'recent' as const,
  page: 1,
  minPrice: 0.02,
  maxPrice: 12.3,
}

function transactionDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? 'Data indisponível'
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeStyle: 'short' }).format(date)
}

export default function ConfirmationScreen() {
  const client = useQueryClient()
  const { orderId } = useParams({ from: '/orders/$orderId/confirmation' })
  const order = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => getOrder(orderId),
    retry: false,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 2000 : false),
  })
  const receipt = order.data
  const orderStatus = receipt?.status
  useEffect(() => {
    if (orderStatus === 'confirmed') {
      void client.invalidateQueries({ queryKey: ['cart'] })
      localStorage.removeItem('kurio-active-coupon')
    }
    if (
      receipt?.id &&
      orderStatus !== 'pending' &&
      localStorage.getItem(requestIdKey) === receipt.id
    ) {
      localStorage.removeItem(requestKey)
      localStorage.removeItem(requestIdKey)
    }
  }, [client, receipt?.id, orderStatus])

  if (order.isLoading)
    return (
      <main className="simple-page confirmation-page">
        <p role="status">Consultando o pedido real…</p>
      </main>
    )
  if (order.isError) {
    const status = axios.isAxiosError(order.error) ? order.error.response?.status : undefined
    if (status === 401)
      return (
        <main className="simple-page confirmation-page">
          <section className="confirmation-state" role="alert">
            <UserIcon />
            <h1>Entre para consultar seu pedido</h1>
            <p>O recibo é privado e será retomado após autenticar.</p>
            <button
              className="button primary"
              onClick={() => {
                localStorage.setItem('kurio-resume-path', `/orders/${orderId}/confirmation`)
                window.dispatchEvent(new Event('kurio-auth-request'))
              }}
            >
              Entrar
            </button>
            <Link className="text-link" to="/" search={homeSearch}>
              Voltar ao início
            </Link>
          </section>
        </main>
      )
    if (status === 404)
      return (
        <main className="simple-page confirmation-page">
          <section className="confirmation-state" role="alert">
            <X />
            <span className="eyebrow">PEDIDO NÃO ENCONTRADO</span>
            <h1>Não foi possível localizar este pedido</h1>
            <p>Confira o identificador ou volte ao mercado. Nenhum recibo foi emitido.</p>
            <Link className="button primary" to="/" search={homeSearch} hash="market">
              Voltar ao mercado <ArrowRight size={16} />
            </Link>
          </section>
        </main>
      )
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state" role="alert">
          <X />
          <h1>Falha ao consultar o pedido</h1>
          <p>O recibo não foi carregado. Verifique a conexão e tente novamente.</p>
          <button className="button primary" onClick={() => void order.refetch()}>
            Tentar novamente
          </button>
          <Link className="text-link" to="/" search={homeSearch}>
            Voltar ao início
          </Link>
        </section>
      </main>
    )
  }
  if (!receipt)
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state" role="alert">
          <h1>Pedido indisponível</h1>
          <p>Não há dados de confirmação para este identificador.</p>
          <Link to="/" search={homeSearch}>
            Voltar ao início
          </Link>
        </section>
      </main>
    )
  if (receipt.id !== orderId)
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state" role="alert">
          <X />
          <h1>Pedido inválido</h1>
          <p>O identificador consultado não corresponde ao recibo retornado.</p>
          <Link className="button secondary" to="/" search={homeSearch}>
            Voltar ao início
          </Link>
        </section>
      </main>
    )
  if (receipt.status === 'pending')
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state pending-state" role="status">
          <div className="success-icon">
            <Clock3 />
          </div>
          <span className="eyebrow">PEDIDO PENDENTE</span>
          <h1>Aguardando confirmação da rede</h1>
          <p>
            O pedido {receipt.id} ainda não foi confirmado. Esta tela consultará o status novamente;
            nenhum recibo de sucesso foi emitido.
          </p>
          <Link className="button secondary" to="/carrinho">
            Voltar ao carrinho
          </Link>
        </section>
      </main>
    )
  if (receipt.status === 'declined')
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state declined-state" role="alert">
          <div className="success-icon declined">
            <X />
          </div>
          <span className="eyebrow">PAGAMENTO RECUSADO</span>
          <h1>O pedido não foi concluído</h1>
          <p>
            {receipt.failureReason ?? 'A carteira recusou a transação.'} Seus itens continuam no
            carrinho.
          </p>
          <Link className="button primary" to="/carrinho">
            Revisar carrinho
          </Link>
        </section>
      </main>
    )
  if (receipt.status !== 'confirmed')
    return (
      <main className="simple-page confirmation-page">
        <section className="confirmation-state" role="alert">
          <h1>Status de pedido desconhecido</h1>
          <p>Não foi possível emitir um recibo sem confirmação da rede.</p>
          <Link to="/carrinho">Voltar ao carrinho</Link>
        </section>
      </main>
    )

  return (
    <main className="simple-page confirmation-page">
      <header className="confirmed-heading">
        <Link
          to="/"
          search={homeSearch}
          className="confirmation-close"
          aria-label="Fechar confirmação"
        >
          <X size={20} />
        </Link>
        <div className="success-icon">
          <Check size={30} />
        </div>
        <span className="eyebrow">THANK YOU</span>
        <h1>
          Seus NFTs agora estão
          <br /> na sua carteira
        </h1>
        <p>
          Sua compra foi confirmada na rede {receipt.network}. Abaixo está o recibo consultado para
          este pedido.
        </p>
      </header>
      <section className="confirmation-facts" aria-label="Resumo da confirmação">
        <div>
          <span>ID da transação</span>
          <b className="transaction-id">{receipt.transactionId}</b>
        </div>
        <div>
          <span>Data</span>
          <b>
            <time dateTime={receipt.createdAt}>{transactionDate(receipt.createdAt)}</time>
          </b>
        </div>
        <div>
          <span>Total</span>
          <b>{formatEth(receipt.quote.total)} ETH</b>
        </div>
        <div>
          <span>Carteira</span>
          <b>
            {receipt.wallet.alias}
            <small>{receipt.network}</small>
          </b>
        </div>
      </section>
      <section className="transaction-details" aria-labelledby="transaction-details-title">
        <h2 id="transaction-details-title">Detalhes da transação</h2>
        <div className="transaction-table-wrap">
          <table className="transaction-table" aria-labelledby="transaction-details-title">
            <thead>
              <tr>
                <th scope="col">NFTs</th>
                <th scope="col">Edições</th>
                <th scope="col">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {receipt.quote.items.map((item) => (
                <tr key={item.nftId}>
                  <td>
                    {item.name}
                    <small>ID do token: #{item.tokenId ?? item.nftId}</small>
                  </td>
                  <td>{item.quantity}</td>
                  <td>{formatEth(item.lineTotal)} ETH</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="confirmation-totals">
          <div>
            <dt>Subtotal</dt>
            <dd>{formatEth(receipt.quote.subtotal)} ETH</dd>
          </div>
          {receipt.quote.discount !== '0' && (
            <div>
              <dt>Desconto</dt>
              <dd>− {formatEth(receipt.quote.discount)} ETH</dd>
            </div>
          )}
          <div>
            <dt>Taxa de rede</dt>
            <dd>{formatEth(receipt.quote.networkFee)} ETH</dd>
          </div>
          <div className="confirmation-total">
            <dt>Total</dt>
            <dd>{formatEth(receipt.quote.total)} ETH</dd>
          </div>
        </dl>
      </section>
      <p className="network-confirmation">
        <Check size={17} /> Transação confirmada pela simulação na rede {receipt.network}.
      </p>
      <div className="confirmation-actions">
        <a
          className="button primary"
          href={`https://etherscan.io/tx/${encodeURIComponent(receipt.transactionId)}`}
          target="_blank"
          rel="noreferrer"
        >
          Ver no Etherscan <ExternalLink size={16} />
        </a>
        <Link className="button secondary" to="/" search={homeSearch}>
          Voltar ao início
        </Link>
      </div>
    </main>
  )
}

function UserIcon() {
  return (
    <span className="confirmation-user-icon" aria-hidden="true">
      ◎
    </span>
  )
}
