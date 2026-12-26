<p align="center">
  <img src="brand/kit-preview.png" alt="TupiniRocket — From Data to Growth" width="760" />
</p>

<h1 align="center">TupiniRocket — From Data to Growth</h1>

<p align="center">
  Plataforma de <strong>Growth Analytics</strong>, auditoria inteligente de páginas, plano de mensuração <strong>GA4</strong> assistido por IA e <strong>experimentação A/B</strong> com rigor estatístico (frequentista + Bayesiano) para gestores, POs e profissionais de dados.
</p>

<p align="center">
  <a href="https://tupinirocket.cloud.run"><strong>Acessar demo ao vivo → tupinirocket.cloud.run</strong></a>
  ·
  <a href="https://tupinirocket-v7njx4bevq-ue.a.run.app">Espelho (.run.app)</a>
  ·
  <a href="brand/README.md">Guia de Marca</a>
</p>

<p align="center">
  <img src="https://github.com/ArandaBM/tupinirocket/actions/workflows/ci.yml/badge.svg" alt="TupiniRocket CI" />
  <img src="https://img.shields.io/badge/Node.js-22_ESM-2D6237?style=flat-square" alt="Node.js 22 ESM" />
  <img src="https://img.shields.io/badge/React-19_+_TypeScript-1565AA?style=flat-square" alt="React 19 + TypeScript" />
  <img src="https://img.shields.io/badge/Vite-Code_Splitting_(136.4_kB)-082137?style=flat-square" alt="Vite Code Splitting" />
  <img src="https://img.shields.io/badge/OpenAPI-3.1.0_(16_rotas)-1565AA?style=flat-square" alt="OpenAPI 3.1.0" />
  <img src="https://img.shields.io/badge/Firestore_Rules-Audit_4%2F5-2D6237?style=flat-square" alt="Firestore Rules 4/5" />
  <img src="https://img.shields.io/badge/Testes-63%2F63_Aprovados-2D6237?style=flat-square" alt="Testes 63/63 aprovados" />
  <img src="https://img.shields.io/badge/UX-Mobile--First_390px-FFB511?style=flat-square&labelColor=082137" alt="Mobile-First 390px" />
</p>

---

## 1. Visão do Produto e Problema Resolvido

Gestores, Product Owners (POs) e profissionais de dados frequentemente enfrentam três barreiras críticas ao otimizar páginas de conversão:

1. **Silos de Dados:** métricas do Google Analytics 4, diagnósticos técnicos da página e backlog de experimentos A/B desconectados.
2. **Instrumentação Incompleta:** dificuldade em mapear eventos customizados em `snake_case`, gatilhos, parâmetros e empacotar tudo para o Google Tag Manager.
3. **Baixo Rigor Estatístico:** testes encerrados cedo demais, com viés de amostra (SRM) não detectado ou interpretados sem tamanho amostral, perda esperada ou distribuição posterior Bayesiana.

O **TupiniRocket** unifica esse ciclo ponta a ponta com **modo sandbox pronto para demonstração** (3 cenários realistas: **PulseCRM**, **VerdeCasa** e **FalaPro**) e **conectores reais** para GA4 Data API, auditoria de URL e IA generativa.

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
- **Backend:** Node.js 22 (ES Modules) + Express 4 em [server.js](server.js) (`export function createApp()`), observabilidade (`requestId` + logs JSON estruturados para Cloud Logging), *rate limiting* sliding-window em memória e **16 endpoints REST** documentados em **OpenAPI `3.1.0`** (`/api/openapi.json` e explorer interativo autocontido em `/api/docs`).
- **Integrações Híbridas:**
  - **GA4 Data API v1beta & Admin API (`server/ga4.js`, `server/ga4Admin.js`):** consulta ao vivo de métricas/funil e listagem assistida de propriedades GA4 (`accountSummaries`) via `x-ga4-access-token` de sessão — com modo sandbox realista.
  - **Auditoria de Taxonomia GA4 (`server/taxonomy.js`):** cruza eventos ativos no GA4 contra o plano aprovado, mede higiene `snake_case`, cobertura nas 4 etapas e gera `maturityScore` (0–100).
  - **CRO Competitivo & Laboratório de Copy (`server/competitive.js`, `server/copyLab.js`):** comparação anti-SSRF em 5 eixos com proxy de Core Web Vitals, diff de Martech, gaps priorizados em ICE e geração de 3 frameworks CRO.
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
- **Segurança de credenciais:** chaves de IA e tokens OAuth do GA4 ficam **apenas na memória da sessão React** — nunca gravados em banco de dados, `localStorage`, `sessionStorage` ou logs do servidor.
- **Anti-SSRF rigoroso:** bloqueia `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254` (metadata), `::1`, `fc00::/7`, `fe80::/10` e `::ffff:*` mapeados antes de cada requisição e hop de redirect (incluindo URLs de concorrentes).

---

## 5. Metodologia Estatística A/B (`server/stats.js` & `server/statsAdvanced.js`)

- **Base Clássica + Bayesiana (`server/stats.js`):** aproximação racional de Acklam (`normInv`), `erfc`, **detector de SRM (`χ²`)** (`50/50` a `90/10`), planejamento amostral com ajuste de Bonferroni, **Perda Esperada Bayesiana** determinística (Mulberry32 + Marsaglia-Tsang) e **curvas posteriores Beta de 48 pontos** (`logGamma` de Lanczos, estável até `n = 1.000.000`).
- **Laboratório Nível Staff (`server/statsAdvanced.js`):**
  - **Teste Sequencial mSPRT (Johari/Pekelis):** razão de verossimilhança $\Lambda_n$, *always-valid p-value* ($p_{\text{seq}}$), sequência de confiança exata e alerta de *peeking trap* vs. teste Z fixo.
  - **Multi-Variantes A/B/C/n (2–5 braços):** Omnibus Qui-quadrado com função gamma incompleta regularizada superior (Lentz modificada), **Holm-Bonferroni** step-down, **Benjamini-Hochberg FDR**, SRM multi-braço e `P(Melhor)` Bayesiano determinístico.
  - **Matriz de Decisão com Guardrails:** combina métrica primária e 1–4 métricas de proteção (`higher_is_better` / `lower_is_better`) em veredicto objetivo (**Lançar**, **Iterar**, **Reverter** ou **Aguardar**).

---

## 6. Performance, CI/CD & Experiência Mobile-First

- **Code-Splitting (Vite):** chunk principal enxuto em **136,40 kB** (**40,31 kB** gzip), **0 erros TS, 0 avisos Vite**, com todos os módulos avançados em *lazy chunks* (`AdvancedStatsLab` 37,11 kB, `ExecutiveReportModal` 35,71 kB, `SplitTestModal` 22,96 kB, `BigQuerySqlModal` 18,51 kB, `CompetitorComparePanel` 17,86 kB, `SharedReportView` 16,84 kB, `GtmExportModal` 15,57 kB, `EvolutionTimelineCard` 12,63 kB, `ShareReportModal` 11,82 kB, `CopyLabModal` 9,56 kB).
- **CI/CD (GitHub Actions):** workflow [.github/workflows/ci.yml](.github/workflows/ci.yml) executando `npm ci`, `npm run build`, `npm test` e `npm run lint:rules` em todo push/PR para `main`.
- **OpenAPI `3.1.0` & Observabilidade:** documentação interativa autocontida (zero CDN) em [`/api/docs`](https://tupinirocket.cloud.run/api/docs) e spec em `/api/openapi.json`, com `X-Request-Id`, logs JSON estruturados e *rate limiting* sliding-window em memória.
- **Mobile-First validado em `390×844` e Desktop em `1280×800`:** header compacto (`57px`), **Bottom Tab Bar** fixa, tabelas empilhadas em cards, impressão A4 dedicada (`@media print` + `print-color-adjust: exact`) e **zero overflow horizontal** nos 4 pilares e `/api/docs`.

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
npm test                 # Suíte completa: 63/63 (51 unitários + 12 integração HTTP)
npm run test:unit        # Apenas testes unitários (engine, pack5, pack6, pack7)
npm run test:integration # Apenas testes de integração HTTP (api.integration.test.mjs)
npm run lint:rules       # Valida firestore.rules com @firebase/eslint-plugin-security-rules
```

### Usar com o seu próprio projeto Firebase
Substitua `firebase-applet-config.json` pela configuração pública do seu Web App (incluindo `firestoreDatabaseId`) e publique `firestore.rules` no seu banco Firestore.

---

## 9. Desenvolvimento com Multi-Agentes

O **TupiniRocket** foi evoluído por times paralelos especializados + um **Time de Integração, Compatibilidade & Auditoria de Segurança**, com modelos dimensionados por responsabilidade:

- **Time Pacote 4 (`pro` + `flash`):** observabilidade (`server/middleware.js`), OpenAPI `3.1.0` + `/api/docs` (`server/openapi.js`), GitHub Actions CI e **12 testes de integração HTTP**.
- **Time Pacote 5 (`pro` + `flash`):** comparador competitivo anti-SSRF + CWV (`server/competitive.js`, `CompetitorComparePanel.tsx`) e Laboratório de Copy CRO (`server/copyLab.js`, `CopyLabModal.tsx`).
- **Time Pacote 6 (`pro` + `flash`):** GA4 Admin API (`server/ga4Admin.js`), snapshots históricos SVG (`EvolutionTimelineCard.tsx`) e links públicos sem `ownerId`/`projectId` (`ShareReportModal.tsx`, `SharedReportView.tsx`, `pack6Firestore.ts`).
- **Time Pacote 7 (`pro` + `flash`):** estatística nível Staff (`server/statsAdvanced.js`: mSPRT, A/B/C/n Holm/FDR + Bayesiano, Matriz de Guardrails) e `AdvancedStatsLab.tsx`.
- **Time de Integração & Compatibilidade (`pro`):** unificação `server.js`, `App.tsx`, views, `BrandIcons.tsx`, CSS tokens `--tr-*` e remediação de segurança Firestore (`sharedReports` privado + `publicReports` público).
- **Firestore Rules Auditor (`pro`, somente leitura):** auditorias independentes de `firestore.rules` e alinhamento de cliente/blueprint.
- **Live Site Visual QA (`browser`, `flash`):** validação real em `https://tupinirocket.cloud.run` e `/api/docs` em desktop (`1280×800`) e mobile (`390×844`).
