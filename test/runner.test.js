// Tests sin red ni Apify: `fetch` simulado.  npm test

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ENDPOINTS } from '../src/endpoints.js';
import { consultar, ejecutar, limpiarItem } from '../src/runner.js';

const json = (status, cuerpo, headers = {}) =>
    new Response(JSON.stringify(cuerpo), { status, headers: { 'content-type': 'application/json', ...headers } });

/** fetch simulado: responde según la placa del cuerpo y anota cada llamada. */
function fetchFalso(responder) {
    const llamadas = [];
    const fn = async (url, init) => {
        const body = JSON.parse(init.body);
        llamadas.push({ url, init, body });
        return responder(body, llamadas.length);
    };
    fn.llamadas = llamadas;
    return fn;
}

const sinEspera = async () => {};

test('arma la petición: URL, x-api-key, JSON y método', async () => {
    const fetchImpl = fetchFalso(() => json(200, { data: { totalMultas: 0 } }));
    const r = await consultar({
        apiKey: 'pk_test_1',
        endpoint: 'multas',
        body: { placa: 'ABC123' },
        fetchImpl,
        baseUrl: 'http://127.0.0.1:9/api/',
    });
    assert.deepEqual(r, { status: 200, ok: true, data: { data: { totalMultas: 0 } }, error: null });
    const [{ url, init, body }] = fetchImpl.llamadas;
    assert.equal(url, 'http://127.0.0.1:9/api/multas');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers['x-api-key'], 'pk_test_1');
    assert.equal(init.headers['content-type'], 'application/json');
    assert.deepEqual(body, { placa: 'ABC123' });
});

test('por defecto apunta a producción', async () => {
    const fetchImpl = fetchFalso(() => json(200, {}));
    await consultar({ apiKey: 'k', endpoint: 'consulta-full', body: {}, fetchImpl });
    assert.equal(fetchImpl.llamadas[0].url, 'https://placapi.com/api/consulta-full');
});

test('para en el primer 402 y conserva costo, saldo y comprar', async () => {
    const fetchImpl = fetchFalso(({ placa }) =>
        placa === 'SIN001'
            ? json(402, {
                  error: 'Sin créditos suficientes',
                  code: 'no_credits',
                  costo: 1,
                  saldo: 0,
                  comprar: 'https://placapi.com/comprar?reason=no_credits',
                  desde: 'no se copia al dataset',
              })
            : json(200, { data: { placa } }),
    );
    const filas = [];
    const resumen = await ejecutar({
        apiKey: 'k',
        endpoint: 'multas',
        items: [{ placa: 'AAA111' }, { placa: 'SIN001' }, { placa: 'CCC333' }, { placa: 'DDD444' }],
        concurrency: 1,
        fetchImpl,
        sleepImpl: sinEspera,
        onResult: async (f) => filas.push(f),
    });

    assert.deepEqual(
        fetchImpl.llamadas.map((l) => l.body.placa),
        ['AAA111', 'SIN001'],
        'después del 402 no se llama a nadie más',
    );
    assert.equal(filas.length, 2);
    assert.equal(filas[1].status, 402);
    assert.equal(filas[1].ok, false);
    assert.deepEqual(filas[1].error, {
        code: 'no_credits',
        message: 'Sin créditos suficientes',
        costo: 1,
        saldo: 0,
        comprar: 'https://placapi.com/comprar?reason=no_credits',
    });
    assert.equal(resumen.stopped.reason, 'no_credits');
    assert.match(resumen.stopped.message, /costs 1 credit\(s\) and the account has 0/);
    assert.match(resumen.stopped.message, /placapi\.com\/comprar/);
    assert.equal(resumen.remaining, 2);
    assert.equal(resumen.ok, 1);
});

test('el tope de la key también detiene, con otro mensaje', async () => {
    const fetchImpl = fetchFalso(() =>
        json(402, { error: 'tope', code: 'key_limit_reached', costo: 1, tope: 50, restante: 0 }),
    );
    const r = await ejecutar({
        apiKey: 'k',
        endpoint: 'multas',
        items: [{ placa: 'A' }, { placa: 'B' }, { placa: 'C' }],
        concurrency: 1,
        fetchImpl,
    });
    assert.equal(r.stopped.reason, 'key_limit_reached');
    assert.match(r.stopped.message, /cap 50, remaining 0/);
    assert.equal(fetchImpl.llamadas.length, 1);
});

test('401 detiene la corrida', async () => {
    const fetchImpl = fetchFalso(() => json(401, { error: 'API key inválida o revocada.', code: 'unauthorized' }));
    const r = await ejecutar({ apiKey: 'mala', endpoint: 'multas', items: [{ placa: 'A' }, { placa: 'B' }], concurrency: 1, fetchImpl });
    assert.equal(r.stopped.reason, 'unauthorized');
    assert.equal(fetchImpl.llamadas.length, 1);
});

test('404 queda en el dataset y la corrida sigue', async () => {
    const fetchImpl = fetchFalso(({ placa }) =>
        placa === 'NOE000'
            ? json(404, { error: 'Sin registro', code: 'vehiculo_no_registrado', charged: false })
            : json(200, { data: {} }),
    );
    const filas = [];
    const r = await ejecutar({
        apiKey: 'k',
        endpoint: 'consulta-placa',
        items: [{ placa: 'NOE000' }, { placa: 'AAA111' }],
        concurrency: 1,
        fetchImpl,
        onResult: async (f) => filas.push(f),
    });
    assert.equal(r.stopped, null);
    assert.equal(filas[0].error.code, 'vehiculo_no_registrado');
    assert.equal(filas[0].error.charged, false);
    assert.equal(filas[1].ok, true);
});

test('502 se reintenta y 429 respeta Retry-After', async () => {
    const esperas = [];
    const respuestas = [
        json(502, { code: 'source_error' }),
        json(429, { code: 'rate_limited' }, { 'retry-after': '3' }),
        json(200, { data: 1 }),
    ];
    const fetchImpl = fetchFalso((_, n) => respuestas[n - 1]);
    const r = await consultar({
        apiKey: 'k',
        endpoint: 'multas',
        body: { placa: 'A' },
        fetchImpl,
        sleepImpl: async (ms) => esperas.push(ms),
    });
    assert.equal(r.ok, true);
    assert.deepEqual(esperas, [1000, 3000]);
});

test('502 agota los reintentos y devuelve el error sin lanzar', async () => {
    const fetchImpl = fetchFalso(() => json(502, { error: 'La fuente no respondió', code: 'source_error' }));
    const r = await consultar({ apiKey: 'k', endpoint: 'multas', body: { placa: 'A' }, fetchImpl, sleepImpl: sinEspera });
    assert.equal(fetchImpl.llamadas.length, 3);
    assert.deepEqual(r, {
        status: 502,
        ok: false,
        data: null,
        error: { code: 'source_error', message: 'La fuente no respondió' },
    });
});

test('timeout: no se reintenta', async () => {
    let n = 0;
    const fetchImpl = async () => {
        n++;
        throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    };
    const r = await consultar({ apiKey: 'k', endpoint: 'multas', body: {}, fetchImpl, sleepImpl: sinEspera });
    assert.equal(n, 1);
    assert.equal(r.error.code, 'timeout');
});

test('items sin campos obligatorios o que no son objetos no se envían', async () => {
    const fetchImpl = fetchFalso(() => json(200, {}));
    const filas = [];
    const r = await ejecutar({
        apiKey: 'k',
        endpoint: 'consulta',
        items: [{ placa: 'ABC123', docType: 'CC', docNumber: '  ' }, 'ABC123', { placa: 'A', docType: 'CC', docNumber: '1' }],
        concurrency: 1,
        fetchImpl,
        onResult: async (f) => filas.push(f),
    });
    assert.equal(fetchImpl.llamadas.length, 1);
    assert.equal(filas[0].error.code, 'missing_fields');
    assert.match(filas[0].error.message, /docNumber/);
    assert.equal(filas[1].error.code, 'invalid_item');
    assert.deepEqual(filas[1].input, { raw: 'ABC123' });
    assert.equal(r.notSent, 2);
});

test('nunca pasa de la concurrencia pedida', async () => {
    let enVuelo = 0;
    let maximo = 0;
    const fetchImpl = async () => {
        enVuelo++;
        maximo = Math.max(maximo, enVuelo);
        await new Promise((resolve) => setTimeout(resolve, 5));
        enVuelo--;
        return json(200, {});
    };
    const items = Array.from({ length: 10 }, (_, i) => ({ placa: `AAA${100 + i}` }));
    const r = await ejecutar({ apiKey: 'k', endpoint: 'multas', items, fetchImpl });
    assert.equal(maximo, 2);
    assert.equal(r.ok, 10);
});

test('limpiarItem recorta y descarta vacíos', () => {
    assert.deepEqual(limpiarItem({ placa: ' abc123 ', docNumber: '', refresh: false, x: null }), {
        placa: 'abc123',
        refresh: false,
    });
    assert.equal(limpiarItem(['ABC123']), null);
});

test('el catálogo sale del OpenAPI', () => {
    assert.equal(ENDPOINTS['consulta-full'].credits, 3);
    assert.deepEqual(ENDPOINTS.consulta.required, ['placa', 'docType', 'docNumber']);
    assert.deepEqual(ENDPOINTS.multas.required, ['placa']);
});
