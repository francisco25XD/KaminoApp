-- DATOS SIMULADOS. No describen la delincuencia real de ningún barrio de La Rioja:
-- los focos se eligen al azar sobre la red. Borra solo los incidentes simulados.
BEGIN;
DELETE FROM kamino.incidente WHERE origen_dato = 'simulado';
SELECT setseed(0.42);

CREATE TEMP TABLE foco ON COMMIT DROP AS
SELECT row_number() OVER () AS id, geom_m,
       (ARRAY[2,2,2,3,3,1])[1 + floor(random()*6)::int] AS franja_pico
FROM (SELECT geom_m FROM kamino.vial_nodo ORDER BY random() LIMIT 40) s;

WITH base AS (   -- 5000 incidentes en 2 años; 70 % concentrados en focos
  SELECT g, random() < 0.7 AS en_foco,
         1 + floor(random() * (SELECT count(*) FROM foco))::int AS foco_id,
         random() AS r_tipo, random() AS r_franja, random() AS r_hora,
         floor(random()*730)::int AS dias,
         random()*2*pi() AS ang, random() AS radio
  FROM generate_series(1,5000) g
),
fondo AS (
  SELECT row_number() OVER (ORDER BY random()) AS rn, geom_m FROM kamino.vial_nodo
),
ubicado AS (
  SELECT b.*,
    ST_Translate(coalesce(f.geom_m, n.geom_m),
      cos(ang) * radio * CASE WHEN en_foco THEN 90 ELSE 30 END,
      sin(ang) * radio * CASE WHEN en_foco THEN 90 ELSE 30 END) AS g_m,
    CASE WHEN f.id IS NOT NULL AND r_franja < 0.7 THEN f.franja_pico
         ELSE floor(r_hora*997)::int % 4 END AS franja
  FROM base b
  LEFT JOIN foco f ON b.en_foco AND f.id = b.foco_id
  LEFT JOIN fondo n ON n.rn = 1 + (b.g * 7919) % (SELECT count(*) FROM fondo)
)
INSERT INTO kamino.incidente (tipo, severidad, ocurrido_en, geom)
SELECT tipo,
       CASE tipo WHEN 'agresion' THEN 5 WHEN 'robo' THEN 4 WHEN 'arrebato' THEN 3
                 WHEN 'hurto' THEN 2 ELSE 1 END,
       -- hora de inicio de la franja + desplazamiento dentro de ella
       (current_date - 1 - dias)::timestamp
         + make_interval(hours => (ARRAY[6,12,19,25])[franja+1])
         + r_hora * make_interval(hours => (ARRAY[6,7,6,5])[franja+1]),
       ST_Transform(g_m, 4326)
FROM (SELECT *, CASE WHEN r_tipo < .35 THEN 'hurto' WHEN r_tipo < .60 THEN 'arrebato'
                     WHEN r_tipo < .80 THEN 'robo' WHEN r_tipo < .92 THEN 'vandalismo'
                     ELSE 'agresion' END AS tipo FROM ubicado) u;
COMMIT;
ANALYZE kamino.incidente;
