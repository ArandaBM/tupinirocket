import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildSandboxGa4Properties,
  listGa4Properties,
} from '../server/ga4Admin.js';

function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch;
    });
}

test('ga4Admin.js: buildSandboxGa4Properties retorna propriedades realistas em modo sandbox', () => {
  const result = buildSandboxGa4Properties();
  assert.equal(result.source, 'sandbox_demo');
  assert.ok(Array.isArray(result.properties));
  assert.ok(result.properties.length >= 3 && result.properties.length <= 4);
  assert.ok(typeof result.note === 'string' && result.note.length > 0);

  const byId = new Map(result.properties.map((p) => [p.propertyId, p]));
  assert.equal(byId.get('412893011')?.displayName, 'PulseCRM Web');
  assert.equal(byId.get('509218442')?.displayName, 'VerdeCasa E-commerce');
  assert.equal(byId.get('631445908')?.displayName, 'FalaPro B2B');

  for (const prop of result.properties) {
    assert.match(prop.propertyId, /^\d+$/);
    assert.ok(prop.displayName.length > 0);
    assert.ok(prop.accountName.length > 0);
    assert.equal(prop.propertyType, 'PROPERTY_TYPE_ORDINARY');
  }

  // Garante cópia defensiva ao mutar o retorno
  result.properties.pop();
  assert.ok(buildSandboxGa4Properties().properties.length >= 3);
});

test('ga4Admin.js: listGa4Properties cai em sandbox quando useSandbox=true ou sem token', async () => {
  let fetchCalled = false;

  await withMockFetch(
    async () => {
      fetchCalled = true;
      throw new Error('fetch não deveria ser chamado em modo sandbox');
    },
    async () => {
      const explicitSandbox = await listGa4Properties({
        accessToken: 'token-ignorado',
        useSandbox: true,
      });
      assert.equal(explicitSandbox.source, 'sandbox_demo');
      assert.ok(explicitSandbox.properties.length >= 3);

      const missingToken = await listGa4Properties({});
      assert.equal(missingToken.source, 'sandbox_demo');

      const blankToken = await listGa4Properties({ accessToken: '   ' });
      assert.equal(blankToken.source, 'sandbox_demo');
    },
  );

  assert.equal(fetchCalled, false);
});

test('ga4Admin.js: listGa4Properties consulta accountSummaries, remove prefixo properties/ e deduplica', async () => {
  const captured = { url: null, options: null };
  const secretToken = 'ya29.fake-secret-token-for-test';

  await withMockFetch(
    async (url, options) => {
      captured.url = url;
      captured.options = options;
      return new Response(
        JSON.stringify({
          accountSummaries: [
            {
              account: 'accounts/100',
              displayName: 'Conta Pulse',
              propertySummaries: [
                {
                  property: 'properties/412893011',
                  displayName: 'PulseCRM Web',
                  propertyType: 'PROPERTY_TYPE_ORDINARY',
                },
                {
                  property: 'properties/412893011',
                  displayName: 'PulseCRM Duplicada',
                  propertyType: 'PROPERTY_TYPE_ORDINARY',
                },
                {
                  property: 'properties/',
                  displayName: 'Ignorada sem ID',
                },
              ],
            },
            {
              account: 'accounts/200',
              displayName: 'Grupo VerdeCasa',
              propertySummaries: [
                {
                  property: 'properties/509218442',
                  displayName: 'VerdeCasa Loja',
                  propertyType: 'PROPERTY_TYPE_SUBPROPERTY',
                },
                {
                  property: '631445908',
                  displayName: 'FalaPro B2B',
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
    async () => {
      const result = await listGa4Properties({ accessToken: secretToken });

      assert.equal(
        captured.url,
        'https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=50',
      );
      assert.equal(captured.options.method, 'GET');
      assert.equal(captured.options.headers.Authorization, `Bearer ${secretToken}`);
      assert.ok(captured.options.signal);

      assert.equal(result.source, 'ga4_admin_live');
      assert.equal(result.properties.length, 3);
      assert.deepEqual(result.properties, [
        {
          propertyId: '412893011',
          displayName: 'PulseCRM Web',
          accountName: 'Conta Pulse',
          propertyType: 'PROPERTY_TYPE_ORDINARY',
        },
        {
          propertyId: '509218442',
          displayName: 'VerdeCasa Loja',
          accountName: 'Grupo VerdeCasa',
          propertyType: 'PROPERTY_TYPE_SUBPROPERTY',
        },
        {
          propertyId: '631445908',
          displayName: 'FalaPro B2B',
          accountName: 'Grupo VerdeCasa',
          propertyType: 'PROPERTY_TYPE_ORDINARY',
        },
      ]);
      assert.ok(!JSON.stringify(result).includes(secretToken));
      assert.ok(typeof result.note === 'string' && result.note.includes('3 propriedades'));
    },
  );
});

test('ga4Admin.js: listGa4Properties trata resposta vazia com nota orientativa', async () => {
  await withMockFetch(
    async () =>
      new Response(JSON.stringify({ accountSummaries: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    async () => {
      const result = await listGa4Properties({ accessToken: 'tok-empty' });
      assert.equal(result.source, 'ga4_admin_live');
      assert.deepEqual(result.properties, []);
      assert.ok(result.note.includes('https://www.googleapis.com/auth/analytics.readonly'));
    },
  );
});

test('ga4Admin.js: listGa4Properties trata erros 401 e 403 com status, code, escopo e sem vazar token', async () => {
  const secretToken = 'ya29.super-secret-oauth-token';

  for (const [status, expectedCode] of [
    [401, 'GA4_ADMIN_UNAUTHORIZED'],
    [403, 'GA4_ADMIN_FORBIDDEN'],
  ]) {
    await withMockFetch(
      async () =>
        new Response(
          JSON.stringify({ error: { message: `Falha com token ${secretToken}` } }),
          { status, headers: { 'Content-Type': 'application/json' } },
        ),
      async () => {
        await assert.rejects(
          () => listGa4Properties({ accessToken: secretToken }),
          (err) => {
            assert.equal(err.status, status);
            assert.equal(err.code, expectedCode);
            assert.ok(err.message.includes('https://www.googleapis.com/auth/analytics.readonly'));
            assert.ok(!err.message.includes(secretToken));
            return true;
          },
        );
      },
    );
  }
});

test('ga4Admin.js: listGa4Properties trata timeout (504), rede (502) e header injection (400)', async () => {
  await assert.rejects(
    () => listGa4Properties({ accessToken: 'tok\r\nX-Evil: 1' }),
    (err) => err.status === 400 && err.code === 'GA4_ADMIN_INVALID_TOKEN',
  );

  await withMockFetch(
    async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    },
    async () => {
      await assert.rejects(
        () => listGa4Properties({ accessToken: 'tok-timeout' }),
        (err) => err.status === 504 && err.code === 'GA4_ADMIN_TIMEOUT',
      );
    },
  );

  await withMockFetch(
    async () => {
      throw new TypeError('fetch failed');
    },
    async () => {
      await assert.rejects(
        () => listGa4Properties({ accessToken: 'tok-net' }),
        (err) => err.status === 502 && err.code === 'GA4_ADMIN_NETWORK_ERROR',
      );
    },
  );
});
