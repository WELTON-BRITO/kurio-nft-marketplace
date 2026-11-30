import { expect, test, type Page } from '@playwright/test'

async function api<T>(
  page: Page,
  path: string,
  method = 'GET',
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; data: T }> {
  return page.evaluate(
    async ({ path, method, body, headers }) => {
      let guestId = localStorage.getItem('kurio-guest-id')
      if (!guestId) {
        guestId = crypto.randomUUID()
        localStorage.setItem('kurio-guest-id', guestId)
      }
      const response = await fetch(path, {
        method,
        headers: { 'Content-Type': 'application/json', 'X-Guest-Id': guestId, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      return { status: response.status, data: (await response.json()) as T }
    },
    { path, method, body, headers }
  )
}

async function login(page: Page) {
  const result = await api(page, '/api/session/login', 'POST', {
    email: 'alex.morgan@email.com',
    password: '12345678',
  })
  expect(result.status).toBe(200)
  await page.reload()
  await expect(page.locator('.account-btn[aria-label="Perfil de Alex Morgan"]')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('tablist', { name: 'Filtros do catálogo' })).toBeVisible()
  await api(page, '/api/reset', 'POST', {})
})

test('01 — início abre catálogo com uma única aba selecionada', async ({ page }) => {
  await expect(page.getByRole('tab', { name: 'Todos os NFTs' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await expect(page.getByRole('tab', { name: 'Novos lançamentos' })).toHaveAttribute(
    'aria-selected',
    'false'
  )
  await expect(page.locator('.nft-card').first()).toBeVisible()
})

test('02 — abas salvam filtro na URL e suportam teclado', async ({ page }) => {
  await page.getByRole('tab', { name: 'Novos lançamentos' }).click()
  await expect(page).toHaveURL(/tab=new/)
  await expect(page.getByRole('tab', { name: 'Novos lançamentos' })).toHaveAttribute(
    'aria-selected',
    'true'
  )
  await page.getByRole('tab', { name: 'Novos lançamentos' }).press('ArrowRight')
  await expect(page.getByRole('tab', { name: 'Em alta' })).toHaveAttribute('aria-selected', 'true')
  await expect(page).toHaveURL(/tab=trending/)
})

test('03 — paginação avança em janela e oferece primeira e última páginas', async ({ page }) => {
  const { data } = await api<{ totalAll: number; pageSize: number }>(
    page,
    '/api/nfts?tab=all&page=1'
  )
  const lastPage = Math.ceil(data.totalAll / data.pageSize)
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(page.getByRole('button', { name: '2', exact: true })).toHaveAttribute(
    'aria-current',
    'page'
  )
  await page.getByRole('button', { name: 'Última página' }).click()
  await expect.poll(() => new URL(page.url()).searchParams.get('page')).toBe(String(lastPage))
  await page.getByRole('button', { name: 'Primeira página' }).click()
  await expect(page).toHaveURL(/page=1/)
})

test('04 — filtros combinados persistem ao atualizar e categoria retorna contagem da API', async ({
  page,
}) => {
  test.setTimeout(30_000)
  const result = await api<{
    total: number
    collectionCounts: Record<string, number>
    totalAll: number
  }>(page, '/api/nfts?tab=all&sort=recent&page=1')
  expect(result.status).toBe(200)
  expect(result.data.totalAll).toBe(25)
  const categories = [
    'Arte digital',
    'Fotografia',
    'Música',
    'Arte 3D',
    'Colecionáveis',
    'Generativa',
    'Jogos',
    'Assinaturas',
    'Utilidade',
  ]
  for (const category of categories) {
    const categoryResult = await api<{ total: number }>(
      page,
      `/api/nfts?category=${encodeURIComponent(category)}&tab=all&sort=recent&page=1`
    )
    expect(categoryResult.data.total).toBe(result.data.collectionCounts[category])
    const button = page.locator('.filters .filter').filter({ hasText: category })
    await expect(button.locator('span')).toHaveText(`(${result.data.collectionCounts[category]})`)
    await button.click()
    await expect(page.locator('.nft-card')).toHaveCount(
      Math.min(result.data.collectionCounts[category], 3)
    )
    await expect(page.locator('.pagination span')).toContainText(
      `de ${result.data.collectionCounts[category]} obras`
    )
    await button.click()
    await expect(page.locator('.pagination span')).toContainText('de 25 obras')
  }
  await page.getByRole('tab', { name: 'Em alta' }).click()
  await page.getByPlaceholder('Buscar por obra ou criador...').fill('Golden')
  await expect(page).toHaveURL(/tab=trending.*q=Golden|q=Golden.*tab=trending/)
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Em alta' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByPlaceholder('Buscar por obra ou criador...')).toHaveValue('Golden')
})

test('04a — facetas refletem aba, busca e faixa de preço e exibem categorias vazias como zero', async ({
  page,
}) => {
  await page.getByRole('tab', { name: 'Em alta' }).click()
  await page.getByPlaceholder('Buscar por obra ou criador...').fill('Golden')
  await page.getByLabel('Preço máximo em ETH').fill('1')
  await page.getByLabel('Preço mínimo em ETH').fill('0.5')

  const result = await api<{ totalAll: number; collectionCounts: Record<string, number> }>(
    page,
    '/api/nfts?tab=trending&q=Golden&minPrice=0.5&maxPrice=1&sort=recent&page=1'
  )
  expect(result.data.totalAll).toBe(1)
  expect(result.data.collectionCounts.Generativa).toBe(1)
  const categories = [
    'Arte digital',
    'Fotografia',
    'Música',
    'Arte 3D',
    'Colecionáveis',
    'Generativa',
    'Jogos',
    'Assinaturas',
    'Utilidade',
  ]
  for (const category of categories) {
    const button = page.locator('.filters .filter').filter({ hasText: category })
    await expect(button.locator('span')).toHaveText(`(${result.data.collectionCounts[category]})`)
  }

  const music = page.locator('.filters .filter').filter({ hasText: 'Música' })
  await music.click()
  await expect(page.locator('.nft-card')).toHaveCount(0)
  await expect(page.locator('.pagination span')).toContainText('de 0 obras')
  const generativa = page.locator('.filters .filter').filter({ hasText: 'Generativa' })
  await generativa.click()
  await expect(page.locator('.nft-card')).toHaveCount(1)
  await expect(page.locator('.pagination span')).toContainText('de 1 obras')
  await expect(page.locator('.nft-card')).toContainText('Golden Frequency')
})

test('04b — abas e facetas retornam as quantidades exigidas por coleção', async ({ page }) => {
  const categories = [
    'Arte digital',
    'Fotografia',
    'Música',
    'Arte 3D',
    'Colecionáveis',
    'Generativa',
    'Jogos',
    'Assinaturas',
    'Utilidade',
  ]
  const requiredByTab: Record<string, Record<string, number>> = {
    new: { Música: 5, 'Arte 3D': 6, Jogos: 3 },
    trending: { Fotografia: 2, 'Arte 3D': 7, Generativa: 2, Jogos: 3 },
  }

  for (const tab of ['new', 'trending'] as const) {
    await page.getByRole('tab', { name: tab === 'new' ? 'Novos lançamentos' : 'Em alta' }).click()
    const response = await api<{ totalAll: number; collectionCounts: Record<string, number> }>(
      page,
      `/api/nfts?tab=${tab}&page=1`
    )

    for (const category of categories) {
      const count = response.data.collectionCounts[category]
      const result = await api<{ total: number }>(
        page,
        `/api/nfts?tab=${tab}&category=${encodeURIComponent(category)}&page=1`
      )
      expect(result.data.total, `${category} em ${tab}`).toBe(count)
      const button = page.locator('.filters .filter').filter({ hasText: category })
      await expect(button.locator('span')).toHaveText(`(${count})`)
      expect(count, `${category} deve ter obras em ${tab}`).toBeGreaterThan(0)
      const expected = requiredByTab[tab][category]
      if (expected !== undefined) expect(count, `${category} em ${tab}`).toBe(expected)
    }

    if (tab === 'new') {
      const music = page.locator('.filters .filter').filter({ hasText: 'Música' })
      await music.click()
      await expect(page.locator('.pagination span')).toContainText('de 5 obras')
      await expect(page.locator('.nft-card')).toHaveCount(3)
      const art3d = page.locator('.filters .filter').filter({ hasText: 'Arte 3D' })
      await art3d.click()
      await expect(page.locator('.pagination span')).toContainText('de 6 obras')
      await expect(page.locator('.nft-card')).toHaveCount(3)
    } else {
      const photography = page.locator('.filters .filter').filter({ hasText: 'Fotografia' })
      await photography.click()
      await expect(page.locator('.pagination span')).toContainText('de 2 obras')
      await expect(page.locator('.nft-card')).toHaveCount(2)
      const art3d = page.locator('.filters .filter').filter({ hasText: 'Arte 3D' })
      await art3d.click()
      await expect(page.locator('.pagination span')).toContainText('de 7 obras')
      await expect(page.locator('.nft-card')).toHaveCount(3)
      const generativa = page.locator('.filters .filter').filter({ hasText: 'Generativa' })
      await generativa.click()
      await expect(page.locator('.pagination span')).toContainText('de 2 obras')
      await expect(page.locator('.nft-card')).toHaveCount(2)
      const games = page.locator('.filters .filter').filter({ hasText: 'Jogos' })
      await games.click()
      await expect(page.locator('.pagination span')).toContainText('de 3 obras')
      await expect(page.locator('.nft-card')).toHaveCount(3)
    }
  }
})

test('04c — todas as obras têm dados completos e retratos fotográficos locais válidos', async ({
  page,
}) => {
  test.setTimeout(30_000)
  const firstPage = await api<{
    items: {
      id: string
      name: string
      artist: string
      price: string
      image: string
      network: string
      editions: number
      badge?: string
    }[]
    total: number
    totalAll: number
    pageSize: number
  }>(page, '/api/nfts?tab=all&page=1')
  const artworks = [...firstPage.data.items]
  const pageCount = Math.ceil(firstPage.data.total / firstPage.data.pageSize)
  for (let pageNumber = 2; pageNumber <= pageCount; pageNumber++) {
    const result = await api<{ items: typeof artworks; total: number }>(
      page,
      `/api/nfts?tab=all&page=${pageNumber}`
    )
    artworks.push(...result.data.items)
  }

  expect(firstPage.data.totalAll).toBe(25)
  expect(artworks).toHaveLength(firstPage.data.totalAll)
  expect(new Set(artworks.map((artwork) => artwork.id)).size).toBe(artworks.length)
  const imagesById = new Map(artworks.map((artwork) => [artwork.id, artwork.image]))
  expect(imagesById.get('emerald-ape')).toBe('/portraits/nft-portrait-01.jpg')
  expect(imagesById.get('sage-nomad')).toBe('/portraits/nft-portrait-02.jpg')
  expect(imagesById.get('neon-vessel')).toBe('/portraits/nft-portrait-03.jpg')
  expect(artworks.find((artwork) => artwork.id === 'neon-vessel')?.badge).toBe('RARO')
  for (const artwork of artworks) {
    expect(artwork.name).toBeTruthy()
    expect(artwork.artist).toBeTruthy()
    expect(artwork.price).toMatch(/^\d+\.\d+$/)
    expect(artwork.editions).toBeGreaterThan(0)
    expect(['Ethereum', 'Polygon', 'Solana']).toContain(artwork.network)
    expect(artwork.image).toMatch(/^\/portraits\/nft-portrait-\d+\.jpg$/)
  }

  const imageResults = await page.evaluate(
    async (images: string[]) =>
      Promise.all(
        images.map(async (image) => {
          const response = await fetch(image)
          const bytes = new Uint8Array(await response.arrayBuffer())
          return {
            image,
            ok: response.ok,
            contentType: response.headers.get('content-type'),
            isJpeg: bytes[0] === 0xff && bytes[1] === 0xd8,
          }
        })
      ),
    Array.from(new Set(artworks.map((artwork) => artwork.image)))
  )
  for (const result of imageResults) {
    expect(result.ok, result.image).toBe(true)
    expect(result.contentType).toContain('image/jpeg')
    expect(result.isJpeg, result.image).toBe(true)
  }

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    await page.goto(`/?tab=all&page=${pageNumber}`)
    const images = page.locator('.nft-card img')
    for (let index = 0; index < (await images.count()); index++) {
      const image = images.nth(index)
      await expect(image).toHaveAttribute('width', '900')
      await expect(image).toHaveAttribute('height', '990')
      await expect(image).toHaveAttribute('alt', /^Retrato artístico de .+/)
      await expect
        .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
        .toBeGreaterThan(0)
    }
  }
  for (const tab of ['new', 'trending']) {
    await page.goto(`/?tab=${tab}`)
    const image = page.locator('.nft-card img').first()
    await expect(image).toBeVisible()
    await expect
      .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0)
  }
  await page.goto('/?tab=all&q=Emerald')
  const searchedImage = page.locator('.nft-card img').first()
  await expect(searchedImage).toBeVisible()
  await expect
    .poll(() => searchedImage.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
})

test('05 — falha HTTP no catálogo apresenta erro e permite tentar novamente', async ({ page }) => {
  await api(page, '/api/scenario', 'POST', { name: 'http-500' })
  await page.reload()
  await expect(page.getByText('Não foi possível carregar as obras')).toBeVisible()
  await api(page, '/api/scenario', 'POST', { name: 'normal' })
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  await expect(page.locator('.nft-card').first()).toBeVisible()
})

test('06 — Mercado abre detalhes completos, galeria, abas e coleção em destaque', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Mercado', exact: true }).click()
  await expect(page).toHaveURL(/\/nfts\/emerald-ape$/)
  await expect(page.getByRole('heading', { name: 'Emerald Ape #042' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText('Início')
  await expect(page.locator('.detail-price-block')).toContainText('1.19 ETH')
  await expect(page.locator('.detail-metadata-grid')).toContainText('000001')
  await expect(page.getByRole('group', { name: 'Imagens da obra' })).toBeVisible()
  await page.getByRole('button', { name: 'Exibir imagem 2 de Emerald Ape #042' }).click()
  await expect(page.locator('.detail-art img')).toHaveAttribute(
    'src',
    '/portraits/nft-portrait-04.jpg'
  )
  await expect(
    page.getByRole('button', { name: 'Exibir imagem 2 de Emerald Ape #042' })
  ).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Ampliar imagem' }).click()
  await expect(page.getByRole('button', { name: 'Reduzir imagem' })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await page.getByRole('button', { name: 'Reduzir imagem' }).click()
  await page.getByLabel('Edição').selectOption('ABERTA')
  await expect(page.getByLabel('Edição')).toHaveValue('ABERTA')

  await page.getByRole('tab', { name: /Avaliações de colecionadores/ }).click()
  await expect(page.locator('.detail-reviews article')).toHaveCount(3)
  await page.getByRole('tab', { name: 'Detalhes do NFT' }).click()
  await expect(page.locator('.detail-provenance')).toContainText('Direitos autorais / royalties')
  await expect(page.locator('.detail-provenance')).toContainText('Ethereum')
  await expect(page.getByRole('heading', { name: 'Mais desta coleção' })).toBeVisible()
  await expect(page.locator('.related-detail-card')).toHaveCount(2)
  await page.getByRole('link', { name: 'Ver detalhes de Ivory Baron #088' }).click()
  await expect(page).toHaveURL(/\/nfts\/ivory-baron$/)
  await expect(page.getByRole('heading', { name: 'Ivory Baron #088' })).toBeVisible()

  await page.goto('/nfts/id-inexistente')
  await expect(page.getByText('Obra não encontrada')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voltar ao início' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Explorar o mercado' })).toBeVisible()
  await page.goto('/mercado')
  await expect(page).toHaveURL(/\/nfts\/emerald-ape$/)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Emerald Ape #042' })).toBeVisible()
})

test('06a — favoritar é persistido e Comprar leva ao checkout com a quantidade selecionada', async ({
  page,
}) => {
  await login(page)
  await page.getByRole('link', { name: 'Mercado', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Emerald Ape #042' })).toBeVisible()
  await page.locator('.detail-favorite').click()
  await expect(page.locator('.detail-favorite')).toHaveAttribute('aria-pressed', 'true')
  expect((await api<{ ids: string[] }>(page, '/api/favorites')).data.ids).toContain('emerald-ape')

  await page.getByRole('button', { name: 'Aumentar quantidade' }).click()
  await expect(page.locator('.detail-quantity output')).toHaveText('2')
  await page.getByRole('button', { name: 'Adicionar ao carrinho' }).click()
  await expect(page.locator('.toast')).toContainText('2 edições adicionadas')
  await expect
    .poll(
      async () =>
        (
          await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')
        ).data.items.find((item) => item.nftId === 'emerald-ape')?.quantity
    )
    .toBe(2)

  await page.getByRole('button', { name: 'COMPRAR' }).click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.locator('.summary')).toContainText('Emerald Ape #042')
  const checkoutPortrait = page.locator('.checkout-summary-item img')
  await expect(checkoutPortrait).toHaveAttribute('src', '/portraits/nft-portrait-01.jpg')
  await expect
    .poll(() => checkoutPortrait.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBe(900)
  await expect
    .poll(
      async () =>
        (
          await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')
        ).data.items.find((item) => item.nftId === 'emerald-ape')?.quantity
    )
    .toBe(4)
})

test('06b — carrinho tem rota direta, resumo, cupons, controle de estoque e retomada após login', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Adicionar Emerald Ape #042 ao carrinho' }).click()
  await expect(page.getByRole('link', { name: 'Carrinho, 1 itens' })).toBeVisible()
  await page.getByRole('link', { name: 'Carrinho, 1 itens' }).click()
  await expect(page).toHaveURL(/\/carrinho$/)
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
    'Início/Mercado/Carrinho'
  )
  await expect(page.getByText('ID do token: #000001')).toBeVisible()
  await expect(page.locator('.cart-item')).toHaveCount(1)
  await expect(page.locator('.cart-recommendation')).toHaveCount(5)
  await expect(page.getByRole('columnheader', { name: 'NFTs' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Preço' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Edições' })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Total' })).toBeVisible()
  const portrait = page.locator('.cart-product-image img')
  await expect(portrait).toHaveAttribute('src', /\/portraits\/nft-portrait-\d+\.jpg$/)
  await expect(portrait).toHaveJSProperty('naturalWidth', 900)
  const desktopLayout = await page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector)
      if (!element) throw new Error(`Missing layout element: ${selector}`)
      const { left, right, top, bottom } = element.getBoundingClientRect()
      return { left, right, top, bottom }
    }
    return {
      list: rect('.cart-list'),
      summary: rect('.cart-summary'),
      product: rect('.cart-product'),
      price: rect('.cart-item td[data-label="Preço"]'),
      editions: rect('.cart-item td[data-label="Edições"]'),
      total: rect('.cart-item td[data-label="Total"]'),
    }
  })
  expect(desktopLayout.summary.left).toBeGreaterThanOrEqual(desktopLayout.list.right)
  expect(desktopLayout.price.left).toBeGreaterThanOrEqual(desktopLayout.product.right - 1)
  expect(desktopLayout.editions.left).toBeGreaterThanOrEqual(desktopLayout.price.right - 1)
  expect(desktopLayout.total.left).toBeGreaterThanOrEqual(desktopLayout.editions.right - 1)
  await page.setViewportSize({ width: 390, height: 844 })
  const mobileLayout = await page.evaluate(() => {
    const list = document.querySelector('.cart-list')?.getBoundingClientRect()
    const summary = document.querySelector('.cart-summary')?.getBoundingClientRect()
    return {
      listBottom: list?.bottom,
      summaryTop: summary?.top,
      pageWidth: document.documentElement.scrollWidth,
    }
  })
  expect(mobileLayout.summaryTop).toBeGreaterThanOrEqual(mobileLayout.listBottom!)
  expect(mobileLayout.pageWidth).toBeLessThanOrEqual(390)
  await page.setViewportSize({ width: 1280, height: 720 })

  await page.getByLabel('Código promocional').fill('KURIO10')
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await expect(page.locator('.cart-coupon-success')).toContainText('Cupom KURIO10 aplicado.')
  await expect(page.locator('.cart-grand-total')).toContainText('1.087 ETH')
  await page.getByLabel('Código promocional').fill('INVALID')
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await expect(page.locator('.cart-summary .cart-error')).toContainText('Cupom inválido.')
  await page.getByLabel('Código promocional').fill('EXPIRED')
  await page.getByRole('button', { name: 'Aplicar' }).click()
  await expect(page.locator('.cart-summary .cart-error')).toContainText('Este cupom expirou.')

  await api(page, '/api/cart/items', 'POST', { nftId: 'neon-vessel', quantity: 1 })
  await page.reload()
  await expect(page.locator('.cart-item')).toHaveCount(2)
  const limitedRow = page.locator('.cart-item').filter({ hasText: 'Neon Vessel #552' })
  await expect(limitedRow.locator('.cart-product')).toContainText('Ana Sol')
  await expect(limitedRow.locator('.cart-product')).toContainText('ID do token: #000003')
  await expect(limitedRow.locator('td[data-label="Preço"]')).toHaveText('1.990 ETH')
  await expect(limitedRow.locator('.available-count')).toHaveText('1 disponíveis')
  await expect(limitedRow.locator('td[data-label="Total"]')).toContainText('1.990 ETH')
  await expect(limitedRow.locator('.cart-product-image img')).toHaveAttribute(
    'src',
    '/portraits/nft-portrait-03.jpg'
  )
  await expect(limitedRow.getByRole('button', { name: 'Aumentar Neon Vessel #552' })).toBeDisabled()
  await limitedRow.getByRole('button', { name: 'Remover Neon Vessel #552' }).click()
  await expect(page.locator('.cart-item')).toHaveCount(1)
  await expect(page.locator('.cart-item')).toContainText('Emerald Ape #042')

  await page.goto('/cart')
  await expect(page).toHaveURL(/\/carrinho$/)
  await page.reload()
  await expect(page.locator('.cart-item')).toHaveCount(1)
  await page.getByRole('button', { name: 'Conectar e finalizar' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByLabel('E-mail').fill('alex.morgan@email.com')
  await page.getByLabel('Senha').fill('12345678')
  await page
    .locator('.auth-modal form')
    .getByRole('button', { name: /Entrar/ })
    .click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.locator('.summary')).toContainText('Emerald Ape #042')
  expect(
    (await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')).data.items
  ).toEqual([{ nftId: 'emerald-ape', quantity: 1 }])
})

test('06c — evento nft.updated atualiza a cotação e avisa sobre preço e estoque no carrinho', async ({
  page,
}) => {
  let socketConnected = false
  page.on('request', (request) => {
    if (
      new URL(request.url()).pathname === '/socket.io/' &&
      request.method() === 'POST' &&
      request.postData()?.startsWith('40')
    )
      socketConnected = true
  })
  await page.goto('/?socket-test=1')
  await expect(page.getByRole('tablist', { name: 'Filtros do catálogo' })).toBeVisible()
  await expect.poll(() => socketConnected).toBe(true)
  await api(page, '/api/cart/items', 'POST', { nftId: 'neon-vessel', quantity: 1 })
  await page.reload()
  await page.getByRole('link', { name: 'Carrinho, 1 itens' }).click()
  await expect(page.locator('.cart-item')).toContainText('1.990 ETH')
  await api(page, '/api/nfts/neon-vessel', 'POST', { price: '2.49', available: 0 })
  await expect(page.locator('.cart-live-alert')).toContainText(
    'Neon Vessel #552: preço de 1.990 ETH para 2.490 ETH'
  )
  await expect(page.locator('.cart-item')).toContainText('2.490 ETH')
  await expect(page.locator('.cart-item')).toContainText('Disponibilidade insuficiente')
})

test('06d — rota de pagamento carrega o perfil e o rodapé tem cinco ícones sociais em caixas', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/pagamento')
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toContainText(
    'Início/Mercado/Pagamento'
  )
  await expect(page.getByRole('heading', { name: 'Perfil do colecionador' })).toBeVisible()
  await expect(page.getByLabel('Nome de exibição *')).toHaveValue('Alex Morgan')
  await expect(page.getByLabel('Nome de usuário *')).toHaveValue('alexmorgan')
  await expect(page.getByLabel('Rede *')).toHaveValue('Ethereum')
  await expect(page.getByLabel('Nome do perfil *')).toHaveValue('Alex Morgan')
  await expect(page.getByLabel('Endereço da carteira *')).toHaveValue(
    '0xA11CE00000000000000000000000000000000001'
  )
  await expect(page.getByLabel('ENS ou carteira secundária (opcional)')).toHaveValue('')
  await expect(page.getByLabel('Tipo de carteira *')).toHaveValue('MetaMask')
  await expect(page.getByLabel('Código de indicação *')).toHaveValue('ALEX-INVITE')
  await expect(page.getByLabel('E-mail *')).toHaveValue('alex.morgan@email.com')
  await expect(page.getByLabel('Nome ENS *')).toHaveValue('alexmorgan')
  await expect(page.getByLabel('Sufixo ENS')).toHaveValue('.eth')
  await expect(page.getByLabel('Usar outra carteira?')).not.toBeChecked()
  await expect(page.getByLabel('Observação do colecionador (opcional)')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Seus NFTs' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Carteira e rede' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmar compra' })).toBeDisabled()

  const socials = page.locator('.footer-social-column .social-links a')
  await expect(socials).toHaveCount(5)
  for (const [index, name] of ['Facebook', 'Instagram', 'Twitter', 'LinkedIn', 'YouTube'].entries())
    await expect(socials.nth(index)).toHaveAttribute('aria-label', name)
  const firstIcon = await socials.first().boundingBox()
  expect(firstIcon?.width).toBe(36)
  expect(firstIcon?.height).toBe(36)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Finalizar pedido' })).toBeVisible()
})

test('06e — confirmação consulta o recibo real e nunca exibe sucesso para um ID inexistente', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 2 })
  const quote = await api<{ version: number; items: { nftId: string; quantity: number }[] }>(
    page,
    '/api/quote',
    'POST',
    {}
  )
  const wallets = await api<{ id: string; network: string }[]>(page, '/api/wallets')
  const order = await api<{
    id: string
    status: string
    transactionId: string
    quote: { items: { name: string; quantity: number; lineTotal: string }[]; total: string }
  }>(
    page,
    '/api/orders',
    'POST',
    {
      quoteVersion: quote.data.version,
      items: quote.data.items,
      walletId: wallets.data[0].id,
      network: wallets.data[0].network,
      collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
      payment: 'confirmed',
    },
    { 'Idempotency-Key': 'e2e-confirmed-receipt-layout-0001' }
  )
  expect(order.status).toBe(201)
  expect(order.data.status).toBe('confirmed')

  await page.goto(`/orders/${order.data.id}/confirmation`)
  await expect(page.getByText('THANK YOU')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: /Seus NFTs agora estão na sua carteira/ })
  ).toBeVisible()
  await expect(page.locator('.confirmation-facts')).toContainText(order.data.transactionId)
  await expect(page.locator('.confirmation-facts')).toContainText('Total')
  await expect(page.locator('.confirmation-facts time')).toHaveAttribute(
    'datetime',
    /\d{4}-\d{2}-\d{2}/
  )
  await expect(page.getByRole('table', { name: 'Detalhes da transação' })).toContainText(
    'Emerald Ape #042'
  )
  await expect(page.getByRole('table', { name: 'Detalhes da transação' })).toContainText('2')
  await expect(page.locator('.confirmation-totals')).toContainText('Taxa de rede')
  await expect(page.locator('.confirmation-totals')).toContainText('Total')
  await expect(page.getByRole('link', { name: 'Ver no Etherscan' })).toHaveAttribute(
    'href',
    new RegExp(`etherscan\\.io/tx/${order.data.transactionId}`)
  )
  await page.getByRole('link', { name: 'Fechar confirmação' }).click()
  await expect(page).toHaveURL(/\/\?tab=all/)

  await page.goto('/orders/order-id-inexistente/confirmation')
  await expect(
    page.getByRole('heading', { name: 'Não foi possível localizar este pedido' })
  ).toBeVisible()
  await expect(page.locator('.confirmed-heading')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ver no Etherscan' })).toHaveCount(0)
})

test('07 — login recupera sessão e exibe nome do perfil no cabeçalho', async ({ page }) => {
  await page.locator('.login-btn').click()
  await page.getByLabel('E-mail').fill('alex.morgan@email.com')
  await page.getByLabel('Senha').fill('12345678')
  await page
    .locator('.auth-modal form')
    .getByRole('button', { name: /Entrar/ })
    .click()
  await expect(page.locator('.account-btn[aria-label="Perfil de Alex Morgan"]')).toBeVisible()
  await page.reload()
  await expect(page.locator('.account-btn[aria-label="Perfil de Alex Morgan"]')).toBeVisible()
  await page.locator('.account-btn').click()
  await expect(page.locator('#profile-displayName')).toHaveValue('Alex Morgan')
  await page.locator('#profile-displayName').fill('Alex Colecionador')
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page).toHaveURL(/tab=all/)
  await expect(page.locator('.account-btn[aria-label="Perfil de Alex Colecionador"]')).toBeVisible()
  await page.reload()
  await expect(page.locator('.account-btn[aria-label="Perfil de Alex Colecionador"]')).toBeVisible()
})

test('07a — conta fictícia de Marina usa a senha padrão atualizada', async ({ page }) => {
  const result = await api(page, '/api/session/login', 'POST', {
    email: 'marina.silva@email.com',
    password: '12345678',
  })
  expect(result.status).toBe(200)
  await page.reload()
  await expect(page.locator('.account-btn[aria-label="Perfil de Marina Silva"]')).toBeVisible()
})

test('08 — cadastro valida conflitos e cria nova sessão', async ({ page }) => {
  const conflict = await api(page, '/api/session/register', 'POST', {
    email: 'alex.morgan@email.com',
    username: 'alexmorgan',
    password: 'safe-pass-123',
  })
  expect(conflict.status).toBe(409)
  const invalid = await api(page, '/api/session/register', 'POST', {
    email: 'malformado',
    username: 'x',
    password: '123',
  })
  expect(invalid.status).toBe(422)
  const created = await api<{ authenticated: boolean; user: { displayName: string } }>(
    page,
    '/api/session/register',
    'POST',
    { email: 'novo@example.test', username: 'novo_user', password: 'safe-pass-123' }
  )
  expect(created.status).toBe(201)
  expect(created.data.authenticated).toBe(true)
  expect(created.data.user.displayName).toBe('novo_user')
})

test('09 — favoritos exigem login, salvam na API e persistem por usuário', async ({ page }) => {
  expect((await api(page, '/api/favorites')).status).toBe(401)
  await login(page)
  const added = await api<{ ids: string[] }>(page, '/api/favorites', 'POST', {
    nftId: 'emerald-ape',
  })
  expect(added.status).toBe(200)
  expect(added.data.ids).toContain('emerald-ape')
  await page.reload()
  expect((await api<{ ids: string[] }>(page, '/api/favorites')).data.ids).toContain('emerald-ape')
})

test('10 — carrinho aplica cupom e calcula ETH sem arredondar por ponto flutuante', async ({
  page,
}) => {
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 3 })
  const quote = await api<{
    subtotal: string
    discount: string
    networkFee: string
    total: string
  }>(page, '/api/quote', 'POST', { couponCode: 'KURIO10' })
  expect(quote.data).toMatchObject({
    subtotal: '3.57',
    discount: '0.357',
    networkFee: '0.016',
    total: '3.229',
  })
  expect((await api(page, '/api/quote', 'POST', { couponCode: 'INVALID' })).status).toBe(422)
})

test('11 — carrinho respeita estoque e sincroniza itens de visitante no login', async ({
  page,
}) => {
  const unavailable = await api(page, '/api/cart/items', 'POST', {
    nftId: 'emerald-ape',
    quantity: 9,
  })
  expect(unavailable.status).toBe(409)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 2 })
  await login(page)
  const cart = await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')
  expect(cart.data.items).toContainEqual({ nftId: 'emerald-ape', quantity: 2 })
})

test('12 — carteiras exigem sessão e validam endereço, duplicidade e CRUD', async ({ page }) => {
  expect((await api(page, '/api/wallets')).status).toBe(401)
  await page.goto('/wallets')
  await page.getByRole('button', { name: 'Entrar', exact: true }).click()
  await page.getByLabel('E-mail').fill('alex.morgan@email.com')
  await page.getByLabel('Senha').fill('12345678')
  await page
    .locator('.auth-modal form')
    .getByRole('button', { name: /Entrar/ })
    .click()
  await expect(page).toHaveURL(/\/wallets$/)
  await expect(page.locator('.saved-wallet-list')).toBeVisible()
  const wallets = await api<{ id: string; address: string }[]>(page, '/api/wallets')
  expect(wallets.data.length).toBeGreaterThan(0)
  const validWallet = {
    displayName: 'Teste',
    alias: 'Secundária',
    network: 'Ethereum',
    profileName: 'Perfil E2E',
    address: '0x1234567890abcdef1234567890abcdef12345678',
    type: 'WalletConnect',
    referralCode: 'TEST-REF',
    email: 'teste@example.test',
    ensName: 'teste.eth',
    sameAsPrimary: false,
    primary: false,
  }
  const invalid = await api<{ fieldErrors: Record<string, string> }>(page, '/api/wallets', 'POST', {
    ...validWallet,
    address: 'bad',
  })
  expect(invalid.status).toBe(422)
  expect(invalid.data.fieldErrors).toHaveProperty('address')
  const duplicate = await api(page, '/api/wallets', 'POST', {
    ...validWallet,
    address: wallets.data[0].address,
  })
  expect(duplicate.status).toBe(409)
  const created = await api<{ id: string }>(page, '/api/wallets', 'POST', {
    ...validWallet,
    address: '0xabcdef1234567890abcdef1234567890abcdef12',
  })
  expect(created.status).toBe(201)
  expect((await api(page, `/api/wallets/${created.data.id}`, 'DELETE')).status).toBe(200)
  const walletForm = page.locator('.wallet-form')
  await walletForm.getByRole('button', { name: 'Adicionar carteira' }).click()
  await expect(page.getByText('Informe o apelido da carteira.')).toBeVisible()
  await expect(page.getByText('Informe o código de indicação.')).toBeVisible()
  await walletForm.getByLabel('Apelido da carteira *').fill('Carteira E2E')
  await walletForm
    .getByLabel('Endereço da carteira *')
    .fill('0x1234567890abcdef1234567890abcdef12345678')
  await walletForm.getByLabel('Código de indicação *').fill('E2E-REF')
  await walletForm.getByRole('checkbox', { name: /Igual à carteira principal/ }).check()
  await walletForm.getByRole('button', { name: 'Adicionar carteira' }).click()
  await expect(page.locator('.saved-wallet-list')).toContainText('Carteira E2E')
  await page.reload()
  await expect(page.locator('.saved-wallet-list')).toContainText('Carteira E2E')
  const secondary = page.locator('.saved-wallet').filter({ hasText: 'Carteira E2E' })
  await secondary.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Apelido da carteira *').fill('Carteira Editada')
  await page.getByRole('checkbox', { name: /Definir como carteira principal/ }).check()
  await page.getByRole('button', { name: 'Atualizar carteira' }).click()
  await expect(page.locator('.saved-wallet-list')).toContainText('Carteira Editada · Principal')
  await page.reload()
  await expect(page.locator('.saved-wallet-list')).toContainText('Carteira Editada · Principal')
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/checkout')
  await expect(page.getByRole('radio', { name: /Carteira Editada · Principal/ })).toBeVisible()
})

test('13 — pedido é idempotente, guarda snapshot e remove apenas quantidade comprada', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 2 })
  const quote = (await api<{ version: number }>(page, '/api/quote', 'POST', {})).data
  const wallet = (await api<{ id: string }[]>(page, '/api/wallets')).data[0]
  const body = {
    quoteVersion: quote.version,
    walletId: wallet.id,
    network: 'Ethereum',
    collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
    payment: 'confirmed',
  }
  const headers = { 'Idempotency-Key': 'e2e-confirmed-order-0001' }
  const first = await api<{ id: string; status: string; quote: { total: string } }>(
    page,
    '/api/orders',
    'POST',
    body,
    headers
  )
  const replay = await api<{ id: string }>(page, '/api/orders', 'POST', body, headers)
  expect(first.status).toBe(201)
  expect(first.data.status).toBe('confirmed')
  expect(replay.data.id).toBe(first.data.id)
  expect(first.data.quote.total).toBe('2.396')
  expect((await api<{ items: { quantity: number }[] }>(page, '/api/cart')).data.items).toEqual([])
  const receipt = await api<{ quote: { total: string } }>(page, `/api/orders/${first.data.id}`)
  expect(receipt.data.quote.total).toBe('2.396')
})

test('13a — compra parcial remove somente as unidades compradas e preserva outras obras', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 3 })
  await api(page, '/api/cart/items', 'POST', { nftId: 'sage-nomad', quantity: 2 })
  const items = [{ nftId: 'emerald-ape', quantity: 2 }]
  const quote = (await api<{ version: number }>(page, '/api/quote', 'POST', { items })).data
  const wallet = (await api<{ id: string }[]>(page, '/api/wallets')).data[0]
  const body = {
    quoteVersion: quote.version,
    items,
    walletId: wallet.id,
    network: 'Ethereum',
    collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
    payment: 'confirmed',
  }
  const order = await api<{
    id: string
    status: string
    quote: { items: { nftId: string; quantity: number }[] }
  }>(page, '/api/orders', 'POST', body, { 'Idempotency-Key': 'e2e-partial-purchase-0001' })
  expect(order.status).toBe(201)
  expect(order.data.quote.items).toEqual([
    expect.objectContaining({ nftId: 'emerald-ape', quantity: 2 }),
  ])
  const cart = (await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')).data
    .items
  expect(cart).toEqual([
    { nftId: 'emerald-ape', quantity: 1 },
    { nftId: 'sage-nomad', quantity: 2 },
  ])
  await page.goto(`/orders/${order.data.id}/confirmation`)
  await expect(page.getByText('THANK YOU')).toBeVisible()
  await expect(page.getByRole('table', { name: 'Detalhes da transação' })).toContainText(
    'Emerald Ape #042'
  )
  await expect(page.getByRole('table', { name: 'Detalhes da transação' })).toContainText(
    '2.380 ETH'
  )
  await page.goto('/cart')
  await expect(page.locator('.cart-item').filter({ hasText: 'Emerald Ape #042' })).toContainText(
    '1'
  )
  await expect(page.locator('.cart-item').filter({ hasText: 'Sage Nomad #009' })).toContainText('2')
})

test('14 — estoque/preço alterado pede nova cotação e pedido recusado não é confirmação', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await api(page, '/api/scenario', 'POST', { name: 'price-change' })
  const quote = (await api<{ version: number }>(page, '/api/quote', 'POST', {})).data
  const wallets = (await api<{ id: string }[]>(page, '/api/wallets')).data
  const changed = await api(
    page,
    '/api/orders',
    'POST',
    {
      quoteVersion: quote.version - 1,
      walletId: wallets[0].id,
      network: 'Ethereum',
      collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
      payment: 'confirmed',
    },
    { 'Idempotency-Key': 'e2e-price-change-0001' }
  )
  expect(changed.status).toBe(409)
  await api(page, '/api/scenario', 'POST', { name: 'payment-declined' })
  const updatedQuote = (await api<{ version: number }>(page, '/api/quote', 'POST', {})).data
  const declined = await api<{ status: string }>(
    page,
    '/api/orders',
    'POST',
    {
      quoteVersion: updatedQuote.version,
      walletId: wallets[0].id,
      network: 'Ethereum',
      collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
      payment: 'confirmed',
    },
    { 'Idempotency-Key': 'e2e-declined-order-0001' }
  )
  expect(declined.data.status).toBe('declined')
  expect((await api<{ items: unknown[] }>(page, '/api/cart')).data.items).toHaveLength(1)
})

test('15 — layout do catálogo adapta para viewport mobile sem overflow horizontal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }))
  expect(dimensions.width).toBeLessThanOrEqual(dimensions.viewport)
  await expect(page.getByRole('tablist', { name: 'Filtros do catálogo' })).toBeVisible()
})

test('16 — baselines visuais para início desktop e mobile', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1080 })
  await page.goto('/')
  await expect(page.locator('.hero')).toBeVisible()
  await expect(page).toHaveScreenshot('home-desktop.png', {
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page).toHaveScreenshot('home-mobile.png', {
    fullPage: true,
    animations: 'disabled',
    caret: 'hide',
  })
})

test('17 — timeout após criação recupera o pedido pela chave depois de atualizar', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  const quote = (await api<{ version: number }>(page, '/api/quote', 'POST', {})).data
  const wallet = (await api<{ id: string }[]>(page, '/api/wallets')).data[0]
  const body = {
    quoteVersion: quote.version,
    walletId: wallet.id,
    network: 'Ethereum',
    collector: { displayName: 'Alex Morgan', email: 'alex.morgan@email.com', note: '' },
    payment: 'confirmed',
  }
  const key = 'e2e-timeout-recovery-0001'
  await api(page, '/api/scenario', 'POST', { name: 'timeout-after-order' })
  const timedOut = await page.evaluate(
    async ({ body, key }) => {
      try {
        await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
          body: JSON.stringify(body),
        })
        return false
      } catch {
        return true
      }
    },
    { body, key }
  )
  expect(timedOut).toBe(true)
  await page.evaluate((key) => localStorage.setItem('kurio-pending-order-key', key), key)
  await page.goto('/checkout')
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  const recovered = await api<{ id: string; status: string }>(page, `/api/orders/by-key/${key}`)
  expect(recovered.status).toBe(200)
  expect(recovered.data.status).toBe('pending')
  const replay = await api<{ id: string }>(page, '/api/orders', 'POST', body, {
    'Idempotency-Key': key,
  })
  expect(replay.data.id).toBe(recovered.data.id)
  await expect(page.getByText(/PEDIDO (PENDENTE|CONFIRMADO)/)).toBeVisible()
  await expect(page.getByText('THANK YOU')).toBeVisible({ timeout: 10_000 })
  expect((await api<{ items: unknown[] }>(page, '/api/cart')).data.items).toHaveLength(0)
})

test('18 — transporte polling reutiliza um sid e entrega atualização sem reconectar', async ({
  page,
}) => {
  const handshakeIds: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.pathname === '/socket.io/' &&
      url.searchParams.get('EIO') === '4' &&
      !url.searchParams.has('sid')
    )
      handshakeIds.push(url.searchParams.get('userId') ?? '')
  })
  await page.goto('/?socket-test=1')
  await expect(page.getByRole('tablist', { name: 'Filtros do catálogo' })).toBeVisible()
  await expect.poll(() => handshakeIds.length).toBe(1)
  await api(page, '/api/nfts/emerald-ape', 'POST', { price: '2.25', available: 7 })
  await expect(page.locator('.nft-card').first()).toContainText('2.25 ETH')
  await page.waitForTimeout(3_000)
  expect(handshakeIds).toHaveLength(1)
})

test('19 — checkout informa falha na revalidação e conclui pedido após nova tentativa', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/checkout')
  await expect(page.getByRole('heading', { name: 'Finalizar pedido' })).toBeVisible()
  await expect(page.locator('.summary .total')).toBeVisible()
  await expect(page.getByLabel('E-mail *')).toHaveValue('alex.morgan@email.com')
  await page.getByRole('radio').first().check()
  await page.getByRole('button', { name: 'Simular conexão' }).click()

  await api(page, '/api/scenario', 'POST', { name: 'network-error' })
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page.getByRole('alert')).toContainText('revalidar o pedido')
  await expect(page).toHaveURL(/\/checkout$/)
  await api(page, '/api/scenario', 'POST', { name: 'normal' })
  expect(
    (await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')).data.items
  ).toContainEqual({ nftId: 'emerald-ape', quantity: 1 })
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  await expect(page.getByText('THANK YOU')).toBeVisible()
  expect((await api<{ items: unknown[] }>(page, '/api/cart')).data.items).toHaveLength(0)
})

test('20 — preço alterado exige revisão e nova confirmação explícita no checkout', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/checkout')
  await expect(page.locator('.summary .total')).toBeVisible()
  await page.getByRole('radio').first().check()
  await page.getByRole('button', { name: 'Simular conexão' }).click()
  await api(page, '/api/scenario', 'POST', { name: 'price-change' })

  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.getByRole('alert')).toContainText('Revise')
  await expect(
    page.getByText('O resumo foi atualizado. Clique novamente para confirmar a nova cotação.')
  ).toBeVisible()
  expect(
    (await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')).data.items
  ).toContainEqual({ nftId: 'emerald-ape', quantity: 1 })

  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  await expect(page.getByText('THANK YOU')).toBeVisible()
})

test('21 — checkout orienta cadastro de carteira e seleciona a principal cadastrada', async ({
  page,
}) => {
  const registered = await api(page, '/api/session/register', 'POST', {
    email: 'wallet-checkout@example.test',
    username: 'wallet_checkout',
    password: 'safe-pass-123',
  })
  expect(registered.status).toBe(201)
  await page.reload()
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/checkout')
  await expect(
    page.getByText('Nenhuma carteira cadastrada. Cadastre uma para habilitar o pagamento.')
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirmar compra' })).toBeDisabled()
  await page.getByRole('link', { name: 'Cadastrar carteira' }).click()
  const walletForm = page.locator('.wallet-form')
  await walletForm.getByLabel('Nome de exibição *').fill('Wallet Checkout')
  await walletForm.getByLabel('Apelido da carteira *').fill('Principal')
  await walletForm.getByLabel('Nome do perfil *').fill('Perfil Checkout')
  await walletForm
    .getByLabel('Endereço da carteira *')
    .fill('0x1234567890abcdef1234567890abcdef12345678')
  await walletForm.getByLabel('Código de indicação *').fill('CHECKOUT-REF')
  await walletForm.getByLabel('E-mail *').fill('wallet-checkout@example.test')
  await walletForm.getByLabel('Nome ENS *').fill('walletcheckout.eth')
  await walletForm.getByRole('button', { name: 'Adicionar carteira' }).click()
  await expect(page.locator('.saved-wallet-list')).toContainText('Principal')
  await page.goto('/checkout')
  await expect(page.getByRole('radio', { name: /Principal · Principal/ })).toBeChecked()
  await page.getByRole('button', { name: 'Simular conexão' }).click()
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  await expect(page.getByText('THANK YOU')).toBeVisible()
})

test('22 — recusa de pagamento preserva todo o carrinho', async ({ page }) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 2 })
  await api(page, '/api/cart/items', 'POST', { nftId: 'sage-nomad', quantity: 1 })
  await page.goto('/checkout')
  await expect(page.locator('.wallet-options')).toBeVisible()
  await page.getByRole('button', { name: 'Simular conexão' }).click()
  await page.getByRole('radio', { name: 'Recusar pagamento' }).check()
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  await expect(page.getByText('PAGAMENTO RECUSADO', { exact: true })).toBeVisible()
  await expect(page.locator('.transaction-details')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ver no Etherscan' })).toHaveCount(0)
  expect(
    (await api<{ items: { nftId: string; quantity: number }[] }>(page, '/api/cart')).data.items
  ).toEqual([
    { nftId: 'emerald-ape', quantity: 2 },
    { nftId: 'sage-nomad', quantity: 1 },
  ])
})

test('23 — pedido pendente pode ser retomado no checkout e limpa a chave ao confirmar', async ({
  page,
}) => {
  await login(page)
  await api(page, '/api/cart/items', 'POST', { nftId: 'emerald-ape', quantity: 1 })
  await page.goto('/checkout')
  await page.getByRole('button', { name: 'Simular conexão' }).click()
  await api(page, '/api/scenario', 'POST', { name: 'pending-order' })
  await page.getByRole('button', { name: 'Confirmar compra' }).click()
  await expect(page).toHaveURL(/\/orders\/K-[A-Z0-9]+\/confirmation/)
  await expect(page.getByText('PEDIDO PENDENTE')).toBeVisible()
  await expect(page.locator('.confirmed-heading')).toHaveCount(0)
  await expect(page.locator('.transaction-details')).toHaveCount(0)
  const confirmationUrl = page.url()
  expect(await page.evaluate(() => localStorage.getItem('kurio-pending-order-key'))).toBeTruthy()
  await page.goto('/checkout')
  await expect(page).toHaveURL(confirmationUrl)
  await expect(page.getByText('THANK YOU')).toBeVisible({ timeout: 10_000 })
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('kurio-pending-order-key')))
    .toBeNull()
  expect((await api<{ items: unknown[] }>(page, '/api/cart')).data.items).toHaveLength(0)
})

test('24 — coleção do hero carrega imagem local, alterna slides e filtra o catálogo', async ({
  page,
}) => {
  const consoleErrors: string[] = []
  const failedRequests: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text())
  })
  page.on('requestfailed', (request) => failedRequests.push(`${request.method()} ${request.url()}`))
  await page.goto('/')
  await expect(page.getByRole('tablist', { name: 'Filtros do catálogo' })).toBeVisible()

  const collections = await api<{ id: string; title: string; image: string; nftIds: string[] }[]>(
    page,
    '/api/collections/featured'
  )
  expect(collections.status).toBe(200)
  expect(collections.data).toHaveLength(3)
  const image = page.locator('.hero-collection-image')
  await expect(image).toHaveAttribute('src', collections.data[0].image)
  await expect
    .poll(() => image.evaluate((element) => (element as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0)
  await expect(image).toHaveAttribute('width', '900')
  await expect(image).toHaveAttribute('height', '900')
  await expect(image).toHaveAttribute('fetchpriority', 'high')
  await expect(page.locator('.hero-caption b')).toHaveText('Beyond the ordinary')

  await page.getByRole('button', { name: 'Mostrar coleção Formas do amanhã' }).click()
  await expect(page.locator('.hero-collection-image')).toHaveAttribute(
    'src',
    '/collections/forms-of-tomorrow.svg'
  )
  await expect(page.locator('.hero-caption b')).toHaveText('Formas do amanhã')
  await page.getByRole('button', { name: 'Mostrar coleção Luz em movimento' }).click()
  await expect(page.locator('.hero-collection-image')).toHaveAttribute(
    'src',
    '/collections/moving-light.svg'
  )
  await expect(page.locator('.hero-caption b')).toHaveText('Luz em movimento')
  await page.getByRole('button', { name: 'Mostrar coleção Formas do amanhã' }).click()
  await page.getByRole('link', { name: /Explorar coleção/ }).click()

  await expect(page).toHaveURL(/collection=forms-of-tomorrow/)
  await expect(page.locator('#market')).toBeInViewport()
  const result = await api<{ total: number; items: { id: string }[] }>(
    page,
    '/api/nfts?collection=forms-of-tomorrow'
  )
  expect(result.data.total).toBe(collections.data[1].nftIds.length)
  expect(result.data.items.map((item) => item.id).sort()).toEqual(
    [...collections.data[1].nftIds].sort()
  )
  await expect(page.locator('.nft-card')).toHaveCount(3)
  await expect(page.locator('.catalog')).toContainText('Neon Vessel #552')
  await page.reload()
  await expect(page.locator('.hero-caption b')).toHaveText('Formas do amanhã')
  await expect(
    page.getByRole('button', { name: 'Mostrar coleção Formas do amanhã' })
  ).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.nft-card')).toHaveCount(3)
  await page.getByRole('button', { name: 'Limpar filtro de coleção' }).click()
  await expect(page).not.toHaveURL(/collection=/)
  expect(consoleErrors).toEqual([])
  expect(failedRequests).toEqual([])
})

test('25 — Diário da Cunhagem aparece no menu Aprenda com quatro retratos locais válidos', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Aprenda', exact: true }).click()
  await expect(page).toHaveURL(/#journal$/)
  const journal = page.locator('#journal')
  await expect(journal.getByText('DIÁRIO DA CUNHAGEM')).toBeVisible()
  await expect(
    journal.getByRole('heading', { name: 'Ideias que movem a cultura digital' })
  ).toBeVisible()
  await expect(journal).toContainText(
    'Histórias, guias e insights para colecionadores sobre o universo da propriedade digital.'
  )
  await expect(journal.locator('.journal-grid article')).toHaveCount(4)
  for (const title of [
    'Como funciona a propriedade de NFTs',
    '10 artistas digitais para acompanhar',
    'Raridade, atributos e procedência',
    'Como proteger sua carteira',
  ])
    await expect(journal.getByRole('heading', { name: title })).toBeVisible()
  const journalImages = journal.locator('.journal-grid img')
  await expect
    .poll(async () =>
      journalImages.evaluateAll((elements) =>
        elements.every((image) => (image as HTMLImageElement).naturalWidth > 0)
      )
    )
    .toBe(true)
  const images = await journalImages.evaluateAll((elements) =>
    elements.map((image) => {
      const img = image as HTMLImageElement
      return {
        src: img.getAttribute('src'),
        width: img.getAttribute('width'),
        height: img.getAttribute('height'),
        naturalWidth: img.naturalWidth,
      }
    })
  )
  expect(images).toHaveLength(4)
  expect(
    images.every(
      (image) =>
        image.src?.startsWith('/portraits/') &&
        image.width === '900' &&
        image.height === '990' &&
        image.naturalWidth > 0
    )
  ).toBe(true)
})
