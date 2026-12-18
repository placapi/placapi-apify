// Colombia Vehicle Lookup: llama a PlacApi (https://placapi.com) por cada item del input y
// guarda cada respuesta en el dataset. El cobro por consulta lo hace PlacApi en créditos;
// Apify solo cobra el cómputo de la corrida.

import { Actor, log } from 'apify';

import { ENDPOINTS } from './endpoints.js';
import { CONCURRENCY, DEFAULT_BASE_URL, ejecutar } from './runner.js';

await Actor.init();

const input = (await Actor.getInput()) ?? {};
const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : '';
const endpoint = typeof input.endpoint === 'string' && input.endpoint ? input.endpoint : 'multas';
const placas = (Array.isArray(input.plates) ? input.plates : [])
    .filter((p) => typeof p === 'string' && p.trim())
    .map((placa) => ({ placa: placa.trim() }));
const items = [...(Array.isArray(input.items) ? input.items : []), ...placas];

if (!apiKey) {
    await Actor.fail(
        'Missing apiKey. Create a PlacApi API key at https://placapi.com/integracion and paste it in "PlacApi API key".',
    );
}
if (!ENDPOINTS[endpoint]) {
    await Actor.fail(`Unknown lookup "${endpoint}". Valid values: ${Object.keys(ENDPOINTS).join(', ')}.`);
}
if (items.length === 0) {
    await Actor.fail('Nothing to look up: add at least one object to "Items" or one plate to "Plates".');
}

// Solo para pruebas locales contra un servidor simulado; en Apify siempre es producción.
const baseUrl = process.env.PLACAPI_BASE_URL || DEFAULT_BASE_URL;
const { credits, title } = ENDPOINTS[endpoint];

log.info(
    `${items.length} item(s) → /${endpoint} (${title}). PlacApi charges ${credits} credit(s) per lookup ` +
        `that returns data; concurrency ${CONCURRENCY}.`,
);
await Actor.setStatusMessage(`Looking up ${items.length} item(s) with ${endpoint}…`);

const resumen = await ejecutar({
    apiKey,
    endpoint,
    items,
    baseUrl,
    onResult: async (fila) => {
        await Actor.pushData(fila);
        // Sin documentos en el log: solo la placa o el VIN, que identifican la fila.
        const id = fila.input.placa ?? fila.input.vin ?? `item ${fila.index}`;
        const detalle = fila.ok ? 'data' : `${fila.error?.code}: ${fila.error?.message}`;
        log.info(`#${fila.index} ${id} → ${fila.status ?? 'not sent'} ${detalle}`);
    },
});

await Actor.setValue('OUTPUT', resumen);

const cifras =
    `${resumen.ok} with data, ${resumen.failed} without data or with errors` +
    (resumen.remaining ? `, ${resumen.remaining} not processed` : '') +
    ` (of ${resumen.total}).`;

if (resumen.stopped) {
    log.error(resumen.stopped.message);
    await Actor.fail(`Stopped: ${resumen.stopped.message} ${cifras}`);
} else {
    await Actor.exit(`Done: ${cifras}`);
}
