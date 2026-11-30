# Lighthouse

Auditoria do build de produção com MSW habilitado, em `http://127.0.0.1:4179/`. Foram feitas três execuções em cada viewport e os valores abaixo são medianas. O relatório detalhado por execução é gravado localmente em `artifacts/lighthouse/results.json` (pasta ignorada pelo Git).

| Viewport | Performance | Acessibilidade | Boas práticas | SEO | LCP mediano | TBT mediano | CLS mediano |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Desktop 1440 × 1080 | 62 | 95 | 96 | 83 | 2,80 s | 202 ms | 0,011 |
| Mobile 390 × 844 | 97 | 97 | 96 | 83 | 0,89 s | 206 ms | 0,015 |

Os resultados mostram uma diferença de carregamento entre os perfis; o desktop deve ser reavaliado depois de reduzir o JavaScript inicial (o bundle medido tinha cerca de 930 kB antes do gzip). A aplicação ainda usa retratos externos, que podem variar conforme a rede. A pontuação SEO de 83 identificou ausência de descrição e `robots.txt` inválido; ambos foram corrigidos com descrição no `index.html` e `public/robots.txt`, mas ainda não foi repetida a bateria após essas duas alterações.

Para reproduzir: compile com `VITE_MOCKS=true`, sirva `dist` em `127.0.0.1:4179` com `vite preview` e execute `npm run audit:lighthouse`. É possível definir `CHROME_PATH` para indicar outro Chromium.
