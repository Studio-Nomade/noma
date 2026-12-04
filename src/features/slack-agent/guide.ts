/**
 * Guía corta de procedimientos del estudio que Noma puede explicar al equipo
 * por Slack. Solo lo operativo y no sensible (nada de precios ni clientes).
 * Pura: texto fijo, buscable por tema.
 */

export type GuideTopic = {
  id: string;
  title: string;
  keywords: string[];
  body: string;
};

export const GUIDE_TOPICS: GuideTopic[] = [
  {
    id: "entrega",
    title: "Enviar una entrega al cliente desde Asana",
    keywords: [
      "entrega",
      "entregar",
      "enviar",
      "cliente",
      "link",
      "drive",
      "canva",
    ],
    body: [
      "En la tarea de Asana, comenta:",
      "ENTREGA 01",
      "Nombre de la pieza: link",
      "Una pieza por línea («Nombre: link»). El número sube en cada ronda (ENTREGA 02, 03…).",
      "Noma arma el correo y lo manda al contacto de la tarea; deja un comentario con a quién salió. Si falta algo (contacto, links), lo dice en la tarea.",
      "Adjuntos: sube el archivo a la tarea y pon su nombre exacto en la línea, sin link.",
      "Para un mensaje al cliente sin pieza, comenta «Comentario» y el texto. Para preguntarle algo, «CONSULTA» y una pregunta por línea.",
    ].join("\n"),
  },
  {
    id: "horario",
    title: "Horario de envío y ENVIAR AHORA",
    keywords: [
      "horario",
      "hábil",
      "habil",
      "ahora",
      "programado",
      "08:55",
      "fuera",
    ],
    body: [
      "Los correos al cliente salen de lunes a viernes entre 9:00 y 18:00. Fuera de ese horario quedan programados para las 08:55 del siguiente día hábil, y Noma lo avisa en la tarea.",
      "Si es urgente, agrega una línea «ENVIAR AHORA» en el mismo comentario de la entrega.",
    ].join("\n"),
  },
  {
    id: "contacto",
    title: "Correo de contacto y copias",
    keywords: ["contacto", "correo", "copia", "cc", "destinatario"],
    body: [
      "El campo «Correo de contacto» de la tarea define a quién le llega. Acepta varios separados por coma y con nombre: «Ana Pérez <ana@cliente.cl>, pedro@cliente.cl». El primero va en Para y da el saludo; el resto va en copia.",
      "En los proyectos de área (Clínica de Emprendimientos y similares) el correo sale a nombre de quien comenta, con su firma; si la publica Noma, a nombre del responsable de la tarea. En una subtarea, la entrega sale en el hilo de la tarea madre.",
    ].join("\n"),
  },
  {
    id: "folio",
    title: "Folios y solicitudes por correo",
    keywords: ["folio", "solicitud", "eqx", "g360", "box", "número"],
    body: [
      "Cada solicitud de cliente tiene folio (EQX-DIC-0001, G360-…, BOX-…). Si el cliente escribe al alias del canal (equifax@, grado360@, box@…), Noma crea la tarea en Asana con folio y le manda el acuse.",
      "Si creas la tarea a mano en un proyecto con canal, Noma le pone folio; para escribirle al cliente, completa «Correo de contacto» y se abre el hilo.",
    ].join("\n"),
  },
  {
    id: "respuestas",
    title: "Respuestas del cliente",
    keywords: ["respuesta", "respondió", "aprobó", "ajustes", "hilo"],
    body: [
      "Cuando el cliente responde al hilo, Noma deja su mensaje como comentario en la tarea y actualiza el Estado (Aprobado, Con ajustes). No hace falta copiar el correo a mano.",
    ].join("\n"),
  },
  {
    id: "derivar",
    title: "Pedir algo que necesita aprobación",
    keywords: [
      "permiso",
      "aprobar",
      "aprobación",
      "pedir",
      "autorizar",
      "sebastián",
      "ana",
    ],
    body: [
      "Si necesitas algo fuera de tu área (crear tareas para otro equipo, mandar algo a un cliente que no es tuyo, temas de finanzas o permisos), dímelo y lo derivo a Dirección por Slack con el detalle; te aviso cuando haya respuesta.",
    ].join("\n"),
  },
];

function fold(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Temas que calzan con la consulta (por palabra clave); sin consulta, todos. */
export function findGuideTopics(query: string | undefined): GuideTopic[] {
  const q = fold(query ?? "").trim();
  if (!q) return GUIDE_TOPICS;
  const words = q.split(/\s+/).filter((w) => w.length > 2);
  const scored = GUIDE_TOPICS.map((t) => ({
    t,
    score: words.filter(
      (w) =>
        fold(t.title).includes(w) ||
        t.keywords.some((k) => fold(k).includes(w)),
    ).length,
  })).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score);
  return scored.length ? scored.map((x) => x.t) : GUIDE_TOPICS;
}
