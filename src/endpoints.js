// Generado por scripts/generar.mjs desde openapi/openapi.json. No editar a mano.

export const OPENAPI_VERSION = "1.0.0";

/** Endpoints que ofrece el actor: ruta, créditos (`x-credits`), campos obligatorios y títulos. */
export const ENDPOINTS = {
    "multas": {"path":"/multas","credits":1,"required":["placa"],"summary":"Multas SIMIT","title":"SIMIT traffic fines by plate"},
    "consulta": {"path":"/consulta","credits":1,"required":["placa","docType","docNumber"],"summary":"Consulta vehicular (RUNT)","title":"RUNT vehicle record (plate + owner ID)"},
    "consulta-full": {"path":"/consulta-full","credits":4,"required":["placa","docType","docNumber"],"summary":"Consulta full (todo en uno)","title":"Full report: RUNT, SOAT, inspection, SIMIT, liens, tax, FASECOLDA (plate + owner ID)"},
    "consulta-placa": {"path":"/consulta-placa","credits":10,"required":["placa"],"summary":"Ficha técnica, SOAT y tecnomecánica por placa","title":"RUNT record, SOAT and inspection by plate only (no owner data)"},
    "vehiculo-basico": {"path":"/vehiculo-basico","credits":1,"required":["placa","docType","docNumber"],"summary":"Vehículo básico (liviano)","title":"Basic vehicle data (plate + owner ID)"},
    "apto-traspaso": {"path":"/apto-traspaso","credits":1,"required":["placa","docType","docNumber"],"summary":"Apto para traspaso","title":"Ownership transfer readiness (plate + owner ID)"},
    "impuestos": {"path":"/impuestos","credits":2,"required":["placa","docType","docNumber"],"summary":"Impuesto vehicular","title":"Vehicle tax by year (plate + owner ID)"},
    "avaluo": {"path":"/avaluo","credits":1,"required":["placa","docType","docNumber"],"summary":"Avalúo FASECOLDA","title":"FASECOLDA valuation (plate + owner ID)"},
    "avaluo-por-vin": {"path":"/avaluo-por-vin","credits":1,"required":["vin"],"summary":"Avalúo FASECOLDA por VIN","title":"FASECOLDA valuation by VIN"},
    "perdida-total": {"path":"/perdida-total","credits":2,"required":["placa"],"summary":"Pérdida total / siniestros","title":"Total loss and insurance claims by plate"},
    "reporte-hurto": {"path":"/reporte-hurto","credits":1,"required":["placa"],"summary":"Reporte de hurto del vehículo","title":"Theft report by plate"},
    "garantias-rgm": {"path":"/garantias-rgm","credits":1,"required":["placa"],"summary":"Prendas / garantías mobiliarias","title":"Liens and chattel mortgages by plate"},
    "accidentes-bogota": {"path":"/accidentes-bogota","credits":1,"required":["placa"],"summary":"Accidentes de tránsito en Bogotá","title":"Traffic accidents in Bogotá by plate"},
    "consulta-por-vin": {"path":"/consulta-por-vin","credits":1,"required":["vin"],"summary":"Consulta vehicular por VIN","title":"RUNT vehicle record by VIN"},
    "decodificar-vin": {"path":"/decodificar-vin","credits":1,"required":["vin"],"summary":"Decodificar VIN","title":"VIN decoder"},
    "pico-y-placa": {"path":"/pico-y-placa","credits":1,"required":[],"summary":"Pico y placa","title":"Pico y placa driving restriction"},
    "licencia": {"path":"/licencia","credits":1,"required":["docType","docNumber"],"summary":"Licencias de conducción","title":"Driver's licenses by ID number"},
    "comparendos": {"path":"/comparendos","credits":1,"required":["docType","docNumber"],"summary":"Comparendos por cédula","title":"SIMIT fines by driver ID number"},
};
