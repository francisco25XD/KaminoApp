\timing on
SELECT count(*) AS incidentes, min(fecha), max(fecha) FROM kamino.incidente;
SELECT kamino.refrescar_riesgo() AS filas_cache;
ANALYZE kamino.riesgo_arista;
-- Distribución de niveles un viernes de noche
SELECT kamino.nivel(riesgo) AS nivel, count(*) FROM kamino.riesgo_arista
WHERE dia=5 AND franja=2 GROUP BY 1 ORDER BY min(riesgo);
-- Decaimiento: aislado vs recurrente
SELECT e AS dias,
  round(kamino.decaimiento(e,0,90,3,8)::numeric,3) AS aislado,
  round(kamino.decaimiento(e,8,90,3,8)::numeric,3) AS recurrente
FROM unnest(ARRAY[0,30,90,365,730]) e;
SELECT f->'properties' FROM jsonb_array_elements(
  kamino.comparar_rutas(-66.8750,-29.4320,-66.8400,-29.4000,'2027-01-01 22:30-03')->'features') f;
SELECT nivel, count(*) FROM kamino.grilla_riesgo('2027-01-01 22:30-03',-66.90,-29.45,-66.80,-29.38)
GROUP BY 1;
