// Lógica del actor sin dependencias de Apify, para poder probarla con un `fetch` simulado.
//
// Llama a PlacApi una vez por item, con concurrencia baja, y entrega cada resultado por
// `onResult`. Se detiene en el primer 402 (sin créditos o sin cupo en la key) y en el primer
// 401/403 (key inválida): seguir solo produciría la misma respuesta para el resto de la lista.

import { ENDPOINTS } from './endpoints.js';

export const DEFAULT_BASE_URL = 'https://placapi.com/api';
export const CONCURRENCY = 2;
export const TIMEOUT_MS = 120_000;
const MAX_RETRIES = 2;
const MAX_WAIT_MS = 8_000;
const COMPRAR = 'https://placapi.com/comprar';

const dormir = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const espera = (intento) => Math.min(2 ** intento * 1000, MAX_WAIT_MS);

/** Recorta los textos y descarta los campos vacíos. Devuelve null si el item no es un objeto. */
export function limpiarItem(item) {
    if (!esObjeto(item)) return null;
    const limpio = {};
    for (const [clave, valor] of Object.entries(item)) {
        const v = typeof valor === 'string' ? valor.trim() : valor;
        if (v === '' || v === null || v === undefined) continue;
        limpio[clave] = v;
    }
    return limpio;
}

/** Campos obligatorios del endpoint que le faltan al item. */
export function camposFaltantes(endpoint, item) {
    return (ENDPOINTS[endpoint]?.required ?? []).filter((campo) => !(campo in item));
}

async function leerCuerpo(res) {
    const texto = await res.text().catch(() => '');
    if (!texto) return null;
    try {
        return JSON.parse(texto);
    } catch {
        return texto;
    }
}

function errorDesde(status, cuerpo) {
    const b = esObjeto(cuerpo) ? cuerpo : {};
    const error = {
        code: typeof b.code === 'string' ? b.code : `http_${status}`,
        message: typeof b.error === 'string' ? b.error : `PlacApi responded ${status}`,
    };
    // Lo que el 402 y el 404 traen para decidir qué hacer. El resto del cuerpo no hace falta.
    for (const campo of ['costo', 'saldo', 'comprar', 'tope', 'restante', 'charged']) {
        if (b[campo] !== undefined) error[campo] = b[campo];
    }
    return error;
}

/**
 * Una consulta a PlacApi con reintentos ante 429, 5xx y cortes de red (no ante timeout).
 * Devuelve `{ status, ok, data, error }`; nunca lanza.
 */
export async function consultar({
    apiKey,
    endpoint,
    body,
    baseUrl = DEFAULT_BASE_URL,
    fetchImpl = globalThis.fetch,
    sleepImpl = dormir,
    timeoutMs = TIMEOUT_MS,
    maxRetries = MAX_RETRIES,
}) {
    const ruta = ENDPOINTS[endpoint]?.path ?? `/${endpoint}`;
    const url = `${baseUrl.replace(/\/+$/, '')}${ruta}`;

    for (let intento = 0; ; intento++) {
        let res;
        try {
            res = await fetchImpl(url, {
                method: 'POST',
                headers: {
                    'x-api-key': apiKey,
                    'content-type': 'application/json',
                    accept: 'application/json',
                    'user-agent': 'placapi-apify/0.1',
                },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(timeoutMs),
            });
        } catch (e) {
            const timeout = e?.name === 'TimeoutError' || e?.name === 'AbortError';
            if (!timeout && intento < maxRetries) {
                await sleepImpl(espera(intento));
                continue;
            }
            return {
                status: null,
                ok: false,
                data: null,
                error: timeout
                    ? { code: 'timeout', message: `PlacApi did not answer within ${timeoutMs / 1000} s.` }
                    : { code: 'network_error', message: `Could not reach PlacApi: ${e?.message ?? e}` },
            };
        }

        const cuerpo = await leerCuerpo(res);
        if (res.ok) {
            return { status: res.status, ok: true, data: esObjeto(cuerpo) ? cuerpo : { raw: cuerpo }, error: null };
        }

        const reintentable = res.status === 429 || res.status >= 500;
        if (reintentable && intento < maxRetries) {
            const retryAfter = Number(res.headers.get('retry-after'));
            await sleepImpl(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : espera(intento));
            continue;
        }
        return { status: res.status, ok: false, data: null, error: errorDesde(res.status, cuerpo) };
    }
}

/** Por qué se detiene la corrida, o null si hay que seguir. */
export function motivoDeParada(resultado) {
    const { status, error } = resultado;
    if (status === 402 && error?.code === 'key_limit_reached') {
        return {
            reason: 'key_limit_reached',
            message:
                `This PlacApi API key reached the spending cap set by the account owner ` +
                `(cap ${error.tope ?? '?'}, remaining ${error.restante ?? '?'}). Ask the account owner to raise it.`,
        };
    }
    if (status === 402) {
        return {
            reason: 'no_credits',
            message:
                `Your PlacApi balance ran out: this lookup costs ${error?.costo ?? '?'} credit(s) and the account ` +
                `has ${error?.saldo ?? '?'}. Nothing was charged for it. Top up at ${error?.comprar ?? COMPRAR} ` +
                `and run the remaining items again.`,
        };
    }
    if (status === 401 || status === 403) {
        return {
            reason: 'unauthorized',
            message:
                `PlacApi rejected the API key (${error?.message ?? status}). ` +
                `Check it or create one at https://placapi.com/integracion`,
        };
    }
    return null;
}

/**
 * Corre la lista completa. `onResult(fila)` recibe cada resultado en cuanto llega.
 * Devuelve el resumen: total, procesados, con datos, sin datos, no enviados y motivo de parada.
 */
export async function ejecutar({
    apiKey,
    endpoint,
    items,
    baseUrl = DEFAULT_BASE_URL,
    concurrency = CONCURRENCY,
    timeoutMs = TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
    sleepImpl = dormir,
    onResult = async () => {},
    now = () => new Date(),
}) {
    const resumen = { endpoint, total: items.length, processed: 0, ok: 0, failed: 0, notSent: 0, stopped: null };
    let siguiente = 0;

    const trabajador = async () => {
        while (!resumen.stopped && siguiente < items.length) {
            const index = siguiente++;
            const input = limpiarItem(items[index]);
            let resultado;

            if (input === null) {
                resultado = {
                    status: null,
                    ok: false,
                    data: null,
                    error: {
                        code: 'invalid_item',
                        message: 'Each item must be a JSON object, e.g. {"placa": "ABC123"}. Not sent.',
                    },
                };
            } else {
                const faltan = camposFaltantes(endpoint, input);
                resultado = faltan.length
                    ? {
                          status: null,
                          ok: false,
                          data: null,
                          error: {
                              code: 'missing_fields',
                              message: `Missing required field(s) for ${endpoint}: ${faltan.join(', ')}. Not sent.`,
                          },
                      }
                    : await consultar({ apiKey, endpoint, body: input, baseUrl, fetchImpl, sleepImpl, timeoutMs });
            }

            resumen.processed++;
            if (resultado.ok) resumen.ok++;
            else resumen.failed++;
            if (resultado.status === null && resultado.error?.code !== 'timeout' && resultado.error?.code !== 'network_error') {
                resumen.notSent++;
            }

            await onResult({
                index,
                endpoint,
                input: input ?? { raw: items[index] },
                status: resultado.status,
                ok: resultado.ok,
                data: resultado.data,
                error: resultado.error,
                queriedAt: now().toISOString(),
            });

            const parada = motivoDeParada(resultado);
            if (parada && !resumen.stopped) resumen.stopped = parada;
        }
    };

    const hilos = Math.max(1, Math.min(concurrency, items.length));
    await Promise.all(Array.from({ length: hilos }, trabajador));
    resumen.remaining = items.length - resumen.processed;
    return resumen;
}
