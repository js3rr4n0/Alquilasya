"use client";

import dynamic from "next/dynamic";
import { ArrowLeft, ArrowRight, Check, ImagePlus, Loader2, Lock, Plus, Trash2, Wrench } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link, useNavigate, useSearchParams } from "@/lib/router";
import { ConditionsSheet } from "../components/ConditionsSheet";
import { PlanExplorer } from "../components/FloorPlan";
import { Button, buttonClass, Container, Eyebrow, Folio } from "../components/ui";
import { fieldClass } from "../components/WaitlistForm";
import {
  asksCondition,
  CONDITION_CHOICES,
  CONDITION_ORDER,
  CONDITIONS,
  conditionText,
  QUIET_HOURS,
} from "../data/conditions";
import { fichaFaltantes, REQUISITOS } from "../lib/fichaCompleta";
import type {
  Condition,
  ConditionStatus,
  ConditionKey,
  Floor,
  Included,
  ListingExtra,
  Listing,
  ListingReview,
  PropertyType,
} from "../data/types";
import { PROPERTY_LABEL, PROPERTY_NOUN, PROPERTY_TYPES } from "../data/property";
import { DURATIONS, type DurationKey } from "../lib/durations";
import {
  MAX_PHOTOS,
  MIN_PHOTOS,
  MONTHLY_DURATIONS,
  normalizeWhatsapp,
  RETIRED_DURATIONS,
  PRICE_PER_M2_WARNING,
  pricePerM2,
  RENT_MAX,
  RENT_MIN,
  rentMessage,
  rentOutOfRange,
  unusualPricePerM2,
  whatsappMessage,
} from "../lib/listingRules";
import { cx, isoDay, m2, money } from "../lib/format";
import { summaryFrom } from "../lib/summary";
import { departments, districtsOf, getDistrict, getMunicipality } from "../lib/geo";
import { track } from "../lib/track";
import { uploadPhoto } from "../lib/upload";
import { photoUrl } from "../lib/photos";
import { useStore } from "../lib/store";

type StepKey = "datos" | "plano" | "condiciones" | "precios" | "revisar";

const STEPS: { key: StepKey; n: string; label: string }[] = [
  { key: "datos", n: "01", label: "Datos básicos" },
  // La clave sigue siendo «plano» (enlaces y «Corregir» viejos); el paso ahora es de fotos.
  { key: "plano", n: "02", label: "Fotos" },
  { key: "condiciones", n: "03", label: "Condiciones y reglas" },
  { key: "precios", n: "04", label: "Plazos y precios" },
  { key: "revisar", n: "05", label: "Revisar y enviar" },
];

const TYPES: PropertyType[] = PROPERTY_TYPES;

const LocationPicker = dynamic(() => import("../components/LocationPicker"), {
  ssr: false,
  loading: () => <div className="h-[320px] animate-pulse rounded-card bg-arena-200 sm:h-[380px]" />,
});

/** Temas que distinguen un anuncio de AlquilasYa: lo que normalmente se descubre en la visita. */
const DESCRIPTION_TOPICS: [string, string][] = [
  ["Qué incluye el precio", "Incluye: "],
  ["Qué no incluye y cuánto cuesta", "No incluye: "],
  ["Agua", "Agua: "],
  ["Luz e internet", "Luz e internet: "],
  ["Seguridad", "Seguridad: "],
  ["Ruido y vecinos", "Ruido y vecinos: "],
  ["Qué hay cerca", "Cerca: "],
  ["Estado del inmueble", "Estado: "],
  ["Contrato y requisitos", "Contrato y requisitos: "],
];

/** Las condiciones empiezan sin responder (value vacío = sin responder). El ascensor solo se pregunta en apartamentos. */
const ALL_CONDITIONS: ConditionKey[] = [...CONDITION_ORDER, "ascensor"];
function starterConditions(): Condition[] {
  return ALL_CONDITIONS.map((key) => ({ key, status: "no" as ConditionStatus, value: "" }));
}

/** Completa una lista guardada con las condiciones que le falten (sin responder). */
function withAllConditions(list: Condition[]): Condition[] {
  return ALL_CONDITIONS.map((key) => list.find((c) => c.key === key) ?? { key, status: "no" as ConditionStatus, value: "" });
}

const DRAFT_KEY = "alquilasya.borrador.v1";

export function Publish() {
  const { user, authLoaded } = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const stepParam = params.get("paso") as StepKey | null;
  /** Id del anuncio que se está editando, si se llegó con `?editar=`. */
  const editing = params.get("editar");
  const [editState, setEditState] = useState<"none" | "loading" | "ready" | "missing">(
    editing ? "loading" : "none",
  );
  const step: StepKey = STEPS.some((s) => s.key === stepParam) ? stepParam! : "datos";
  const stepIndex = STEPS.findIndex((s) => s.key === step);
  /** Campo a corregir, si se llegó desde «Corregir» (`?campo=`). */
  const campo = params.get("campo");
  /** Lo que marcó el filtro al guardar, si el anuncio está en revisión. */
  const [review, setReview] = useState<ListingReview | null>(null);
  /** El borrador ya se leyó: antes de eso no se sabe qué pasos están completos. */
  const [hydrated, setHydrated] = useState(false);

  const [title, setTitle] = useState("");
  const [type, setType] = useState<PropertyType>("Casa");
  const [department, setDepartment] = useState("10");
  const [districtId, setDistrictId] = useState(0);
  const [colonia, setColonia] = useState("");
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  /** Fotos generales; la primera es la portada. */
  const [photos, setPhotos] = useState<string[]>([]);
  /** Cuántas fotos se están subiendo ahora. */
  const [uploading, setUploading] = useState(0);
  /** Habitaciones y baños: antes salían del plano; ahora los dice el dueño. */
  const [bedroomsText, setBedroomsText] = useState("");
  const [bathroomsText, setBathroomsText] = useState("");
  const [description, setDescription] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactWhatsapp, setContactWhatsapp] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  /** Botón «Escribir por WhatsApp» en la ficha (quien busca no necesita cuenta). */
  const [showWhatsapp, setShowWhatsapp] = useState(true);
  const [sending, setSending] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  /** Lo que falta en el paso actual al tocar «Siguiente». */
  const [stepProblems, setStepProblems] = useState<string[]>([]);
  const [availableFrom, setAvailableFrom] = useState(isoDay(new Date()));
  /** Área en m², tal como la escribe el dueño. Vacía = no la indicó (no se inventa ninguna). */
  const [areaText, setAreaText] = useState("");
  /** El dueño confirmó un precio por m² poco común (no bloquea, solo se pide revisar). */
  const [priceConfirmed, setPriceConfirmed] = useState(false);
  const [editContact, setEditContact] = useState(false);
  const [draftAt, setDraftAt] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  // Los datos de contacto parten de la cuenta; se pueden cambiar para este anuncio.
  useEffect(() => {
    if (!user) return;
    setContactName((v) => v || user.name);
    setContactWhatsapp((v) => v || (user.whatsapp ?? ""));
    setContactEmail((v) => v || user.email);
  }, [user]);
  /** Plano de un anuncio viejo: se conserva y se muestra, pero ya no se edita. */
  const [floors, setFloors] = useState<Floor[]>([]);
  const [conditions, setConditions] = useState<Condition[]>(starterConditions);
  const [rules, setRules] = useState<string[]>([]);
  /** Información extra opcional (cuenta para la insignia «Ficha completa»). */
  const [extra, setExtra] = useState<ListingExtra>({});
  /** «1 día» / «1 semana» de un anuncio viejo: se conservan tal cual, no se editan. */
  const [legacyShort, setLegacyShort] = useState<Partial<Record<DurationKey, number>>>({});
  const [newRule, setNewRule] = useState("");
  const [prices, setPrices] = useState<Partial<Record<DurationKey, number>>>({ mes: 0 });
  const [deposit, setDeposit] = useState(0);
  const [includes, setIncludes] = useState<Included[]>([
    { label: "Agua", included: false },
    { label: "Luz", included: false },
    { label: "Internet", included: false },
    { label: "Vigilancia o cuota de la colonia", included: false },
    { label: "Muebles", included: false },
    { label: "Parqueo", included: false },
  ]);

  /* ——— Borrador: nunca se pierde lo que ya se escribió (se guarda en este navegador) ——— */
  const draft = {
    title, type, department, districtId, colonia, point, photos, description, bedroomsText, bathroomsText,
    contactName, contactWhatsapp, contactEmail, showWhatsapp, conditions, extra, rules, prices, deposit, includes, availableFrom,
    areaText,
  };
  useEffect(() => {
    if (editing) return;
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Partial<typeof draft> & { savedAt?: string; cover?: string };
      if (d.title !== undefined) setTitle(d.title);
      if (d.type) setType(d.type);
      if (d.department) setDepartment(d.department);
      if (d.districtId) setDistrictId(d.districtId);
      if (d.colonia !== undefined) setColonia(d.colonia);
      if (d.point !== undefined) setPoint(d.point);
      // Borradores de antes guardaban solo la foto principal.
      if (d.photos?.length) setPhotos(d.photos);
      else if (d.cover) setPhotos([d.cover]);
      if (d.bedroomsText !== undefined) setBedroomsText(d.bedroomsText);
      if (d.bathroomsText !== undefined) setBathroomsText(d.bathroomsText);
      if (d.description !== undefined) setDescription(d.description);
      if (d.contactName) setContactName(d.contactName);
      if (d.contactWhatsapp) setContactWhatsapp(d.contactWhatsapp);
      if (d.contactEmail) setContactEmail(d.contactEmail);
      if (typeof d.showWhatsapp === "boolean") setShowWhatsapp(d.showWhatsapp);
      if (d.conditions?.length) setConditions(withAllConditions(d.conditions));
      if (d.extra) setExtra(d.extra);
      if (d.rules) setRules(d.rules);
      // Los plazos cortos ya no se ofrecen: un borrador viejo que los tenga, los pierde.
      if (d.prices) setPrices(Object.fromEntries(Object.entries(d.prices).filter(([k]) => MONTHLY_DURATIONS.includes(k as DurationKey))));
      if (d.deposit !== undefined) setDeposit(d.deposit);
      if (d.includes) setIncludes(d.includes);
      if (d.availableFrom && d.availableFrom >= isoDay(new Date())) setAvailableFrom(d.availableFrom);
      if (d.areaText !== undefined) setAreaText(d.areaText);
      setDraftAt(d.savedAt ?? null);
    } catch {
      /* borrador dañado o sin almacenamiento: se empieza de cero */
    } finally {
      setHydrated(true);
    }
    // Solo al abrir el formulario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const draftJson = JSON.stringify(draft);
  const firstJson = useRef(draftJson);
  useEffect(() => {
    if (editing) return;
    if (!dirty && draftJson === firstJson.current) return;
    if (!dirty) setDirty(true);
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...JSON.parse(draftJson), savedAt: new Date().toISOString() }));
      } catch {
        /* almacenamiento lleno o bloqueado */
      }
    }, 600);
    return () => window.clearTimeout(t);
  }, [draftJson, editing, dirty]);
  function discardDraft() {
    if (!window.confirm("¿Borrar el borrador y empezar de cero?")) return;
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* nada */
    }
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa: formulario limpio
    window.location.assign("/publicar");
  }

  // Modo edición: se cargan la ficha y el contacto del anuncio propio.
  useEffect(() => {
    if (!editing || !user?.verified) return;
    let alive = true;
    fetch(`/api/listings/${encodeURIComponent(editing)}?editar=1`)
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (d: {
          listing: Listing;
          contact: { name: string; whatsapp: string; email: string; showWhatsapp?: boolean };
        } | null) => {
          if (!alive) return;
          if (!d) return setEditState("missing");
          const l = d.listing;
          const district = l.districtId ? getDistrict(l.districtId) : undefined;
          setTitle(l.title);
          setType(l.type);
          if (district) {
            setDepartment(district.departmentId);
            setDistrictId(district.id);
          }
          setColonia(l.colonia ?? "");
          setPoint({ lat: l.lat, lng: l.lng });
          // Anuncios viejos no tienen galería: su foto principal pasa a ser la primera.
          setPhotos(l.photos?.length ? l.photos : l.cover ? [l.cover] : []);
          setBedroomsText(String(l.bedrooms));
          setBathroomsText(String(l.bathrooms));
          setDescription(l.description);
          setFloors(l.floors);
          setConditions(withAllConditions(l.conditions));
          setExtra(l.extra ?? {});
          setRules(l.rules);
          setPrices(Object.fromEntries(Object.entries(l.prices).filter(([k]) => MONTHLY_DURATIONS.includes(k as DurationKey))));
          setLegacyShort(Object.fromEntries(Object.entries(l.prices).filter(([k]) => RETIRED_DURATIONS.includes(k as DurationKey))));
          setDeposit(l.deposit);
          setIncludes(l.includes);
          if (l.availableFrom) setAvailableFrom(l.availableFrom);
          setAreaText(l.area ? String(l.area) : "");
          setContactName(d.contact.name);
          setContactWhatsapp(d.contact.whatsapp);
          setContactEmail(d.contact.email);
          setShowWhatsapp(Boolean(d.contact.showWhatsapp));
          setReview(l.review ?? null);
          setEditState("ready");
        },
      )
      .catch(() => alive && setEditState("missing"));
    return () => {
      alive = false;
    };
  }, [editing, user?.verified]);

  function go(next: StepKey, field?: string) {
    setStepProblems([]);
    setParams({ paso: next, ...(editing ? { editar: editing } : {}), ...(field ? { campo: field } : {}) });
    if (!field) window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Anuncio viejo con plano: se le conserva, y no se le exigen las 4 fotos generales. */
  const legacyPlan = floors.some((f) => f.rooms.length > 0);
  const bedrooms = Number(bedroomsText);
  const bathrooms = Number(bathroomsText);
  const areaNumber = Number(areaText.replace(",", "."));
  /** Área declarada, o null si la dejó vacía. */
  const area = areaText.trim() && Number.isFinite(areaNumber) && areaNumber > 0 ? areaNumber : null;
  const unusualPrice = unusualPricePerM2(prices, area);

  function answer(key: ConditionKey, status: ConditionStatus, value: string) {
    setConditions((list) => list.map((c) => (c.key === key ? { key, status, value, detail: undefined } : c)));
  }

  /** Condiciones que se preguntan para este tipo de inmueble. */
  const askedConditions = conditions.filter((c) => asksCondition(c.key, type));
  const fichaMissing = fichaFaltantes(extra, area);
  function setRequisito(key: (typeof REQUISITOS)[number]["key"], value: boolean) {
    setExtra((e) => ({ ...e, requisitos: { ...e.requisitos, [key]: value } }));
  }

  function toggleDuration(k: DurationKey, enabled: boolean) {
    setPrices((p) => {
      const copy = { ...p };
      if (!enabled) delete copy[k];
      else copy[k] = 0;
      return copy;
    });
  }

  /** Sube varias fotos a la vez; se agregan en el orden en que se eligieron. */
  async function onPhotos(files: FileList | null) {
    if (!files?.length) return;
    const room = MAX_PHOTOS - photos.length;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (files.length > list.length) toast(`Puedes tener hasta ${MAX_PHOTOS} fotos.`);
    if (!list.length) return;
    setUploading((n) => n + list.length);
    const results = await Promise.allSettled(
      list.map((f) => uploadPhoto(f).finally(() => setUploading((n) => n - 1))),
    );
    const urls = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === "rejected");
    if (failed) toast.error(failed.reason instanceof Error ? failed.reason.message : "Una foto no se pudo subir.");
    if (urls.length) setPhotos((p) => [...p, ...urls].slice(0, MAX_PHOTOS));
  }

  function makeCover(i: number) {
    setPhotos((p) => [p[i], ...p.filter((_, idx) => idx !== i)]);
  }

  const district = getDistrict(districtId);
  const zoneName = district?.name ?? "";

  /** Lo que falta en cada paso, en palabras de quien publica. */
  function missingFor(k: StepKey): string[] {
    const list: string[] = [];
    if (k === "datos") {
      if (title.trim().length < 3) list.push("Ponle un título al anuncio.");
      if (!district) list.push("Elige el distrito donde está la propiedad.");
      if (contactName.trim().length < 2) list.push("Escribe tu nombre de contacto.");
      if (bedroomsText === "") list.push("Indica cuántas habitaciones tiene.");
      if (bathroomsText === "") list.push("Indica cuántos baños tiene.");
      if (!normalizeWhatsapp(contactWhatsapp)) list.push(whatsappMessage);
      if (contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail.trim()))
        list.push("Revisa el correo de contacto.");
    }
    if (k === "plano" && !legacyPlan && photos.length < MIN_PHOTOS) {
      list.push(`Sube al menos ${MIN_PHOTOS} fotos de la propiedad (llevas ${photos.length}).`);
    }
    if (k === "plano" && uploading > 0) list.push("Espera a que terminen de subirse las fotos.");
    if (k === "condiciones") {
      const pending = askedConditions.filter((c) => !c.value.trim()).length;
      if (pending) list.push(`Responde las condiciones que faltan (${pending} de ${askedConditions.length}).`);
      const silence = conditions.find((c) => c.key === "silencio");
      if (silence?.status === "parcial" && !QUIET_HOURS.test(silence.value))
        list.push("Escribe el horario de silencio completo (ej.: 22:00 a 07:00) o elige «No aplica».");
      if (extra.cuota?.tipo === "aparte" && !(extra.cuota.monto > 0)) list.push("Escribe el monto de la cuota, o elige otra opción.");
      if (areaText.trim() && area === null) list.push("Revisa el área: escribe solo el número de m², o déjala vacía.");
    }
    if (k === "precios") {
      const offered = Object.values(prices);
      if (offered.length === 0) list.push("Activa al menos un plazo con su precio.");
      else if (offered.some((v) => !v || v < 1)) list.push("Pon el precio de cada plazo que activaste.");
      else if (rentOutOfRange(prices)) list.push(rentMessage);
      else if (unusualPrice && !priceConfirmed)
        list.push("Revisa el precio o el área, parece poco común. Si están bien, márcalo para seguir.");
    }
    return list;
  }

  /** Todo lo que falta, con el paso donde se arregla. */
  function missing() {
    return STEPS.flatMap((st) => missingFor(st.key).map((m) => `${m} (paso ${Number(st.n)})`));
  }

  /**
   * Hasta qué paso se puede llegar: no se pasa a la pestaña siguiente sin completar
   * la actual, así nadie descubre al final que le faltaba algo del principio.
   */
  const reachable = (() => {
    const i = STEPS.findIndex((st) => missingFor(st.key).length > 0);
    return i === -1 ? STEPS.length - 1 : i;
  })();

  /** Muestra, en el paso donde falta, qué hay que completar. */
  function showMissing(at: number) {
    if (at !== stepIndex) go(STEPS[at].key);
    window.setTimeout(() => {
      setStepProblems(missingFor(STEPS[at].key));
      window.setTimeout(() => document.getElementById("faltan-paso")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
    }, at !== stepIndex ? 60 : 0);
  }

  /** Pestañas: atrás siempre; adelante solo si todo lo anterior está completo. */
  function jump(i: number) {
    if (i <= reachable || i <= stepIndex) return go(STEPS[i].key);
    showMissing(reachable);
  }

  const ready = editing ? editState === "ready" : hydrated;
  // Tampoco se salta un paso escribiendo la dirección (?paso=…) a mano.
  useEffect(() => {
    if (ready && stepIndex > reachable) showMissing(reachable);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, stepIndex, reachable]);

  // «Corregir»: se abre el paso, se lleva la vista al campo exacto y se marca hasta que lo cambien.
  useEffect(() => {
    if (!ready || !campo) return;
    let tries = 0;
    let el: HTMLElement | null = null;
    const clear = () => el?.classList.remove("campo-corregir");
    const t = window.setInterval(() => {
      el = document.querySelector<HTMLElement>(`[data-campo="${CSS.escape(campo)}"]`);
      if (!el && ++tries < 20) return;
      window.clearInterval(t);
      if (!el) return;
      el.classList.add("campo-corregir");
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = el.matches("input, textarea, select") ? el : el.querySelector<HTMLElement>("input, textarea, select");
      input?.focus({ preventScroll: true });
      el.addEventListener("input", clear, { once: true });
    }, 100);
    return () => {
      window.clearInterval(t);
      clear();
    };
  }, [ready, campo, step]);

  /** «Siguiente»: si falta algo de este paso, se dice aquí mismo y no se avanza. */
  function next() {
    const list = missingFor(step);
    setStepProblems(list);
    if (list.length) {
      window.setTimeout(() => document.getElementById("faltan-paso")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
      return;
    }
    go(STEPS[stepIndex + 1].key);
  }

  async function finish() {
    const list = missing();
    setProblems(list);
    if (list.length) {
      go("revisar");
      return;
    }
    if (!district) return;
    const at = point ?? { lat: district.lat, lng: district.lng };
    const clean = (src: string) => !/^(blob:|data:)/.test(src);
    const payload = {
      title: title.trim(),
      type,
      districtId: district.id,
      colonia: colonia.trim() || undefined,
      lat: at.lat,
      lng: at.lng,
      photos: photos.filter(clean),
      cover: photos.filter(clean)[0] ?? "",
      bedrooms,
      bathrooms,
      // El resumen corto lo arma el servidor con la descripción.
      summary: "",
      description: description.trim(),
      // Los plazos cortos de un anuncio viejo se reenvían tal cual (el servidor conserva los guardados).
      prices: { ...prices, ...legacyShort },
      deposit,
      area,
      extra,
      includes: includes.filter((i) => i.label.trim()),
      conditions: askedConditions
        .filter((c) => c.value.trim())
        .map((c) => ({ ...c, detail: c.detail?.trim() || undefined })),
      rules,
      // El plano no se envía: el servidor conserva el que ya tenía el anuncio (si tenía).
      availableFrom,
      plan: "gratis",
      contact: {
        name: contactName.trim(),
        whatsapp: contactWhatsapp.trim(),
        email: contactEmail.trim(),
        showWhatsapp,
      },
    };

    setSending(true);
    try {
      const res = await fetch(
        editing ? `/api/listings/${encodeURIComponent(editing)}` : "/api/listings",
        {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string; status?: string; reasons?: string[] };
      if (!res.ok || !data.id) {
        throw new Error(data.error ?? "No pudimos guardar tu anuncio. Intenta de nuevo.");
      }
      track(editing ? "anuncio_editado" : "anuncio_enviado", { tipo: type, zona: zoneName });
      if (!editing) {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* sin almacenamiento */
        }
      }
      if (data.status === "publicada") toast.success(editing ? "Cambios guardados y publicados." : "¡Listo! Tu anuncio ya está publicado.");
      // El motivo y el botón «Corregir» quedan fijos arriba de la ficha, no en un aviso que se va solo.
      else if (data.status === "pendiente" && data.reasons?.length) toast.warning("Tu anuncio quedó en revisión. Arriba te decimos qué corregir.");
      else toast.success("Cambios guardados.");
      navigate(`/casa/${data.id}`);
    } catch (error) {
      setProblems([error instanceof Error ? error.message : "No pudimos guardar tu anuncio."]);
    } finally {
      setSending(false);
    }
  }

  useEffect(() => {
    if (user && !user.verified) navigate("/verificar?next=/publicar", { replace: true });
  }, [user, navigate]);

  // Sin sesión no hay formulario: se va a iniciar sesión y se vuelve aquí después.
  useEffect(() => {
    if (!authLoaded || user) return;
    const back = `/publicar${editing ? `?editar=${encodeURIComponent(editing)}` : ""}`;
    navigate(`/entrar?next=${encodeURIComponent(back)}`, { replace: true });
  }, [authLoaded, user, editing, navigate]);

  if (!authLoaded || !user || !user.verified) {
    return <div className="min-h-[60vh]" aria-busy="true" />;
  }

  if (editState === "loading") return <div className="min-h-[60vh]" aria-busy="true" />;
  if (editState === "missing") {
    return (
      <Container className="py-24 text-center">
        <h1 className="serif text-[40px] leading-none">No encontramos ese anuncio.</h1>
        <p className="mt-4 text-[16px] text-grafito-700">
          Solo puedes editar los anuncios de tu cuenta.
        </p>
        <Link to="/cuenta" className={buttonClass("ink", "md", "mt-8")}>
          Ir a mis anuncios
        </Link>
      </Container>
    );
  }

  return (
    <div>
      {/* Header band */}
      <section className="on-dark dots bg-negro pb-8 pt-8 text-crema-100">
        <Container>
          <Folio
            left="Publicar una propiedad"
            right="Publicar es gratis. Siempre."
            tone="dark"
          />
          <div className="mt-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <h1 className="serif text-[42px] leading-[0.98] sm:text-[54px]">
                {editing ? (
                  <>
                    Edita tu <em className="text-terracota-300">anuncio.</em>
                  </>
                ) : (
                  <>
                    Sube tus fotos, responde las condiciones y{" "}
                    <em className="text-terracota-300">listo.</em>
                  </>
                )}
              </h1>
            </div>
            <p className="shrink-0 text-[14px] tabular-nums text-piedra-300">
              Paso {STEPS[stepIndex].n} de 05
            </p>
          </div>

          <nav
            aria-label="Pasos para publicar"
            // En el teléfono, una fila que se desliza; desde tableta, la cuadrícula.
            className="-mx-5 mt-6 flex gap-2 overflow-x-auto px-5 no-scrollbar sm:mx-0 sm:mt-7 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 lg:grid-cols-5"
          >
            {STEPS.map((s, i) => {
              const active = s.key === step;
              const done = !active && i < reachable;
              const locked = ready && i > reachable && i > stepIndex;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => jump(i)}
                  aria-current={active ? "step" : undefined}
                  aria-disabled={locked || undefined}
                  title={locked ? `Completa primero «${STEPS[reachable].label}»` : undefined}
                  className={cx(
                    "flex shrink-0 flex-col rounded-ctl p-3 text-left ring-1 transition-colors max-sm:min-w-[140px] max-sm:py-2.5",
                    active
                      ? "bg-crema-100 text-negro ring-crema-100"
                      : done
                        ? "bg-crema-100/[0.08] text-crema-100 ring-crema-100/25 hover:bg-crema-100/12"
                        : locked
                          ? "cursor-not-allowed bg-crema-100/[0.02] text-piedra-400 ring-crema-100/10"
                          : "bg-crema-100/[0.04] text-piedra-300 ring-crema-100/12 hover:text-crema-100",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cx(
                        "label-sm",
                        active ? "text-terracota-700" : "text-terracota-300",
                      )}
                    >
                      {s.n}
                    </span>
                    {done && <Check className="size-3.5" aria-label="Completo" />}
                    {locked && <Lock className="size-3.5" aria-label="Bloqueado hasta completar el paso anterior" />}
                  </div>
                  <span className="mt-1 text-[14px] font-semibold">{s.label}</span>
                </button>
              );
            })}
          </nav>
        </Container>
      </section>

      <Container className="py-10 lg:py-14">
        {review && !review.reported && review.issues.length > 0 && (
          <div role="status" className="mb-8 rounded-card bg-aviso-bg px-5 py-4 text-aviso">
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <Wrench className="size-4" aria-hidden /> Corrige esto y tu anuncio se publica solo al guardar:
            </p>
            <ul className="mt-2 space-y-1.5">
              {review.issues.map((issue) => {
                const here = issue.field === campo;
                return (
                  <li key={`${issue.reason}-${issue.field}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[15px]">
                    <span className={cx(here && "font-semibold")}>
                      {issue.reason} <span className="text-grafito-600">· en {issue.where}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => go(issue.step, issue.field)}
                      className="inline-flex items-center gap-1 font-semibold underline underline-offset-4"
                    >
                      {here ? "Ver de nuevo" : "Ir al campo"} <ArrowRight className="size-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {!editing && (
          <p className="-mt-4 mb-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-grafito-600">
            <span>
              <Check className="mr-1 inline size-4 text-exito" aria-hidden />
              {draftAt
                ? `Seguimos con tu borrador del ${new Intl.DateTimeFormat("es", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(draftAt))}.`
                : "Lo que escribas se guarda solo en este navegador, aunque cierres la página."}
            </span>
            {(draftAt || dirty) && (
              <button type="button" onClick={discardDraft} className="font-medium text-grafito-700 underline underline-offset-4">
                Empezar de cero
              </button>
            )}
          </p>
        )}
        {/* ——— STEP 1: BASIC DATA ——— */}
        {step === "datos" && (
          <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14">
            <div className="space-y-6 rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <Eyebrow index="01">Datos básicos</Eyebrow>
              <h2 className="head text-[28px]">Cómo se llama y dónde está.</h2>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block sm:col-span-2" data-campo="titulo">
                  <span className="text-[14px] font-medium text-grafito-700">Título del anuncio</span>
                  <span className="mt-0.5 block text-[14px] text-grafito-600">
                    Es lo primero que se lee en los resultados. Corto y claro.
                  </span>
                  <input
                    type="text"
                    value={title}
                    maxLength={80}
                    placeholder="Ej.: Casa con jardín en Residencial Las Jacarandas"
                    onChange={(e) => setTitle(e.target.value)}
                    className={fieldClass}
                  />
                  {district && !title.trim() && (
                    <button
                      type="button"
                      onClick={() => setTitle(`${type} en ${colonia.trim() ? `${colonia.trim()}, ` : ""}${district.name}`)}
                      className="mt-2 text-left text-[14px] text-terracota-700 underline underline-offset-4"
                    >
                      Usar «{type} en {colonia.trim() ? `${colonia.trim()}, ` : ""}{district.name}»
                    </button>
                  )}
                </label>

                <label className="block">
                  <span className="text-[14px] font-medium text-grafito-700">Tipo</span>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as PropertyType)}
                    className={fieldClass}
                  >
                    {TYPES.map((t) => (
                      <option key={t} value={t}>
                        {PROPERTY_LABEL[t]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[14px] font-medium text-grafito-700">Departamento</span>
                  <select
                    value={department}
                    onChange={(e) => {
                      setDepartment(e.target.value);
                      setDistrictId(0);
                      setPoint(null);
                    }}
                    className={fieldClass}
                  >
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[14px] font-medium text-grafito-700">Distrito</span>
                  <select
                    value={districtId}
                    onChange={(e) => {
                      setDistrictId(Number(e.target.value));
                      setPoint(null);
                    }}
                    className={fieldClass}
                  >
                    <option value={0} disabled>
                      Elige un distrito
                    </option>
                    {districtsOf(department).map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                  {district && (
                    <span className="mt-1 block text-[14px] text-grafito-600">
                      Municipio de {getMunicipality(district.municipalityId)?.name}
                    </span>
                  )}
                </label>

                <label className="block" data-campo="colonia">
                  <span className="text-[14px] font-medium text-grafito-700">
                    Colonia o residencial (opcional)
                  </span>
                  <input
                    type="text"
                    value={colonia}
                    maxLength={80}
                    placeholder="Ej.: Colonia Escalón"
                    onChange={(e) => setColonia(e.target.value)}
                    className={fieldClass}
                  />
                </label>

                {district && (
                  <div className="sm:col-span-2">
                    <span className="text-[14px] font-medium text-grafito-700">
                      Marca en el mapa dónde está
                    </span>
                    <p className="mb-2 mt-0.5 text-[14px] leading-snug text-grafito-600">
                      Busca un lugar cercano (un centro comercial, una universidad, tu colonia), usa
                      «Estoy aquí» si estás en la propiedad, o toca el mapa y arrastra el pin. Puedes
                      dejarlo en una esquina cercana si no quieres mostrar el punto exacto.
                    </p>
                    <LocationPicker
                      center={{ lat: district.lat, lng: district.lng }}
                      value={point}
                      onChange={setPoint}
                      districtName={district.name}
                    />
                  </div>
                )}



                <div className="sm:col-span-2">
                  <label htmlFor="descripcion" className="text-[14px] font-medium text-grafito-700">
                    Descripción honesta
                  </label>
                  <p className="mt-1 text-[14px] leading-snug text-grafito-600">
                    En AlquilasYa se dice todo antes de la visita: lo bueno y lo que un inquilino agradecería saber.
                    Toca un tema para agregarlo y complétalo con tus palabras.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {DESCRIPTION_TOPICS.map(([label, line]) => {
                      const used = description.split("\n").some((l) => l.startsWith(line.trim()));
                      return (
                        <button
                          key={label}
                          type="button"
                          disabled={used}
                          onClick={() =>
                            setDescription((d) => `${d.trimEnd()}${d.trim() ? "\n" : ""}${line}`.slice(0, 3000))
                          }
                          className={cx(
                            "rounded-full px-3 py-1.5 text-[14px] ring-1 transition",
                            used
                              ? "bg-arena-200 text-grafito-600 ring-transparent"
                              : "bg-crema-050 text-negro ring-piedra-250 hover:ring-negro",
                          )}
                        >
                          {used ? "✓ " : "+ "}
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <textarea
                    id="descripcion"
                    data-campo="descripcion"
                    rows={7}
                    value={description}
                    maxLength={3000}
                    placeholder={
                      "Ejemplo:\nAgua: llega todo el día, hay cisterna de 1,000 litros.\nIncluye: cuota de mantenimiento e internet de 100 Mbps. No incluye: luz (unos $35 al mes).\nSeguridad: colonia con portón y vigilante 24 horas.\nRuido: calle tranquila; los sábados hay música en la casa de enfrente.\nA pie: supermercado a 5 minutos y parada de bus a 2 cuadras."
                    }
                    onChange={(e) => setDescription(e.target.value)}
                    className={`${fieldClass} mt-3 h-auto py-3 leading-relaxed`}
                  />
                  <p className="mt-1.5 text-right text-[13px] text-grafito-600 tabular-nums">{description.length} / 3000</p>
                </div>
              </div>

              <div className="border-t border-arena-200 pt-6">
                <h3 className="head text-[22px]">Cómo te contactan.</h3>
                <p className="mt-1.5 text-[15px] leading-snug text-grafito-600">
                  Con el botón de WhatsApp, quien vea tu anuncio te escribe directo con un mensaje ya
                  listo, sin crear cuenta. Tu número no queda escrito en la página. También pueden
                  escribirte por el chat del sitio.
                </p>
                {/* Lo que ya sabemos de la cuenta no se vuelve a preguntar. */}
                {!editContact && contactName.trim().length >= 2 && normalizeWhatsapp(contactWhatsapp) ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-ctl bg-crema-100 px-4 py-3 ring-1 ring-arena-200">
                    <p className="text-[15px] text-grafito-700">
                      Te escriben como <strong className="font-semibold text-negro">{contactName}</strong> · WhatsApp{" "}
                      <strong className="font-semibold tabular-nums text-negro">{normalizeWhatsapp(contactWhatsapp)}</strong>
                    </p>
                    <button type="button" onClick={() => setEditContact(true)} className="text-[14px] font-semibold text-terracota-700 underline underline-offset-4">
                      Cambiar
                    </button>
                  </div>
                ) : (
                <div className="mt-4 grid gap-5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[14px] font-medium text-grafito-700">Tu nombre</span>
                    <input
                      type="text"
                      autoComplete="name"
                      value={contactName}
                      maxLength={80}
                      onChange={(e) => setContactName(e.target.value)}
                      className={fieldClass}
                    />
                  </label>
                  <label className="block">
                    <span className="text-[14px] font-medium text-grafito-700">WhatsApp (El Salvador)</span>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="+503 7123 4567"
                      value={contactWhatsapp}
                      onChange={(e) => setContactWhatsapp(e.target.value)}
                      className={fieldClass}
                    />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-[14px] font-medium text-grafito-700">
                      Correo (opcional)
                    </span>
                    <input
                      type="email"
                      autoComplete="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      className={fieldClass}
                    />
                  </label>
                </div>
                )}
                <label data-campo="mostrar-whatsapp" className="mt-4 flex cursor-pointer items-start gap-3 rounded-ctl bg-crema-100 px-4 py-3 ring-1 ring-arena-200">
                  <input
                    type="checkbox"
                    checked={showWhatsapp}
                    onChange={(e) => setShowWhatsapp(e.target.checked)}
                    className="mt-1 size-4 accent-negro"
                  />
                  <span>
                    <span className="block text-[15px] font-semibold text-negro">Mostrar botón de WhatsApp</span>
                    <span className="block text-[14px] text-grafito-600">
                      Te escriben: «¡Hola! Vi tu {PROPERTY_NOUN[type]} en {district?.name ?? "tu distrito"} en AlquilasYa y me
                      interesa…». Si lo apagas, solo te contactan por el chat.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            <div className="h-fit space-y-5 rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <Eyebrow>La propiedad</Eyebrow>
              <div className="grid grid-cols-2 gap-4">
                <label className="block" data-campo="habitaciones">
                  <span className="text-[14px] font-medium text-grafito-700">Habitaciones</span>
                  <select value={bedroomsText} onChange={(e) => setBedroomsText(e.target.value)} className={fieldClass}>
                    <option value="" disabled>
                      Elige
                    </option>
                    <option value="0">Ninguna (un solo ambiente)</option>
                    {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block" data-campo="banos">
                  <span className="text-[14px] font-medium text-grafito-700">Baños</span>
                  <select value={bathroomsText} onChange={(e) => setBathroomsText(e.target.value)} className={fieldClass}>
                    <option value="" disabled>
                      Elige
                    </option>
                    {[1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {String(n).replace(".", ",")}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="text-[14px] text-grafito-600">
                El área (si la sabes) va en «Información extra», en el paso 3.
              </p>
            </div>
          </div>
        )}

        {/* ——— PASO 2: FOTOS ——— */}
        {step === "plano" && (
          <div className="space-y-8">
            <div data-campo="fotos" className="rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <Eyebrow index="02">Fotos</Eyebrow>
                  <h2 className="head mt-2 text-[28px] sm:text-[32px]">Muestra la propiedad como es.</h2>
                  <p className="mt-1.5 max-w-[60ch] text-[15px] text-grafito-700">
                    {legacyPlan
                      ? "Puedes agregar fotos generales; las de cada espacio del plano se conservan."
                      : `Sube al menos ${MIN_PHOTOS}: fachada, sala, cocina, cuartos y baño. Fotos reales, sin texto ni filtros.`}{" "}
                    La primera es la portada.
                  </p>
                </div>
                <p className={cx("text-[15px] font-semibold tabular-nums", photos.length >= MIN_PHOTOS || legacyPlan ? "text-exito" : "text-aviso")}>
                  {photos.length} {photos.length === 1 ? "foto" : "fotos"}
                  {!legacyPlan && photos.length < MIN_PHOTOS && ` · faltan ${MIN_PHOTOS - photos.length}`}
                </p>
              </div>

              <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {photos.map((src, i) => (
                  <li key={src} className="group relative aspect-[4/3] overflow-hidden rounded-ctl bg-arena-200">
                    <img src={photoUrl(src, 480, 360)} alt={`Foto ${i + 1}`} className="size-full object-cover" />
                    {i === 0 ? (
                      <span className="absolute left-2 top-2 rounded-[3px] bg-negro px-2 py-0.5 text-[13px] font-semibold text-crema-100">
                        Portada
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => makeCover(i)}
                        className="absolute left-2 top-2 rounded-[3px] bg-crema-050/90 px-2 py-0.5 text-[13px] font-semibold text-negro ring-1 ring-piedra-250"
                      >
                        Hacer portada
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setPhotos((p) => p.filter((_, idx) => idx !== i))}
                      aria-label={`Quitar la foto ${i + 1}`}
                      className="absolute right-2 top-2 inline-flex size-8 items-center justify-center rounded-full bg-crema-050/90 text-error ring-1 ring-piedra-250"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
                {Array.from({ length: uploading }, (_, i) => (
                  <li key={`subiendo-${i}`} className="flex aspect-[4/3] items-center justify-center rounded-ctl bg-arena-200">
                    <Loader2 className="size-6 animate-spin text-grafito-600" aria-label="Subiendo foto" />
                  </li>
                ))}
                {photos.length + uploading < MAX_PHOTOS && (
                  <li>
                    <label className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-1.5 rounded-ctl bg-crema-100 text-center text-[15px] font-semibold text-terracota-700 border-2 border-dashed border-piedra-250 hover:border-negro">
                      <ImagePlus className="size-6" />
                      Agregar fotos
                      <span className="text-[13px] font-normal text-grafito-600">Puedes elegir varias</span>
                      <input
                        type="file"
                        multiple
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => {
                          onPhotos(e.target.files);
                          e.target.value = "";
                        }}
                        className="sr-only"
                      />
                    </label>
                  </li>
                )}
              </ul>
            </div>

            {legacyPlan && (
              <div className="rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
                <Eyebrow>Plano de tu anuncio</Eyebrow>
                <p className="mt-2 max-w-[62ch] text-[15px] text-grafito-700">
                  Tu anuncio conserva el plano por espacios que armaste antes, con sus fotos, y se sigue
                  mostrando en la ficha. Ya no se puede modificar.
                </p>
                <PlanExplorer floors={floors} context={title} dense className="mt-5" />
              </div>
            )}
          </div>
        )}

        {/* ——— PASO 3: CONDICIONES, REGLAS E INFORMACIÓN EXTRA ——— */}
        {step === "condiciones" && (
          <div className="space-y-12">
            <div>
              <Eyebrow index="03">Las condiciones</Eyebrow>
              <h2 className="head mt-2 text-[32px]">Dilo todo desde el principio.</h2>
              <p className="mt-2 text-[15px] text-grafito-700">
                Toca una opción en cada una. Respondidas:{" "}
                <strong className="font-semibold tabular-nums text-negro">
                  {askedConditions.filter((c) => c.value.trim()).length} de {askedConditions.length}
                </strong>
              </p>

              <div className="mt-6 grid gap-4 md:grid-cols-2">
                {askedConditions.map((current) => {
                  const key = current.key;
                  const meta = CONDITIONS[key];
                  const choices = CONDITION_CHOICES[key];
                  const isChoice = (st: ConditionStatus, v: string) => current.status === st && current.value === v;
                  // Respuesta de un anuncio viejo que no es una de las opciones: se muestra y se conserva si no la cambia.
                  const legacyValue =
                    current.value.trim() &&
                    !choices.some((c) => isChoice(c.status, c.value)) &&
                    !(key === "silencio" && current.status === "parcial")
                      ? current.value
                      : null;
                  const quiet = key === "silencio" && current.status === "parcial" ? current.value.split(" a ") : null;
                  return (
                    <div key={key} data-campo={`condicion-${key}`} className="min-w-0 rounded-card bg-crema-050 p-5 ring-1 ring-arena-200">
                      <span className="text-[14px] font-medium text-terracota-700">{meta.label}</span>
                      <p className="mt-0.5 text-[15px] font-semibold">{meta.question}</p>
                      <div role="radiogroup" aria-label={meta.question} className="mt-3 flex flex-wrap gap-2">
                        {key === "silencio" && (
                          <button
                            type="button"
                            role="radio"
                            aria-checked={Boolean(quiet)}
                            onClick={() => answer("silencio", "parcial", "22:00 a 07:00")}
                            className={cx(
                              "min-h-10 rounded-ctl px-3 text-[15px] font-medium ring-1 transition",
                              quiet ? "bg-negro text-crema-100 ring-negro" : "bg-crema-100 text-negro ring-piedra-250 hover:ring-negro",
                            )}
                          >
                            Tiene horario
                          </button>
                        )}
                        {choices.map((c) => (
                          <button
                            key={`${c.status}-${c.value}`}
                            type="button"
                            role="radio"
                            aria-checked={isChoice(c.status, c.value)}
                            onClick={() => answer(key, c.status, c.value)}
                            className={cx(
                              "min-h-10 rounded-ctl px-3 text-[15px] font-medium ring-1 transition",
                              isChoice(c.status, c.value)
                                ? "bg-negro text-crema-100 ring-negro"
                                : "bg-crema-100 text-negro ring-piedra-250 hover:ring-negro",
                            )}
                          >
                            {c.value}
                          </button>
                        ))}
                      </div>
                      {quiet && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-[15px]">
                          <label className="sr-only" htmlFor="silencio-desde">Desde</label>
                          <input
                            id="silencio-desde"
                            type="time"
                            value={quiet[0] ?? ""}
                            onChange={(e) => answer("silencio", "parcial", `${e.target.value} a ${quiet[1] ?? ""}`)}
                            className="h-10 rounded-ctl bg-crema-100 px-2.5 ring-1 ring-piedra-250"
                          />
                          <span>a</span>
                          <label className="sr-only" htmlFor="silencio-hasta">Hasta</label>
                          <input
                            id="silencio-hasta"
                            type="time"
                            value={quiet[1] ?? ""}
                            onChange={(e) => answer("silencio", "parcial", `${quiet[0] ?? ""} a ${e.target.value}`)}
                            className="h-10 rounded-ctl bg-crema-100 px-2.5 ring-1 ring-piedra-250"
                          />
                        </div>
                      )}
                      {legacyValue && (
                        <p className="mt-2 text-[14px] text-grafito-600">
                          Respuesta actual: «{conditionText(legacyValue)}». Se conserva si no eliges otra.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div data-campo="reglas" className="rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <Eyebrow>Reglas de convivencia</Eyebrow>
              <h3 className="head mt-2 text-[24px]">Lo cotidiano que conviene saber antes.</h3>
              <ul className="mt-4 space-y-2">
                {rules.map((r, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between gap-3 rounded-ctl bg-crema-100 px-3.5 py-2.5 text-[14px]"
                  >
                    <span>
                      <strong className="mono mr-2 text-[14px] text-terracota-700">{String(i + 1).padStart(2, "0")}</strong>
                      {r}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRules(rules.filter((_, idx) => idx !== i))}
                      aria-label="Quitar regla"
                      className="text-grafito-600 hover:text-error"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={newRule}
                  onChange={(e) => setNewRule(e.target.value)}
                  placeholder="Añadir una regla (ej.: días del camión de basura)…"
                  className="h-10 flex-1 rounded-ctl bg-crema-100 px-3.5 text-[14px] ring-1 ring-piedra-250 outline-none focus:ring-negro"
                />
                <Button
                  variant="ink"
                  size="sm"
                  onClick={() => {
                    if (!newRule.trim()) return;
                    setRules([...rules, newRule.trim()]);
                    setNewRule("");
                  }}
                >
                  <Plus className="size-4" /> Añadir
                </Button>
              </div>
            </div>

            <details
              data-campo="extra"
              open={Boolean(Object.keys(extra).length || area)}
              className="group rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8"
            >
              <summary className="flex cursor-pointer list-none items-start justify-between gap-4">
                <span>
                  <Eyebrow>Información extra (opcional)</Eyebrow>
                  <span className="head mt-2 block text-[24px]">Requisitos, cuota, cisterna, parqueos y área.</span>
                  <span className="mt-1 block text-[15px] text-grafito-700">
                    {fichaMissing.length === 0
                      ? "✓ Tu anuncio gana la insignia «Ficha completa» y sale antes en las búsquedas."
                      : "Si lo llenas todo, tu anuncio gana la insignia «Ficha completa» y sale antes en las búsquedas."}
                  </span>
                </span>
                <span className="mt-1 shrink-0 text-[14px] font-semibold text-terracota-700 underline underline-offset-4 group-open:hidden">
                  Abrir
                </span>
              </summary>

              <div className="mt-6 space-y-6 border-t border-arena-200 pt-6">
                <div>
                  <p className="text-[15px] font-semibold">Requisitos que pides</p>
                  <ul className="mt-2 divide-y divide-arena-200">
                    {REQUISITOS.map((r) => {
                      const v = extra.requisitos?.[r.key];
                      return (
                        <li key={r.key} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                          <span className="text-[15px]">{r.label}</span>
                          <span role="radiogroup" aria-label={r.label} className="flex gap-2">
                            {[true, false].map((opt) => (
                              <button
                                key={String(opt)}
                                type="button"
                                role="radio"
                                aria-checked={v === opt}
                                onClick={() => setRequisito(r.key, opt)}
                                className={cx(
                                  "min-h-9 rounded-ctl px-3 text-[14px] font-medium ring-1 transition",
                                  v === opt ? "bg-negro text-crema-100 ring-negro" : "bg-crema-100 ring-piedra-250 hover:ring-negro",
                                )}
                              >
                                {opt ? "Sí" : "No"}
                              </button>
                            ))}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div>
                  <p className="text-[15px] font-semibold">Cuota de vigilancia o mantenimiento</p>
                  <div role="radiogroup" aria-label="Cuota de vigilancia o mantenimiento" className="mt-2 flex flex-wrap gap-2">
                    {(
                      [
                        ["incluida", "Incluida en la renta"],
                        ["aparte", "Se paga aparte"],
                        ["no_hay", "No hay cuota"],
                      ] as const
                    ).map(([tipo, label]) => (
                      <button
                        key={tipo}
                        type="button"
                        role="radio"
                        aria-checked={extra.cuota?.tipo === tipo}
                        onClick={() =>
                          setExtra((e) => ({ ...e, cuota: tipo === "aparte" ? { tipo, monto: 0 } : { tipo } }))
                        }
                        className={cx(
                          "min-h-9 rounded-ctl px-3 text-[14px] font-medium ring-1 transition",
                          extra.cuota?.tipo === tipo ? "bg-negro text-crema-100 ring-negro" : "bg-crema-100 ring-piedra-250 hover:ring-negro",
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {extra.cuota?.tipo === "aparte" && (
                    <label className="mt-3 inline-flex items-center gap-2 text-[15px]">
                      Monto al mes (USD):
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={extra.cuota.monto || ""}
                        onChange={(e) => setExtra((x) => ({ ...x, cuota: { tipo: "aparte", monto: Number(e.target.value) || 0 } }))}
                        className="h-10 w-28 rounded-ctl bg-crema-100 px-3 text-right font-semibold tabular-nums ring-1 ring-piedra-250"
                      />
                    </label>
                  )}
                </div>

                <div className="grid gap-6 sm:grid-cols-3">
                  <div>
                    <p className="text-[15px] font-semibold">Cisterna</p>
                    <div role="radiogroup" aria-label="Cisterna" className="mt-2 flex gap-2">
                      {[true, false].map((opt) => (
                        <button
                          key={String(opt)}
                          type="button"
                          role="radio"
                          aria-checked={extra.cisterna === opt}
                          onClick={() => setExtra((e) => ({ ...e, cisterna: opt }))}
                          className={cx(
                            "min-h-9 rounded-ctl px-3 text-[14px] font-medium ring-1 transition",
                            extra.cisterna === opt ? "bg-negro text-crema-100 ring-negro" : "bg-crema-100 ring-piedra-250 hover:ring-negro",
                          )}
                        >
                          {opt ? "Sí" : "No"}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block">
                    <span className="text-[15px] font-semibold">Parqueos</span>
                    <select
                      value={extra.parqueos ?? ""}
                      onChange={(e) =>
                        setExtra((x) => ({ ...x, parqueos: e.target.value === "" ? undefined : Number(e.target.value) }))
                      }
                      className={fieldClass}
                    >
                      <option value="">Sin indicar</option>
                      {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? "Ninguno" : n}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block" data-campo="area">
                    <span className="text-[15px] font-semibold">Área en m²</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={areaText}
                      maxLength={8}
                      placeholder="Si no la sabes, vacía"
                      onChange={(e) => {
                        setAreaText(e.target.value.replace(/[^0-9.,]/g, ""));
                        setPriceConfirmed(false);
                      }}
                      className={fieldClass}
                    />
                  </label>
                </div>

                {fichaMissing.length > 0 && fichaMissing.length < 5 && (
                  <p className="text-[14px] text-grafito-600">Para la insignia te falta: {fichaMissing.join(", ")}.</p>
                )}
              </div>
            </details>
          </div>
        )}

        {/* ——— STEP 4: DURATIONS & PRICES ——— */}
        {step === "precios" && (
          <div className="grid gap-10 lg:grid-cols-[1.2fr_0.8fr] lg:gap-14">
            <div className="space-y-6 rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <Eyebrow index="04">Duración y precios</Eyebrow>
              <h2 className="head text-[28px]">Elige qué plazos aceptas y pon la renta.</h2>
              <p className="text-[16px] text-grafito-700">
                Pon el total que paga quien alquila. AlquilasYa no cobra comisión ni recibe el
                dinero: el pago lo acuerdas tú directamente.
              </p>

              <div className="space-y-3 border-t border-arena-200 pt-5">
                {/* Plazos para anuncios nuevos: 1 mes, 6 meses y 1 año. */}
                {DURATIONS.filter((d) => MONTHLY_DURATIONS.includes(d.key)).map((d) => {
                  const enabled = prices[d.key] !== undefined;
                  return (
                    <div
                      key={d.key}
                      data-campo={`precio-${d.key}`}
                      className={cx(
                        "flex flex-wrap items-center justify-between gap-4 rounded-ctl p-4 ring-1",
                        enabled ? "bg-crema-100 ring-negro" : "bg-arena-200/60 ring-piedra-250",
                      )}
                    >
                      <label className="flex cursor-pointer items-center gap-3">
                        <input
                          type="checkbox"
                          checked={enabled}
                          onChange={(e) => toggleDuration(d.key, e.target.checked)}
                          className="size-4 accent-negro"
                        />
                        <div>
                          <span className="text-[15px] font-semibold">{d.label}</span>
                          <span className="block text-[14px] text-grafito-600">
                            {d.contract}
                            {MONTHLY_DURATIONS.includes(d.key) && ` · entre ${money(RENT_MIN)} y ${money(RENT_MAX)} al mes`}
                          </span>
                        </div>
                      </label>

                      {enabled ? (
                        <label className="inline-flex items-center gap-2">
                          <span className="text-[14px] text-grafito-600">USD por {d.unit}:</span>
                          <input
                            type="number"
                            inputMode="numeric"
                            min={1}
                            step={5}
                            value={prices[d.key] || ""}
                            placeholder="0"
                            onChange={(e) => {
                              setPrices({ ...prices, [d.key]: Number(e.target.value) || 0 });
                              setPriceConfirmed(false);
                            }}
                            className="h-10 w-28 rounded-ctl bg-crema-050 px-3 text-right text-[16px] font-semibold tabular-nums ring-1 ring-piedra-250"
                          />
                        </label>
                      ) : (
                        <span className="text-[14px] text-grafito-600">No se ofrece</span>
                      )}
                    </div>
                  );
                })}
              </div>

              {DURATIONS.filter((d) => legacyShort[d.key]).map((d) => (
                <div key={d.key} className="flex flex-wrap items-center justify-between gap-3 rounded-ctl bg-arena-200/60 p-4 ring-1 ring-piedra-250">
                  <span>
                    <span className="text-[15px] font-semibold">{d.label}</span>
                    <span className="block text-[14px] text-grafito-600">
                      Se conserva de tu anuncio. Ya no se ofrece para anuncios nuevos.
                    </span>
                  </span>
                  <span className="text-[16px] font-semibold tabular-nums">
                    {money(legacyShort[d.key]!)} / {d.unit}
                  </span>
                </div>
              ))}

              {unusualPrice && (
                <div role="status" data-campo="precio-m2" className="rounded-ctl bg-aviso-bg px-4 py-3 text-aviso">
                  <p className="text-[15px] font-semibold">Revisa el precio o el área, parece poco común.</p>
                  <p className="mt-0.5 text-[14px]">
                    Sale a {money(Math.round(pricePerM2(prices, area)!))} por m² al mes (lo usual es menos de{" "}
                    {money(PRICE_PER_M2_WARNING)}). Si el precio y el área están bien, puedes publicar igual.
                  </p>
                  <label className="mt-2 flex cursor-pointer items-center gap-2 text-[15px] font-medium">
                    <input
                      type="checkbox"
                      checked={priceConfirmed}
                      onChange={(e) => setPriceConfirmed(e.target.checked)}
                      className="size-4 accent-negro"
                    />
                    Sí, el precio y el área están bien
                  </label>
                </div>
              )}

              <div className="border-t border-arena-200 pt-5">
                <label className="block max-w-xs">
                  <span className="text-[14px] font-medium text-grafito-700">Disponible desde</span>
                  <input
                    type="date"
                    value={availableFrom}
                    min={isoDay(new Date())}
                    onChange={(e) => e.target.value && setAvailableFrom(e.target.value)}
                    className={fieldClass}
                  />
                </label>
              </div>

              <div className="border-t border-arena-200 pt-5">
                <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Depósito">
                  {(
                    [
                      ["Sin depósito", 0],
                      ["1 mes", 1],
                      ["2 meses", 2],
                    ] as const
                  ).map(([label, months]) => {
                    const value = months * (prices.mes || 0);
                    const disabled = months > 0 && !prices.mes;
                    return (
                      <button
                        key={label}
                        type="button"
                        disabled={disabled}
                        onClick={() => setDeposit(value)}
                        className={cx(
                          "h-10 rounded-ctl px-3.5 text-[15px] font-medium ring-1 transition disabled:opacity-40",
                          deposit === value && !disabled ? "bg-negro text-crema-100 ring-negro" : "bg-crema-100 text-negro ring-piedra-250",
                        )}
                        title={disabled ? "Primero pon el precio por mes" : undefined}
                      >
                        {label}
                        {months > 0 && prices.mes ? ` · ${money(value)}` : ""}
                      </button>
                    );
                  })}
                </div>
                <label className="block max-w-xs">
                  <span className="text-[14px] font-medium text-grafito-700">
                    Depósito reembolsable (USD)
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={25}
                    value={deposit || ""}
                    placeholder="0"
                    onChange={(e) => setDeposit(Number(e.target.value) || 0)}
                    className={`${fieldClass} font-semibold tabular-nums`}
                  />
                </label>
              </div>
            </div>

            <div data-campo="incluye" className="rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <Eyebrow>Qué incluye ese total</Eyebrow>
              <h3 className="head mt-2 text-[22px]">Marca lo que va dentro del precio.</h3>
              <ul className="mt-4 divide-y divide-arena-200 border-y border-arena-200">
                {includes.map((inc, i) => (
                  <li key={inc.label} className="flex items-center justify-between gap-3 py-3">
                    <label className="flex cursor-pointer items-center gap-2.5 text-[15px] font-medium">
                      <input
                        type="checkbox"
                        checked={inc.included}
                        onChange={(e) =>
                          setIncludes(
                            includes.map((x, idx) =>
                              idx === i ? { ...x, included: e.target.checked } : x,
                            ),
                          )
                        }
                        className="size-4 accent-negro"
                      />
                      {inc.label}
                    </label>
                    <input
                      type="text"
                      value={inc.note ?? ""}
                      onChange={(e) =>
                        setIncludes(
                          includes.map((x, idx) =>
                            idx === i ? { ...x, note: e.target.value || undefined } : x,
                          ),
                        )
                      }
                      placeholder="Nota (opcional)"
                      className="h-10 w-36 rounded-ctl bg-crema-100 px-2.5 text-[14px] ring-1 ring-piedra-250 sm:w-44"
                    />
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-[14px] leading-snug text-grafito-600">
                Lo que no marques aparece en la ficha como «No incluido». Decirlo evita visitas
                perdidas.
              </p>
            </div>
          </div>
        )}

        {/* ——— STEP 6: REVIEW & PUBLISH ——— */}
        {step === "revisar" && (
          <div className="space-y-12">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <Eyebrow index="05">Revisión final</Eyebrow>
                <h2 className="head mt-2 text-[34px]">
                  {editing ? "Revisa los cambios." : "Así se verá tu anuncio."}
                </h2>
                <p className="mt-2 max-w-[56ch] text-[16px] leading-relaxed text-grafito-700">
                  {editing
                    ? "Al guardar, tu anuncio se actualiza con estos datos y conserva su estado."
                    : "Se publica al instante tras un filtro automático y el equipo revisa anuncios de forma aleatoria. Si el filtro encuentra algo (groserías, teléfonos escritos en el texto o señales de estafa), queda en revisión y te decimos qué corregir."}
                </p>
              </div>
            </div>

            {problems.length > 0 && (
              <div role="alert" className="rounded-card bg-error-bg p-5 text-error">
                <p className="text-[16px] font-semibold">Falta esto para poder enviarlo:</p>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px]">
                  {problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-card bg-crema-050 p-6 ring-1 ring-arena-200 sm:p-8">
              <div className="grid gap-6 md:grid-cols-[260px_1fr]">
                <img
                  src={photoUrl(photos[0] ?? "", 600, 450)}
                  alt=""
                  className="aspect-[4/3] w-full rounded-card object-cover"
                />
                <div>
                  <p className="text-[14px] font-medium text-terracota-700">
                    {type} · {zoneName || "Zona por definir"} · {bedrooms} hab · {bathrooms}{" "}
                    {bathrooms === 1 ? "baño" : "baños"}
                    {area ? ` · ${m2(area)}` : ""}
                  </p>
                  <h3 className="serif mt-2 text-[36px] leading-none">{title || "Sin nombre todavía"}</h3>
                  {summaryFrom(description, "") && (
                    <p className="mt-3 text-[15.5px] text-grafito-700">{summaryFrom(description, "")}</p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-3 border-t border-arena-200 pt-4 text-[14px] tabular-nums">
                    {DURATIONS.filter((d) => ({ ...prices, ...legacyShort })[d.key]).map((d) => (
                      <span key={d.key} className="rounded-ctl bg-arena-200 px-3 py-1.5">
                        <strong>{money(({ ...prices, ...legacyShort })[d.key]!)}</strong> / {d.unit} ({d.label})
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {legacyPlan && (
                <div className="mt-10 border-t border-arena-200 pt-8">
                  <h4 className="head text-[22px]">El plano que conserva tu anuncio.</h4>
                  <PlanExplorer floors={floors} context={title} dense className="mt-5" />
                </div>
              )}

              <div className="mt-10 border-t border-arena-200 pt-8">
                <h4 className="head text-[22px]">Las condiciones, por escrito.</h4>
                <ConditionsSheet conditions={askedConditions.filter((c) => c.value.trim())} columns={2} className="mt-4" />
              </div>
            </div>
          </div>
        )}

        {stepProblems.length > 0 && (
          <div id="faltan-paso" role="alert" className="mt-10 rounded-card bg-aviso-bg px-5 py-4 text-aviso">
            <p className="text-[15px] font-semibold">Antes de seguir, falta esto:</p>
            <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-[15px]">
              {stepProblems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Step navigation bar */}
        <div className="mt-12 flex items-center justify-between gap-3 border-t border-piedra-250/80 pt-6">
          {stepIndex > 0 ? (
            <Button variant="outline" onClick={() => go(STEPS[stepIndex - 1].key)}>
              <ArrowLeft className="size-4" />
              <span className="sm:hidden">Anterior</span>
              <span className="hidden sm:inline">Anterior: {STEPS[stepIndex - 1].label}</span>
            </Button>
          ) : (
            <span />
          )}
          {stepIndex < STEPS.length - 1 ? (
            <Button variant="ink" size="lg" onClick={next}>
              <span className="sm:hidden">Siguiente</span>
              <span className="hidden sm:inline">Siguiente: {STEPS[stepIndex + 1].label}</span>
              <ArrowRight className="size-4" />
            </Button>
          ) : (
            <Button variant="primary" size="lg" onClick={finish} disabled={sending}>
              {sending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Enviando…
                </>
              ) : (
                <>
                  {editing ? "Guardar cambios" : "Publicar ahora"}{" "}
                  <ArrowRight className="size-4" />
                </>
              )}
            </Button>
          )}
        </div>
      </Container>
    </div>
  );
}
