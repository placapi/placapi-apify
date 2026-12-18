# Imagen base de Apify: Node 24 en Alpine, sin paquetes preinstalados (la versión de `apify`
# la fija package-lock.json). Imágenes disponibles: https://docs.apify.com/sdk/js/docs/guides/docker-images
FROM apify/actor-node:24-slim

# Primero solo las dependencias, para aprovechar la caché de capas.
COPY --chown=myuser:myuser package*.json ./

RUN npm --quiet set progress=false \
    && npm ci --omit=dev \
    && echo "Node $(node --version) · npm $(npm --version)" \
    && (npm list --omit=dev --depth=0 || true) \
    && rm -r ~/.npm

# El actor solo necesita el código; .actor/, openapi/, scripts/ y test/ no van en la imagen.
COPY --chown=myuser:myuser src ./src

CMD ["node", "src/main.js"]
