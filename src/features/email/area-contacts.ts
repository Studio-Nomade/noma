/**
 * Modelo B: el campo «Correo de contacto» acepta uno o varios contactos,
 * separados por coma, punto y coma o salto de línea, con o sin nombre:
 * «Ana Pérez <ana@cliente.cl>, pedro@cliente.cl». El primero va en Para y
 * su nombre se usa en el saludo; el resto va en copia. Módulo puro.
 */

export type AreaContact = { name: string | null; email: string };

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function cleanName(value: string) {
  const name = value
    .replace(/^["'\s]+|["'\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return name || null;
}

export function parseAreaContacts(
  value: string | null | undefined,
): AreaContact[] {
  const out: AreaContact[] = [];
  const seen = new Set<string>();
  for (const part of (value ?? "").split(/[,;\n]+/)) {
    const text = part.trim();
    if (!text) continue;
    const angled = text.match(/^(.*?)<\s*([^<>\s]+)\s*>\s*$/);
    const email = (angled ? angled[2] : text).trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ name: angled ? cleanName(angled[1]) : null, email });
  }
  return out;
}

/** «Ana Pérez <ana@cliente.cl>» o solo el correo, para mostrar. */
export function formatAreaContact(contact: AreaContact) {
  return contact.name ? `${contact.name} <${contact.email}>` : contact.email;
}
