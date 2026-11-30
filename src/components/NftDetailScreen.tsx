import { useState, type KeyboardEvent } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  Check,
  Copy,
  Heart,
  Link2,
  Minus,
  Plus,
  Share2,
  Star,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { getFeaturedCollections, getNft, getNftReviews, getNfts } from '../api'
import type { Nft } from '../domain'
import { imageUrl } from '../imageUrl'
import '../nft-detail.css'

type Props = {
  nftId: string
  cart: Record<string, number>
  add: (nft: Nft, quantity?: number) => Promise<boolean>
  favorites: string[]
  toggle: (id: string) => void
  auth: boolean
  flash: (message: string) => void
}

const homeSearch = {
  tab: 'all' as const,
  sort: 'recent' as const,
  page: 1,
  minPrice: 0.02,
  maxPrice: 12.3,
}
const detailGallery = [
  '/portraits/nft-portrait-04.jpg',
  '/portraits/nft-portrait-05.jpg',
  '/portraits/nft-portrait-06.jpg',
]

export default function NftDetailScreen({
  nftId,
  cart,
  add,
  favorites,
  toggle,
  auth,
  flash,
}: Props) {
  const navigate = useNavigate({ from: '/nfts/$nftId' })
  const [quantity, setQuantity] = useState(1)
  const [activeImage, setActiveImage] = useState(0)
  const [zoomed, setZoomed] = useState(false)
  const [edition, setEdition] = useState('')
  const [activeTab, setActiveTab] = useState<'details' | 'reviews'>('details')
  const [relatedPage, setRelatedPage] = useState(1)
  const nftQuery = useQuery({
    queryKey: ['nft', nftId],
    queryFn: ({ signal }) => getNft(nftId, signal),
    retry: false,
  })
  const nft = nftQuery.data
  const featuredQuery = useQuery({
    queryKey: ['featured-collections'],
    queryFn: getFeaturedCollections,
    staleTime: 5 * 60_000,
    retry: 1,
    enabled: Boolean(nft),
  })
  const featuredCollection = featuredQuery.data?.find((collection) =>
    collection.nftIds.includes(nft?.id ?? '')
  )
  const relatedQuery = useQuery({
    queryKey: ['nfts', 'related', nftId, featuredCollection?.id ?? nft?.category, relatedPage],
    queryFn: () =>
      getNfts(
        featuredCollection
          ? { collection: featuredCollection.id, page: relatedPage }
          : { category: nft!.category, page: relatedPage }
      ),
    enabled: Boolean(nft),
    staleTime: 30_000,
    retry: 1,
  })
  const reviewsQuery = useQuery({
    queryKey: ['nft-reviews', nftId],
    queryFn: ({ signal }) => getNftReviews(nftId, signal),
    enabled: Boolean(nft) && activeTab === 'reviews',
    retry: 1,
  })

  if (nftQuery.isLoading)
    return (
      <main className="nft-detail-page">
        <div className="detail-skeleton" role="status" aria-label="Carregando detalhes do NFT">
          <i />
          <i />
        </div>
      </main>
    )
  if (nftQuery.isError || !nft)
    return (
      <main className="nft-detail-page">
        <DetailBreadcrumb />
        <section className="detail-not-found" role="alert">
          <span className="eyebrow">MERCADO KURIO</span>
          <h1>Obra não encontrada</h1>
          <p>Este NFT pode ter sido removido ou o endereço está incorreto.</p>
          <div>
            <Link className="button secondary" to="/" search={homeSearch}>
              Voltar ao início
            </Link>
            <Link className="button primary" to="/" hash="market" search={homeSearch}>
              Explorar o mercado
            </Link>
          </div>
        </section>
      </main>
    )

  const available = Math.max(0, nft.editions - (cart[nft.id] ?? 0))
  const selectedQuantity = Math.min(quantity, available)
  const rating = reviewsQuery.data?.rating ?? nft.rating ?? 4.8
  const reviewCount = reviewsQuery.data?.total ?? nft.reviewCount ?? 0
  const collectionName = featuredCollection?.title ?? nft.collectionName ?? nft.category
  const images = [nft.image, ...detailGallery]
  const editionOptions =
    available <= 1
      ? ['1/1', '1/10', '1/50', 'ABERTA']
      : available <= 10
        ? ['1/10', '1/50', 'ABERTA']
        : available <= 50
          ? ['1/50', 'ABERTA']
          : ['ABERTA']
  const selectedEdition = editionOptions.includes(edition) ? edition : editionOptions[0]
  const relatedItems = relatedQuery.data?.items.filter((item) => item.id !== nft.id) ?? []
  const totalRelatedPages = Math.min(
    3,
    Math.max(1, Math.ceil((relatedQuery.data?.total ?? 0) / (relatedQuery.data?.pageSize ?? 3)))
  )
  const isFavorite = favorites.includes(nft.id)

  const handleTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const tabs = ['details', 'reviews'] as const
    const current = tabs.indexOf(activeTab)
    const next =
      event.key === 'ArrowRight'
        ? tabs[(current + 1) % tabs.length]
        : event.key === 'ArrowLeft'
          ? tabs[(current + tabs.length - 1) % tabs.length]
          : event.key === 'Home'
            ? tabs[0]
            : event.key === 'End'
              ? tabs[1]
              : undefined
    if (!next) return
    event.preventDefault()
    setActiveTab(next)
    requestAnimationFrame(() =>
      document.querySelector<HTMLButtonElement>(`[data-detail-tab="${next}"]`)?.focus()
    )
  }
  const addToCart = async () => {
    if (await add(nft, selectedQuantity))
      flash(
        `${selectedQuantity} ${selectedQuantity === 1 ? 'edição adicionada' : 'edições adicionadas'} ao carrinho.`
      )
  }
  const buy = async () => {
    if (await add(nft, selectedQuantity)) await navigate({ to: '/checkout' })
  }
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      flash('Link da obra copiado.')
    } catch {
      flash('Não foi possível copiar o link desta obra.')
    }
  }
  const share = async () => {
    if (!navigator.share) {
      await copyLink()
      return
    }
    try {
      await navigator.share({ title: nft.name, url: window.location.href })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      flash('Não foi possível compartilhar esta obra.')
    }
  }

  return (
    <main className="nft-detail-page">
      <DetailBreadcrumb />
      <div className="nft-detail-layout">
        <section className="detail-gallery" aria-label={`Galeria de ${nft.name}`}>
          <div className="detail-thumbnails" role="group" aria-label="Imagens da obra">
            {images.map((image, index) => (
              <button
                type="button"
                key={`${image}-${index}`}
                aria-label={`Exibir imagem ${index + 1} de ${nft.name}`}
                aria-pressed={activeImage === index}
                onClick={() => {
                  setActiveImage(index)
                  setZoomed(false)
                }}
              >
                <img
                  src={imageUrl(image)}
                  alt=""
                  width={900}
                  height={990}
                  loading="lazy"
                  decoding="async"
                />
              </button>
            ))}
          </div>
          <div className={`detail-art${zoomed ? ' is-zoomed' : ''}`}>
            <img
              src={imageUrl(images[activeImage])}
              alt={`Retrato artístico de ${nft.name}, criado por ${nft.artist}`}
              width={900}
              height={990}
              fetchPriority="high"
              decoding="async"
            />
            <span className="detail-number">
              {String(activeImage + 1).padStart(2, '0')} / {images.length}
            </span>
            <button
              type="button"
              className="detail-zoom"
              aria-label={zoomed ? 'Reduzir imagem' : 'Ampliar imagem'}
              aria-pressed={zoomed}
              onClick={() => setZoomed((value) => !value)}
            >
              {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
            </button>
          </div>
        </section>

        <section className="detail-info" aria-labelledby="nft-title">
          <div className="detail-topline">
            <span className="eyebrow">
              {nft.category.toUpperCase()} · {nft.network.toUpperCase()}
            </span>
            <span className="verified">
              <Check size={14} /> Verificado
            </span>
          </div>
          <h1 id="nft-title">{nft.name}</h1>
          <p className="detail-creator">
            Criado por <b>{nft.artist}</b>
          </p>
          <div
            className="detail-rating"
            aria-label={`${rating.toFixed(1)} de 5 estrelas, ${reviewCount} avaliações`}
          >
            <span aria-hidden="true">
              {Array.from({ length: 5 }, (_, index) => (
                <Star
                  key={index}
                  size={16}
                  fill={index < Math.round(rating) ? 'currentColor' : 'none'}
                />
              ))}
            </span>
            <b>{rating.toFixed(1)}</b>
            <a href="#nft-reviews" onClick={() => setActiveTab('reviews')}>
              ({reviewCount} avaliações)
            </a>
          </div>
          <p className="detail-description">
            {nft.description ??
              `Retrato digital de ${nft.name}, criado por ${nft.artist} para a coleção ${collectionName}.`}
          </p>
          <div className="detail-price-block">
            <span>PREÇO ATUAL</span>
            <strong>
              {nft.price} <em>ETH</em>
            </strong>
          </div>
          <label className="detail-field">
            Edição
            <select
              aria-label="Edição"
              value={selectedEdition}
              onChange={(event) => setEdition(event.target.value)}
            >
              {editionOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <div className="detail-quantity">
            <span>Quantidade</span>
            <div>
              <button
                type="button"
                aria-label="Diminuir quantidade"
                disabled={selectedQuantity <= 1}
                onClick={() => setQuantity((value) => Math.max(1, value - 1))}
              >
                <Minus size={16} />
              </button>
              <output aria-live="polite">{selectedQuantity}</output>
              <button
                type="button"
                aria-label="Aumentar quantidade"
                disabled={selectedQuantity >= available}
                onClick={() => setQuantity((value) => Math.min(available, value + 1))}
              >
                <Plus size={16} />
              </button>
            </div>
            <small>{available} disponíveis</small>
          </div>
          {available === 0 && (
            <p className="detail-stock-empty" role="status">
              Esta edição está esgotada ou já está no seu carrinho.
            </p>
          )}
          <div className="detail-actions">
            <button
              type="button"
              className="button primary"
              disabled={available === 0}
              onClick={() => void buy()}
            >
              COMPRAR <ArrowRight size={17} />
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={available === 0}
              onClick={() => void addToCart()}
            >
              Adicionar ao carrinho
            </button>
            <button
              type="button"
              className={`detail-favorite${isFavorite ? ' is-favorite' : ''}`}
              title={auth ? 'Salvar nos favoritos' : 'Entre para favoritar esta obra'}
              aria-pressed={isFavorite}
              onClick={() => toggle(nft.id)}
            >
              <Heart size={18} fill={isFavorite ? 'currentColor' : 'none'} />
              {isFavorite ? 'Favoritado' : 'Favoritar'}
            </button>
          </div>
          <div className="detail-share" aria-label="Compartilhar obra">
            <button type="button" aria-label="Copiar link da obra" onClick={() => void copyLink()}>
              <Copy size={17} />
            </button>
            <button type="button" aria-label="Compartilhar obra" onClick={() => void share()}>
              <Share2 size={17} />
            </button>
            <button type="button" aria-label="Abrir link da obra" onClick={() => void copyLink()}>
              <Link2 size={17} />
            </button>
          </div>
          <dl className="detail-metadata-grid">
            <div>
              <dt>ID do token</dt>
              <dd>#{nft.tokenId ?? nft.id}</dd>
            </div>
            <div>
              <dt>Coleção</dt>
              <dd>{collectionName}</dd>
            </div>
            <div>
              <dt>Disponibilidade</dt>
              <dd>
                {available} de {nft.editions} edições
              </dd>
            </div>
          </dl>
          <div className="detail-attributes">
            <h2>Atributos</h2>
            <div>
              {(
                nft.attributes ?? [
                  { traitType: 'Categoria', value: nft.category },
                  { traitType: 'Rede', value: nft.network },
                ]
              ).map((attribute) => (
                <span key={attribute.traitType}>
                  <small>{attribute.traitType}</small>
                  <b>{attribute.value}</b>
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section className="detail-information">
        <div
          className="detail-tabs"
          role="tablist"
          aria-label="Informações da obra"
          onKeyDown={handleTabKeyDown}
        >
          <button
            type="button"
            role="tab"
            id="detail-tab-details"
            data-detail-tab="details"
            aria-controls="detail-panel"
            aria-selected={activeTab === 'details'}
            tabIndex={activeTab === 'details' ? 0 : -1}
            onClick={() => setActiveTab('details')}
          >
            Detalhes do NFT
          </button>
          <button
            type="button"
            role="tab"
            id="detail-tab-reviews"
            data-detail-tab="reviews"
            aria-controls="detail-panel"
            aria-selected={activeTab === 'reviews'}
            tabIndex={activeTab === 'reviews' ? 0 : -1}
            onClick={() => setActiveTab('reviews')}
          >
            Avaliações de colecionadores ({reviewCount})
          </button>
        </div>
        <div
          id="detail-panel"
          role="tabpanel"
          aria-labelledby={activeTab === 'details' ? 'detail-tab-details' : 'detail-tab-reviews'}
          tabIndex={0}
        >
          {activeTab === 'details' ? (
            <div className="detail-provenance">
              <div>
                <h2>Sobre este NFT:</h2>
                <p>
                  {nft.description ?? `Retrato digital de ${nft.name}, criado por ${nft.artist}.`}
                </p>
                <p>
                  Esta edição integra a coleção {collectionName} e registra sua procedência na rede{' '}
                  {nft.network}. Cada exemplar é identificado pelo seu token e permanece associado à
                  carteira do colecionador.
                </p>
              </div>
              <dl>
                <div>
                  <dt>Rede</dt>
                  <dd>{nft.network}</dd>
                </div>
                <div>
                  <dt>Contrato</dt>
                  <dd>{nft.contractAddress ?? 'Contrato de demonstração Kurio'}</dd>
                </div>
                <div>
                  <dt>Direitos autorais / royalties</dt>
                  <dd>{nft.royaltyPercentage ?? 5}% para o criador</dd>
                </div>
              </dl>
            </div>
          ) : (
            <div id="nft-reviews" className="detail-reviews">
              {reviewsQuery.isLoading ? (
                <p role="status">Carregando avaliações…</p>
              ) : reviewsQuery.isError ? (
                <p role="alert">Não foi possível carregar as avaliações. Tente novamente.</p>
              ) : (
                reviewsQuery.data?.items.map((review) => (
                  <article key={review.id}>
                    <div>
                      <b>{review.author}</b>
                      <span>
                        {Array.from({ length: 5 }, (_, index) => (
                          <Star
                            key={index}
                            size={13}
                            fill={index < review.rating ? 'currentColor' : 'none'}
                          />
                        ))}
                      </span>
                      <time dateTime={review.date}>
                        {new Date(`${review.date}T12:00:00`).toLocaleDateString('pt-BR')}
                      </time>
                    </div>
                    <p>{review.comment}</p>
                  </article>
                ))
              )}
            </div>
          )}
        </div>
      </section>

      <section className="more-collection" aria-labelledby="more-collection-title">
        <div className="more-collection-heading">
          <div>
            <span className="eyebrow">CONTINUE EXPLORANDO</span>
            <h2 id="more-collection-title">Mais desta coleção</h2>
            <p>{collectionName}</p>
          </div>
          <div className="related-dots" role="group" aria-label="Paginação da coleção">
            {Array.from({ length: totalRelatedPages }, (_, index) => (
              <button
                key={index}
                type="button"
                aria-label={`Mostrar página ${index + 1} da coleção`}
                aria-pressed={relatedPage === index + 1}
                onClick={() => setRelatedPage(index + 1)}
              >
                •
              </button>
            ))}
          </div>
        </div>
        {relatedQuery.isLoading ? (
          <p role="status">Carregando obras da coleção…</p>
        ) : relatedQuery.isError ? (
          <p role="alert">Não foi possível carregar esta coleção.</p>
        ) : relatedItems.length ? (
          <div className="related-detail-grid">
            {relatedItems.map((item) => (
              <article className="related-detail-card" key={item.id}>
                <Link to="/nfts/$nftId" params={{ nftId: item.id }}>
                  <img
                    src={imageUrl(item.image)}
                    alt={`Retrato artístico de ${item.name}, criado por ${item.artist}`}
                    width={900}
                    height={990}
                    loading="lazy"
                    decoding="async"
                  />
                  <span>{item.artist}</span>
                  <b>{item.name}</b>
                </Link>
                <div>
                  <strong>{item.price} ETH</strong>
                  <Link
                    to="/nfts/$nftId"
                    params={{ nftId: item.id }}
                    aria-label={`Ver detalhes de ${item.name}`}
                  >
                    <ArrowRight size={17} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="detail-empty-related">Não há outras obras nesta coleção no momento.</p>
        )}
      </section>
    </main>
  )
}

function DetailBreadcrumb() {
  return (
    <nav className="detail-breadcrumb" aria-label="Breadcrumb">
      <Link to="/" search={homeSearch}>
        Início
      </Link>
      <span aria-hidden="true">/</span>
      <Link to="/" hash="market" search={homeSearch}>
        Mercado
      </Link>
    </nav>
  )
}
