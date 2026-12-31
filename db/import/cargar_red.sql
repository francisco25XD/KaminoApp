-- Copia la salida de osm2pgrouting al esquema propio de Kamino
BEGIN;
TRUNCATE kamino.vial_arista, kamino.vial_nodo CASCADE;

INSERT INTO kamino.vial_nodo (id, geom)
SELECT id, the_geom FROM osm_staging.ways_vertices_pgr;

-- Peatonal: se ignora el sentido de circulación vehicular
INSERT INTO kamino.vial_arista (id, osm_id, nombre, origen, destino, longitud_m, geom)
SELECT gid, osm_id, nullif(name,''), source, target, length_m, the_geom
FROM osm_staging.ways WHERE source <> target;

-- Componentes conexas, para no enganchar origen/destino en tramos aislados
UPDATE kamino.vial_nodo n SET componente = c.component
FROM pgr_connectedComponents(
  'SELECT id, origen AS source, destino AS target, 1 AS cost FROM kamino.vial_arista') c
WHERE c.node = n.id;
COMMIT;
ANALYZE kamino.vial_nodo;
ANALYZE kamino.vial_arista;
