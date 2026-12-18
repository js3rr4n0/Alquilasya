import type { Metadata } from "next";
import { Suspense } from "react";
import { hasDatabase } from "@/lib/db";
import { searchListings, searchParams as searchSchema } from "@/server/search";
import { Explore, type ExploreInitial } from "@/views/Explore";

export const metadata: Metadata = {
  title: "Explorar alquileres",
  description: "Compara alquileres en El Salvador por costo total, zona, duración y condiciones.",
  alternates: { canonical: "/explorar" },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * La primera página de resultados se arma en el servidor: llega en el HTML, así la ven
 * Google y los celulares lentos sin esperar a que cargue JavaScript. Después, cada
 * filtro que se toque se pide desde el navegador como antes.
 */
async function firstPage(raw: Record<string, string | string[] | undefined>): Promise<ExploreInitial | null> {
  if (!hasDatabase()) return null;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const plazo = ["mes", "seis", "anio"].includes(one(raw.plazo) ?? "") ? one(raw.plazo)! : "mes";
  const zona = one(raw.zona) ?? "";
  // La misma consulta (y en el mismo orden) que arma Explore en el navegador.
  const q = new URLSearchParams({ plazo, solo: "1", orden: "recientes" });
  if (zona) q.set("zona", zona);
  const parsed = searchSchema.safeParse({ ...Object.fromEntries(q), mapa: "1" });
  if (!parsed.success) return null;
  try {
    const [found, any] = await Promise.all([
      searchListings(parsed.data),
      searchListings(searchSchema.parse({ solo: "0", limite: "1" })),
    ]);
    return {
      query: q.toString(),
      results: found.results,
      points: found.points ?? [],
      total: found.total,
      pages: found.pages,
      anyPublished: any.total > 0,
    };
  } catch (error) {
    console.error("explorar (servidor)", error);
    return null;
  }
}

export default async function Page({ searchParams }: Props) {
  const initial = await firstPage(await searchParams);
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <Explore initial={initial} />
    </Suspense>
  );
}
