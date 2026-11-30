export function imageUrl(image: string) {
  if (!image.startsWith('/')) throw new Error(`NFT image must be a local asset path: ${image}`)
  return image
}
