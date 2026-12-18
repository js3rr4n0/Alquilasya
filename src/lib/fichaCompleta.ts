/**
 * Insignia «Ficha completa»: se gana llenando la información extra opcional.
 * La regla está en una sola constante para poder ajustarla sin tocar nada más.
 * Los anuncios con la insignia salen antes en /explorar, como criterio secundario
 * (nunca por encima de los filtros ni de los destacados pagados).
 */
import type { ListingExtra, RequisitoKey } from "../data/types";

export const REQUISITOS: { key: RequisitoKey; label: string }[] = [
  { key: "solvenciaPnc", label: "Solvencia de la PNC" },
  { key: "antecedentes", label: "Antecedentes penales" },
  { key: "constanciaSalarial", label: "Constancia salarial" },
  { key: "fiador", label: "Fiador" },
];

/** Qué hay que responder para ganar la insignia. Quita o agrega campos aquí. */
export const FICHA_COMPLETA = {
  /** Los cuatro requisitos respondidos (Sí o No). */
  requisitos: REQUISITOS.map((r) => r.key),
  cuota: true,
  cisterna: true,
  parqueos: true,
  area: true,
} as const;

/** Lo que falta para la insignia, en palabras de quien publica. Vacío = la gana. */
export function fichaFaltantes(extra: ListingExtra | undefined, area: number | null | undefined): string[] {
  const missing: string[] = [];
  const req = extra?.requisitos ?? {};
  if (FICHA_COMPLETA.requisitos.some((k) => typeof req[k] !== "boolean")) missing.push("los requisitos que pides");
  if (FICHA_COMPLETA.cuota && !extra?.cuota) missing.push("la cuota de vigilancia o mantenimiento");
  if (FICHA_COMPLETA.cisterna && typeof extra?.cisterna !== "boolean") missing.push("si hay cisterna");
  if (FICHA_COMPLETA.parqueos && typeof extra?.parqueos !== "number") missing.push("el número de parqueos");
  if (FICHA_COMPLETA.area && !(area && area > 0)) missing.push("el área en m²");
  return missing;
}

export const fichaCompleta = (extra: ListingExtra | undefined, area: number | null | undefined) =>
  fichaFaltantes(extra, area).length === 0;
