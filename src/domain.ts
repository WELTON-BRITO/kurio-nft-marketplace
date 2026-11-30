export const nftCategories = [
  'Arte digital',
  'Fotografia',
  'Música',
  'Arte 3D',
  'Colecionáveis',
  'Generativa',
  'Jogos',
  'Assinaturas',
  'Utilidade',
] as const
export type NftAttribute = { traitType: string; value: string }
export type NftReview = {
  id: string
  author: string
  rating: number
  date: string
  comment: string
}
export type Nft = {
  id: string
  name: string
  artist: string
  price: string
  image: string
  category: string
  network: string
  editions: number
  badge?: string
  isNew?: boolean
  trendingScore?: number
  tokenId?: string
  collectionName?: string
  contractAddress?: string
  description?: string
  rating?: number
  reviewCount?: number
  royaltyPercentage?: number
  attributes?: NftAttribute[]
}
export type FeaturedCollection = {
  id: string
  title: string
  subtitle: string
  image: string
  alt: string
  nftIds: string[]
}
