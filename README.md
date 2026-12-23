# Colombia Vehicle Lookup: RUNT, SIMIT, SOAT, FASECOLDA

Check Colombian vehicles in bulk from a list of plates: the **RUNT** vehicle registry record,
**SIMIT** traffic fines, **SOAT** insurance and technical inspection (RTM) expiry dates,
**FASECOLDA** valuation, liens, vehicle tax, total-loss history and theft reports. You get one
row per vehicle, ready to export to Excel, CSV or JSON, or to feed your own workflow through the
Apify API.

The Actor is a thin client of the [PlacApi](https://placapi.com) REST API: it sends each item to
PlacApi and stores the answer. PlacApi also covers Peru, Chile, Mexico and Ecuador with the same
API key; this Actor focuses on Colombia.

[Versión en español más abajo](#en-español).

## Who uses it

- **Used-car dealers and trade-in desks**: before accepting a car, check unpaid SIMIT fines, liens
  that block the ownership transfer, overdue vehicle tax and total-loss history.
- **Fleets, logistics and leasing companies**: track SOAT and technical inspection expiry for every
  vehicle, so none is impounded for an expired document.
- **Insurers, lenders and inspection centers**: confirm the registry data, the FASECOLDA value and
  the claims history before underwriting or financing a vehicle.
- **Ride-hailing and delivery platforms**: verify drivers' licenses and pending fines at onboarding.

## How to use it

1. Create a PlacApi account and an API key at <https://placapi.com/integracion>.
2. Paste the key in **PlacApi API key**. It is stored encrypted and only sent to placapi.com.
3. Choose the **Lookup** (see [the table below](#lookups)).
4. Add your **Items** as JSON or, for plate-only lookups, paste a list of **Plates**.
5. Run the Actor and download the dataset.

### Plate only, or plate + owner ID

Most RUNT lookups need the plate **and** the current owner's ID number (`docType` + `docNumber`):
that is the privacy control of the official source, and PlacApi respects it. SIMIT fines, the
plate-only record (`consulta-placa`, without owner data), total loss, theft reports and liens work
with the plate alone. No lookup returns the owner's identity from a plate.

## Cost

- **PlacApi** charges prepaid credits for each lookup that returns data, as listed in
  [the table below](#lookups) (most cost 1 credit). A lookup that fails because the official
  source did not answer (HTTP 502) is not charged. Credits are bought at
  <https://placapi.com/comprar> and do not expire.
- **Apify** only charges the platform usage of the run. The Actor is light (256 MB by default) and
  spends most of its time waiting for answers.

## Input

Plate + owner ID (RUNT record):

```json
{
    "apiKey": "pk_live_…",
    "endpoint": "consulta",
    "items": [
        { "placa": "ABC123", "docType": "CC", "docNumber": "<owner ID number>" },
        { "placa": "DEF456", "docType": "NIT", "docNumber": "<company NIT, no check digit>" }
    ]
}
```

Plate only (SIMIT fines):

```json
{
    "apiKey": "pk_live_…",
    "endpoint": "multas",
    "plates": ["ABC123", "DEF456"]
}
```

Item fields use the PlacApi API names: `placa`, `docType` (CC, CE, NIT, PA, TI, CD, PPT, RC),
`docNumber`, `vin`, `primerApellido`, `ciudad`. Any other field of the endpoint (for example
`refresh`) is passed through as is. An item missing a required field is reported in the dataset
and not sent.

## Output

One dataset item per input item:

```json
{
    "index": 0,
    "endpoint": "multas",
    "input": { "placa": "ABC123" },
    "status": 200,
    "ok": true,
    "data": {
        "source": "multas",
        "status": "danger",
        "data": {
            "totalDeuda": 1045400,
            "totalMultas": 2,
            "multas": [
                {
                    "fecha": "2025-03-15",
                    "infraccion": "No respetar pico y placa",
                    "codigo": "C14",
                    "estado": "pendiente",
                    "valor": 522700
                }
            ],
            "acuerdosPago": 0
        },
        "mode": "live",
        "fetchedAt": "2026-07-24T15:04:05.000Z"
    },
    "error": null,
    "queriedAt": "2026-07-24T15:04:06.120Z"
}
```

`data` is PlacApi's JSON response, unchanged; the fields of every lookup are documented at
<https://placapi.com/docs>. When `ok` is `false`, `error` carries `code` and `message`:

| `status` | `error.code` | Meaning | What the Actor does |
|---|---|---|---|
| 404 | `propietario_no_coincide`, `vehiculo_no_registrado`, `consulta_sin_resultado` | The official source answered and has no record for that input | Saves the row and goes on |
| 402 | `no_credits`, `key_limit_reached` | Out of PlacApi credits, or the key reached the cap its owner set. Nothing charged | Saves the row and **stops the run** (status *Failed*) with your balance and the top-up link |
| 401 | `unauthorized` | Invalid API key | Stops the run |
| 502 | `source_error` | The official source did not answer. Nothing charged | Retries twice, then saves the row and goes on |
| 429 | `rate_limited` | Too many lookups per minute for the key | Retries, honoring `Retry-After` |
| — | `missing_fields`, `invalid_item` | The item lacks a required field or is not an object | Saves the row without calling PlacApi |

The run summary (totals and the stop reason, if any) is saved in the `OUTPUT` record of the
run's key-value store. The Actor runs two lookups at a time.

## Lookups

<!-- endpoints:en:inicio -->
| `endpoint` | What it returns | PlacApi credits | Required item fields |
|---|---|---|---|
| `multas` | SIMIT traffic fines by plate | 1 | `placa` |
| `consulta` | RUNT vehicle record (plate + owner ID) | 1 | `placa`, `docType`, `docNumber` |
| `consulta-full` | Full report: RUNT, SOAT, inspection, SIMIT, liens, tax, FASECOLDA (plate + owner ID) | 4 | `placa`, `docType`, `docNumber` |
| `consulta-placa` | RUNT record, SOAT and inspection by plate only (no owner data) | 10 | `placa` |
| `vehiculo-basico` | Basic vehicle data (plate + owner ID) | 1 | `placa`, `docType`, `docNumber` |
| `apto-traspaso` | Ownership transfer readiness (plate + owner ID) | 1 | `placa`, `docType`, `docNumber` |
| `impuestos` | Vehicle tax by year (plate + owner ID) | 2 | `placa`, `docType`, `docNumber` |
| `avaluo` | FASECOLDA valuation (plate + owner ID) | 1 | `placa`, `docType`, `docNumber` |
| `avaluo-por-vin` | FASECOLDA valuation by VIN | 1 | `vin` |
| `perdida-total` | Total loss and insurance claims by plate | 2 | `placa` |
| `reporte-hurto` | Theft report by plate | 1 | `placa` |
| `garantias-rgm` | Liens and chattel mortgages by plate | 1 | `placa` |
| `accidentes-bogota` | Traffic accidents in Bogotá by plate | 1 | `placa` |
| `consulta-por-vin` | RUNT vehicle record by VIN | 1 | `vin` |
| `decodificar-vin` | VIN decoder | 1 | `vin` |
| `pico-y-placa` | Pico y placa driving restriction | 1 | — |
| `licencia` | Driver's licenses by ID number | 1–2 | `docType`, `docNumber` |
| `comparendos` | SIMIT fines by driver ID number | 1 | `docType`, `docNumber` |
<!-- endpoints:en:fin -->

The cost of `licencia` depends on the fields: 1 credit with `primerApellido`, 2 without it.

## FAQ

**Is PlacApi a government service?** No. PlacApi is a private company that delivers data from
Colombian official records through an API. It is not a government entity.

**Can I call it from my own code?** Yes. Run this Actor through the Apify API, or call PlacApi
directly with the official clients for [Python](https://github.com/placapi/placapi-python) and
[Node.js](https://github.com/placapi/placapi-node), or from its
[OpenAPI specification](https://placapi.com/openapi.json).

**What about the other countries?** PlacApi covers Peru, Chile, Mexico and Ecuador too; see the
[documentation](https://placapi.com/docs).

## Links

- PlacApi: <https://placapi.com>
- API documentation: <https://placapi.com/docs>
- OpenAPI specification: <https://placapi.com/openapi.json>
- API key: <https://placapi.com/integracion>
- Python client: [placapi/placapi-python](https://github.com/placapi/placapi-python) ·
  Node.js client: [placapi/placapi-node](https://github.com/placapi/placapi-node)

---

## En español

Consulta vehículos de Colombia en lote a partir de una lista de placas: la ficha del **RUNT**,
las multas del **SIMIT**, el vencimiento del **SOAT** y de la revisión tecnomecánica, el avalúo
**FASECOLDA**, las prendas, el impuesto vehicular, las pérdidas totales y el reporte de hurto.
Una fila por vehículo, lista para exportar a Excel, CSV o JSON. El actor es un cliente delgado
de la API de [PlacApi](https://placapi.com); además, con la misma API key, PlacApi cubre Perú,
Chile, México y Ecuador.

### Para qué sirve

- **Compraventas y concesionarios**: antes de recibir un carro en retoma, ver si tiene multas,
  prendas que frenan el traspaso, impuestos atrasados o una pérdida total.
- **Flotas, transporte y renting**: vigilar el vencimiento del SOAT y de la tecnomecánica de
  cada vehículo, para que ninguno quede inmovilizado.
- **Aseguradoras, financieras, CDA y peritajes**: confirmar la ficha, el valor FASECOLDA y los
  siniestros antes de asegurar o financiar.
- **Plataformas de transporte y domicilios**: verificar la licencia y las multas del conductor.

### Cómo se usa

1. Crea la API key en <https://placapi.com/integracion>.
2. Pégala en **PlacApi API key** (se guarda cifrada y solo se envía a placapi.com).
3. Elige la consulta en **Lookup**.
4. Agrega los **Items** en JSON, o pega las **Plates** si la consulta es solo con placa.
5. Corre el actor y descarga el dataset.

La mayoría de las consultas del RUNT piden la placa **y** el documento del propietario activo
(`docType` + `docNumber`); con la placa sola funcionan las multas del SIMIT, la ficha con SOAT y
tecnomecánica (`consulta-placa`, sin datos del propietario), las pérdidas totales, el reporte de
hurto y las prendas. Ninguna consulta devuelve la identidad del dueño a partir de la placa.

### Costo

PlacApi cobra en créditos prepagados cada consulta que devuelve datos, según la tabla; la que
falla porque la fuente oficial no respondió (502) no se cobra. Los créditos se compran en
<https://placapi.com/comprar> y no vencen. Apify solo cobra el cómputo de la corrida.

Si el saldo se acaba a mitad de la lista, el actor guarda la fila del 402 y **se detiene** con
un mensaje que dice cuánto cuesta la consulta, cuánto saldo queda y dónde recargar. Con una key
inválida (401) también se detiene.

### Consultas disponibles

<!-- endpoints:es:inicio -->
| `endpoint` | Qué devuelve | Créditos de PlacApi | Campos obligatorios del item |
|---|---|---|---|
| `multas` | Multas SIMIT | 1 | `placa` |
| `consulta` | Consulta vehicular (RUNT) | 1 | `placa`, `docType`, `docNumber` |
| `consulta-full` | Consulta full (todo en uno) | 4 | `placa`, `docType`, `docNumber` |
| `consulta-placa` | Ficha técnica, SOAT y tecnomecánica por placa | 10 | `placa` |
| `vehiculo-basico` | Vehículo básico (liviano) | 1 | `placa`, `docType`, `docNumber` |
| `apto-traspaso` | Apto para traspaso | 1 | `placa`, `docType`, `docNumber` |
| `impuestos` | Impuesto vehicular | 2 | `placa`, `docType`, `docNumber` |
| `avaluo` | Avalúo FASECOLDA | 1 | `placa`, `docType`, `docNumber` |
| `avaluo-por-vin` | Avalúo FASECOLDA por VIN | 1 | `vin` |
| `perdida-total` | Pérdida total / siniestros | 2 | `placa` |
| `reporte-hurto` | Reporte de hurto del vehículo | 1 | `placa` |
| `garantias-rgm` | Prendas / garantías mobiliarias | 1 | `placa` |
| `accidentes-bogota` | Accidentes de tránsito en Bogotá | 1 | `placa` |
| `consulta-por-vin` | Consulta vehicular por VIN | 1 | `vin` |
| `decodificar-vin` | Decodificar VIN | 1 | `vin` |
| `pico-y-placa` | Pico y placa | 1 | — |
| `licencia` | Licencias de conducción | 1–2 | `docType`, `docNumber` |
| `comparendos` | Comparendos por cédula | 1 | `docType`, `docNumber` |
<!-- endpoints:es:fin -->

`licencia` cuesta 1 crédito con `primerApellido` y 2 sin él. PlacApi no es una entidad oficial
del Gobierno colombiano.
