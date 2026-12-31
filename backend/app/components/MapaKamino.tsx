"use client";

import { useEffect, useRef } from "react";
import type LType from "leaflet";

export interface Punto {
  lat: number;
  lon: number;
}

export interface CeldaFeature {
  type: "Feature";
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: {
    riesgo: number;
    indice: number;
    nivel: string;
  };
}

export interface CalleFeature {
  type: "Feature";
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  properties: {
    id: string;
    nombre: string | null;
    riesgo: number;
    nivel: string;
    longitud_m: number;
  };
}

export interface RutaFeature {
  type: "Feature";
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  properties: {
    tipo: "mas_rapida" | "mas_segura";
    distancia_m: number;
    duracion_min: number;
    indice_riesgo: number;
    nivel_maximo: string;
    metros_riesgo_alto: number;
  };
}

export type BaseMapId = "oscuro" | "claro" | "osm";

interface MapaKaminoProps {
  origen: Punto | null;
  destino: Punto | null;
  celdas: CeldaFeature[];
  calles: CalleFeature[];
  rutas: RutaFeature[];
  mostrarGrilla: boolean;
  mostrarCalles: boolean;
  rutaEnfocada: "mas_rapida" | "mas_segura" | null;
  baseMap: BaseMapId;
  onMapClick: (p: Punto) => void;
  onDragOrigen: (p: Punto) => void;
  onDragDestino: (p: Punto) => void;
}

const COLOR_NIVEL: Record<string, string> = {
  Bajo: "#22c55e",
  Medio: "#eab308",
  Alto: "#f97316",
  Crítico: "#ef4444",
};

const BASEMAPS: Record<BaseMapId, { url: string; attribution: string }> = {
  oscuro: {
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
  },
  claro: {
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution: "&copy; OpenStreetMap &copy; CARTO",
  },
  osm: {
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "&copy; OpenStreetMap contributors",
  },
};

export default function MapaKamino({
  origen,
  destino,
  celdas,
  calles,
  rutas,
  mostrarGrilla,
  mostrarCalles,
  rutaEnfocada,
  baseMap,
  onMapClick,
  onDragOrigen,
  onDragDestino,
}: MapaKaminoProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof LType | null>(null);
  const mapRef = useRef<LType.Map | null>(null);
  const tileRef = useRef<LType.TileLayer | null>(null);
  const grillaLayerRef = useRef<LType.LayerGroup | null>(null);
  const callesLayerRef = useRef<LType.LayerGroup | null>(null);
  const rutasLayerRef = useRef<LType.LayerGroup | null>(null);
  const markersLayerRef = useRef<LType.LayerGroup | null>(null);

  const onMapClickRef = useRef(onMapClick);
  const onDragOrigenRef = useRef(onDragOrigen);
  const onDragDestinoRef = useRef(onDragDestino);
  onMapClickRef.current = onMapClick;
  onDragOrigenRef.current = onDragOrigen;
  onDragDestinoRef.current = onDragDestino;

  // Inicializar mapa una sola vez
  useEffect(() => {
    let mounted = true;
    let mapInstance: LType.Map | null = null;

    async function init() {
      const L = (await import("leaflet")).default;
      if (!mounted || !containerRef.current) return;

      leafletRef.current = L;
      mapInstance = L.map(containerRef.current, {
        center: [-29.4135, -66.8565],
        zoom: 14,
        minZoom: 12,
        maxZoom: 19,
        zoomControl: true,
      });

      const cfg = BASEMAPS[baseMap];
      tileRef.current = L.tileLayer(cfg.url, {
        attribution: cfg.attribution,
        maxZoom: 19,
      }).addTo(mapInstance);

      grillaLayerRef.current = L.layerGroup().addTo(mapInstance);
      callesLayerRef.current = L.layerGroup().addTo(mapInstance);
      rutasLayerRef.current = L.layerGroup().addTo(mapInstance);
      markersLayerRef.current = L.layerGroup().addTo(mapInstance);

      mapInstance.on("click", (ev: LType.LeafletMouseEvent) => {
        onMapClickRef.current({
          lat: Number(ev.latlng.lat.toFixed(6)),
          lon: Number(ev.latlng.lng.toFixed(6)),
        });
      });

      mapRef.current = mapInstance;
    }

    init();

    return () => {
      mounted = false;
      if (mapInstance) {
        mapInstance.remove();
      }
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cambiar mapa base
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const cfg = BASEMAPS[baseMap];
    tileRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
    }).addTo(map);
    tileRef.current.bringToBack();
  }, [baseMap]);

  // Renderizar grilla de calor (celdas 150 m)
  useEffect(() => {
    const L = leafletRef.current;
    const layer = grillaLayerRef.current;
    if (!L || !layer) return;

    layer.clearLayers();
    if (!mostrarGrilla) return;

    for (const c of celdas) {
      const [lon, lat] = c.geometry.coordinates;
      const { riesgo, indice, nivel } = c.properties;
      const color = COLOR_NIVEL[nivel] ?? "#22c55e";
      const opacity = Math.min(0.55, 0.14 + riesgo * 0.45);

      L.circle([lat, lon], {
        radius: 85,
        color: "transparent",
        fillColor: color,
        fillOpacity: opacity,
        interactive: true,
      })
        .bindPopup(
          `<div style="font-size:12px">
            <strong>Celda 150 m · ${nivel}</strong><br/>
            Índice de riesgo: <b>${indice}</b> / 100<br/>
            <span style="color:#94a3b8">Datos simulados agregados</span>
          </div>`
        )
        .addTo(layer);
    }
  }, [celdas, mostrarGrilla]);

  // Renderizar calles con riesgo
  useEffect(() => {
    const L = leafletRef.current;
    const layer = callesLayerRef.current;
    if (!L || !layer) return;

    layer.clearLayers();
    if (!mostrarCalles) return;

    for (const s of calles) {
      const latlngs = s.geometry.coordinates.map(
        ([lon, lat]) => [lat, lon] as [number, number]
      );
      const { nombre, riesgo, nivel, longitud_m } = s.properties;
      const color = COLOR_NIVEL[nivel] ?? "#eab308";

      L.polyline(latlngs, {
        color,
        weight: nivel === "Crítico" ? 4.5 : nivel === "Alto" ? 3.5 : 2.5,
        opacity: nivel === "Crítico" ? 0.85 : nivel === "Alto" ? 0.7 : 0.5,
      })
        .bindTooltip(
          `${nombre ?? "Calle sin nombre"} · ${nivel} (${Math.round(riesgo * 100)}%) · ${longitud_m} m`,
          { sticky: true }
        )
        .addTo(layer);
    }
  }, [calles, mostrarCalles]);

  // Renderizar rutas comparadas
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = rutasLayerRef.current;
    if (!L || !map || !layer) return;

    layer.clearLayers();
    if (rutas.length === 0) return;

    const bounds = L.latLngBounds([]);

    // Dibujar primero la más rápida y encima la más segura (o la enfocada arriba)
    const ordenadas = [...rutas].sort((a, b) => {
      if (rutaEnfocada) {
        if (a.properties.tipo === rutaEnfocada) return 1;
        if (b.properties.tipo === rutaEnfocada) return -1;
      }
      return a.properties.tipo === "mas_rapida" ? -1 : 1;
    });

    for (const r of ordenadas) {
      const latlngs = r.geometry.coordinates.map(
        ([lon, lat]) => [lat, lon] as [number, number]
      );
      for (const ll of latlngs) bounds.extend(ll);

      const esSegura = r.properties.tipo === "mas_segura";
      const dimmed = rutaEnfocada !== null && rutaEnfocada !== r.properties.tipo;

      // Halo oscuro para que destaque sobre calles con riesgo
      L.polyline(latlngs, {
        color: "#020617",
        weight: esSegura ? 10 : 8,
        opacity: dimmed ? 0.2 : 0.65,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(layer);

      L.polyline(latlngs, {
        color: esSegura ? "#10b981" : "#60a5fa",
        weight: esSegura ? 6 : 4.5,
        opacity: dimmed ? 0.35 : 0.96,
        dashArray: esSegura ? undefined : "10 8",
        lineCap: "round",
        lineJoin: "round",
      })
        .bindPopup(
          `<div style="font-size:12px">
            <strong>${esSegura ? "Ruta más segura" : "Ruta más rápida"}</strong><br/>
            Distancia: <b>${r.properties.distancia_m} m</b> (${r.properties.duracion_min} min)<br/>
            Índice de riesgo: <b>${r.properties.indice_riesgo}</b> (${r.properties.nivel_maximo})<br/>
            Metros en riesgo alto: <b>${r.properties.metros_riesgo_alto} m</b>
          </div>`
        )
        .addTo(layer);
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
    }
  }, [rutas, rutaEnfocada]);

  // Renderizar marcadores A y B arrastrables
  useEffect(() => {
    const L = leafletRef.current;
    const layer = markersLayerRef.current;
    if (!L || !layer) return;

    layer.clearLayers();

    if (origen) {
      const iconA = L.divIcon({
        className: "",
        html: `<div class="kamino-marker kamino-marker-a">A</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const mA = L.marker([origen.lat, origen.lon], {
        icon: iconA,
        draggable: true,
      })
        .bindTooltip("Origen (A) — arrastrá para mover", { direction: "top" })
        .addTo(layer);
      mA.on("dragend", () => {
        const p = mA.getLatLng();
        onDragOrigenRef.current({
          lat: Number(p.lat.toFixed(6)),
          lon: Number(p.lng.toFixed(6)),
        });
      });
    }

    if (destino) {
      const iconB = L.divIcon({
        className: "",
        html: `<div class="kamino-marker kamino-marker-b">B</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const mB = L.marker([destino.lat, destino.lon], {
        icon: iconB,
        draggable: true,
      })
        .bindTooltip("Destino (B) — arrastrá para mover", { direction: "top" })
        .addTo(layer);
      mB.on("dragend", () => {
        const p = mB.getLatLng();
        onDragDestinoRef.current({
          lat: Number(p.lat.toFixed(6)),
          lon: Number(p.lng.toFixed(6)),
        });
      });
    }
  }, [origen, destino]);

  return <div ref={containerRef} className="map-canvas" />;
}
