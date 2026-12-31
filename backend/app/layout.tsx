import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kamino · La Rioja Capital — Riesgo urbano y ruteo peatonal",
  description:
    "Visor interactivo de riesgo urbano y comparación de rutas peatonales en La Rioja Capital (incidentes simulados).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
