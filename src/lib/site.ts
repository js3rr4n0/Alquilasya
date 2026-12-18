/** Datos del sitio que comparten los metadatos, el sitemap y los datos estructurados. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://alquilasya.com").replace(
  /\/$/,
  "",
);

export const SITE_NAME = "AlquilasYa";

export const SITE_DESCRIPTION =
  "Alquiler de casas y apartamentos en El Salvador con el precio total, el depósito, las fotos y las condiciones por escrito antes de contactar a nadie. Sin comisión. Publicar es gratis.";

export const abs = (path: string) => `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;

/** Preguntas frecuentes: se muestran en la portada y van como datos estructurados. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: "¿Qué es AlquilasYa?",
    a: "AlquilasYa es un portal de alquileres de El Salvador. Cada anuncio muestra el precio total, el depósito, las fotos y las condiciones por escrito (mascotas, muebles, parqueo, invitados y más) antes de que le escribas al propietario. Todo lo declarado por el dueño, por escrito, antes de la visita.",
  },
  {
    q: "¿Cuánto cuesta usar AlquilasYa?",
    a: "Nada. Buscar es gratis y publicar es gratis. AlquilasYa no cobra comisión a quien busca ni a quien alquila, y no recibe ni guarda el dinero del alquiler: el pago se acuerda directamente con el propietario.",
  },
  {
    q: "¿Cómo publico mi casa o apartamento en alquiler?",
    a: "Crea una cuenta, llena el formulario guiado (datos, al menos 4 fotos, condiciones, plazos y precios) y marca la ubicación en el mapa. Se publica al instante tras un filtro automático y el equipo revisa anuncios de forma aleatoria.",
  },
  {
    q: "¿En qué zonas de El Salvador hay alquileres?",
    a: "El portal cubre los 14 departamentos y los 262 distritos del país, entre ellos San Salvador, Santa Tecla, Antiguo Cuscatlán, Santa Ana, San Miguel y La Libertad. La oferta depende de lo que publiquen los propietarios en cada zona.",
  },
  {
    q: "¿Por cuánto tiempo se puede alquilar?",
    a: "Cada propietario decide qué plazos acepta: 1 mes, 6 meses o 1 año, y pone el precio de cada uno. Algunos anuncios publicados antes también se ofrecen por día o por semana.",
  },
  {
    q: "¿Cómo contacto al propietario?",
    a: "Desde la ficha del anuncio. Si el propietario lo activó, el botón «Escribir por WhatsApp» abre WhatsApp con un mensaje ya escrito, sin crear cuenta. También puedes escribirle por el chat privado del sitio, que sí pide una cuenta con el correo confirmado. Para buscar y leer anuncios no hace falta registrarse.",
  },
  {
    q: "¿AlquilasYa verifica a los dueños?",
    a: "AlquilasYa no verifica la identidad de los dueños ni garantiza lo declarado en los anuncios. Te recomendamos no pagar depósitos sin visitar la propiedad.",
  },
];
