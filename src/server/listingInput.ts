import { z } from "zod";
import { CONDITION_ORDER } from "../data/conditions";
import { PROPERTY_TYPES } from "../data/property";
import type { PropertyType } from "../data/types";
import type { Floor } from "../data/types";
import type { DurationKey } from "../lib/durations";
import { MAX_PHOTOS, MIN_PHOTOS, normalizeWhatsapp, rentMessage, rentOutOfRange, whatsappMessage } from "../lib/listingRules";

/**
 * Validación de lo que llega desde el formulario de publicar. Sin acceso a la base:
 * así se puede probar sola (ver listingInput.test.ts).
 */

/** Error que se puede mostrar tal cual a quien envía el formulario. */
export class InputError extends Error {}


const text = (max: number) => z.string().trim().max(max);

/** Solo fotos subidas por quien publica (Vercel Blob). No se aceptan fotos de muestra. */
const photo = z
  .string()
  .max(600)
  .refine(
    (v) => /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/[^\s]+$/i.test(v),
    "Usa fotos subidas desde tu dispositivo",
  );

const ROOM_TYPES = [
  "sala",
  "comedor",
  "cocina",
  "dormitorio",
  "bano",
  "estudio",
  "terraza",
  "balcon",
  "jardin",
  "patio",
  "piscina",
  "lavanderia",
  "cochera",
  "pasillo",
  "muelle",
  "bodega",
] as const;

const room = z.object({
  id: text(40).min(1),
  type: z.enum(ROOM_TYPES),
  name: text(60).min(1),
  x: z.number().min(0).max(1000),
  y: z.number().min(0).max(1000),
  w: z.number().positive().max(1000),
  h: z.number().positive().max(1000),
  photos: z.array(photo).max(12),
  features: z.array(text(60)).max(20).optional(),
  view: z.object({ label: text(120), photo: photo.optional() }).optional(),
  note: text(300).optional(),
});

const floor = z.object({
  id: text(40).min(1),
  name: text(60).min(1),
  width: z.number().positive().max(1000),
  height: z.number().positive().max(1000),
  rooms: z.array(room).min(1).max(40),
});

const price = z.number().min(1).max(100000);

const yesNo = z.boolean().optional();
const extra = z.object({
  requisitos: z
    .object({ solvenciaPnc: yesNo, antecedentes: yesNo, constanciaSalarial: yesNo, fiador: yesNo })
    .optional(),
  cuota: z
    .discriminatedUnion("tipo", [
      z.object({ tipo: z.literal("incluida") }),
      z.object({ tipo: z.literal("aparte"), monto: z.number().positive("Escribe el monto de la cuota").max(5000) }),
      z.object({ tipo: z.literal("no_hay") }),
    ])
    .optional(),
  cisterna: yesNo,
  parqueos: z.number().int().min(0).max(20).optional(),
});

export const listingInput = z.object({
  title: text(80).min(3, "Ponle un nombre a la propiedad"),
  type: z.enum(PROPERTY_TYPES as [PropertyType, ...PropertyType[]]),
  districtId: z.number().int().positive(),
  colonia: text(80).optional(),
  lat: z.number().min(12.9).max(14.6),
  lng: z.number().min(-90.3).max(-87.5),
  cover: z.union([photo, z.literal("")]),
  /** Fotos generales; la primera es la portada. Mínimo 4 en anuncios nuevos (ver finalizeListing). */
  photos: z.array(photo).max(MAX_PHOTOS, `Puedes subir hasta ${MAX_PHOTOS} fotos`).default([]),
  bedrooms: z.number().int().min(0).max(20),
  bathrooms: z.number().min(0).max(20),
  // Ya no se pide en el formulario: si llega vacío, se arma con la descripción.
  summary: text(200).optional().default(""),
  description: text(3000),
  prices: z
    .object({
      dia: price.optional(),
      semana: price.optional(),
      mes: price.optional(),
      seis: price.optional(),
      anio: price.optional(),
    })
    .refine((p) => Object.values(p).some((v) => v !== undefined), "Indica al menos un precio")
    .refine((p) => !rentOutOfRange(p), rentMessage),
  deposit: z.number().min(0).max(100000),
  /** m² que declara el dueño. Opcional y sin mínimo: si no lo sabe, queda vacío. */
  area: z.number().positive("El área debe ser mayor que cero").max(100_000).nullable().optional(),
  includes: z
    .array(z.object({ label: text(60).min(1), included: z.boolean(), note: text(120).optional() }))
    .max(20),
  conditions: z
    .array(
      z.object({
        key: z.enum(CONDITION_ORDER as [string, ...string[]]),
        status: z.enum(["si", "parcial", "no"]),
        value: text(60).min(1),
        detail: text(300).optional(),
      }),
    )
    .length(CONDITION_ORDER.length, "Responde las once condiciones"),
  rules: z.array(text(200).min(1)).max(20),
  // El plano ya no se crea ni se modifica: el servidor ignora lo que llegue y
  // conserva el del anuncio guardado (si lo tenía). Se acepta para no romper envíos viejos.
  floors: z.array(floor).max(4).optional(),
  extra: extra.optional(),
  availableFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  plan: z.enum(["gratis", "7d", "30d"]).default("gratis"),
  contact: z.object({
    name: text(80).min(2, "Escribe tu nombre"),
    // Formato de El Salvador; se guarda como «+503 7123 4567».
    whatsapp: z.string().transform((v, ctx) => {
      const n = normalizeWhatsapp(v);
      if (!n) ctx.addIssue({ code: "custom", message: whatsappMessage });
      return n ?? "";
    }),
    /** Mostrar en la ficha el botón «Escribir por WhatsApp» (quien busca no necesita cuenta). */
    showWhatsapp: z.boolean().default(false),
    email: z.union([z.string().email("Correo inválido").max(255), z.literal("")]).optional(),
  }),
});

export type ListingInput = z.infer<typeof listingInput>;



/* ——— Reglas que dependen del anuncio guardado (al editar) ——— */

const hasPlan = (floors: { rooms: unknown[] }[] | undefined) => Boolean(floors?.some((f) => f.rooms.length > 0));

/** Lo guardado de un anuncio que importa al editarlo. */
export type Previous = {
  floors?: Floor[];
  cover?: string;
  prices?: Partial<Record<DurationKey, number>>;
};

/**
 * Aplica lo que no se puede validar solo con Zod porque depende de si el anuncio es
 * nuevo o ya existía:
 * - El plano: nunca se crea ni se cambia. Un anuncio que ya lo tenía lo conserva tal cual.
 * - Las fotos: mínimo 4 en anuncios sin plano. Los que ya tenían plano llevan sus fotos
 *   dentro de cada espacio y no se les exige.
 */
export function finalizeListing(input: ListingInput, previous: Previous | null) {
  const floors: Floor[] = previous?.floors && hasPlan(previous.floors) ? previous.floors : [];
  const legacyPlan = hasPlan(floors);
  const photos = [...new Set(input.photos)];
  if (!legacyPlan && photos.length < MIN_PHOTOS) {
    throw new InputError(
      `Sube al menos ${MIN_PHOTOS} fotos de la propiedad (llevas ${photos.length}).`,
    );
  }
  // La portada es la primera foto; sin galería (anuncios viejos), la que ya tenía.
  const cover = photos[0] ?? (input.cover || previous?.cover || "");
  return { floors, photos, cover };
}
