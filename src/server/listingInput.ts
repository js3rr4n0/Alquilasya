import { z } from "zod";
import { CONDITION_ORDER } from "../data/conditions";
import { PROPERTY_TYPES } from "../data/property";
import type { PropertyType } from "../data/types";
import { rentMessage, rentOutOfRange } from "../lib/listingRules";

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

export const listingInput = z.object({
  title: text(80).min(3, "Ponle un nombre a la propiedad"),
  type: z.enum(PROPERTY_TYPES as [PropertyType, ...PropertyType[]]),
  districtId: z.number().int().positive(),
  colonia: text(80).optional(),
  lat: z.number().min(12.9).max(14.6),
  lng: z.number().min(-90.3).max(-87.5),
  cover: z.union([photo, z.literal("")]),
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
  floors: z.array(floor).min(1).max(4),
  availableFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  plan: z.enum(["gratis", "7d", "30d"]).default("gratis"),
  contact: z.object({
    name: text(80).min(2, "Escribe tu nombre"),
    whatsapp: z.string().regex(/^\+?[0-9\s\-]{8,20}$/, "Número de WhatsApp inválido"),
    email: z.union([z.string().email("Correo inválido").max(255), z.literal("")]).optional(),
  }),
});

export type ListingInput = z.infer<typeof listingInput>;

