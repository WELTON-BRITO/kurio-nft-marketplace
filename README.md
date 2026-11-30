# Kurio - marketplace de NFTs

Aplicação React + TypeScript baseada nas telas Figma fornecidas. A interface usa a paleta escura `#140D0A`, superfícies terrosas e destaques âmbar, com layouts responsivos.

## Executar

```bash
npm install
npm run dev
npm run build
npm run test:e2e
```

O MSW é iniciado antes da interface no desenvolvimento. Para servir o build com a API de simulação, defina `VITE_MOCKS=true` antes do build. Os retratos vêm de imagens externas do Unsplash; os dados de NFTs, usuários, moedas, pedidos e rede são fixtures e simulações locais, sem transação real ou blockchain.

## Organização

- `src/App.tsx`: rotas TanStack Router, shell da aplicação e catálogo/detalhe.
- `src/components`: checkout, carrinho, confirmação, perfil e carteiras.
- `src/api.ts`: contratos tipados e chamadas Axios.
- `src/mocks.ts`: handlers de catálogo, sessão, perfil e favoritos.
- `src/mockMarketplace.ts`: carrinho, cotações, carteiras, pedidos, falhas determinísticas e estoque.
- `src/mockSocket.ts`: transporte de polling Engine.IO v4 para eventos Socket.IO simulados pelo MSW.
- `src/fixtures.ts` e `src/domain.ts`: dados e tipos de domínio.
- `src/lib/eth.ts`: cálculos de ETH por strings decimais e inteiros de 18 casas.
- `e2e/marketplace.spec.ts`: cobertura Playwright dos fluxos críticos.

TanStack Router guarda filtros e paginação na URL e protege os fluxos autenticados. TanStack Query mantém cache segregado por sessão e consulta; Axios centraliza o transporte REST. A sessão, os favoritos, carteiras, carrinhos, cotações e recibos simulados são persistidos no navegador. Senhas são comparadas por digest SHA-256 e não são armazenadas em claro.

## Rotas e fluxos disponíveis

Rotas: `/`, `/nfts/:nftId`, `/cart`, `/checkout`, `/orders/:orderId/confirmation`, `/profile` e `/wallets`. O início combina abas, busca, categoria, rede, faixa de preço, ordenação e paginação por URL. Detalhes carregam a obra pela API; favoritos exigem login e têm atualização otimista com rollback. `/wallets` exige autenticação e retoma a rota após o login; carteiras principal e secundárias persistem nome, rede, endereço, tipo e dados de perfil/indicação por `GET/POST /api/wallets` e `PUT/DELETE /api/wallets/:id`. Carrinho, cupons, quote, estoque, idempotência de pedido e recibo usam handlers REST do MSW. O recibo guarda o snapshot da quote e só mostra estado confirmado após confirmação simulada.

O hero carrega as coleções em destaque por `GET /api/collections/featured`; as imagens SVG locais ficam em `public/collections/`. O botão de exploração filtra o catálogo pela coleção selecionada na URL (`?collection=<id>`).

Para login local, use `alex.morgan@email.com` ou `marina.silva@email.com`, com a senha `12345678`. Contas novas podem ser registradas pela tela de entrada. `/api/scenario` aceita `normal`, `slow`, `variable-latency`, `network-error`, `http-500`, `expire-session`, `price-change`, `sold-out`, `timeout-after-order`, `payment-declined` e `pending-order`. `/api/reset` limpa o estado simulado.

## Verificações e limites

`npm run test:e2e` executa cenários Playwright para abas/teclado, filtros e URL, paginação, erros, detalhe, login/cadastro, favoritos, ETH/cupom, carrinho/estoque, carteiras, idempotência, snapshot, revalidação e responsividade.

As baselines visuais de desktop e mobile ficam em `e2e/marketplace.spec.ts-snapshots`. `npm run audit:lighthouse` executa três auditorias por viewport e grava os dados locais em `artifacts/lighthouse/`; veja [docs/lighthouse-audit.md](docs/lighthouse-audit.md) para as medianas coletadas e limitações observadas.

Esta entrega não envia transações à blockchain e não sincroniza dados entre navegadores/dispositivos. Socket.IO e MSW simulam eventos e API apenas no navegador; a persistência é `localStorage`. A galeria reutiliza imagens de simulação e a tela de detalhe ainda não representa metadados reais da cadeia. As imagens externas dependem de rede. Acessibilidade inclui nomes e estados ARIA, foco e teclado nas abas, mensagens de estado e respeito a movimento reduzido.
