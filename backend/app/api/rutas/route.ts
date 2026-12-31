import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  mapearErrorRuteo,
  rutasBodySchema,
  rutasQuerySchema,
} from "@/lib/validacion";

export const dynamic = "force-dynamic";

async function calcularRutas(
  oLon: number,
  oLat: number,
  dLon: number,
  dLat: number,
  momento: string
) {
  const t0 = Date.now();
  const res = await query<{ resultado: Record<string, unknown> }>(
    `SELECT kamino.comparar_rutas($1, $2, $3, $4, $5::timestamptz) AS resultado`,
    [oLon, oLat, dLon, dLat, momento]
  );
  const latenciaMs = Date.now() - t0;
  const resultado = res.rows[0]?.resultado;
  return NextResponse.json({
    ...resultado,
    latencia_ms: latenciaMs,
  });
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const parsed = rutasQuerySchema.safeParse({
    o_lon: sp.get("o_lon"),
    o_lat: sp.get("o_lat"),
    d_lon: sp.get("d_lon"),
    d_lat: sp.get("d_lat"),
    momento: sp.get("momento") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "PARAMETROS_INVALIDOS",
        mensaje:
          "Indicá o_lon, o_lat, d_lon y d_lat válidos (y opcionalmente momento ISO-8601).",
        detalles: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { o_lon, o_lat, d_lon, d_lat, momento } = parsed.data;
  try {
    return await calcularRutas(o_lon, o_lat, d_lon, d_lat, momento);
  } catch (err) {
    const mapped = mapearErrorRuteo(err);
    if (mapped.status >= 500) console.error("Error en GET /api/rutas:", err);
    return NextResponse.json(
      { error: mapped.codigo, mensaje: mapped.mensaje },
      { status: mapped.status }
    );
  }
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "JSON_INVALIDO", mensaje: "El cuerpo debe ser JSON válido." },
      { status: 400 }
    );
  }

  const parsed = rutasBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "PARAMETROS_INVALIDOS",
        mensaje: "Cuerpo inválido. Esperado: { origen: {lon,lat}, destino: {lon,lat}, momento? }.",
        detalles: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { origen, destino, momento } = parsed.data;
  try {
    return await calcularRutas(
      origen.lon,
      origen.lat,
      destino.lon,
      destino.lat,
      momento
    );
  } catch (err) {
    const mapped = mapearErrorRuteo(err);
    if (mapped.status >= 500) console.error("Error en POST /api/rutas:", err);
    return NextResponse.json(
      { error: mapped.codigo, mensaje: mapped.mensaje },
      { status: mapped.status }
    );
  }
}
