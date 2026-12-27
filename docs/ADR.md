# Architecture Decision Records (ADRs) — TupiniRocket

Este documento registra as decisões arquiteturais centrais que sustentam a plataforma **TupiniRocket** (`FROM DATA TO GROWTH`), explicando o contexto técnico, a solução adotada, as alternativas descartadas e os trade-offs resultantes.

---

## ADR-001: Modelo *Integration-First* para Métricas Observadas

- **Status:** Aceito e em produção (PR #4)
- **Contexto:** Em plataformas de Growth Analytics e experimentação A/B, permitir digitação manual de tráfego, taxa de conversão, ticket médio ou resultados de variantes gera distorção de confiança, dados obsoletos e baixa aderência a pipelines reais de dados.
- **Decisão:** Eliminar todos os inputs editáveis para métricas observadas. A interface opera sob três estados explícitos (`DataSourceMode`):
  - `ga4_live`: métricas sincronizadas ao vivo via Google Analytics 4 Data API (e-commerce e eventos de experimento).
  - `demo_readonly`: os 3 cenários de portfólio (PulseCRM, VerdeCasa, FalaPro) exibidos como **somente leitura** com badge dourado explícito (`Dados de demonstração`).
  - `integration_required`: projetos reais sem conexão GA4 exibem cards de bloqueio educativo (`IntegrationRequiredCard`) com CTA direto para conectar o GA4.
  Apenas decisões de produto e governança estatística permanecem editáveis (MDE, `α`, `τ`, split esperado, lift projetado, copy e limites de guardrail).
- **Alternativas Consideradas:** Manter campos editáveis com aviso de "dados manuais" (descartada por permitir análises inválidas e fugir da proposta de integração real).
- **Consequências:** Maior credibilidade analítica e alinhamento natural com a conexão GA4 OAuth 1-clique e leitura de `experiment_impression`. Exige que propriedades sem e-commerce ou dimensões customizadas exibam estados vazios claros e instruções de configuração.

---

## ADR-002: *Deferred Sign-In* & Segredos Apenas em Memória de Sessão

- **Status:** Aceito e em produção
- **Contexto:** Um login wall logo na entrada reduz a taxa de exploração em um projeto de portfólio, enquanto persistir tokens OAuth do GA4 ou chaves de IA/PSI em banco de dados ou `localStorage` amplia significativamente a superfície de ataque (XSS/vazamento de credencial).
- **Decisão:**
  1. **Deferred Sign-In:** visitantes exploram todos os 4 pilares em modo demonstração sem autenticação; o `signInWithPopup` do Firebase Auth só é exigido quando o usuário salva projetos, eventos, experimentos, snapshots ou links públicos.
  2. **Zero-Persistence Session Secrets:** tokens OAuth do GA4 (incluindo o fluxo 1-clique com escopo `analytics.readonly`), chaves de IA (`Gemini`/`OpenAI`) e chaves opcionais do PageSpeed Insights vivem exclusivamente no estado React em memória, enviados apenas em headers dedicados (`x-ga4-access-token`, `x-ai-api-key`, `x-psi-api-key`) e nunca gravados em Firestore, `localStorage`, `sessionStorage` ou logs.
- **Alternativas Consideradas:** Armazenar tokens cifrados no backend por usuário (descartada por exigir gestão de KMS/refresh tokens e aumentar o escopo de conformidade sem necessidade para a sessão analítica).
- **Consequências:** UX de primeiro acesso instantânea e risco residual mínimo de vazamento de tokens. Trade-off: ao recarregar a página, o usuário reconecta GA4 ou informa novamente a chave externa se desejar uso ao vivo.

---

## ADR-003: Minimização de Dados em Links Públicos (`sharedReports` vs. `publicReports`)

- **Status:** Aceito e em produção (Firestore Rules Audit `4/5`)
- **Contexto:** Permitir leitura anônima direta na coleção `sharedReports` exporia metadados internos (`ownerId` e `projectId`) na resposta JSON da API do Firestore.
- **Decisão:** Separar em duas coleções planas sincronizadas via `writeBatch` atômico:
  - `sharedReports/{slug}`: coleção privada do proprietário (`ownerId == request.auth.uid`, 6 campos), usada para gerenciar e revogar links no painel.
  - `publicReports/{slug}`: projeção pública contendo apenas 5 campos (`title`, `isPublic`, `payloadJson` validado como `{...}`, `createdAt`, `updatedAt`) — **zero `ownerId`, zero `projectId`**, `list: false` e slug CSPRNG (`~142,9` bits de entropia).
  Na exclusão do projeto (`deleteProject`), o cliente remove em cascata `trackingEvents`, `experiments`, `auditSnapshots`, `publicReports` e, por último, `sharedReports` para preservar a checagem de autorização pré-batch.
- **Alternativas Consideradas:** Expor uma Cloud Function proxy para ocultar campos (descartada para evitar latência e custo adicional de compute no Starter Tier).
- **Consequências:** Zero vazamento de UID ou ID de projeto em links compartilhados, mantendo leitura pública de baixa latência e revogação instantânea.

---

## ADR-004: Proteção Anti-SSRF em Crawler, Comparador Competitivo e PageSpeed Insights

- **Status:** Aceito e em produção (estendido com PageSpeed Insights)
- **Contexto:** Recursos que recebem URLs fornecidas pelo usuário (`/api/audit-url`, `/api/compare-urls` e `/api/pagespeed/cwv`) são alvos clássicos de *Server-Side Request Forgery* (SSRF) contra redes internas (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), loopback (`127.0.0.0/8`, `::1`) e endpoints de metadata em nuvem (`169.254.169.254`).
- **Decisão:** Centralizar a validação em `validatePublicUrl` (`server/crawler.js`), resolvendo DNS e bloqueando faixas privadas/reservadas/link-local/IPv4-mapeadas em IPv6 **antes** de cada requisição HTTP e de cada hop de redirect (máx. 3 redirects, timeout 8 s, limite 1,5 MB). O módulo `server/pagespeed.js` reutiliza `validatePublicUrl` antes de consultar o Google PageSpeed Insights, aplica cache em memória (TTL 10 min, máx. 100 entradas) e degrada graciosamente para heurística local em caso de quota (`429`) ou timeout.
- **Alternativas Consideradas:** Validar apenas via regex de URL (descartada por ser vulnerável a DNS rebinding, IP decimal/hex e redirects abertos).
- **Consequências:** Superfície de SSRF mitigada de forma consistente entre todos os conectores externos e UX resiliente mesmo sob limitação de taxa da API do PageSpeed.

---

## ADR-005: Motor Estatístico Determinístico Nível Staff

- **Status:** Aceito e em produção (`server/stats.js` & `server/statsAdvanced.js`)
- **Contexto:** Decisões de produto frequentemente falham por *peeking* antecipado, viés de alocação de amostra (SRM), múltiplas comparações sem correção e uso de bibliotecas pesadas ou resultados não reproduzíveis.
- **Decisão:** Implementar o motor estatístico em JavaScript puro (zero dependências nativas) e **100% determinístico**:
  - Clássico + Bayesiano: aproximação de Acklam (`normInv`), `erfc`, SRM (`χ²`), Perda Esperada Bayesiana e curvas posteriores Beta de 48 pontos com PRNG **Mulberry32**, Marsaglia-Tsang e `logGamma` de Lanczos (estável até `n = 1.000.000`).
  - Sequencial **mSPRT** (Johari/Pekelis): razão de verossimilhança `Λn`, *always-valid p-value* e sequência de confiança.
  - Multi-variantes **A/B/C/n**: omnibus `χ²` com gamma incompleta regularizada (Lentz modificada), **Holm-Bonferroni**, **Benjamini-Hochberg FDR** e `P(Melhor)` Bayesiano.
  - **Matriz de Guardrails**: combina métrica primária com 1–4 métricas de proteção em decisão objetiva (`Lançar`, `Iterar`, `Reverter` ou `Aguardar`).
- **Alternativas Consideradas:** `Math.random()` para simulações Monte Carlo (descartada por tornar testes e auditorias irreproduzíveis).
- **Consequências:** Cálculos instantâneos, auditáveis e cobertos por testes unitários exatos em qualquer ambiente Node.js 22+.

---

## ADR-006: Code-Splitting Vite, OpenAPI `3.1.0` Autocontido e CSP Compatível com Firebase Auth Popup

- **Status:** Aceito e em produção
- **Contexto:** Módulos avançados (Laboratório Estatístico, Relatório Executivo PDF, BigQuery SQL, Split-Test, OpenAPI docs) podem inflar o bundle inicial se carregados de forma ansiosa. Além disso, cabeçalhos restritivos de segurança HTTP mal configurados quebram `signInWithPopup` do Firebase Auth e exploradores de API baseados em CDN.
- **Decisão:**
  1. Manter o chunk principal enxuto via `React.lazy` + `Suspense` e `manualChunks` no Vite, envolvendo módulos críticos e lazy em `ErrorBoundary` dedicado com recuperação em 1 clique.
  2. Servir a documentação **OpenAPI `3.1.0`** em `/api/docs` de forma totalmente autocontida (zero CDNs externos).
  3. Aplicar `securityHeadersMiddleware` global em `server/middleware.js` com `Cross-Origin-Opener-Policy: same-origin-allow-popups`, `Strict-Transport-Security` condicional em HTTPS/Cloud Run, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy` e `Content-Security-Policy` explicitamente compatível com Firebase Auth Popup, Firestore e APIs Google.
- **Alternativas Consideradas:** `COOP: same-origin` (quebrava comunicação `window.opener` do popup de login Google) e Swagger UI via CDN (descartado por aumentar dependências externas e conflitar com CSP estrito).
- **Consequências:** Carregamento inicial rápido, documentação viva sem dependências externas, proteção HTTP de nível produção e degradação graciosa em caso de falhas de renderização.
