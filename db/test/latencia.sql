-- 100 viajes peatonales aleatorios (0,5 a 2,5 km), viernes 22:30
SELECT setseed(0.1);
DO $$
DECLARE r record; t0 timestamptz; j jsonb; ms float[] := '{}'; mej int := 0; n int := 0;
        desvio float := 0; rc float; rs float; dc float; ds float;
BEGIN
  FOR r IN SELECT ST_X(a.geom) ax, ST_Y(a.geom) ay, ST_X(b.geom) bx, ST_Y(b.geom) "by"
           FROM kamino.vial_nodo a JOIN kamino.vial_nodo b
             ON ST_DWithin(a.geom_m, b.geom_m, 2500) AND ST_Distance(a.geom_m,b.geom_m) > 500
           ORDER BY random() LIMIT 100 LOOP
    t0 := clock_timestamp();
    j := kamino.comparar_rutas(r.ax, r.ay, r.bx, r."by", '2027-01-01 22:30-03');
    ms := ms || extract(epoch FROM clock_timestamp()-t0)*1000;
    dc := (j#>>'{features,0,properties,distancia_m}')::float;
    ds := (j#>>'{features,1,properties,distancia_m}')::float;
    rc := (j#>>'{features,0,properties,indice_riesgo}')::float;
    rs := (j#>>'{features,1,properties,indice_riesgo}')::float;
    n := n+1; IF rs < rc THEN mej := mej+1; END IF;
    desvio := greatest(desvio, ds/dc);
  END LOOP;
  RAISE NOTICE 'viajes=% menor_riesgo=% desvio_max=% p50_ms=% p95_ms=%', n, mej, round(desvio::numeric,2),
    (SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY x)::numeric,1) FROM unnest(ms) x),
    (SELECT round(percentile_cont(0.95) WITHIN GROUP (ORDER BY x)::numeric,1) FROM unnest(ms) x);
END $$;
