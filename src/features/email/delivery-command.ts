/**
 * Comando de entrega en comentarios de Asana: `ENTREGA 01` (número 1–999) al
 * inicio del comentario + link(s). Dos formas:
 *   - En MAYÚSCULAS, siempre es el gatillo explícito.
 *   - En minúsculas o mixto («Entrega 01», «entrega 1:») solo si es la
 *     primera línea completa (nada más que el número y, opcional, «:») y el
 *     comentario trae al menos un link para el cliente. Así «Entrega 2 queda
 *     para mañana…» sigue siendo conversación interna y nunca sale.
 * Los links internos de Asana (menciones, tareas) no se envían. Módulo puro.
 */

export const DELIVERY_COMMAND_RE =
  /^\s*ENTREGA\s*0*(\d{1,3})(?=$|[\s:·\-–—.,;])/;

/** «Entrega 01» / «entrega 1:» como primera línea completa. */
const LOOSE_DELIVERY_LINE_RE = /^\s*entrega\s*0*(\d{1,3})\s*:?\s*(?:\n|$)/i;

function matchCommand(text: string, htmlText?: string | null) {
  const strict = text.match(DELIVERY_COMMAND_RE);
  if (strict) return strict;
  const loose = text.match(LOOSE_DELIVERY_LINE_RE);
  if (!loose) return null;
  return extractUrls(text, htmlText).length ||
    hasAttachmentLine(text.slice(loose[0].length))
    ? loose
    : null;
}

/** Links que nunca se mandan al cliente (menciones y tareas de Asana). */
export function isInternalLink(url: string) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "asana.com" || host.endsWith(".asana.com");
  } catch {
    return true;
  }
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

export type DeliveryCommandFile = {
  label: string;
  url: string;
  detail: string | null;
};

export type DeliveryCommand = {
  round: number;
  links: string[];
  /** Un archivo por link, con nombre (`Nombre: link`) y detalle entre (…). */
  files: DeliveryCommandFile[];
  /** Archivos adjuntos a la tarea de Asana que van en el correo («Adjunto: nombre»). */
  attachments: string[];
  note: string | null;
};

/**
 * «Adjunto: nombre.zip» (o «Adjuntos:»), sin link: el archivo está adjunto a
 * la tarea de Asana y Noma lo manda adjunto en el correo. Una línea por
 * archivo.
 */
const ATTACHMENT_LINE_RE = /^\s*[-–—•*]?\s*adjuntos?\s*[:·\-–—]\s*(\S.*?)\s*$/i;

function attachmentName(line: string) {
  if (/https?:\/\//i.test(line)) return null;
  const match = line.match(ATTACHMENT_LINE_RE);
  return match
    ? match[1].replace(/^[«"“']+|[»"”']+$/g, "").trim() || null
    : null;
}

function hasAttachmentLine(body: string) {
  return body.split("\n").some((line) => attachmentName(line) !== null);
}

function cleanUrl(url: string) {
  return url.replace(/[.,;:!?»”]+$/, "");
}

export function extractUrls(...sources: (string | null | undefined)[]) {
  const links: string[] = [];
  for (const source of sources) {
    if (!source) continue;
    const hrefs = [...source.matchAll(/href="([^"]+)"/gi)].map((m) => m[1]);
    const plain = source.match(URL_RE) ?? [];
    for (const raw of [...hrefs, ...plain]) {
      const url = cleanUrl(raw.replace(/&amp;/g, "&"));
      if (
        /^https?:\/\//i.test(url) &&
        !isInternalLink(url) &&
        !links.includes(url)
      ) {
        links.push(url);
      }
    }
  }
  return links;
}

/**
 * Interpreta un comentario. Devuelve null si no es una entrega.
 * `htmlText` (html_text de Asana) aporta los href de links con texto.
 */
export function parseDeliveryCommand(
  text: string | null | undefined,
  htmlText?: string | null,
): DeliveryCommand | null {
  if (!text) return null;
  const match = matchCommand(text, htmlText);
  if (!match) return null;
  const round = Number(match[1]);
  if (!Number.isInteger(round) || round < 1) return null;

  const links = extractUrls(text, htmlText);
  const body = text.slice(match[0].length);
  const { files, note, attachments } = parseFilesAndNote(body, htmlText, links);
  return { round, links, files, attachments, note };
}

/**
 * Cuerpo de un comando (ENTREGA, COMENTARIO): un archivo por línea con link
 * («Nombre (detalle): link») y el resto como nota para el cliente. «ENVIAR
 * AHORA» es una orden para Noma, no texto para el cliente.
 */
export function parseFilesAndNote(
  body: string,
  htmlText: string | null | undefined,
  links: string[] = extractUrls(body, htmlText),
): {
  files: DeliveryCommandFile[];
  note: string | null;
  attachments: string[];
} {
  const anchorLabels = anchorTexts(htmlText);
  const files: DeliveryCommandFile[] = [];
  const attachments: string[] = [];
  const noteLines: string[] = [];
  for (const rawLine of body.split("\n")) {
    const attachment = attachmentName(rawLine);
    if (attachment) {
      if (!attachments.includes(attachment)) attachments.push(attachment);
      continue;
    }
    const lineUrls = extractUrls(rawLine);
    if (!lineUrls.length) {
      noteLines.push(rawLine.replace(/^[\s\-–—•*]+$/, "").trimEnd());
      continue;
    }
    const firstUrl = rawLine.search(/https?:\/\//i);
    const after = rawLine
      .slice(firstUrl)
      .replace(URL_RE, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s,.;:·\-–—]+|[\s,.;:·\-–—]+$/g, "")
      .trim();
    if (after) noteLines.push(after);
    const before = rawLine
      .slice(0, firstUrl)
      .replace(/^[\s:·\-–—•*.]+/, "")
      .replace(/[\s:·\-–—]+$/, "")
      .trim();
    for (const url of lineUrls) {
      const parsed =
        splitLabel(before) ?? splitLabel(anchorLabels.get(url) ?? "");
      files.push({
        url,
        label: parsed?.label ?? fallbackLabel(url, files.length),
        detail: parsed?.detail ?? null,
      });
    }
  }
  // Links que venían solo en el HTML (texto enlazado sin URL visible).
  for (const url of links) {
    if (files.some((file) => file.url === url)) continue;
    const parsed = splitLabel(anchorLabels.get(url) ?? "");
    files.push({
      url,
      label: parsed?.label ?? fallbackLabel(url, files.length),
      detail: parsed?.detail ?? null,
    });
  }
  const note = noteLines
    .join("\n")
    // «ENVIAR AHORA» es una orden para Noma (salta el horario hábil), no
    // texto para el cliente.
    .replace(/\benviar\s+ahora\b[.!]*/gi, "")
    .replace(/^[\s:·\-–—.]+/, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { files, note: note || null, attachments };
}

const GENERIC_ANCHOR = /^(link|enlace|aqu[ií]|ac[aá]|ver|here|click|clic)$/i;

const HOST_LABELS: [RegExp, string][] = [
  [/(^|\.)drive\.google\.com$|(^|\.)docs\.google\.com$/, "Google Drive"],
  [/(^|\.)canva\.com$/, "Canva"],
  [/(^|\.)figma\.com$/, "Figma"],
  [/(^|\.)vimeo\.com$/, "Vimeo"],
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, "YouTube"],
  [/(^|\.)wetransfer\.com$|(^|\.)we\.tl$/, "WeTransfer"],
  [/(^|\.)behance\.net$/, "Behance"],
];

/** Nombre para un link sin nombre: el servicio (Canva, Drive…) o `Archivo NN`. */
export function fallbackLabel(url: string, index: number) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    // URL inválida: nombre genérico
  }
  const service = HOST_LABELS.find(([pattern]) => pattern.test(host))?.[1];
  return service ?? `Archivo ${String(index + 1).padStart(2, "0")}`;
}

/** `Video 16:9 (1:32, con subtítulos)` → label + detalle. */
function splitLabel(value: string) {
  const clean = value.replace(/\s+/g, " ").trim();
  if (!clean || /^https?:\/\//i.test(clean) || GENERIC_ANCHOR.test(clean)) {
    return null;
  }
  const detail = clean.match(/\(([^()]+)\)\s*$/);
  const label = (detail ? clean.slice(0, detail.index) : clean).trim();
  if (!label) return null;
  return { label: label.slice(0, 120), detail: detail?.[1].trim() ?? null };
}

/** Texto visible de cada <a href> en el html_text de Asana. */
function anchorTexts(htmlText: string | null | undefined) {
  const map = new Map<string, string>();
  if (!htmlText) return map;
  for (const match of htmlText.matchAll(
    /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const url = match[1].replace(/&amp;/g, "&");
    const label = match[2]
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&")
      .trim();
    if (label && label !== url && !map.has(url)) map.set(url, label);
  }
  return map;
}

// ── CONSULTA ─────────────────────────────────────────────────
/**
 * `CONSULTA` al inicio de un comentario de Asana: cada línea siguiente es una
 * pregunta para el cliente. `CONSULTA BLOQUEA` avisa que la entrega depende de
 * la respuesta. Un texto entre paréntesis al final de una línea se muestra
 * como ayuda bajo la pregunta. Dos formas, igual que ENTREGA:
 *   - En MAYÚSCULAS, siempre es el gatillo explícito.
 *   - En minúsculas o mixto («Consulta», «consulta bloquea:») solo si es la
 *     primera línea completa y debajo viene al menos una pregunta. Así
 *     «Consulta: ¿lo vemos mañana?» sigue siendo conversación interna.
 * Módulo puro.
 */
export const CONSULTA_COMMAND_RE =
  /^\s*CONSULTA(\s+BLOQUEA)?(?=$|[\s:·\-–—.,;])/;

/** «Consulta» / «consulta bloquea:» como primera línea completa. */
const LOOSE_CONSULTA_LINE_RE = /^\s*consulta(\s+bloquea)?\s*:?\s*(?=\n|$)/i;

export type ConsultaCommand = {
  blocking: boolean;
  questions: { text: string; hint: string | null }[];
};

export function parseConsultaCommand(
  text: string | null | undefined,
): ConsultaCommand | null {
  if (!text) return null;
  const strict = text.match(CONSULTA_COMMAND_RE);
  const match = strict ?? text.match(LOOSE_CONSULTA_LINE_RE);
  if (!match) return null;
  const questions = text
    .slice(match[0].length)
    .replace(/^[\s:·\-–—.]+/, "")
    .split("\n")
    .map((line) => line.replace(/^[\s\-–—•*\d.)]+/, "").trim())
    .filter(Boolean)
    .filter(
      (line) => !extractUrls(line).length || line.replace(URL_RE, "").trim(),
    )
    .slice(0, 8)
    .map((line) => {
      const hint = line.match(/\(([^()]+)\)\s*$/);
      return {
        text: (hint ? line.slice(0, hint.index) : line).trim(),
        hint: hint?.[1].trim() ?? null,
      };
    })
    .filter((question) => question.text);
  // La forma en minúsculas solo cuenta si trae preguntas.
  if (!strict && !questions.length) return null;
  return { blocking: Boolean(match[1]), questions };
}

/**
 * «Comentario» en Asana: todo lo que el equipo le quiere decir al cliente y
 * que no es entrega ni consulta (avisar que se volvieron a subir los
 * archivos, actualizar información, aclarar). La primera palabra del
 * comentario es «Comentario» (mayúscula o minúscula) seguida de «:» o de un
 * salto de línea; la palabra en medio de un texto no dispara nada. Los links
 * van como archivos, igual que en una entrega, sin cambiar la ronda.
 */
export const COMMENT_COMMAND_RE = /^\s*comentario\s*(?::|\r?\n)/i;

export type CommentCommand = {
  /** Texto para el cliente, tal cual (sin «ENVIAR AHORA»). */
  text: string | null;
  links: string[];
  files: DeliveryCommandFile[];
  attachments: string[];
};

export function parseCommentCommand(
  text: string | null | undefined,
  htmlText?: string | null,
): CommentCommand | null {
  if (!text) return null;
  const match = text.match(COMMENT_COMMAND_RE);
  if (!match) return null;
  const body = text.slice(match[0].length);
  const links = extractUrls(body, htmlText);
  const { files, note, attachments } = parseFilesAndNote(body, htmlText, links);
  return { text: note, links, files, attachments };
}

/**
 * «Comentario» solo toma comentarios escritos desde que existe el comando:
 * la reconciliación revisa comentarios antiguos y uno que empezara con
 * «Comentario:» no debe salirle al cliente. NOMA_COMMENT_COMMAND_SINCE lo
 * ajusta (ISO).
 */
export const COMMENT_COMMAND_SINCE_DEFAULT = "2026-11-21T03:00:00.000Z";

export function commentCommandActive(
  createdAt: string | null | undefined,
  since = process.env.NOMA_COMMENT_COMMAND_SINCE?.trim() ||
    COMMENT_COMMAND_SINCE_DEFAULT,
) {
  if (!createdAt) return false;
  const at = Date.parse(createdAt);
  const from = Date.parse(since);
  return Number.isFinite(at) && (!Number.isFinite(from) || at >= from);
}

export function formatRound(round: number) {
  return String(round).padStart(2, "0");
}

/**
 * «CLIENTE» en un comentario de Asana: el equipo registra un mensaje que el
 * cliente mandó por otro canal (WhatsApp, llamada, reunión). Formas:
 *   CLIENTE: texto…            (canal WhatsApp por defecto)
 *   CLIENTE (llamada): texto…
 *   CLIENTE                     ← texto en las líneas siguientes
 */
export const CLIENT_RELAY_RE =
  /^\s*CLIENTE(?:\s*\(([^)\n]{1,40})\))?(?=$|[\s:·\-–—.,;])\s*[:·\-–—]?\s*/;

export type ClientRelayCommand = {
  /** Canal por donde llegó («WhatsApp» si no se indica). */
  via: string;
  /** Mensaje del cliente, tal como lo pegó el equipo. */
  text: string;
};

export function parseClientRelayCommand(
  text: string | null | undefined,
): ClientRelayCommand | null {
  if (!text) return null;
  const match = text.match(CLIENT_RELAY_RE);
  if (!match) return null;
  const body = text
    .slice(match[0].length)
    .replace(/^\s*["“«]?|["”»]?\s*$/g, "")
    .trim();
  if (!body) return null;
  const via = match[1]?.trim();
  return {
    via: via ? via[0].toUpperCase() + via.slice(1) : "WhatsApp",
    text: body.slice(0, 4000),
  };
}

/**
 * Quita las líneas «ENVIAR AHORA» (urgencias) antes de leer el comando: el
 * equipo suele escribirla arriba de «Entrega 01». Se detecta aparte con
 * `wantsImmediateSend`, sobre el texto original.
 */
export function stripSendNowLines(text: string | null | undefined) {
  return (text ?? "")
    .split("\n")
    .filter((line) => !/^\s*[*_]*\s*enviar\s+ahora\s*[*_.!:]*\s*$/i.test(line))
    .join("\n");
}

/**
 * Desde cuándo valen los comandos publicados por la cuenta de Noma. Antes se
 * ignoraban, y la reconciliación revisa comentarios antiguos: una entrega
 * vieja de Noma no debe salirle al cliente con días de atraso.
 */
export const NOMA_COMMANDS_SINCE = "2026-12-01T23:00:00.000Z";

export function nomaCommandActive(createdAt: string | null | undefined) {
  return commentCommandActive(createdAt, NOMA_COMMANDS_SINCE);
}
