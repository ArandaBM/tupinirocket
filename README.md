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
  <img src="https://img.shields.io/badge/Node.js-22_ESM-2D6237?style=flat-square" alt="Node.js 22 ESM" />
  <img src="https://img.shields.io/badge/React-19_+_TypeScript-1565AA?style=flat-square" alt="React 19 + TypeScript" />
  <img src="https://img.shields.io/badge/Vite-Code_Splitting_(114.6_kB)-082137?style=flat-square" alt="Vite Code Splitting" />
  <img src="https://img.shields.io/badge/Firestore_Rules-Audit_5%2F5-2D6237?style=flat-square" alt="Firestore Rules 5/5" />
  <img src="https://img.shields.io/badge/Testes-21%2F21_Aprovados-2D6237?style=flat-square" alt="Testes 21/21 aprovados" />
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
| **1. Analisar** | Auditoria real de URL (ou HTML colado), detecção de trackers (`GTM`, `gtag`, `dataLayer`, `ga4`, `meta_pixel`, `clarity`, `hotjar`), funil GA4 e **Auditoria de Taxonomia GA4** (score de maturidade 0–100%, cobertura por etapa do funil, higiene `snake_case` e documentação em 1 clique de eventos fora do plano). |
| **2. Hipotetizar** | Assistente de IA (**Google Gemini 2.5 Flash**, **OpenAI gpt-4o-mini** ou motor heurístico local) propondo novos eventos GA4 em `snake_case` com snippets (`gtag`, `dataLayer.push` / GTM e JSON), **Container GTM (.json)**, **Queries BigQuery GA4 (.sql)** e hipóteses priorizadas com sliders **ICE** ao vivo. |
| **3. Experimentar** | Prévia visual comparativa (**Controle A vs. Variante B**), **Gerador de Código Split-Test A/B** (script standalone + **tag GTM Custom HTML ES5 estrito** com anti-flicker, sticky bucketing e URLs de preview/reset), gestão de status/resultados e **Calculadora A/B** completa (SRM `χ²`, Perda Esperada Bayesiana e curvas posteriores Beta de 48 pontos). |
| **4. Crescer** | Resumo executivo, simulador interativo de receita incremental mensal e anual, ranking ICE, biblioteca de aprendizados e **Central de Exportação 2×3** (**Relatório Executivo PDF / A4**, **HTML imprimível**, **Queries BigQuery GA4 `.sql`**, **Container GTM v2 `.json`**, **Plano GA4 JSON/CSV** e **Markdown**). |

---

## 3. Arquitetura Híbrida

- **Frontend:** React 19, Vite 6, TypeScript (`strict: true`) e Vanilla CSS utilizando exclusivamente os tokens oficiais `--tr-*` de `brand/tokens/brand.css` e fonte local `Inter`.
- **Backend:** Node.js 22 (ES Modules) + Express 4 em [server.js](server.js), servindo o bundle estático (`dist/`) e a API REST (`/api/health`, `/api/audit-url`, `/api/ga4/report`, `/api/ga4/taxonomy`, `/api/gtm/export`, `/api/bigquery/sql`, `/api/experiments/snippet`, `/api/ai/recommend`, `/api/stats/ab`).
- **Integrações Híbridas:**
  - **GA4 Data API v1beta (`server/ga4.js`):** consulta ao vivo de métricas, série diária e eventos por `pagePath` usando `propertyId` e OAuth token de sessão — com modo sandbox realista para os 5 objetivos (`saas_trial`, `checkout`, `leads`, `demo_booking`, `engagement`).
  - **Auditoria de Taxonomia GA4 (`server/taxonomy.js`):** cruza eventos ativos no GA4 contra o plano aprovado (separando eventos automáticos `standard_ga4`), mede higiene `snake_case`, cobertura nas 4 etapas e gera `maturityScore` (0–100) + recomendações acionáveis.
  - **Exportador de Container GTM v2 (`server/gtm.js`):** gera JSON oficial `exportFormatVersion: 2` com pasta dedicada, variáveis built-in, constante `GA4 - Measurement ID`, Data Layer Variables `dlv - <param>` deduplicadas, acionadores `CUSTOM_EVENT` e tags `gaawe` com `eventSettingsTable`.
  - **Gerador SQL BigQuery GA4 (`server/bigquery.js`):** gera 4 queries Standard SQL (`funnel_sessions`, `events_flat_unnest`, `ab_experiment_results` + SRM e `telemetry_qa_health`) com sanitização estrita anti-SQL injection, extração tipada `UNNEST(event_params)` e `experiment_id` alinhado ao runner A/B.
  - **Gerador de Split-Test A/B (`server/splittest.js`):** gera script client-side com anti-flicker opcional (failsafe 1,5s), sticky bucketing via cookie + `localStorage`, troca segura via `textContent` (zero `innerHTML`), telemetria deduplicada (`experiment_impression`), URLs de preview/reset e versão **GTM Custom HTML estritamente ES5**.
  - **Crawler Anti-SSRF (`server/crawler.js`):** parsing estrutural com `cheerio` e proteção estrita contra SSRF (validação de protocolo, redirects manuais, timeout de 8s, limite de 1,5 MB e bloqueio de IPs privados, loopback, link-local, metadata e IPv6 interno).
  - **IA Plugável (`server/ai.js`):** chamadas estruturadas em JSON para **Gemini 2.5 Flash** e **OpenAI gpt-4o-mini** via headers de sessão (`x-ai-provider`, `x-ai-api-key`), com fallback transparente para motor heurístico contextual determinístico.
- **Autenticação & Persistência:**
  - **Google Sign-In sob demanda (*Deferred Sign-In*):** visitantes exploram e testam tudo sem login wall; a autenticação (`signInWithPopup`) é acionada ao salvar projetos, eventos ou experimentos.
  - **Firestore Enterprise** com 3 coleções planas (`projects`, `trackingEvents`, `experiments`) isoladas estritamente por `ownerId == request.auth.uid`, exclusão em cascata via `writeBatch` e verificação criptográfica de ID tokens no servidor via Firebase Admin SDK (`server/auth.js`).

---

## 4. Segurança e Regras Firestore (`5/5`)

- **Auditoria independente `5/5`** em [firestore.rules](firestore.rules) (**0** falhas críticas, maiores ou moderadas):
  - Isolamento estrito por `ownerId == request.auth.uid` em `get`, `list`, `create`, `update` e `delete`.
  - Checagem completa de schema (`hasAll`, `hasOnly`), tipos inteiros/numéricos estritos, enums, tamanhos máximos e `serverTimestamp` (`request.time`) antes de `exists()+get()` na criação de filhos.
  - Invariantes matemáticas garantidas nas regras: `iceScore == impact * confidence * ease`, `controlConversions <= controlVisitors` e `variantConversions <= variantVisitors`.
  - Regex `isValidUrl` endurecida contra espaços, caracteres de controle, userinfo (`@`) e barras invertidas (`\`), além de `ga4PropertyId` restrito a dígitos e catch-all `deny-all`.
- **Segurança de credenciais:** chaves de IA e tokens OAuth do GA4 ficam **apenas na memória da sessão React** — nunca gravados em banco de dados, `localStorage`, `sessionStorage` ou logs do servidor.
- **Anti-SSRF rigoroso:** bloqueia `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.169.254` (metadata), `::1`, `fc00::/7`, `fe80::/10` e `::ffff:*` mapeados antes de cada requisição e hop de redirect.

---

## 5. Metodologia Estatística A/B (`server/stats.js`)

- **Inversa Normal Padrão (`normInv`):** aproximação racional de Peter John Acklam.
- **Função Erro Complementar (`erfc`):** cálculo preciso de p-value bilateral e Qui-quadrado nas caudas extremas.
- **Detector de SRM (*Sample Ratio Mismatch*):** teste Qui-quadrado de Pearson (`df = 1`) comparando a divisão observada A/B contra a esperada (`50/50`, `60/40`, `70/30`, `80/20`, `90/10`), com alerta crítico para `total >= 100 && p < 0.001`.
- **Planejamento de Amostra:** cálculo por variante, total e dias estimados com ajuste de Bonferroni para mais de 2 variantes e tabela de sensibilidade MDE (`5%`, `10%`, `15%`, `20%`, `30%`).
- **Avaliação Bayesiana Determinística + Curva Posterior Beta:** `P(B > A)` e **Perda Esperada** (`expectedLossVariantPct` e `expectedLossControlPct`) estimadas por 4.000 amostras Beta via Gamma (Marsaglia-Tsang) com PRNG Mulberry32 de seed fixo, acompanhadas de **48 pontos da densidade exata Beta(α, β)** via `logGamma` de Lanczos normalizada em escala logarítmica (estável até `n = 1.000.000`).

---

## 6. Performance & Experiência Mobile-First

- **Code-Splitting (Vite):** chunks separados para `firebase`, `react-vendor`, telas (`HipotetizarView`, `ExperimentarView`, `CrescerView`) e modais (`SnippetModal`, `GtmExportModal`, `BigQuerySqlModal`, `SplitTestModal`, `ExecutiveReportModal`, `IntegrationsDrawer`) via `React.lazy` + `Suspense`.
  - Chunk principal da aplicação: **114,64 kB** (**34,38 kB** gzip), com `BigQuerySqlModal` (**18,51 kB**), `SplitTestModal` (**22,96 kB**), `ExecutiveReportModal` (**35,71 kB**) e `GtmExportModal` (**15,57 kB**) isolados, sem avisos de build.
- **Mobile-First validado em `390×844` e Desktop em `1280×800`:**
  - Header compacto (**57px**) com o wordmark oficial (`wordmark-escuro.svg`) e **Bottom Tab Bar** fixa para os 4 pilares (sem scrollbar horizontal).
  - Tabelas convertidas automaticamente em **cards empilhados** no mobile (**Plano de Eventos GA4** e **Ranking ICE**).
  - Modais **Ver snippet**, **Container GTM**, **SQL BigQuery**, **Split-Test A/B** e **Relatório Executivo (PDF)** responsivos com impressão A4 dedicada (`@media print` + `print-color-adjust: exact`), sliders ICE ergonômicos (`36px`) em largura total e `IntegrationsDrawer` com rodapé fixo durante o scroll.
  - **Zero overflow horizontal** nos 4 pilares.

---

## 7. Identidade Visual Oficial

Toda a interface segue fielmente o kit em [`brand/`](brand/README.md):

- **Paleta (`--tr-*`):** Marinho `#082137` · Azul `#1565AA` · Dourado `#FFB511` (texto marinho) · Verde `#2D6237` (texto branco) · Creme `#FBF2E6` · Branco `#FFFFFF` · Texto secundário `#516273` · Borda `#D7DEE3`.
- **Tipografia:** `Inter` local (`brand/fonts/`), com licença SIL Open Font License.
- **Logos & Ícones:** variantes `claro`/`escuro`, arara mestre (`brand/source/arara-master.png`) e os 4 ícones vetoriais oficiais dos pilares (`analisar.svg`, `hipotetizar.svg`, `experimentar.svg`, `crescer.svg`).

---

## 8. Como Executar Localmente

### Pré-requisitos
- Node.js **22+**

### Instalação e desenvolvimento
```bash
npm install
npm run build      # TypeScript (strict) + build de produção com code-splitting
npm start          # Inicia Express em http://localhost:8080 (servindo dist/ + /api/*)
```

Para desenvolvimento com hot-reload no frontend (em paralelo ao backend `npm start`):
```bash
npm run dev        # Vite em http://localhost:5173 com proxy /api -> :8080
```

### Testes e lint de segurança
```bash
npm test           # Executa testes unitários (node --test tests/engine.test.mjs — 21/21)
npm run lint:rules # Valida firestore.rules com @firebase/eslint-plugin-security-rules
```

### Usar com o seu próprio projeto Firebase
Para conectar sua própria conta Firebase/Firestore, substitua `firebase-applet-config.json` pela configuração pública do seu Web App (incluindo `firestoreDatabaseId`) e publique `firestore.rules` no seu banco Firestore.

---

## 9. Desenvolvimento com Multi-Agentes

O **TupiniRocket** foi arquitetado e entregue por uma equipe coordenada de agentes especializados com modelos dimensionados por responsabilidade:

- **Backend Architect (`pro`):** API Express, verificação Firebase Admin, crawler anti-SSRF, GA4 Data API + sandbox, camada plugável de IA, motor estatístico A/B, exportador GTM v2, gerador SQL BigQuery e gerador Split-Test A/B (ES5 estrito).
- **Brand & Frontend Lead (`pro`):** design system oficial TupiniRocket, Firebase Web SDK com *deferred sign-in*, telas dos 4 pilares, *code-splitting*, CSS de impressão A4 e revisão mobile completa.
- **UI Components Engineer (`flash`):** `AbCalculator`, `VariantPreview`, `SnippetModal`, `GtmExportModal`, `BigQuerySqlModal`, `SplitTestModal`, `ExecutiveReportModal` e `IntegrationsDrawer`.
- **Firestore Rules Auditor (`pro`, somente leitura):** ciclos independentes de auditoria até atingir **5/5** em `firestore.rules`.
- **QA & Docs Engineer (`flash`):** suíte `tests/engine.test.mjs` (**21/21 aprovados**) com testes anti-SQLi, anti-XSS, ES5 estrito e simulação runtime (`node:vm`).
- **Live Site Visual QA (`browser`, `flash`):** validação real no navegador em desktop (`1280×800`) e mobile (`390×844`) na URL publicada.
