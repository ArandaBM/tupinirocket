<p align="center">
  <a href="https://tupinirocket.cloud.run">
    <img src="brand/kit-preview.png" alt="TupiniRocket — From Data to Growth" width="760" />
  </a>
</p>

<h1 align="center">TupiniRocket — From Data to Growth</h1>

<p align="center">
  Plataforma de <strong>Growth Analytics</strong>, auditoria inteligente de páginas, plano de mensuração <strong>GA4</strong> assistido por IA e <strong>experimentação A/B</strong> com rigor estatístico (frequentista + Bayesiano) para gestores, POs e profissionais de dados.
</p>

<p align="center">
  <a href="https://tupinirocket.cloud.run"><strong>Acessar demo ao vivo → tupinirocket.cloud.run</strong></a>
  ·
  <a href="https://tupinirocket.cloud.run/api/docs">OpenAPI Explorer (18 rotas)</a>
  ·
  <a href="docs/ADR.md">ADRs de Arquitetura</a>
  ·
  <a href="brand/README.md">Guia de Marca</a>
</p>

<p align="center">
  <a href="https://github.com/ArandaBM/tupinirocket/actions/workflows/ci.yml"><img src="https://github.com/ArandaBM/tupinirocket/actions/workflows/ci.yml/badge.svg" alt="TupiniRocket CI" /></a>
  <a href="package.json"><img src="docs/badges/node.svg" alt="Node.js 22 ESM" /></a>
  <a href="tsconfig.json"><img src="docs/badges/react.svg" alt="React 19 + TypeScript" /></a>
  <a href="https://tupinirocket.cloud.run/api/docs"><img src="docs/badges/openapi.svg" alt="OpenAPI 3.1.0 (18 rotas)" /></a>
  <a href=".github/workflows/ci.yml"><img src="docs/badges/tests.svg" alt="Testes 99/99 (79 API + 20 UI)" /></a>
  <a href="server/middleware.js"><img src="docs/badges/security.svg" alt="Segurança: CSP + HSTS + COOP" /></a>
  <a href="server/ga4Experiments.js"><img src="docs/badges/integrations.svg" alt="Integrações: GA4 1-Click + CWV" /></a>
  <a href="firestore.rules"><img src="docs/badges/firestore-rules.svg" alt="Firestore Rules Audit 4/5" /></a>
  <a href="docs/screenshots/mobile-390.png"><img src="docs/badges/mobile-first.svg" alt="UX Mobile-First 390px" /></a>
</p>

---

## 1. Visão do Produto e Problema Resolvido

Gestores, Product Owners (POs) e profissionais de dados frequentemente enfrentam três barreiras críticas ao otimizar páginas de conversão:

1. **Silos de Dados:** métricas do Google Analytics 4, diagnósticos técnicos da página e backlog de experimentos A/B desconectados.
2. **Instrumentação Incompleta:** dificuldade em mapear eventos customizados em `snake_case`, gatilhos, parâmetros e empacotar tudo para o Google Tag Manager.
3. **Baixo Rigor Estatístico:** testes encerrados cedo demais, com viés de amostra (SRM) não detectado ou interpretados sem tamanho amostral, perda esperada ou distribuição posterior Bayesiana.

O **TupiniRocket** unifica esse ciclo ponta a ponta com **modo sandbox pronto para demonstração** (3 cenários realistas: **PulseCRM**, **VerdeCasa** e **FalaPro**) e **conectores reais** para GA4 Data/Admin API (com OAuth 1-clique), PageSpeed Insights / CrUX, auditoria de URL e IA generativa.

---

## Showcase Visual da Plataforma

Capturas reais do ambiente publicado em [`https://tupinirocket.cloud.run`](https://tupinirocket.cloud.run):

| Pilar 1 — Analisar & Funil GA4 (Desktop `1280×800`) | Pilar 3 — Laboratório Estatístico Staff & Guardrails |
| :---: | :---: |
| ![Pilar 1 — Analisar](docs/screenshots/desktop-analisar.png) | ![Pilar 3 — Matriz de Guardrails](docs/screenshots/desktop-experimentar.png) |
| **Mobile-First (`390×844`) + Bottom Tab Bar** | **Explorer OpenAPI `3.1.0` Autocontido (18 rotas)** |
| ![Mobile-First 390px](docs/screenshots/mobile-390.png) | ![OpenAPI 3.1.0 Explorer](docs/screenshots/openapi-docs.png) |

---

## 2. Os 4 Pilares do Crescimento

```mermaid
flowchart LR
    A["1. Analisar"] --> B["2. Hipotetizar"]
    B --> C["3. Experimentar"]
    C --> D["4. Crescer"]
    D --> A
```

| Pilar | O que entrega |
| --- | --- |
| **1. Analisar** | Auditoria real de URL (ou HTML colado), detecção de trackers (`GTM`, `gtag`, `dataLayer`, `ga4`, `meta_pixel`, `clarity`, `hotjar`), funil GA4, **Auditoria de Taxonomia GA4** (maturidade 0–100%, higiene `snake_case`, documentação em 1 clique) e **Comparador de Concorrentes** (5 eixos, proxy de Core Web Vitals, diff de Martech e gaps convertíveis em hipóteses A/B). |
| **2. Hipotetizar** | Assistente de IA (**Google Gemini 2.5 Flash**, **OpenAI gpt-4o-mini** ou motor heurístico local) propondo novos eventos GA4 em `snake_case` com snippets (`gtag`, `dataLayer.push` / GTM e JSON), **Container GTM (.json)**, **Queries BigQuery GA4 (.sql)** e hipóteses priorizadas com sliders **ICE** ao vivo. |
| **3. Experimentar** | Prévia visual (**Controle A vs. Variante B**), **Laboratório de Copy CRO com IA** (3 alavancas: Prova Social, Redução de Risco e Urgência/Clareza), **Gerador de Código Split-Test A/B** (Client-Side + **GTM Custom HTML ES5 estrito**), **Calculadora A/B** (SRM `χ²`, Perda Esperada e curva Beta 48 pts) e **Laboratório Estatístico Nível Staff** (**Teste Sequencial mSPRT**, **Multi-Variantes A/B/C/n Holm/FDR** e **Matriz de Guardrails**). |
| **4. Crescer** | Resumo executivo, simulador interativo de receita incremental (**Lift** editável sobre baseline sincronizado via GA4/Ecommerce ou demo somente leitura), **Evolução Histórica ("Antes vs. Depois")** com snapshots SVG, **Link Público Somente-Leitura** (sem `ownerId`/`projectId`), ranking ICE, biblioteca de aprendizados e **Central de Exportação 2×3** (**PDF / A4**, **HTML imprimível**, **BigQuery `.sql`**, **GTM v2 `.json`**, **GA4 JSON/CSV** e **Markdown**). |

> **Princípio Integration-First:** métricas observadas (visitantes, conversões, taxa base, ticket médio, resultados A/B, braços multi-variantes e valores de guardrails) **nunca são digitadas manualmente**. Projetos reais exigem conexão com o **Google Analytics 4** (exibindo um gate claro com botão **Conectar GA4**); os 3 cenários de demonstração permanecem **somente leitura** com badge explícito. Apenas decisões de produto/governança (MDE, `α`, `τ`, split esperado, lift projetado, copy e limites de guardrail) são editáveis.

---

## 3. Arquitetura Híbrida

- **Frontend:** React 19, Vite 6, TypeScript (`strict: true`) e Vanilla CSS utilizando exclusivamente os tokens oficiais `--tr-*` de `brand/tokens/brand.css` e fonte local `Inter`.
- **Backend:** Node.js 22 (ES Modules) + Express 4 em [server.js](server.js) (`export function createApp()`), observabilidade (`requestId` + logs JSON estruturados para Cloud Logging), *rate limiting* sliding-window em memória e **18 endpoints REST** documentados em **OpenAPI `3.1.0`** (`/api/openapi.json` e explorer interativo autocontido em `/api/docs`).
- **Resiliência & Hardening HTTP:** `securityHeadersMiddleware` ([server/middleware.js](server/middleware.js)) com **`Content-Security-Policy`**, **`Cross-Origin-Opener-Policy: same-origin-allow-popups`** (compatível com Firebase `signInWithPopup`), **`Strict-Transport-Security`** (HTTPS/Cloud Run), `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` e `Permissions-Policy`. No frontend, `ErrorBoundary` global e por módulo lazy com recuperação em 1 clique.
- **Integrações Híbridas:**
  - **GA4 Data API v1beta, Admin API & Experimentos (`server/ga4.js`, `server/ga4Admin.js`, `server/ga4Experiments.js`):** conexão **OAuth 1-clique** (`analytics.readonly`), listagem assistida de propriedades (`accountSummaries`), receita/ticket médio (`purchaseRevenue`, `transactions`, `averagePurchaseRevenue`) e leitura ao vivo de `experiment_impression` + guardrails (com detecção `ga4_dimensions_missing` e guia passo a passo).
  - **Core Web Vitals reais — PageSpeed Insights / CrUX (`server/pagespeed.js`):** medição de **LCP, INP, CLS, FCP e TTFB** com **validação anti-SSRF pré-fetch**, cache TTL 10 min (máx. 100 entradas) e fallback heurístico gracioso (incluindo integração opcional `includeLiveCwv` no comparador competitivo).
  - **Auditoria de Taxonomia GA4 (`server/taxonomy.js`):** cruza eventos ativos no GA4 contra o plano aprovado, mede higiene `snake_case`, cobertura nas 4 etapas e gera `maturityScore` (0–100).
  - **CRO Competitivo & Laboratório de Copy (`server/competitive.js`, `server/copyLab.js`):** comparação anti-SSRF em 5 eixos com CWV estimado ou real, diff de Martech, gaps priorizados em ICE e geração de 3 frameworks CRO.
  - **Exportador GTM v2 (`server/gtm.js`), BigQuery SQL (`server/bigquery.js`) e Split-Test A/B (`server/splittest.js`):** container `exportFormatVersion: 2`, 4 queries Standard SQL (`UNNEST` tipado + SRM + anti-SQLi) e script A/B com versão **GTM Custom HTML ES5 estrito**.
  - **Crawler Anti-SSRF (`server/crawler.js`):** parsing estrutural com `cheerio` bloqueando IPs privados, loopback, link-local, metadata e IPv6 interno em cada requisição e hop de redirect.
  - **IA Plugável (`server/ai.js`):** **Gemini 2.5 Flash** e **OpenAI gpt-4o-mini** via headers de sessão (`x-ai-provider`, `x-ai-api-key`), com fallback determinístico transparente.
- **Autenticação & Persistência:**
  - **Google Sign-In sob demanda (*Deferred Sign-In*):** visitantes exploram e testam tudo sem login wall; a autenticação (`signInWithPopup`) é acionada ao salvar projetos, eventos, experimentos, snapshots ou links públicos.
  - **Firestore Enterprise** com 6 coleções planas (`projects`, `trackingEvents`, `experiments`, `auditSnapshots`, `sharedReports` privado e projeção `publicReports` sem `ownerId`/`projectId`), exclusão em cascata atômica via `writeBatch` e verificação Firebase Admin SDK (`server/auth.js`).

---

## 4. Segurança e Regras Firestore (`4/5`)

- **Auditoria independente `4/5`** em [firestore.rules](firestore.rules) (**0** falhas críticas, maiores ou moderadas — pronta para produção):
  - Isolamento estrito por `ownerId == request.auth.uid` em `get`, `list`, `create`, `update` e `delete` (`auditSnapshots` é imutável: `update: false`).
  - **Compartilhamento público com minimização de dados:** `sharedReports/{slug}` é estritamente privado do dono (6 campos, sem leitura pública); a projeção `publicReports/{slug}` contém apenas os 5 campos públicos (`title`, `isPublic`, `payloadJson` validado como `{...}`, `createdAt`, `updatedAt`) — **zero `ownerId`, zero `projectId`**, `list: false` e slug CSPRNG (`~142,9` bits).
  - **Exclusão em cascata atômica:** `deleteProject` remove `trackingEvents`, `experiments`, `auditSnapshots`, `publicReports` e `sharedReports` na ordem correta de autorização pré-batch.
  - Checagem completa de schema (`hasAll`, `hasOnly`), invariantes (`iceScore == impact * confidence * ease`, `conversions <= visitors`, `implementedEventsCount <= totalEventsCount`), `serverTimestamp` (`request.time`), `isValidUrl` endurecida e catch-all `deny-all`.
- **Segurança de credenciais:** chaves de IA, PSI e tokens OAuth do GA4 ficam **apenas na memória da sessão React** — nunca gravados em banco de dados, `localStorage`, `sessionStorage` ou logs do servidor.
- **Anti-SSRF rigoroso:** bloqueia `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254` (metadata), `::1`, `fc00::/7`, `fe80::/10` e `::ffff:*` mapeados antes de cada requisição e hop de redirect (incluindo URLs de concorrentes e PageSpeed Insights).
- **Decisões de Arquitetura:** veja os 6 registros técnicos em [`docs/ADR.md`](docs/ADR.md).

---

## 5. Metodologia Estatística A/B (`server/stats.js` & `server/statsAdvanced.js`)

- **Base Clássica + Bayesiana (`server/stats.js`):** aproximação racional de Acklam (`normInv`), `erfc`, **detector de SRM (`χ²`)** (`50/50` a `90/10`), planejamento amostral com ajuste de Bonferroni, **Perda Esperada Bayesiana** determinística (Mulberry32 + Marsaglia-Tsang) e **curvas posteriores Beta de 48 pontos** (`logGamma` de Lanczos, estável até `n = 1.000.000`).
- **Laboratório Nível Staff (`server/statsAdvanced.js`):**
  - **Teste Sequencial mSPRT (Johari/Pekelis):** razão de verossimilhança $\Lambda_n$, *always-valid p-value* ($p_{\text{seq}}$), sequência de confiança exata e alerta de *peeking trap* vs. teste Z fixo.
  - **Multi-Variantes A/B/C/n (2–5 braços):** Omnibus Qui-quadrado com função gamma incompleta regularizada superior (Lentz modificada), **Holm-Bonferroni** step-down, **Benjamini-Hochberg FDR**, SRM multi-braço e `P(Melhor)` Bayesiano determinístico.
  - **Matriz de Decisão com Guardrails:** combina métrica primária e 1–4 métricas de proteção (`higher_is_better` / `lower_is_better`) em veredicto objetivo (**Lançar**, **Iterar**, **Reverter** ou **Aguardar**).

---

## 6. Performance, CI/CD & Experiência Mobile-First

- **Code-Splitting (Vite):** chunk principal enxuto em **152,50 kB** (**44,77 kB** gzip), **0 erros TS, 0 avisos Vite**, com módulos avançados em *lazy chunks* (`AdvancedStatsLab`, `ExecutiveReportModal`, `SplitTestModal`, `BigQuerySqlModal`, `CompetitorComparePanel`, `PageSpeedCwvCard`, `SharedReportView`, `GtmExportModal`, `EvolutionTimelineCard`, `ShareReportModal`, `CopyLabModal`).
- **CI (GitHub Actions):** workflow [.github/workflows/ci.yml](.github/workflows/ci.yml) executando `npm ci`, `npm run build`, `npm test` (**79 testes backend**), `npm run test:ui` (**20 testes UI com Vitest + Testing Library**) e `npm run lint:rules` em todo push/PR para `main`.
- **CD (Cloud Run via WIF):** workflow [.github/workflows/cd-cloud-run.yml](.github/workflows/cd-cloud-run.yml) pronto para deploy contínuo em `us-east1` por tags `v*` ou disparo manual usando **Workload Identity Federation** (zero chaves JSON estáticas).
- **OpenAPI `3.1.0` & SEO Social:** documentação interativa autocontida (zero CDN) em [`/api/docs`](https://tupinirocket.cloud.run/api/docs), spec em [`/api/openapi.json`](https://tupinirocket.cloud.run/api/openapi.json), card social Open Graph / Twitter (`public/og-image.png`, `1200×630`), `robots.txt` e `sitemap.xml`.
- **Mobile-First validado em `390×844` e Desktop em `1280×800`:** header compacto, **Bottom Tab Bar** fixa, tabelas empilhadas em cards, impressão A4 dedicada (`@media print` + `print-color-adjust: exact`) e **zero overflow horizontal** nos 4 pilares e `/api/docs`.

---

## 7. Identidade Visual Oficial

Toda a interface segue fielmente o kit em [`brand/`](brand/README.md):

- **Paleta (`--tr-*`):** Marinho `#082137` · Azul `#1565AA` · Dourado `#FFB511` (texto marinho) · Verde `#2D6237` (texto branco) · Creme `#FBF2E6` · Branco `#FFFFFF` · Texto secundário `#516273` · Borda `#D7DEE3`.
- **Tipografia:** `Inter` local (`brand/fonts/`), com licença SIL Open Font License.
- **Logos & Ícones:** variantes `claro`/`escuro`, arara mestre (`brand/source/arara-master.png`) e ícones vetoriais oficiais (`analisar.svg`, `hipotetizar.svg`, `experimentar.svg`, `crescer.svg`).

---

## 8. Como Executar Localmente

### Pré-requisitos
- Node.js **22+**

### Instalação e desenvolvimento
```bash
npm install
npm run build            # TypeScript (strict) + build de produção com code-splitting
npm start                # Inicia Express em http://localhost:8080 (dist/ + /api/* + /api/docs)
```

Para desenvolvimento com hot-reload no frontend (em paralelo ao backend `npm start`):
```bash
npm run dev              # Vite em http://localhost:5173 com proxy /api -> :8080
```

### Testes e lint de segurança
```bash
npm test                 # Backend completo: 79/79 (62 unitários + 17 integração HTTP)
npm run test:unit        # Apenas testes unitários (engine, pack5, pack6, pack7, pack8)
npm run test:integration # Apenas testes de integração HTTP (api.integration.test.mjs)
npm run test:ui          # Testes de regressão UI (Vitest + Testing Library): 20/20
npm run lint:rules       # Valida firestore.rules com @firebase/eslint-plugin-security-rules
```

### Usar com o seu próprio projeto Firebase
Substitua `firebase-applet-config.json` pela configuração pública do seu Web App (incluindo `firestoreDatabaseId`) e publique `firestore.rules` no seu banco Firestore.

---

## 9. Desenvolvimento com Multi-Agentes

O **TupiniRocket** foi evoluído por ondas paralelas de subagentes especializados com capacidade de processamento alocada pela complexidade da tarefa:

| Time / Onda | Modelo | Responsabilidade |
| --- | --- | --- |
| **Pacotes 4–7 & Integração** | `pro` + `flash` | OpenAPI `3.1.0`, CRO competitivo, Copy Lab, GA4 Admin, histórico SVG, links públicos sem UID, estatística Staff (`mSPRT`, A/B/C/n, Guardrails) e auditoria Firestore `4/5` |
| **Pacote A — Backend Integrations** | `pro` | E-commerce GA4 (`server/ga4.js`), `server/ga4Experiments.js` (`ga4_dimensions_missing`), `server/pagespeed.js` (anti-SSRF + cache TTL) e `includeLiveCwv` |
| **Pacote A — Frontend OAuth & CWV** | `flash` | GA4 OAuth 1-clique (`firebase.ts`, `IntegrationsDrawer.tsx`), `PageSpeedCwvCard.tsx`, `CompetitorComparePanel.tsx` e `src/styles/pack8.css` |
| **Pacote B — Security & UI Tests** | `pro` | `securityHeadersMiddleware` (CSP, COOP, HSTS), `ErrorBoundary.tsx`, Vitest + **20 testes de regressão UI** |
| **Pacote C — Brand OG & SEO** | `flash` | Card social `public/og-image.png` (`1200×630`), meta tags OG/Twitter em `index.html`, `robots.txt` e `sitemap.xml` |
| **Pacote C — Docs & DevOps** | coordenador* | [`LICENSE`](LICENSE) (MIT), [`docs/ADR.md`](docs/ADR.md) (6 ADRs) e [`.github/workflows/cd-cloud-run.yml`](.github/workflows/cd-cloud-run.yml) |
| **Integração Onda 2 (Backend + Frontend)** | `pro` (×2) | Conexão das 18 rotas, OpenAPI `3.1.0`, CI, `tests/pack8.test.mjs`, integração de tipos/views/`ErrorBoundary` |
| **Live Site Visual QA & Screenshots** | `browser` (`flash`) | QA real em `https://tupinirocket.cloud.run` e `/api/docs` (`1280×800` + `390×844`) e captura das 4 screenshots deste showcase |

*\*Inicialmente atribuído a `flash_lite`; finalizado diretamente pelo coordenador após falso positivo de filtro no texto padrão da licença.*

---

## 10. Licença

Distribuído sob a licença **MIT** — consulte [`LICENSE`](LICENSE) para mais detalhes. A tipografia `Inter` em `brand/fonts/` e `public/brand/fonts/` segue a **SIL Open Font License 1.1** ([`brand/fonts/OFL.txt`](brand/fonts/OFL.txt)).

