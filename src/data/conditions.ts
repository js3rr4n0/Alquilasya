import type { ConditionKey, ConditionStatus } from "./types";

export type ConditionMeta = {
  label: string;
  question: string;
  /** Wording of each status in the owner's form. */
  options: Record<ConditionStatus, string>;
  /** Default sentence when the owner picks a status without writing more. */
  defaults: Record<ConditionStatus, string>;
};

export const CONDITIONS: Record<ConditionKey, ConditionMeta> = {
  amueblado: {
    label: "Amueblado",
    question: "¿Viene amueblado?",
    options: { si: "Amueblado", parcial: "Semiamueblado", no: "Sin amueblar" },
    defaults: { si: "Amueblado", parcial: "Semiamueblado", no: "Sin amueblar" },
  },
  mascotas: {
    label: "Mascotas",
    question: "¿Aceptas mascotas?",
    options: { si: "Sí", parcial: "Con condiciones", no: "No" },
    defaults: { si: "Sí", parcial: "Con condiciones", no: "No" },
  },
  invitados: {
    label: "Invitados",
    question: "¿Pueden quedarse invitados a dormir?",
    options: { si: "Sí", parcial: "Con límite", no: "No" },
    defaults: { si: "Sí", parcial: "Con límite", no: "No" },
  },
  fumar: {
    label: "Fumar",
    question: "¿Se puede fumar?",
    options: { si: "Sí", parcial: "Solo exteriores", no: "No" },
    defaults: { si: "Sí", parcial: "Solo exteriores", no: "No" },
  },
  negocio: {
    label: "Uso comercial",
    question: "¿Se puede trabajar o tener un negocio?",
    options: { si: "Sí, con clientes", parcial: "Oficina en casa", no: "Solo vivienda" },
    defaults: { si: "Sí, con clientes", parcial: "Oficina en casa", no: "No" },
  },
  eventos: {
    label: "Fiestas y eventos",
    question: "¿Se permiten reuniones o fiestas?",
    options: { si: "Sí", parcial: "Reuniones pequeñas", no: "No" },
    defaults: { si: "Sí", parcial: "Reuniones pequeñas", no: "No" },
  },
  ninos: {
    label: "Niños",
    question: "¿Es apta para niños?",
    options: { si: "Sí", parcial: "Con supervisión", no: "No ideal" },
    defaults: { si: "Sí", parcial: "Con supervisión", no: "No ideal" },
  },
  silencio: {
    label: "Horas de silencio",
    question: "¿Hay horario de silencio?",
    options: { si: "Sin horario", parcial: "Con horario", no: "Estricto" },
    defaults: { si: "Sin horario", parcial: "22:00 – 7:00", no: "21:00 – 8:00" },
  },
  estacionamiento: {
    label: "Estacionamiento",
    question: "¿Hay estacionamiento?",
    options: { si: "Sí", parcial: "En la calle", no: "No" },
    defaults: { si: "1 vehículo", parcial: "En la calle", no: "No" },
  },
  accesibilidad: {
    label: "Accesibilidad",
    question: "¿Se puede llegar sin escalones?",
    options: { si: "Sí", parcial: "En parte", no: "No" },
    defaults: { si: "Sin escalones", parcial: "En parte", no: "Con escaleras" },
  },
  subarriendo: {
    label: "Subarrendar",
    question: "¿Se puede subarrendar?",
    options: { si: "Sí", parcial: "Con permiso", no: "No" },
    defaults: { si: "Sí", parcial: "Con permiso", no: "No" },
  },
  ascensor: {
    label: "Ascensor",
    question: "¿El edificio tiene ascensor?",
    options: { si: "Sí", parcial: "Sí", no: "No" },
    defaults: { si: "Sí", parcial: "Sí", no: "No" },
  },
};

/** Una respuesta cerrada: lo que se ve en la ficha (value) y su marca (status). */
export type ConditionChoice = { status: ConditionStatus; value: string };

/**
 * Opciones cerradas para anuncios nuevos o editados. Ya no hay «(*Con condiciones)»
 * con texto libre. Las «Horas de silencio» se responden con un horario o «No aplica».
 */
export const CONDITION_CHOICES: Record<ConditionKey, ConditionChoice[]> = {
  amueblado: [
    { status: "si", value: "Amueblado" },
    { status: "parcial", value: "Semiamueblado" },
    { status: "no", value: "Sin amueblar" },
  ],
  mascotas: [
    { status: "no", value: "No" },
    { status: "parcial", value: "Solo gatos" },
    { status: "parcial", value: "Perros pequeños" },
    { status: "si", value: "Sí" },
  ],
  invitados: [
    { status: "si", value: "Sí" },
    { status: "parcial", value: "Con límite" },
    { status: "no", value: "No" },
  ],
  fumar: [
    { status: "si", value: "Sí" },
    { status: "parcial", value: "Solo exteriores" },
    { status: "no", value: "No" },
  ],
  negocio: [
    { status: "si", value: "Sí, con clientes" },
    { status: "parcial", value: "Oficina en casa" },
    { status: "no", value: "Solo vivienda" },
  ],
  eventos: [
    { status: "si", value: "Sí" },
    { status: "parcial", value: "Reuniones pequeñas" },
    { status: "no", value: "No" },
  ],
  ninos: [
    { status: "si", value: "Sí" },
    { status: "no", value: "No" },
  ],
  // El horario se escribe aparte (ver QUIET_HOURS); «No aplica» si no hay.
  silencio: [{ status: "si", value: "No aplica" }],
  estacionamiento: [
    { status: "si", value: "Sí" },
    { status: "parcial", value: "En la calle" },
    { status: "no", value: "No" },
  ],
  accesibilidad: [
    { status: "si", value: "Sin escalones" },
    { status: "parcial", value: "En parte" },
    { status: "no", value: "Con escaleras" },
  ],
  subarriendo: [
    { status: "si", value: "Sí" },
    { status: "parcial", value: "Con permiso" },
    { status: "no", value: "No" },
  ],
  ascensor: [
    { status: "si", value: "Sí" },
    { status: "no", value: "No" },
  ],
};

/** Horario de silencio: «22:00 a 07:00». */
export const QUIET_HOURS = /^([01]\d|2[0-3]):[0-5]\d a ([01]\d|2[0-3]):[0-5]\d$/;

/** ¿Esta respuesta es una de las opciones cerradas? */
export function isClosedChoice(key: ConditionKey, status: ConditionStatus, value: string) {
  if (key === "silencio" && status === "parcial" && QUIET_HOURS.test(value)) return true;
  return CONDITION_CHOICES[key].some((c) => c.status === status && c.value === value);
}

/** ¿Se pregunta esta condición para este tipo de inmueble? */
export const asksCondition = (key: ConditionKey, type: string) => key !== "ascensor" || type === "Apartamento";

/**
 * Texto que se muestra de una condición. Las viejas con «Con condiciones» se ven de
 * forma neutra, sin presentarlas como algo raro.
 */
export function conditionText(value: string) {
  return /^con condiciones$/i.test(value.trim()) ? "Consultar con el dueño" : value;
}

export const CONDITION_ORDER: ConditionKey[] = [
  "amueblado",
  "mascotas",
  "invitados",
  "fumar",
  "negocio",
  "eventos",
  "ninos",
  "silencio",
  "estacionamiento",
  "accesibilidad",
  "subarriendo",
];

/** Filters exposed to renters in Explore. */
export const CONDITION_FILTERS: { key: ConditionKey; label: string; accept: ConditionStatus[] }[] =
  [
    { key: "amueblado", label: "Amueblado", accept: ["si"] },
    { key: "mascotas", label: "Acepta mascotas", accept: ["si", "parcial"] },
    { key: "invitados", label: "Invitados a dormir", accept: ["si", "parcial"] },
    { key: "fumar", label: "Se puede fumar", accept: ["si", "parcial"] },
    { key: "negocio", label: "Trabajar o negocio", accept: ["si", "parcial"] },
    { key: "eventos", label: "Reuniones", accept: ["si", "parcial"] },
    { key: "ninos", label: "Apta para niños", accept: ["si"] },
  ];
