import { z } from "zod";

/**
 * Minuta de una reunión del estudio (Claude, salida estructurada) y utilidades
 * para el PDF y Slack. Módulo puro.
 */

export const studioMinutesSchema = z.object({
  resumen: z
    .string()
    .describe(
      "3 a 6 líneas con lo esencial, en español de Chile, tono cordial.",
    ),
  resumen_breve: z
    .string()
    .default("")
    .describe(
      "1 o 2 oraciones para el cuerpo del correo: objetivo de la reunión y resultado.",
    ),
  asistentes: z.array(z.string()).default([]).describe("Nombre (empresa)"),
  temas: z
    .array(z.object({ titulo: z.string(), detalle: z.string() }))
    .default([]),
  acuerdos: z.array(z.string()).default([]),
  tareas: z
    .array(
      z.object({
        tarea: z.string(),
        responsable: z.string().describe("Persona o «Studio Nomade» / cliente"),
        fecha: z.string().nullable().describe("DD-MM-AAAA o null"),
      }),
    )
    .default([]),
  proximos_pasos: z.array(z.string()).default([]),
  proxima_reunion: z.string().nullable().default(null),
  cifras_dichas: z
    .array(z.string())
    .default([])
    .describe("Cifras mencionadas, tal como se dijeron."),
  notas_internas: z
    .array(z.string())
    .default([])
    .describe(
      "Solo para el equipo (riesgos, tensiones, observaciones sobre personas). Nunca van al cliente.",
    ),
});

export type StudioMinutes = z.infer<typeof studioMinutesSchema>;

export const STUDIO_MINUTES_PROMPT = `Eres el asistente de operaciones de Studio Nomade (estudio de diseño y desarrollo en Chile). Recibes las notas y la transcripción de Gemini de una reunión y redactas la minuta que el estudio enviará a los asistentes.

Reglas:
- Español de Chile, claro y profesional. Nada inventado: solo lo que está en las notas.
- Acuerdos y tareas concretos, con responsable y fecha solo si se dijeron (si no, fecha null).
- Las cifras mencionadas van en «cifras_dichas» tal como se dijeron; se marcan «dicho en la reunión».
- Observaciones sobre personas, tensiones o temas sensibles van SOLO en «notas_internas», nunca en el resto.
- «tareas» es el plan de acción: cada tarea parte con un verbo, es verificable y tiene responsable; ordénalas por fecha y prioridad.
- Si se pide un ajuste a una minuta existente, devuelve la minuta completa con el ajuste aplicado.`;

/** «Pablo Ahumada (Equifax)» → { name: "Pablo Ahumada", org: "Equifax" }. */
export function splitOrg(value: string): { name: string; org: string | null } {
  const m = value.trim().match(/^(.*?)\s*\(([^()]+)\)\s*$/);
  return m
    ? { name: m[1].trim(), org: m[2].trim() }
    : { name: value.trim(), org: null };
}

export function isStudioOrg(org: string | null) {
  return Boolean(org && /studio\s*nomade|nomade/i.test(org));
}

/** Asistentes agrupados por empresa: primero el cliente, al final el estudio. */
export function groupAttendees(
  list: string[],
): { org: string; names: string[] }[] {
  const groups = new Map<string, string[]>();
  for (const raw of list) {
    if (!raw.trim()) continue;
    const { name, org } = splitOrg(raw);
    const key = isStudioOrg(org) ? "Studio Nomade" : (org ?? "Asistentes");
    groups.set(key, [...(groups.get(key) ?? []), name]);
  }
  return [...groups.entries()]
    .map(([org, names]) => ({ org, names }))
    .sort(
      (a, b) =>
        Number(a.org === "Studio Nomade") - Number(b.org === "Studio Nomade"),
    );
}

/** Cifra sin la marca «dicho en la reunión» (el PDF la agrega una vez). */
export function cleanCifra(value: string) {
  return value
    .replace(/\s*[(·\-–—]?\s*dicho en la reuni[oó]n\s*\)?\s*$/i, "")
    .replace(/\s*·\s*$/, "")
    .trim();
}

export function minutesSlackPreview(data: StudioMinutes): string {
  const bullets = (items: string[], max = 5) =>
    items
      .slice(0, max)
      .map((i) => `• ${i}`)
      .join("\n");
  return [
    data.resumen,
    data.acuerdos.length ? `\n*Acuerdos*\n${bullets(data.acuerdos)}` : "",
    data.tareas.length
      ? `\n*Tareas*\n${bullets(
          data.tareas.map(
            (t) =>
              `${t.tarea} — ${t.responsable}${t.fecha ? ` · ${t.fecha}` : ""}`,
          ),
        )}`
      : "",
    data.notas_internas.length
      ? `\n*Solo interno (no va al cliente)*\n${bullets(data.notas_internas, 3)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
}
