// Corrida simulada de punta a punta: levanta un PlacApi falso en 127.0.0.1, corre
// `node src/main.js` con almacenamiento local de Apify apuntado a él y muestra el dataset.
//
//   npm run simular
//
// Placas del servidor falso: AAA111 y CCC333 → 200 · NOE000 → 404 · FAL502 → 502 y luego 200 ·
// SIN001 → 402 sin créditos. Lo que viene después del 402 no debe llegar al servidor.

import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEY = 'pk_test_simulada';

const recibidas = [];
const fallos502 = new Set();

const servidor = createServer(async (req, res) => {
    let crudo = '';
    for await (const trozo of req) crudo += trozo;
    const body = crudo ? JSON.parse(crudo) : {};
    const responder = (status, cuerpo) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(cuerpo));
    };
    recibidas.push(`${req.method} ${req.url} ${body.placa ?? ''}`);

    if (req.headers['x-api-key'] !== KEY) return responder(401, { error: 'API key inválida o revocada.', code: 'unauthorized' });
    if (req.method !== 'POST' || req.url !== '/api/multas') return responder(404, { error: 'Ruta', code: 'not_found' });

    switch (body.placa) {
        case 'NOE000':
            return responder(404, { error: 'El vehículo no tiene información registrada.', code: 'vehiculo_no_registrado', charged: false });
        case 'FAL502':
            if (!fallos502.has(body.placa)) {
                fallos502.add(body.placa);
                return responder(502, { error: 'La fuente oficial no respondió a tiempo.', code: 'source_error' });
            }
            break;
        case 'SIN001':
            return responder(402, {
                error: 'Sin créditos suficientes: esta consulta cuesta 1 y tienes 0. Recarga en /comprar.',
                code: 'no_credits',
                costo: 1,
                saldo: 0,
                comprar: 'https://placapi.com/comprar?reason=no_credits',
            });
        default:
    }
    return responder(200, {
        source: 'multas',
        status: 'ok',
        data: { totalDeuda: 0, totalMultas: 0, multas: [], acuerdosPago: 0 },
        mode: 'live',
        fetchedAt: new Date().toISOString(),
    });
});

await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
const { port } = servidor.address();

const almacen = await mkdtemp(path.join(tmpdir(), 'placapi-apify-'));
const kvDefault = path.join(almacen, 'key_value_stores', 'default');
await mkdir(kvDefault, { recursive: true });
await writeFile(
    path.join(kvDefault, 'INPUT.json'),
    JSON.stringify({
        apiKey: KEY,
        endpoint: 'multas',
        items: [{ placa: 'AAA111' }, { placa: 'NOE000' }, { placa: 'FAL502' }, { placa: 'SIN001' }],
        plates: ['CCC333', 'DDD444', 'EEE555'],
    }),
);

const codigo = await new Promise((resolve) => {
    const hijo = spawn(process.execPath, ['src/main.js'], {
        cwd: RAIZ,
        stdio: 'inherit',
        env: {
            ...process.env,
            CRAWLEE_STORAGE_DIR: almacen,
            APIFY_LOCAL_STORAGE_DIR: almacen,
            PLACAPI_BASE_URL: `http://127.0.0.1:${port}/api`,
        },
    });
    hijo.on('exit', resolve);
});
servidor.close();

const dirDataset = path.join(almacen, 'datasets', 'default');
const archivos = (await readdir(dirDataset)).filter((f) => /^\d+\.json$/.test(f)).sort();
const filas = await Promise.all(archivos.map(async (f) => JSON.parse(await readFile(path.join(dirDataset, f), 'utf8'))));
// apify 4 guarda el registro como `OUTPUT` (sin extensión); versiones anteriores, como `OUTPUT.json`.
const resumen = JSON.parse(
    await readFile(path.join(kvDefault, 'OUTPUT'), 'utf8').catch(() => readFile(path.join(kvDefault, 'OUTPUT.json'), 'utf8')),
);

console.log('\n--- Peticiones que recibió el PlacApi simulado');
for (const r of recibidas) console.log(' ', r);
console.log('\n--- Dataset');
for (const f of filas.sort((a, b) => a.index - b.index)) {
    console.log(`  #${f.index} ${f.input.placa}  status=${f.status} ok=${f.ok}${f.error ? `  ${f.error.code}` : ''}`);
}
console.log('\n--- OUTPUT');
console.log(JSON.stringify(resumen, null, 2));
console.log(`\nCódigo de salida del actor: ${codigo}`);

// Lo que la corrida tiene que demostrar.
const fallas = [];
if (codigo !== 1) fallas.push('el actor debía terminar en 1 (Failed) por el 402');
if (resumen.stopped?.reason !== 'no_credits') fallas.push('el resumen debía traer stopped.reason = no_credits');
if (recibidas.some((r) => /DDD444|EEE555/.test(r))) fallas.push('se consultaron placas después del 402');
if (!filas.some((f) => f.status === 402 && f.error?.saldo === 0)) fallas.push('falta la fila del 402 con el saldo');
if (recibidas.filter((r) => r.endsWith('FAL502')).length !== 2) fallas.push('el 502 debía reintentarse una vez');

await rm(almacen, { recursive: true, force: true });
if (fallas.length) {
    console.error(`\nSIMULACIÓN FALLIDA:\n- ${fallas.join('\n- ')}`);
    process.exit(1);
}
console.log('\nSimulación OK: 200, 404, 502 reintentado y corte en el 402 sin tocar las placas siguientes.');
