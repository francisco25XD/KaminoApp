-- Kamino · 03 · Ruteo preventivo (re-ejecutable)

-- Nodo transitable más cercano dentro de la red principal
CREATE OR REPLACE FUNCTION kamino.nodo_cercano(lon float, lat float, max_m float DEFAULT 300)
RETURNS bigint LANGUAGE sql STABLE AS $$
  WITH pt AS (SELECT ST_Transform(ST_SetSRID(ST_MakePoint(lon,lat),4326),32719) AS g)
  SELECT n.id FROM kamino.vial_nodo n, pt
  WHERE n.componente = (SELECT componente FROM kamino.vial_nodo
                        GROUP BY 1 ORDER BY count(*) DESC LIMIT 1)
    AND ST_DWithin(n.geom_m, pt.g, max_m)
  ORDER BY n.geom_m <-> pt.g LIMIT 1
$$;

-- Una ruta con un alpha dado. Coste = longitud x (1 + alpha x riesgo^2)
CREATE OR REPLACE FUNCTION kamino.ruta(
  nodo_o bigint, nodo_d bigint, d smallint, f smallint, alpha real)
RETURNS TABLE (longitud_m float, riesgo_medio float, riesgo_maximo float,
               metros_riesgo_alto float, geom geometry)
LANGUAGE plpgsql STABLE AS $$
DECLARE
  caja geometry;
  sql  text;
BEGIN
  -- Se limita el grafo a la zona del viaje (margen de unos 1,5 km)
  SELECT ST_Expand(ST_Extent(n.geom)::geometry, 0.015) INTO caja
  FROM kamino.vial_nodo n WHERE n.id IN (nodo_o, nodo_d);

  sql := format($q$
    SELECT a.id, a.origen AS source, a.destino AS target,
           a.longitud_m * (1 + %1$s * coalesce(power(r.riesgo,2),0)) AS cost,
           a.longitud_m * (1 + %1$s * coalesce(power(r.riesgo,2),0)) AS reverse_cost
    FROM kamino.vial_arista a
    LEFT JOIN kamino.riesgo_arista r
      ON r.dia = %2$s AND r.franja = %3$s AND r.arista_id = a.id
    WHERE a.geom && ST_SetSRID(%4$L::box2d::geometry, 4326)
  $q$, alpha, d, f, box2d(caja));

  RETURN QUERY
  SELECT sum(a.longitud_m),
         sum(a.longitud_m * coalesce(r.riesgo,0)) / nullif(sum(a.longitud_m),0),
         max(coalesce(r.riesgo,0))::float,
         coalesce(sum(a.longitud_m) FILTER (WHERE r.riesgo >= 0.5), 0),
         ST_MakeLine(CASE WHEN a.origen = p.node THEN a.geom ELSE ST_Reverse(a.geom) END
                     ORDER BY p.seq)
  FROM pgr_dijkstra(sql, nodo_o, nodo_d, directed => false) p
  JOIN kamino.vial_arista a ON a.id = p.edge
  LEFT JOIN kamino.riesgo_arista r ON r.dia = d AND r.franja = f AND r.arista_id = a.id
  HAVING count(*) > 0;
END $$;

-- Punto de entrada del backend: devuelve un GeoJSON FeatureCollection
CREATE OR REPLACE FUNCTION kamino.comparar_rutas(
  o_lon float, o_lat float, d_lon float, d_lat float, momento timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
  p     kamino.parametro;
  t     timestamp := momento AT TIME ZONE 'America/Argentina/La_Rioja';
  d     smallint  := kamino.dia_de(t);
  f     smallint  := kamino.franja_de(t);
  no    bigint    := kamino.nodo_cercano(o_lon, o_lat);
  nd    bigint    := kamino.nodo_cercano(d_lon, d_lat);
  corta record;
  segura record;
  a     real;
BEGIN
  IF no IS NULL THEN RAISE EXCEPTION 'ORIGEN_FUERA_DE_RED'; END IF;
  IF nd IS NULL THEN RAISE EXCEPTION 'DESTINO_FUERA_DE_RED'; END IF;
  IF no = nd    THEN RAISE EXCEPTION 'ORIGEN_Y_DESTINO_COINCIDEN'; END IF;
  SELECT * INTO p FROM kamino.parametro;

  SELECT * INTO corta FROM kamino.ruta(no, nd, d, f, 0);
  IF corta.geom IS NULL THEN RAISE EXCEPTION 'SIN_RUTA'; END IF;

  -- Si el desvío es excesivo se relaja la penalización
  FOREACH a IN ARRAY ARRAY[p.alpha, p.alpha/2, p.alpha/4, 0]::real[] LOOP
    SELECT * INTO segura FROM kamino.ruta(no, nd, d, f, a);
    EXIT WHEN segura.longitud_m <= corta.longitud_m * p.desvio_maximo;
  END LOOP;

  RETURN jsonb_build_object(
    'type', 'FeatureCollection',
    'contexto', jsonb_build_object('dia', d, 'franja', f,
       'riesgo_calculado_al', (SELECT max(calculado_al) FROM kamino.riesgo_arista)),
    'features', (
      SELECT jsonb_agg(jsonb_build_object(
        'type','Feature',
        'geometry', ST_AsGeoJSON(x.geom, 6)::jsonb,
        'properties', jsonb_build_object(
          'tipo', x.tipo,
          'distancia_m', round(x.l),
          'duracion_min', ceil(x.l / p.velocidad_m_s / 60),
          'indice_riesgo', round((100 * x.rm)::numeric, 1),
          'nivel_maximo', kamino.nivel(x.rx),
          'metros_riesgo_alto', round(x.alto))) ORDER BY x.orden)
      FROM (VALUES
        (1,'mas_rapida', corta.geom,  corta.longitud_m,  corta.riesgo_medio,  corta.riesgo_maximo,  corta.metros_riesgo_alto),
        (2,'mas_segura', segura.geom, segura.longitud_m, segura.riesgo_medio, segura.riesgo_maximo, segura.metros_riesgo_alto)
      ) AS x(orden,tipo,geom,l,rm,rx,alto)));
END $$;
