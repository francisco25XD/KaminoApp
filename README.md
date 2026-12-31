# Kamino · La Rioja Capital

Aplicación preventiva de riesgo urbano y ruteo peatonal. **Los incidentes incluidos son simulados.**

## Estructura
    kamino/
    ├── docker-compose.yml
    ├── db/
    │   ├── Dockerfile
    │   ├── sql/      01_esquema · 02_riesgo · 03_ruteo
    │   ├── import/   importar_osm.sh · mapconfig_peatonal.xml · cargar_red.sql
    │   ├── seed/     simular_incidentes.sql
    │   └── test/     red_sintetica.py · probar.sql · latencia.sql
    ├── backend/      Next.js + API + visor interactivo
    │   ├── app/
    │   │   ├── page.tsx                 mapa interactivo (Leaflet)
    │   │   ├── components/MapaKamino.tsx
    │   │   ├── api/riesgo/route.ts
    │   │   └── api/rutas/route.ts
    │   └── lib/      db.ts · validacion.ts
    └── mobile/       (próximo módulo) Expo + TypeScript
        ├── app/(tabs)/   explorar · rutas · navegacion · informacion
        └── src/          components · theme · api · hooks

## Puesta en marcha
1. Descargar la red de calles (desde la raíz del proyecto):

       curl -o db/import/la_rioja.osm https://overpass-api.de/api/interpreter \
         --data-urlencode 'data=[out:xml][timeout:180];way["highway"](-29.50,-66.92,-29.37,-66.78);(._;>;);out meta;'

2. Levantar la base y cargar todo:

       docker compose up -d --build
       docker compose exec db bash
       export PGHOST=localhost PGUSER=kamino PGPASSWORD=kamino PGDATABASE=kamino
       cd /kamino-db
       for f in sql/0*.sql; do psql -v ON_ERROR_STOP=1 -f $f; done
       ./import/importar_osm.sh import/la_rioja.osm
       psql -v ON_ERROR_STOP=1 -f seed/simular_incidentes.sql
       psql -c 'SELECT kamino.refrescar_riesgo();'

3. Levantar el backend y visor web interactivo (`http://localhost:3000`):

       cd backend
       cp .env.example .env.local
       npm install
       npm run dev

   *(Para producción: `npm run build && npm run start`.)*

`01_esquema.sql` se ejecuta una sola vez. Para empezar de cero: `docker compose down -v`.

Sin conexión a OSM: `python3 test/red_sintetica.py > /tmp/grid.osm` genera una grilla ficticia.

## Modelo
- **Decaimiento:** `peso = (severidad/5) · 2^(-edad/V)`, con `V = 90 · (1 + 2 · min(n/8, 1))` días,
  donde `n` son los incidentes del último año a menos de 75 m. Equivale a λ = ln 2 / V.
- **Contexto:** franja distinta pesa 0,15; otro día del mismo tipo 0,5; otro tipo 0,25.
  Viernes y sábado forman un tipo. El día empieza a las 06:00.
- **Riesgo por calle:** `r = 1 - e^(-E/k)`, con `E` = exposición cada 100 m (radio 40 m).
- **Niveles:** Bajo < 0,25 ≤ Medio < 0,50 ≤ Alto < 0,75 ≤ Crítico.
- **Coste:** `longitud · (1 + α·r²)`, α = 4. Si el desvío supera 1,6×, se reduce α.

Los parámetros están en `kamino.parametro`. Son valores iniciales elegidos a criterio, no validados
con datos reales: en la tesis conviene justificarlos con un análisis de sensibilidad.

## Operación
`kamino.refrescar_riesgo()` debe ejecutarse una vez por día (el peso depende de la antigüedad),
y también después de importar la red o cargar incidentes.
