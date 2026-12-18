import type { PropertyType } from "./types";

/** Tipos de inmueble que se pueden publicar, en el orden en que se ofrecen. */
export const PROPERTY_TYPES: PropertyType[] = [
  "Casa",
  "Apartamento",
  "Habitación",
  "Loft",
  "Cabaña",
  "Estudio",
  "Penthouse",
];

/** Cómo se nombra cada tipo dentro de una frase («Vi tu casa en…»). */
export const PROPERTY_NOUN: Record<PropertyType, string> = {
  Casa: "casa",
  Apartamento: "apartamento",
  Habitación: "habitación",
  Loft: "loft",
  Cabaña: "cabaña",
  Estudio: "estudio",
  Penthouse: "penthouse",
};

/** Etiqueta larga para el selector del formulario. */
export const PROPERTY_LABEL: Record<PropertyType, string> = {
  ...(Object.fromEntries(Object.keys(PROPERTY_NOUN).map((k) => [k, k])) as Record<PropertyType, string>),
  Habitación: "Habitación / cuarto compartido",
};
