#!/usr/bin/env node
// Genera desde openapi/openapi.json (copia versionada de https://placapi.com/openapi.json):
//   - src/endpoints.js                      catálogo de endpoints que expone el actor
//   - .actor/input_schema.json              enum y enumTitles del campo `endpoint`
//   - README.md                             tablas de endpoints (inglés y español)
//
//   node scripts/generar.mjs               regenera
//   node scripts/generar.mjs --actualizar  baja primero el OpenAPI vigente de placapi.com
//   node scripts/generar.mjs --check       falla si algo está desactualizado (para CI)

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OPENAPI = path.join(RAIZ, 'openapi', 'openapi.json');
const ENDPOINTS_JS = path.join(RAIZ, 'src', 'endpoints.js');
const INPUT_SCHEMA = path.join(RAIZ, '.actor', 'input_schema.json');
const README = path.join(RAIZ, 'README.md');
const URL_OPENAPI = 'https://placapi.com/openapi.json';

// Endpoints vehiculares de Colombia que ofrece el actor, en el orden del desplegable.
// `en` es el título en inglés para la tienda; `creditos` solo cuando el costo varía según los
// campos y el `x-credits` no lo cuenta entero.
const CATALOGO = [
    { id: 'multas', en: 'SIMIT traffic fines by plate' },
    { id: 'consulta', en: 'RUNT vehicle record (plate + owner ID)' },
    { id: 'consulta-full', en: 'Full report: RUNT, SOAT, inspection, SIMIT, liens, tax, FASECOLDA (plate + owner ID)' },
    { id: 'consulta-placa', en: 'RUNT record, SOAT and inspection by plate only (no owner data)' },
    { id: 'vehiculo-basico', en: 'Basic vehicle data (plate + owner ID)' },
    { id: 'apto-traspaso', en: 'Ownership transfer readiness (plate + owner ID)' },
    { id: 'impuestos', en: 'Vehicle tax by year (plate + owner ID)' },
    { id: 'avaluo', en: 'FASECOLDA valuation (plate + owner ID)' },
    { id: 'avaluo-por-vin', en: 'FASECOLDA valuation by VIN' },
    { id: 'perdida-total', en: 'Total loss and insurance claims by plate' },
    { id: 'reporte-hurto', en: 'Theft report by plate' },
    { id: 'garantias-rgm', en: 'Liens and chattel mortgages by plate' },
    { id: 'accidentes-bogota', en: 'Traffic accidents in Bogotá by plate' },
    { id: 'consulta-por-vin', en: 'RUNT vehicle record by VIN' },
    { id: 'decodificar-vin', en: 'VIN decoder' },
    { id: 'pico-y-placa', en: 'Pico y placa driving restriction' },
    { id: 'licencia', en: "Driver's licenses by ID number", creditos: '1–2' },
    { id: 'comparendos', en: 'SIMIT fines by driver ID number' },
];

const MARCAS = {
    en: ['<!-- endpoints:en:inicio -->', '<!-- endpoints:en:fin -->'],
    es: ['<!-- endpoints:es:inicio -->', '<!-- endpoints:es:fin -->'],
};

const args = new Set(process.argv.slice(2));

if (args.has('--actualizar')) {
    const res = await fetch(URL_OPENAPI);
    if (!res.ok) throw new Error(`${URL_OPENAPI} respondió ${res.status}`);
    const texto = await res.text();
    JSON.parse(texto); // que sea JSON válido antes de pisar la copia
    await writeFile(OPENAPI, texto);
    console.log(`OpenAPI actualizado desde ${URL_OPENAPI}`);
}

const spec = JSON.parse(await readFile(OPENAPI, 'utf8'));
const porId = new Map();
for (const [ruta, metodos] of Object.entries(spec.paths)) {
    const op = metodos.post;
    if (!op) continue;
    const esquema = op.requestBody?.content?.['application/json']?.schema ?? {};
    porId.set(op.operationId, {
        path: ruta,
        summary: (op.summary ?? '').trim(),
        credits: Number(op['x-credits'] ?? 1),
        required: esquema.required ?? [],
    });
}

const faltan = CATALOGO.filter((c) => !porId.has(c.id)).map((c) => c.id);
if (faltan.length) {
    console.error(`Ya no están en el OpenAPI: ${faltan.join(', ')}. Quítalos de CATALOGO.`);
    process.exit(1);
}

const catalogo = CATALOGO.map((c) => {
    const op = porId.get(c.id);
    const creditos = c.creditos ?? String(op.credits);
    return { id: c.id, ...op, title: c.en, creditsLabel: creditos };
});

const unidad = (creditos) => (creditos === '1' ? 'credit' : 'credits');

// ---------------------------------------------------------------- src/endpoints.js
const endpointsJs = [
    '// Generado por scripts/generar.mjs desde openapi/openapi.json. No editar a mano.',
    '',
    `export const OPENAPI_VERSION = ${JSON.stringify(spec.info?.version ?? '')};`,
    '',
    '/** Endpoints que ofrece el actor: ruta, créditos (`x-credits`), campos obligatorios y títulos. */',
    'export const ENDPOINTS = {',
    ...catalogo.map(
        (c) =>
            `    ${JSON.stringify(c.id)}: ${JSON.stringify({
                path: c.path,
                credits: c.credits,
                required: c.required,
                summary: c.summary,
                title: c.title,
            })},`,
    ),
    '};',
    '',
].join('\n');

// ----------------------------------------------------- .actor/input_schema.json
const schema = JSON.parse(await readFile(INPUT_SCHEMA, 'utf8'));
schema.properties.endpoint.enum = catalogo.map((c) => c.id);
schema.properties.endpoint.enumTitles = catalogo.map(
    (c) => `${c.title} · ${c.creditsLabel} ${unidad(c.creditsLabel)}`,
);
const schemaJson = `${JSON.stringify(schema, null, 4)}\n`;

// ------------------------------------------------------------------- README.md
const campos = (c) => (c.required.length ? c.required.map((k) => `\`${k}\``).join(', ') : '—');
const tablaEn = [
    MARCAS.en[0],
    '| `endpoint` | What it returns | PlacApi credits | Required item fields |',
    '|---|---|---|---|',
    ...catalogo.map((c) => `| \`${c.id}\` | ${c.title} | ${c.creditsLabel} | ${campos(c)} |`),
    MARCAS.en[1],
].join('\n');
const tablaEs = [
    MARCAS.es[0],
    '| `endpoint` | Qué devuelve | Créditos de PlacApi | Campos obligatorios del item |',
    '|---|---|---|---|',
    ...catalogo.map((c) => `| \`${c.id}\` | ${c.summary} | ${c.creditsLabel} | ${campos(c)} |`),
    MARCAS.es[1],
].join('\n');

let readme = await readFile(README, 'utf8');
for (const [idioma, tabla] of [['en', tablaEn], ['es', tablaEs]]) {
    const [inicio, fin] = MARCAS[idioma];
    const i = readme.indexOf(inicio);
    const f = readme.indexOf(fin);
    if (i < 0 || f < i) throw new Error(`README.md no tiene los marcadores ${inicio} … ${fin}`);
    readme = readme.slice(0, i) + tabla + readme.slice(f + fin.length);
}

// ------------------------------------------------------------------- escribir
const salidas = [
    [ENDPOINTS_JS, endpointsJs],
    [INPUT_SCHEMA, schemaJson],
    [README, readme],
];
const cambios = [];
for (const [archivo, contenido] of salidas) {
    const actual = await readFile(archivo, 'utf8').catch(() => null);
    if (actual !== contenido) cambios.push(archivo);
}

const nombres = cambios.map((a) => path.relative(RAIZ, a)).join(', ');
if (args.has('--check')) {
    if (cambios.length) {
        console.error(`Desactualizado: ${nombres}. Corre \`npm run generar\`.`);
        process.exit(1);
    }
    console.log(`Al día: ${catalogo.length} endpoints.`);
} else {
    for (const [archivo, contenido] of salidas) await writeFile(archivo, contenido);
    console.log(`Generado: ${catalogo.length} endpoints (${nombres || 'sin cambios'}).`);
}
