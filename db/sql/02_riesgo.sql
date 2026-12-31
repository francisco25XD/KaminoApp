-- Kamino · 02 · Modelo de riesgo (re-ejecutable)

-- Decaimiento temporal: peso = 2^(-edad / vida_media_efectiva)
-- La recurrencia alarga la vida media: un foco persistente se atenúa más lento.
CREATE OR REPLACE FUNCTION kamino.decaimiento(
  edad_dias double precision, recurrencia int, base real, factor real, ref int)
RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT power(0.5, greatest(edad_dias,0) /
         (base * (1 + (factor - 1) * least(recurrencia::float / ref, 1))))
$$;

CREATE OR REPLACE FUNCTION kamino.nivel(riesgo double precision) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN riesgo < 0.25 THEN 'Bajo' WHEN riesgo < 0.50 THEN 'Medio'
              WHEN riesgo < 0.75 THEN 'Alto' ELSE 'Crítico' END
$$;

-- Incidentes con su peso temporal calculado a una fecha de referencia
CREATE OR REPLACE FUNCTION kamino.incidentes_ponderados(ref_ts timestamp)
RETURNS TABLE (id bigint, geom_m geometry, dia smallint, franja smallint, peso double precision)
LANGUAGE sql STABLE AS $$
  SELECT i.id, i.geom_m, i.dia_semana, i.franja,
         (i.severidad / 5.0) * kamino.decaimiento(
            extract(epoch FROM ref_ts - i.ocurrido_en) / 86400.0, v.n,
            p.vida_media_dias, p.factor_recurrencia, p.recurrencia_ref)
  FROM kamino.incidente i
  CROSS JOIN kamino.parametro p
  CROSS JOIN LATERAL (
    SELECT count(*)::int AS n FROM kamino.incidente o
    WHERE o.id <> i.id
      AND ST_DWithin(o.geom_m, i.geom_m, p.radio_recurrencia_m)
      AND o.ocurrido_en BETWEEN ref_ts - interval '365 days' AND ref_ts) v
  WHERE i.ocurrido_en <= ref_ts
$$;

-- Peso de un incidente según el día/franja consultados
CREATE OR REPLACE FUNCTION kamino.afinidad(
  d_inc smallint, f_inc smallint, d_q smallint, f_q smallint, p kamino.parametro)
RETURNS double precision LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (CASE WHEN f_inc = f_q THEN 1.0 ELSE p.peso_otra_franja END) *
         (CASE WHEN d_inc = d_q THEN 1.0
               WHEN (d_inc IN (5,6)) = (d_q IN (5,6)) THEN p.peso_mismo_tipo_dia
               ELSE p.peso_otro_tipo_dia END)
$$;

-- Caché: riesgo por arista para los 28 contextos (7 días x 4 franjas)
CREATE TABLE IF NOT EXISTS kamino.riesgo_arista (
  dia           smallint NOT NULL,
  franja        smallint NOT NULL,
  arista_id     bigint   NOT NULL REFERENCES kamino.vial_arista ON DELETE CASCADE,
  riesgo        real     NOT NULL,
  calculado_al  timestamp NOT NULL,
  PRIMARY KEY (dia, franja, arista_id)
);

-- Ejecutar una vez al día: el decaimiento depende de la fecha.
CREATE OR REPLACE FUNCTION kamino.refrescar_riesgo(
  ref_ts timestamp DEFAULT now() AT TIME ZONE 'America/Argentina/La_Rioja')
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE n bigint;
BEGIN
  DELETE FROM kamino.riesgo_arista;
  WITH p AS (SELECT * FROM kamino.parametro),
  cerca AS MATERIALIZED (          -- cruce espacial: se hace una sola vez
    SELECT a.id AS arista_id, a.longitud_m, i.dia, i.franja,
           i.peso * (1 - ST_Distance(a.geom_m, i.geom_m) / p.radio_arista_m) AS w
    FROM kamino.incidentes_ponderados(ref_ts) i
    CROSS JOIN p
    JOIN kamino.vial_arista a ON ST_DWithin(a.geom_m, i.geom_m, p.radio_arista_m)
  ),
  exposicion AS (                  -- densidad por cada 100 m de calle
    SELECT d::smallint AS dia, f::smallint AS franja, c.arista_id,
           sum(c.w * kamino.afinidad(c.dia, c.franja, d::smallint, f::smallint, p))
             * 100 / greatest(c.longitud_m, 50) AS e
    FROM cerca c CROSS JOIN p
    CROSS JOIN generate_series(1,7) d CROSS JOIN generate_series(0,3) f
    GROUP BY d, f, c.arista_id, c.longitud_m
  )
  INSERT INTO kamino.riesgo_arista
  SELECT x.dia, x.franja, x.arista_id, 1 - exp(-x.e / p.k_arista), ref_ts
  FROM exposicion x CROSS JOIN p;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- Heatmap: celdas de 150 m (nunca se exponen incidentes individuales)
CREATE OR REPLACE FUNCTION kamino.grilla_riesgo(
  momento timestamptz, oeste float, sur float, este float, norte float)
RETURNS TABLE (lon float, lat float, riesgo float, nivel text)
LANGUAGE sql STABLE AS $$
  WITH q AS (
    SELECT momento AT TIME ZONE 'America/Argentina/La_Rioja' AS t,
           ST_Transform(ST_MakeEnvelope(oeste,sur,este,norte,4326),32719) AS caja
  ),
  celdas AS (
    SELECT ST_SnapToGrid(i.geom_m, 150) AS c,
           sum(i.peso * kamino.afinidad(i.dia, i.franja,
                 kamino.dia_de(q.t), kamino.franja_de(q.t), p)) AS e
    FROM q CROSS JOIN kamino.parametro p
    CROSS JOIN LATERAL kamino.incidentes_ponderados(q.t) i
    WHERE i.geom_m && q.caja
    GROUP BY 1
  )
  SELECT ST_X(g), ST_Y(g), r, kamino.nivel(r)
  FROM celdas CROSS JOIN kamino.parametro p
  CROSS JOIN LATERAL (SELECT ST_Transform(c,4326) AS g, 1 - exp(-e / p.k_celda) AS r) z
$$;
