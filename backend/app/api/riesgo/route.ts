import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { riesgoQuerySchema } from "@/lib/validacion";

export const dynamic = "force-dynamic";

interface CeldaRow {
  lon: number;
  lat: number;
  riesgo: number;
  nivel: string;
}

interface ContextoRow {
  dia: number;
  franja: number;
  riesgo_calculado_al: string | null;
}

interface CalleRow {
  id: string;
  nombre: string | null;
  riesgo: number;
  nivel: string;
  longitud_m: number;
  geom: Record<string, unknown>;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = riesgoQuerySchema.safeParse({
    oeste: sp.get("oeste") ?? undefined,
    sur: sp.get("sur") ?? undefined,
    este: sp.get("este") ?? undefined,
    norte: sp.get("norte") ?? undefined,
    momento: sp.get("momento") ?? undefined,
    incluir_calles: sp.get("incluir_calles") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "PARAMETROS_INVALIDOS",
        detalles: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { oeste, sur, este, norte, momento, incluir_calles } = parsed.data;

  try {
    const [ctxRes, celdasRes] = await Promise.all([
      query<ContextoRow>(
        `SELECT kamino.dia_de($1::timestamptz AT TIME ZONE 'America/Argentina/La_Rioja') AS dia,
                kamino.franja_de($1::timestamptz AT TIME ZONE 'America/Argentina/La_Rioja') AS franja,
                (SELECT max(calculado_al) FROM kamino.riesgo_arista) AS riesgo_calculado_al`,
        [momento]
      ),
      query<CeldaRow>(
        `SELECT lon, lat, riesgo, nivel
         FROM kamino.grilla_riesgo($1::timestamptz, $2, $3, $4, $5)`,
        [momento, oeste, sur, este, norte]
      ),
    ]);

    const ctx = ctxRes.rows[0];

    let calles: {
      type: "FeatureCollection";
      features: Array<{
        type: "Feature";
        geometry: Record<string, unknown>;
        properties: {
          id: string;
          nombre: string | null;
          riesgo: number;
          nivel: string;
          longitud_m: number;
        };
      }>;
    } | null = null;

    if (incluir_calles && ctx) {
      const callesRes = await query<CalleRow>(
        `SELECT a.id::text AS id,
                a.nombre,
                r.riesgo::float AS riesgo,
                kamino.nivel(r.riesgo) AS nivel,
                round(a.longitud_m)::float AS longitud_m,
                ST_AsGeoJSON(a.geom, 6)::jsonb AS geom
         FROM kamino.riesgo_arista r
         JOIN kamino.vial_arista a ON a.id = r.arista_id
         WHERE r.dia = $1
           AND r.franja = $2
           AND r.riesgo >= 0.15
           AND a.geom && ST_MakeEnvelope($3, $4, $5, $6, 4326)
         ORDER BY r.riesgo DESC
         LIMIT 2500`,
        [ctx.dia, ctx.franja, oeste, sur, este, norte]
      );

      calles = {
        type: "FeatureCollection",
        features: callesRes.rows.map((row) => ({
          type: "Feature",
          geometry: row.geom,
          properties: {
            id: row.id,
            nombre: row.nombre,
            riesgo: Number(row.riesgo.toFixed(4)),
            nivel: row.nivel,
            longitud_m: row.longitud_m,
          },
        })),
      };
    }

    const features = celdasRes.rows.map((c) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: [c.lon, c.lat],
      },
      properties: {
        riesgo: Number(c.riesgo.toFixed(4)),
        indice: Number((c.riesgo * 100).toFixed(1)),
        nivel: c.nivel,
      },
    }));

    return NextResponse.json({
      type: "FeatureCollection",
      contexto: {
        momento,
        dia: ctx?.dia ?? null,
        franja: ctx?.franja ?? null,
        riesgo_calculado_al: ctx?.riesgo_calculado_al ?? null,
        aviso: "Los incidentes incluidos son simulados.",
      },
      resumen: {
        total_celdas: features.length,
        critico: features.filter((f) => f.properties.nivel === "Crítico").length,
        alto: features.filter((f) => f.properties.nivel === "Alto").length,
        medio: features.filter((f) => f.properties.nivel === "Medio").length,
        bajo: features.filter((f) => f.properties.nivel === "Bajo").length,
      },
      features,
      ...(calles ? { calles } : {}),
    });
  } catch (err) {
    console.error("Error en GET /api/riesgo:", err);
    return NextResponse.json(
      {
        error: "ERROR_BASE_DE_DATOS",
        mensaje: "No se pudo consultar la grilla de riesgo.",
      },
      { status: 500 }
    );
  }
}
