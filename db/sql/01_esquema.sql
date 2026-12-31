-- Kamino · 01 · Esquema base (ejecutar una sola vez sobre una base vacía)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgrouting;
CREATE SCHEMA IF NOT EXISTS kamino;

-- Red vial peatonal. geom_m (UTM 19S) permite medir en metros usando índice.
CREATE TABLE kamino.vial_nodo (
  id          bigint PRIMARY KEY,
  componente  bigint,
  geom        geometry(Point,4326) NOT NULL,
  geom_m      geometry(Point,32719) GENERATED ALWAYS AS (ST_Transform(geom,32719)) STORED
);
CREATE INDEX ON kamino.vial_nodo USING gist (geom_m);

CREATE TABLE kamino.vial_arista (
  id          bigint PRIMARY KEY,
  osm_id      bigint,
  nombre      text,
  origen      bigint NOT NULL REFERENCES kamino.vial_nodo,
  destino     bigint NOT NULL REFERENCES kamino.vial_nodo,
  longitud_m  double precision NOT NULL CHECK (longitud_m >= 0),
  geom        geometry(LineString,4326) NOT NULL,
  geom_m      geometry(LineString,32719) GENERATED ALWAYS AS (ST_Transform(geom,32719)) STORED
);
CREATE INDEX ON kamino.vial_arista USING gist (geom);
CREATE INDEX ON kamino.vial_arista USING gist (geom_m);

-- Franja única para toda la app. 0=mañana 06-12, 1=tarde 12-19, 2=noche 19-01, 3=madrugada 01-06
CREATE FUNCTION kamino.franja_de(t timestamp) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT (CASE
    WHEN extract(hour FROM t) >= 6  AND extract(hour FROM t) < 12 THEN 0
    WHEN extract(hour FROM t) >= 12 AND extract(hour FROM t) < 19 THEN 1
    WHEN extract(hour FROM t) >= 19 OR  extract(hour FROM t) < 1  THEN 2
    ELSE 3 END)::smallint
$$;

-- El "día operativo" empieza a las 06:00: las 00:30 del sábado son "viernes noche".
CREATE FUNCTION kamino.dia_de(t timestamp) RETURNS smallint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT extract(isodow FROM t - interval '6 hours')::smallint   -- 1=lunes ... 7=domingo
$$;

CREATE TABLE kamino.incidente (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo        text     NOT NULL CHECK (tipo IN ('hurto','robo','arrebato','agresion','vandalismo')),
  severidad   smallint NOT NULL CHECK (severidad BETWEEN 1 AND 5),
  ocurrido_en timestamp NOT NULL,            -- hora local de La Rioja
  fecha       date     GENERATED ALWAYS AS (ocurrido_en::date) STORED,
  hora        time     GENERATED ALWAYS AS (ocurrido_en::time) STORED,
  dia_semana  smallint GENERATED ALWAYS AS (kamino.dia_de(ocurrido_en)) STORED,
  franja      smallint GENERATED ALWAYS AS (kamino.franja_de(ocurrido_en)) STORED,
  origen_dato text     NOT NULL DEFAULT 'simulado' CHECK (origen_dato IN ('simulado','historico')),
  geom        geometry(Point,4326) NOT NULL,
  geom_m      geometry(Point,32719) GENERATED ALWAYS AS (ST_Transform(geom,32719)) STORED
);
CREATE INDEX ON kamino.incidente USING gist (geom_m);
CREATE INDEX ON kamino.incidente (ocurrido_en);

-- Parámetros del modelo (ajustables sin tocar código; una sola fila)
CREATE TABLE kamino.parametro (
  unico               boolean PRIMARY KEY DEFAULT true CHECK (unico),
  vida_media_dias     real NOT NULL DEFAULT 90,   -- incidente aislado
  factor_recurrencia  real NOT NULL DEFAULT 3,    -- vida media máx. = base x factor
  recurrencia_ref     int  NOT NULL DEFAULT 8,    -- vecinos para alcanzar el máximo
  radio_recurrencia_m real NOT NULL DEFAULT 75,
  radio_arista_m      real NOT NULL DEFAULT 40,
  peso_otra_franja    real NOT NULL DEFAULT 0.15,
  peso_mismo_tipo_dia real NOT NULL DEFAULT 0.5,
  peso_otro_tipo_dia  real NOT NULL DEFAULT 0.25,
  k_arista            real NOT NULL DEFAULT 0.6,  -- calibración de saturación
  k_celda             real NOT NULL DEFAULT 2.0,
  alpha               real NOT NULL DEFAULT 4,    -- penalización del riesgo en el coste
  desvio_maximo       real NOT NULL DEFAULT 1.6,  -- ruta segura <= 1.6 x la corta
  velocidad_m_s       real NOT NULL DEFAULT 1.25  -- peatón
);
INSERT INTO kamino.parametro DEFAULT VALUES;
