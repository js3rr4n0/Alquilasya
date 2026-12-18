/** Datos de prueba: un anuncio mínimo válido tal como lo envía el formulario. */
import { CONDITION_CHOICES, CONDITION_ORDER } from "../../data/conditions";

const BLOB = "https://abc123.public.blob.vercel-storage.com/anuncios/1/foto";

export const photos = (n: number) => Array.from({ length: n }, (_, i) => `${BLOB}-${i + 1}.jpg`);

export function newListing(over: Record<string, unknown> = {}) {
  return {
    title: "Casa con jardín en Santa Tecla",
    type: "Casa",
    districtId: 1,
    lat: 13.67,
    lng: -89.28,
    cover: "",
    description: "Casa fresca y tranquila.",
    prices: { mes: 450 },
    deposit: 450,
    bedrooms: 2,
    bathrooms: 1,
    photos: photos(4),
    includes: [],
    // Respuestas cerradas válidas: la primera opción de cada condición.
    conditions: CONDITION_ORDER.map((key) => ({ key, ...CONDITION_CHOICES[key][0] })),
    rules: [],
    availableFrom: "2027-01-01",
    contact: { name: "Marta", whatsapp: "7123 4567", email: "" },
    ...over,
  };
}

/** Plano de un anuncio publicado antes de que se quitara del formulario. */
export const legacyFloors = [
  {
    id: "pb",
    name: "Planta",
    width: 10,
    height: 8,
    rooms: [{ id: "s1", type: "sala" as const, name: "Sala", x: 0, y: 0, w: 4, h: 4, photos: [`${BLOB}-sala.jpg`] }],
  },
];
