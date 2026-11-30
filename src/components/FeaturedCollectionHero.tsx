import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { FeaturedCollection } from '../domain'
import '../featured-hero.css'

type Props = {
  collections: FeaturedCollection[]
  activeIndex: number
  selectedCollectionId: string
  loading: boolean
  error: boolean
  onSelect: (index: number) => void
  onClearCollection: () => void
}

export default function FeaturedCollectionHero({
  collections,
  activeIndex,
  selectedCollectionId,
  loading,
  error,
  onSelect,
  onClearCollection,
}: Props) {
  const collection = collections[activeIndex]
  return (
    <section className="hero">
      <div className="hero-copy">
        <p className="eyebrow">O futuro da coleção começa aqui</p>
        <h1>
          SEJA DONO DO FUTURO
          <br />
          DA ARTE DIGITAL<span>.</span>
        </h1>
        <p className="hero-text">
          Descubra NFTs selecionados de criadores emergentes e consagrados. Colecione arte digital
          rara, apoie artistas e tenha uma parte da cultura da internet.
        </p>
        {collection ? (
          <Link
            className="button primary"
            to="/"
            hash="market"
            search={{
              tab: 'all',
              sort: 'recent',
              page: 1,
              minPrice: 0.02,
              maxPrice: 12.3,
              collection: collection.id,
            }}
          >
            Explorar coleção <ArrowRight size={16} />
          </Link>
        ) : (
          <button className="button primary" type="button" disabled>
            Explorar coleção <ArrowRight size={16} />
          </button>
        )}
        <div className="hero-dots" role="group" aria-label="Selecionar coleção em destaque">
          {collections.map((item, index) => (
            <button
              key={item.id}
              type="button"
              aria-label={`Mostrar coleção ${item.title}`}
              aria-pressed={activeIndex === index}
              onClick={() => onSelect(index)}
            >
              <span />
            </button>
          ))}
        </div>
        {selectedCollectionId && (
          <button className="hero-clear-filter" type="button" onClick={onClearCollection}>
            Limpar filtro de coleção
          </button>
        )}
      </div>
      <div
        className="hero-art"
        aria-label={collection ? `Coleção ${collection.title}` : 'Coleção em destaque'}
      >
        <div className="hero-glow" />
        <img
          className="hero-collection-image"
          src={collection?.image ?? '/collections/featured-fallback.svg'}
          alt={collection?.alt ?? 'Ilustração abstrata de uma coleção digital'}
          width={900}
          height={900}
          loading="eager"
          fetchPriority="high"
          decoding="async"
          onError={(event) => {
            const image = event.currentTarget
            if (image.dataset.fallbackApplied) return
            image.dataset.fallbackApplied = 'true'
            image.src = '/collections/featured-fallback.svg'
            image.alt = 'Ilustração abstrata de uma coleção digital'
          }}
        />
        {collection ? (
          <div className="hero-caption">
            <span>COLEÇÃO EM DESTAQUE</span>
            <b>{collection.title}</b>
            <p>{collection.subtitle}</p>
          </div>
        ) : (
          <p
            className={
              error || (!loading && !collections.length)
                ? 'hero-collection-error'
                : 'hero-collection-loading'
            }
            role={error || (!loading && !collections.length) ? 'alert' : 'status'}
          >
            {error || (!loading && !collections.length)
              ? 'Não foi possível carregar as coleções em destaque.'
              : 'Carregando coleção em destaque…'}
          </p>
        )}
        <div className="hero-stamp">
          {String(activeIndex + 1).padStart(2, '0')}
          <br />
          <small>2026</small>
        </div>
      </div>
    </section>
  )
}
