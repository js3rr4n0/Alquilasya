/** Datos de prueba: un anuncio mínimo válido tal como lo envía el formulario. */
import { CONDITION_ORDER } from "../../data/conditions";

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
    includes: [],
    conditions: CONDITION_ORDER.map((key) => ({ key, status: "no", value: "No" })),
    rules: [],
    floors: [{ id: "pb", name: "Planta", width: 10, height: 8, rooms: [{ id: "s1", type: "sala", name: "Sala", x: 0, y: 0, w: 4, h: 4, photos: [] }] }],
    availableFrom: "2027-01-01",
    contact: { name: "Marta", whatsapp: "7123 4567", email: "" },
    ...over,
  };
}
