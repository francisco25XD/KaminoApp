import { z } from "zod";

export const LA_RIOJA_BBOX = {
  oeste: -66.92,
  sur: -29.5,
  este: -66.78,
  norte: -29.37,
} as const;

export const LA_RIOJA_CENTRO = {
  lat: -29.4135,
  lon: -66.8565,
} as const;

const lonSchema = z.coerce.number().finite().min(-180).max(180);
const latSchema = z.coerce.number().finite().min(-90).max(90);

const momentoSchema = z
  .string()
  .optional()
  .transform((val) => {
    if (!val || val.trim() === "") return new Date().toISOString();
    return val.trim();
  })
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: "El parámetro 'momento' debe ser una fecha/hora ISO-8601 válida",
  });

export const riesgoQuerySchema = z
  .object({
    oeste: lonSchema.default(LA_RIOJA_BBOX.oeste),
    sur: latSchema.default(LA_RIOJA_BBOX.sur),
    este: lonSchema.default(LA_RIOJA_BBOX.este),
    norte: latSchema.default(LA_RIOJA_BBOX.norte),
    momento: momentoSchema,
    incluir_calles: z
      .enum(["true", "false", "1", "0"])
      .optional()
      .transform((v) => v === "true" || v === "1"),
  })
  .refine((d) => d.oeste < d.este, {
    message: "'oeste' debe ser menor que 'este'",
  })
  .refine((d) => d.sur < d.norte, {
    message: "'sur' debe ser menor que 'norte'",
  });

export const rutasQuerySchema = z.object({
  o_lon: lonSchema,
  o_lat: latSchema,
  d_lon: lonSchema,
  d_lat: latSchema,
  momento: momentoSchema,
});

export const rutasBodySchema = z.object({
  origen: z.object({
    lon: lonSchema,
    lat: latSchema,
  }),
  destino: z.object({
    lon: lonSchema,
    lat: latSchema,
  }),
  momento: momentoSchema,
});

const ERRORES_DOMINIO: Record<string, { status: number; mensaje: string }> = {
  ORIGEN_FUERA_DE_RED: {
    status: 422,
    mensaje:
      "El punto de origen está demasiado lejos de la red peatonal principal (> 300 m).",
  },
  DESTINO_FUERA_DE_RED: {
    status: 422,
    mensaje:
      "El punto de destino está demasiado lejos de la red peatonal principal (> 300 m).",
  },
  ORIGEN_Y_DESTINO_COINCIDEN: {
    status: 400,
    mensaje:
      "El origen y el destino caen en el mismo nodo. Elegí puntos más separados.",
  },
  SIN_RUTA: {
    status: 422,
    mensaje: "No se encontró un recorrido peatonal entre origen y destino.",
  },
};

export function mapearErrorRuteo(err: unknown): {
  status: number;
  codigo: string;
  mensaje: string;
} {
  const msg = err instanceof Error ? err.message : String(err);
  for (const [codigo, info] of Object.entries(ERRORES_DOMINIO)) {
    if (msg.includes(codigo)) {
      return { status: info.status, codigo, mensaje: info.mensaje };
    }
  }
  return {
    status: 500,
    codigo: "ERROR_INTERNO",
    mensaje: "No se pudo calcular la ruta en la base de datos.",
  };
}
