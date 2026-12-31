"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  BaseMapId,
  CalleFeature,
  CeldaFeature,
  Punto,
  RutaFeature,
} from "./components/MapaKamino";

const MapaKamino = dynamic(() => import("./components/MapaKamino"), {
  ssr: false,
  loading: () => (
    <div
      style={{
        height: "100%",
        display: "grid",
        placeItems: "center",
        color: "#94a3b8",
        fontSize: "0.9rem",
      }}
    >
      Cargando mapa de La Rioja Capital...
    </div>
  ),
});

interface RiesgoResumen {
  total_celdas: number;
  critico: number;
  alto: number;
  medio: number;
  bajo: number;
}

interface PresetRecorrido {
  id: string;
  titulo: string;
  subtitulo: string;
  origen: Punto;
  destino: Punto;
}

// Días ISO (1=Lun ... 7=Dom) mapeados a una fecha de referencia reciente (semana del 28/12/2026)
const DIAS = [
  { iso: 1, corto: "Lun", fecha: "2026-12-28", finde: false },
  { iso: 2, corto: "Mar", fecha: "2026-12-29", finde: false },
  { iso: 3, corto: "Mié", fecha: "2026-12-30", finde: false },
  { iso: 4, corto: "Jue", fecha: "2026-12-31", finde: false },
  { iso: 5, corto: "Vie", fecha: "2027-01-01", finde: true },
  { iso: 6, corto: "Sáb", fecha: "2027-01-02", finde: true },
  { iso: 7, corto: "Dom", fecha: "2027-01-03", finde: false },
] as const;

// El "día operativo" empieza a las 06:00 (00:30 del sábado pertenece a viernes noche; 02:30 del sábado a viernes madrugada)
const FRANJAS = [
  { id: 0, nombre: "Mañana", horario: "06:00–12:00", hora: "09:30", diaSiguiente: false },
  { id: 1, nombre: "Tarde", horario: "12:00–19:00", hora: "16:00", diaSiguiente: false },
  { id: 2, nombre: "Noche", horario: "19:00–01:00", hora: "22:30", diaSiguiente: false },
  { id: 3, nombre: "Madrugada", horario: "01:00–06:00", hora: "02:30", diaSiguiente: true },
] as const;

const PRESETS: PresetRecorrido[] = [
  {
    id: "malvinas",
    titulo: "Zona Malvinas Argentinas",
    subtitulo: "Desvío mínimo (+23 m) evitando 284 m de riesgo alto",
    origen: { lat: -29.42538, lon: -66.83188 },
    destino: { lat: -29.4198, lon: -66.8217 },
  },
  {
    id: "oyola",
    titulo: "Zona Av. José Jesús Oyola",
    subtitulo: "Evita foco nocturno simulado con +34 m de desvío",
    origen: { lat: -29.41649, lon: -66.87216 },
    destino: { lat: -29.41091, lon: -66.86197 },
  },
  {
    id: "menem",
    titulo: "Zona Av. Carlos Saúl Menem",
    subtitulo: "Comparación de trayecto urbano de 1,6 km",
    origen: { lat: -29.43237, lon: -66.86317 },
    destino: { lat: -29.42679, lon: -66.85298 },
  },
  {
    id: "centro",
    titulo: "Centro · Plaza 25 de Mayo → Terminal",
    subtitulo: "Recorrido céntrico clásico de La Rioja",
    origen: { lat: -29.4131, lon: -66.8558 },
    destino: { lat: -29.4262, lon: -66.8562 },
  },
];

function construirMomento(diaIso: number, franjaId: number): string {
  const dia = DIAS.find((d) => d.iso === diaIso) ?? DIAS[4];
  const franja = FRANJAS.find((f) => f.id === franjaId) ?? FRANJAS[2];

  const base = new Date(`${dia.fecha}T12:00:00Z`);
  if (franja.diaSiguiente) {
    base.setUTCDate(base.getUTCDate() + 1);
  }
  const yyyy = base.getUTCFullYear();
  const mm = String(base.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(base.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${franja.hora}:00-03:00`;
}

function formatearDistancia(metros: number): string {
  if (metros >= 1000) {
    return `${(metros / 1000).toFixed(2)} km`;
  }
  return `${Math.round(metros)} m`;
}

export default function HomePage() {
  const [diaIso, setDiaIso] = useState<number>(5); // Viernes
  const [franjaId, setFranjaId] = useState<number>(2); // Noche
  const [mostrarGrilla, setMostrarGrilla] = useState<boolean>(true);
  const [mostrarCalles, setMostrarCalles] = useState<boolean>(true);
  const [baseMap, setBaseMap] = useState<BaseMapId>("oscuro");

  const [origen, setOrigen] = useState<Punto | null>(PRESETS[0].origen);
  const [destino, setDestino] = useState<Punto | null>(PRESETS[0].destino);
  const [seleccionando, setSeleccionando] = useState<"origen" | "destino" | null>(
    null
  );

  const [celdas, setCeldas] = useState<CeldaFeature[]>([]);
  const [calles, setCalles] = useState<CalleFeature[]>([]);
  const [resumen, setResumen] = useState<RiesgoResumen | null>(null);
  const [cargandoRiesgo, setCargandoRiesgo] = useState<boolean>(false);

  const [rutas, setRutas] = useState<RutaFeature[]>([]);
  const [latenciaMs, setLatenciaMs] = useState<number | null>(null);
  const [cargandoRutas, setCargandoRutas] = useState<boolean>(false);
  const [errorRuta, setErrorRuta] = useState<string | null>(null);
  const [rutaEnfocada, setRutaEnfocada] = useState<
    "mas_rapida" | "mas_segura" | null
  >(null);

  const momento = useMemo(
    () => construirMomento(diaIso, franjaId),
    [diaIso, franjaId]
  );

  // Cargar grilla de riesgo y calles con riesgo al cambiar contexto temporal
  useEffect(() => {
    const controller = new AbortController();
    setCargandoRiesgo(true);

    const params = new URLSearchParams({
      oeste: "-66.92",
      sur: "-29.50",
      este: "-66.78",
      norte: "-29.37",
      momento,
      incluir_calles: "true",
    });

    fetch(`/api/riesgo?${params.toString()}`, { signal: controller.signal })
      .then((res) => res.json())
      .then((data) => {
        if (Array.isArray(data.features)) {
          setCeldas(data.features);
        }
        if (data.calles && Array.isArray(data.calles.features)) {
          setCalles(data.calles.features);
        }
        if (data.resumen) {
          setResumen(data.resumen);
        }
      })
      .catch((err) => {
        if (err?.name !== "AbortError") {
          console.error("Error cargando riesgo:", err);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCargandoRiesgo(false);
        }
      });

    return () => controller.abort();
  }, [momento]);

  // Calcular rutas automáticamente cuando hay origen y destino
  useEffect(() => {
    if (!origen || !destino) {
      setRutas([]);
      setLatenciaMs(null);
      setErrorRuta(null);
      return;
    }

    const controller = new AbortController();
    setCargandoRutas(true);
    setErrorRuta(null);

    const params = new URLSearchParams({
      o_lon: String(origen.lon),
      o_lat: String(origen.lat),
      d_lon: String(destino.lon),
      d_lat: String(destino.lat),
      momento,
    });

    fetch(`/api/rutas?${params.toString()}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.mensaje || data.error || "Error al rutear");
        }
        setRutas(Array.isArray(data.features) ? data.features : []);
        setLatenciaMs(
          typeof data.latencia_ms === "number" ? data.latencia_ms : null
        );
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setRutas([]);
        setLatenciaMs(null);
        setErrorRuta(err instanceof Error ? err.message : "Error inesperado");
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setCargandoRutas(false);
        }
      });

    return () => controller.abort();
  }, [origen, destino, momento]);

  const handleMapClick = useCallback(
    (p: Punto) => {
      if (seleccionando === "origen") {
        setOrigen(p);
        setSeleccionando(destino ? null : "destino");
        return;
      }
      if (seleccionando === "destino") {
        setDestino(p);
        setSeleccionando(null);
        return;
      }
      // Flujo por defecto: A -> B -> reiniciar A
      if (!origen) {
        setOrigen(p);
      } else if (!destino) {
        setDestino(p);
      } else {
        setOrigen(p);
        setDestino(null);
        setRutaEnfocada(null);
      }
    },
    [origen, destino, seleccionando]
  );

  const invertirPuntos = () => {
    if (!origen && !destino) return;
    setOrigen(destino);
    setDestino(origen);
  };

  const limpiarPuntos = () => {
    setOrigen(null);
    setDestino(null);
    setRutas([]);
    setErrorRuta(null);
    setRutaEnfocada(null);
    setSeleccionando("origen");
  };

  const aplicarPreset = (preset: PresetRecorrido) => {
    setOrigen(preset.origen);
    setDestino(preset.destino);
    setSeleccionando(null);
    setRutaEnfocada(null);
  };

  const rutaRapida = rutas.find((r) => r.properties.tipo === "mas_rapida");
  const rutaSegura = rutas.find((r) => r.properties.tipo === "mas_segura");

  const deltaResumen = useMemo(() => {
    if (!rutaRapida || !rutaSegura) return null;
    const diffDist =
      rutaSegura.properties.distancia_m - rutaRapida.properties.distancia_m;
    const diffRiesgo = Number(
      (
        rutaRapida.properties.indice_riesgo -
        rutaSegura.properties.indice_riesgo
      ).toFixed(1)
    );
    const diffAlto =
      rutaRapida.properties.metros_riesgo_alto -
      rutaSegura.properties.metros_riesgo_alto;

    if (diffRiesgo <= 0 && diffDist === 0) {
      return "La ruta más rápida ya es la más segura en este horario.";
    }
    const pct =
      rutaRapida.properties.indice_riesgo > 0
        ? Math.round((diffRiesgo / rutaRapida.properties.indice_riesgo) * 100)
        : 0;
    return `La ruta segura reduce el riesgo un ${pct}% (−${diffRiesgo} pts${
      diffAlto > 0 ? `, evita ${diffAlto} m de riesgo alto` : ""
    }) sumando ${diffDist >= 0 ? `+${diffDist}` : diffDist} m.`;
  }, [rutaRapida, rutaSegura]);

  const textoHud = useMemo(() => {
    if (cargandoRutas) return "Calculando ruta rápida y ruta segura...";
    if (seleccionando === "origen" || !origen)
      return "Hacé clic en el mapa para marcar el Origen (A)";
    if (seleccionando === "destino" || !destino)
      return "Ahora hacé clic en el mapa para marcar el Destino (B)";
    return "Arrastrá A o B, o hacé clic en el mapa para elegir un nuevo origen";
  }, [cargandoRutas, seleccionando, origen, destino]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="brand-row">
            <div className="brand-title">
              <span className="brand-dot" />
              Kamino · La Rioja
            </div>
            <span className="badge-sim">Datos simulados</span>
          </div>
          <p className="brand-sub">
            Riesgo urbano preventivo y ruteo peatonal (PostGIS + pgRouting)
          </p>
        </div>

        {/* Contexto temporal */}
        <section className="section">
          <div className="section-title">
            <span>Contexto temporal</span>
            <span>{cargandoRiesgo ? "Actualizando..." : "UTC-3"}</span>
          </div>
          <div className="grid-7">
            {DIAS.map((d) => (
              <button
                key={d.iso}
                type="button"
                className={`pill-btn ${d.finde ? "weekend" : ""} ${
                  diaIso === d.iso ? "active" : ""
                }`}
                onClick={() => setDiaIso(d.iso)}
                title={
                  d.finde
                    ? "Fin de semana operativo (Vie/Sáb)"
                    : "Día hábil / domingo"
                }
              >
                {d.corto}
              </button>
            ))}
          </div>

          <div className="grid-4">
            {FRANJAS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`pill-btn ${franjaId === f.id ? "active" : ""}`}
                onClick={() => setFranjaId(f.id)}
              >
                {f.nombre}
                <span className="pill-sub">{f.horario}</span>
              </button>
            ))}
          </div>

          <div className="toggle-row">
            <label className="check-chip">
              <input
                type="checkbox"
                checked={mostrarGrilla}
                onChange={(e) => setMostrarGrilla(e.target.checked)}
              />
              Grilla 150 m
            </label>
            <label className="check-chip">
              <input
                type="checkbox"
                checked={mostrarCalles}
                onChange={(e) => setMostrarCalles(e.target.checked)}
              />
              Calles con riesgo ({calles.length})
            </label>
          </div>
        </section>

        {/* Puntos A y B */}
        <section className="section">
          <div className="section-title">
            <span>Recorrido peatonal</span>
            {latenciaMs !== null && <span>{latenciaMs} ms</span>}
          </div>

          <div className="coord-box">
            <div
              className={`coord-row ${
                seleccionando === "origen" ? "selecting" : ""
              }`}
              onClick={() => setSeleccionando("origen")}
              title="Hacé clic aquí y luego en el mapa para cambiar el Origen"
            >
              <span className="pin-badge pin-a">A</span>
              <div className="coord-info">
                <div className="coord-label">Origen (clic para reubicar)</div>
                <div className="coord-val">
                  {origen
                    ? `${origen.lat.toFixed(5)}, ${origen.lon.toFixed(5)}`
                    : "Sin seleccionar"}
                </div>
              </div>
            </div>

            <div
              className={`coord-row ${
                seleccionando === "destino" ? "selecting" : ""
              }`}
              onClick={() => setSeleccionando("destino")}
              title="Hacé clic aquí y luego en el mapa para cambiar el Destino"
            >
              <span className="pin-badge pin-b">B</span>
              <div className="coord-info">
                <div className="coord-label">Destino (clic para reubicar)</div>
                <div className="coord-val">
                  {destino
                    ? `${destino.lat.toFixed(5)}, ${destino.lon.toFixed(5)}`
                    : "Sin seleccionar"}
                </div>
              </div>
            </div>
          </div>

          <div className="btn-row">
            <button
              type="button"
              className="btn"
              onClick={invertirPuntos}
              disabled={!origen && !destino}
            >
              Invertir A ↔ B
            </button>
            <button type="button" className="btn" onClick={limpiarPuntos}>
              Limpiar
            </button>
          </div>

          <div className="presets-list">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className="preset-btn"
                onClick={() => aplicarPreset(p)}
              >
                <div style={{ fontWeight: 600 }}>{p.titulo}</div>
                <div style={{ fontSize: "0.7rem", color: "#94a3b8" }}>
                  {p.subtitulo}
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Resultados de comparación */}
        <section className="section">
          <div className="section-title">
            <span>Comparación de rutas</span>
            {rutaEnfocada && (
              <button
                type="button"
                onClick={() => setRutaEnfocada(null)}
                style={{
                  background: "none",
                  border: "none",
                  color: "#6ee7b7",
                  cursor: "pointer",
                  fontSize: "0.72rem",
                }}
              >
                Ver ambas
              </button>
            )}
          </div>

          {errorRuta && <div className="error-box">{errorRuta}</div>}

          {!errorRuta && rutas.length === 0 && !cargandoRutas && (
            <p style={{ fontSize: "0.8rem", color: "#94a3b8" }}>
              Seleccioná un origen (A) y un destino (B) en el mapa para comparar
              la ruta más rápida y la más segura.
            </p>
          )}

          {rutas.length > 0 && (
            <div className="route-cards">
              {[rutaSegura, rutaRapida]
                .filter((r): r is RutaFeature => Boolean(r))
                .map((r) => {
                  const esSegura = r.properties.tipo === "mas_segura";
                  const focused = rutaEnfocada === r.properties.tipo;
                  return (
                    <div
                      key={r.properties.tipo}
                      className={`route-card ${esSegura ? "segura" : "rapida"} ${
                        focused ? "focused" : ""
                      }`}
                      onClick={() =>
                        setRutaEnfocada(focused ? null : r.properties.tipo)
                      }
                    >
                      <div className="route-card-head">
                        <span className="route-name">
                          <span
                            className={`swatch ${
                              esSegura ? "segura" : "rapida"
                            }`}
                          />
                          {esSegura ? "Ruta más segura" : "Ruta más rápida"}
                        </span>
                        <span
                          className={`nivel-pill nivel-${r.properties.nivel_maximo}`}
                        >
                          Máx: {r.properties.nivel_maximo}
                        </span>
                      </div>

                      <div className="metrics-grid">
                        <div className="metric">
                          <div className="metric-k">Distancia</div>
                          <div className="metric-v">
                            {formatearDistancia(r.properties.distancia_m)}
                          </div>
                        </div>
                        <div className="metric">
                          <div className="metric-k">Tiempo</div>
                          <div className="metric-v">
                            {r.properties.duracion_min} min
                          </div>
                        </div>
                        <div className="metric">
                          <div className="metric-k">Riesgo medio</div>
                          <div className="metric-v">
                            {r.properties.indice_riesgo}
                          </div>
                        </div>
                      </div>

                      <div
                        style={{
                          marginTop: "7px",
                          fontSize: "0.72rem",
                          color: "#94a3b8",
                        }}
                      >
                        Tramo en riesgo alto/crítico:{" "}
                        <strong style={{ color: "#e2e8f0" }}>
                          {r.properties.metros_riesgo_alto} m
                        </strong>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}

          {deltaResumen && <div className="delta-banner">{deltaResumen}</div>}
        </section>

        {/* Leyenda y resumen de celdas */}
        <section className="section">
          <div className="section-title">
            <span>Celdas de riesgo (150 m)</span>
            <span>{resumen ? `${resumen.total_celdas} celdas` : "—"}</span>
          </div>
          <div className="legend-grid">
            <div className="legend-item">
              <div className="legend-name">
                <span
                  className="legend-dot"
                  style={{ background: "#ef4444" }}
                />
                Crítico
              </div>
              <div className="legend-count">{resumen?.critico ?? 0}</div>
            </div>
            <div className="legend-item">
              <div className="legend-name">
                <span
                  className="legend-dot"
                  style={{ background: "#f97316" }}
                />
                Alto
              </div>
              <div className="legend-count">{resumen?.alto ?? 0}</div>
            </div>
            <div className="legend-item">
              <div className="legend-name">
                <span
                  className="legend-dot"
                  style={{ background: "#eab308" }}
                />
                Medio
              </div>
              <div className="legend-count">{resumen?.medio ?? 0}</div>
            </div>
            <div className="legend-item">
              <div className="legend-name">
                <span
                  className="legend-dot"
                  style={{ background: "#22c55e" }}
                />
                Bajo
              </div>
              <div className="legend-count">{resumen?.bajo ?? 0}</div>
            </div>
          </div>
        </section>
      </aside>

      <main className="map-wrap">
        <div className="map-hud">{textoHud}</div>

        <div className="map-basemap">
          {(["oscuro", "claro", "osm"] as BaseMapId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={baseMap === id ? "active" : ""}
              onClick={() => setBaseMap(id)}
            >
              {id === "oscuro" ? "Oscuro" : id === "claro" ? "Claro" : "OSM"}
            </button>
          ))}
        </div>

        <MapaKamino
          origen={origen}
          destino={destino}
          celdas={celdas}
          calles={calles}
          rutas={rutas}
          mostrarGrilla={mostrarGrilla}
          mostrarCalles={mostrarCalles}
          rutaEnfocada={rutaEnfocada}
          baseMap={baseMap}
          onMapClick={handleMapClick}
          onDragOrigen={setOrigen}
          onDragDestino={setDestino}
        />
      </main>
    </div>
  );
}
