/**
 * Reglas de publicación que comparten el formulario y el servidor.
 * Todo lo ajustable está aquí, en constantes con nombre.
 */
import type { DurationKey } from "./durations";

/** Renta mensual aceptada (USD). Fuera de este rango, el servidor rechaza el anuncio. */
export const RENT_MIN = 50;
export const RENT_MAX = 15_000;

/** Plazos que se cobran por mes: a estos se les aplica el rango de renta. */
export const MONTHLY_DURATIONS: DurationKey[] = ["mes", "seis", "anio"];

/**
 * Plazos cortos que ya no se ofrecen para anuncios nuevos. Los anuncios que ya los
 * tenían los conservan; nadie puede agregarlos de nuevo.
 */
export const RETIRED_DURATIONS: DurationKey[] = ["dia", "semana"];

/** Fotos mínimas para publicar un anuncio nuevo, y máximas por anuncio. */
export const MIN_PHOTOS = 4;
export const MAX_PHOTOS = 24;

/** Precio por m² al mes a partir del cual el formulario pide revisar (no bloquea). */
export const PRICE_PER_M2_WARNING = 40;

export const rentMessage = `La renta mensual debe estar entre $${RENT_MIN} y $${RENT_MAX.toLocaleString("en-US")}.`;

/** Renta mensual de referencia: la de 1 mes, o si no se ofrece, la de 6 meses o la de 1 año. */
export function monthlyRent(prices: Partial<Record<DurationKey, number>>): number | null {
  for (const k of MONTHLY_DURATIONS) {
    const v = prices[k];
    if (typeof v === "number" && v > 0) return v;
  }
  return null;
}

/** ¿Alguna renta mensual queda fuera del rango aceptado? */
export function rentOutOfRange(prices: Partial<Record<DurationKey, number>>): boolean {
  return MONTHLY_DURATIONS.some((k) => {
    const v = prices[k];
    return typeof v === "number" && (v < RENT_MIN || v > RENT_MAX);
  });
}

/** Precio por m² al mes, solo si el dueño escribió el área. */
export function pricePerM2(prices: Partial<Record<DurationKey, number>>, area: number | null | undefined) {
  const rent = monthlyRent(prices);
  if (!rent || !area || area <= 0) return null;
  return rent / area;
}

/** ¿El precio por m² es poco común? Solo avisa; el dueño puede confirmar y publicar. */
export function unusualPricePerM2(prices: Partial<Record<DurationKey, number>>, area: number | null | undefined) {
  const v = pricePerM2(prices, area);
  return v !== null && v > PRICE_PER_M2_WARNING;
}

/**
 * WhatsApp de El Salvador: 8 dígitos que empiezan con 2, 6 o 7, con o sin +503.
 * Devuelve «+503 7123 4567», o null si no es válido.
 */
export function normalizeWhatsapp(raw: string): string | null {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("503")) digits = digits.slice(3);
  if (!/^[267]\d{7}$/.test(digits)) return null;
  return `+503 ${digits.slice(0, 4)} ${digits.slice(4)}`;
}

export const whatsappMessage = "Escribe un WhatsApp de El Salvador: 8 dígitos que empiecen con 2, 6 o 7 (ej.: 7123 4567).";
