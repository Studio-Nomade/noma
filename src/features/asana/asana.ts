import "server-only";

import { monthSectionName, normalizeSectionName } from "@/features/email/dates";
import {
  buildCustomFieldValues,
  findCustomField,
  findEnumOption,
  foldName,
  type AsanaCustomFieldSetting,
  type CustomFieldValues,
  type CustomFieldWish,
} from "./custom-fields";
import { HANDLED_STORY_SUBTYPES } from "./webhook-events";
import { planFolioOrder } from "./section-order";

/**
 * Asana: creación de tarea/proyecto al traspasar una oportunidad a operación.
 *
 * Preparado para conectar: usa ASANA_ACCESS_TOKEN + ASANA_PROJECT_GID del
 * entorno. Si no están configurados devuelve `{ connected: false }` para que el
 * llamador degrade (el usuario puede pegar el link de Asana manualmente).
 */

export type AsanaResult =
  | { connected: true; gid: string; url: string | null }
  | { connected: false; reason: string };

export type AsanaConnectionResult<T> =
  { connected: true; data: T } | { connected: false; reason: string };

export type AsanaProject = {
  gid: string;
  name: string;
  completed: boolean;
  completedAt: string | null;
  url: string | null;
};

export type AsanaTask = {
  gid: string;
  name: string;
  completed: boolean;
  completedAt: string | null;
  url: string | null;
};

type AsanaResourceJson = {
  gid: string;
  name: string;
  completed?: boolean;
  completed_at?: string | null;
  permalink_url?: string;
};

function toProject(value: AsanaResourceJson): AsanaProject {
  return {
    gid: value.gid,
    name: value.name,
    completed: value.completed ?? false,
    completedAt: value.completed_at ?? null,
    url: value.permalink_url ?? null,
  };
}

function toTask(value: AsanaResourceJson): AsanaTask {
  return {
    gid: value.gid,
    name: value.name,
    completed: value.completed ?? false,
    completedAt: value.completed_at ?? null,
    url: value.permalink_url ?? null,
  };
}

function asanaToken() {
  return process.env.ASANA_ACCESS_TOKEN?.trim() || null;
}

async function asanaGet<T>(path: string): Promise<AsanaConnectionResult<T>> {
  const token = asanaToken();
  if (!token) {
    return {
      connected: false,
      reason: "Asana no está configurado. Agrega ASANA_ACCESS_TOKEN.",
    };
  }
  try {
    const res = await fetch(`https://app.asana.com/api/1.0${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return {
        connected: false,
        reason:
          res.status === 401 || res.status === 403
            ? "El acceso a Asana no es válido o no tiene permisos."
            : "Asana no está disponible en este momento.",
      };
    }
    const json = (await res.json()) as { data: T };
    return { connected: true, data: json.data };
  } catch {
    return {
      connected: false,
      reason: "No se pudo conectar con Asana.",
    };
  }
}

/** Lista proyectos del workspace cuando se configuró ASANA_WORKSPACE_GID. */
export async function listProjects(): Promise<
  AsanaConnectionResult<AsanaProject[]>
> {
  const workspaceGid = process.env.ASANA_WORKSPACE_GID?.trim();
  if (!workspaceGid) {
    return {
      connected: false,
      reason: "Falta configurar ASANA_WORKSPACE_GID.",
    };
  }
  const result = await asanaGet<AsanaResourceJson[]>(
    `/workspaces/${workspaceGid}/projects?archived=false&opt_fields=gid,name,completed,completed_at,permalink_url`,
  );
  return result.connected
    ? { connected: true, data: result.data.map(toProject) }
    : result;
}

/** Lista solo los campos mínimos para calcular avance; no se expone el detalle. */
export async function listTasks(
  projectGid: string,
): Promise<AsanaConnectionResult<AsanaTask[]>> {
  const result = await asanaGet<AsanaResourceJson[]>(
    `/projects/${encodeURIComponent(projectGid)}/tasks?limit=100&opt_fields=gid,name,completed,completed_at,permalink_url`,
  );
  return result.connected
    ? { connected: true, data: result.data.map(toTask) }
    : result;
}

export async function getAsanaProject(
  gid: string,
): Promise<AsanaConnectionResult<AsanaProject>> {
  const result = await asanaGet<AsanaResourceJson>(
    `/projects/${encodeURIComponent(gid)}?opt_fields=gid,name,completed,completed_at,permalink_url`,
  );
  return result.connected
    ? { connected: true, data: toProject(result.data) }
    : result;
}

export async function getAsanaTask(
  gid: string,
): Promise<AsanaConnectionResult<AsanaTask>> {
  const result = await asanaGet<AsanaResourceJson>(
    `/tasks/${encodeURIComponent(gid)}?opt_fields=gid,name,completed,completed_at,permalink_url`,
  );
  return result.connected
    ? { connected: true, data: toTask(result.data) }
    : result;
}

export async function createAsanaTask(input: {
  name: string;
  notes?: string;
  projectGid?: string;
}): Promise<AsanaResult> {
  const token = asanaToken();
  const projectGid =
    input.projectGid?.trim() || process.env.ASANA_PROJECT_GID?.trim();
  if (!token || !projectGid) {
    return {
      connected: false,
      reason:
        "Asana no está configurado (ASANA_ACCESS_TOKEN / ASANA_PROJECT_GID).",
    };
  }

  let res: Response;
  try {
    res = await fetch("https://app.asana.com/api/1.0/tasks", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        data: {
          name: input.name,
          notes: input.notes ?? "",
          projects: [projectGid],
        },
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return {
      connected: false,
      reason: "No se pudo conectar con Asana.",
    };
  }

  if (!res.ok) {
    const txt = await res.text();
    return {
      connected: false,
      reason: `Asana rechazó la creación: ${txt.slice(0, 160)}`,
    };
  }

  let json: { data?: { gid: string; permalink_url?: string } };
  try {
    json = (await res.json()) as typeof json;
  } catch {
    return {
      connected: false,
      reason: "Asana devolvió una respuesta inválida.",
    };
  }
  if (!json.data?.gid) {
    return {
      connected: false,
      reason: "Asana devolvió una tarea sin identificador.",
    };
  }
  return {
    connected: true,
    gid: json.data.gid,
    url: json.data?.permalink_url ?? null,
  };
}

// ─────────────────────────────────────────────────────────────
// Operaciones del canal correo (token central ASANA_ACCESS_TOKEN).
// A diferencia de las funciones de arriba, estas LANZAN AsanaApiError para que
// la cola durable reintente; `status` distingue un rechazo definitivo de Asana
// (la operación no ocurrió) de una falla de red ambigua (status null).
// ─────────────────────────────────────────────────────────────

const ASANA_API = "https://app.asana.com/api/1.0";

export class AsanaApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = "AsanaApiError";
  }
}

type AsanaEnvelope<T> = {
  data: T;
  next_page?: { offset: string } | null;
};

async function asanaRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  options: { body?: unknown; form?: FormData; timeoutMs?: number } = {},
): Promise<T> {
  const envelope = await asanaRequestEnvelope<T>(method, path, options);
  return envelope?.data as T;
}

async function asanaRequestEnvelope<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  options: { body?: unknown; form?: FormData; timeoutMs?: number } = {},
): Promise<AsanaEnvelope<T> | undefined> {
  const token = asanaToken();
  if (!token) {
    throw new AsanaApiError(
      "Asana no está configurado. Agrega ASANA_ACCESS_TOKEN.",
      0,
    );
  }
  let res: Response;
  try {
    res = await fetch(`${ASANA_API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        ...(options.body !== undefined
          ? { "Content-Type": "application/json" }
          : {}),
      },
      body: options.form
        ? options.form
        : options.body !== undefined
          ? JSON.stringify({ data: options.body })
          : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });
  } catch {
    throw new AsanaApiError("No se pudo conectar con Asana.", null);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 200);
    throw new AsanaApiError(
      `Asana ${method} ${path.split("?")[0]} → HTTP ${res.status}: ${detail}`,
      res.status,
    );
  }
  if (res.status === 204) return undefined;
  return (await res.json()) as AsanaEnvelope<T>;
}

// ── Usuario del token (bot de Noma) ──────────────────────────
let botUserGidCache: string | null = null;

export async function getAsanaMe(): Promise<{
  gid: string;
  name: string;
  email: string | null;
}> {
  const me = await asanaRequest<{ gid: string; name: string; email?: string }>(
    "GET",
    "/users/me?opt_fields=gid,name,email",
  );
  return { gid: me.gid, name: me.name, email: me.email ?? null };
}

/**
 * gid del usuario de Asana con el que Noma comenta (NOMA_ASANA_BOT_USER_GID o
 * el dueño de ASANA_ACCESS_TOKEN). Sus comentarios nunca disparan correos.
 */
export async function resolveBotUserGid(): Promise<string> {
  const configured = process.env.NOMA_ASANA_BOT_USER_GID?.trim();
  if (configured) return configured;
  if (botUserGidCache) return botUserGidCache;
  botUserGidCache = (await getAsanaMe()).gid;
  return botUserGidCache;
}

// ── Secciones ────────────────────────────────────────────────
export type AsanaSection = { gid: string; name: string };

export async function listSections(projectGid: string) {
  return asanaRequest<AsanaSection[]>(
    "GET",
    `/projects/${encodeURIComponent(projectGid)}/sections?opt_fields=gid,name&limit=100`,
  );
}

export async function createSection(projectGid: string, name: string) {
  return asanaRequest<AsanaSection>(
    "POST",
    `/projects/${encodeURIComponent(projectGid)}/sections`,
    { body: { name } },
  );
}

/** Mueve una sección antes de otra (o al inicio del proyecto). */
export async function insertSectionBefore(
  projectGid: string,
  sectionGid: string,
  beforeSectionGid: string,
) {
  await asanaRequest(
    "POST",
    `/projects/${encodeURIComponent(projectGid)}/sections/insert`,
    { body: { section: sectionGid, before_section: beforeSectionGid } },
  );
}

const sectionCache = new Map<string, AsanaSection>();

/**
 * Sección del mes según la plantilla del canal ("{Mes} | {YYYY}" →
 * "Octubre | 2026"); si no existe se crea al inicio del proyecto.
 */
export async function ensureMonthSection(
  projectGid: string,
  date: Date,
  template = "{Mes} | {YYYY}",
): Promise<AsanaSection & { created: boolean }> {
  const name = monthSectionName(template, date);
  const key = `${projectGid}:${normalizeSectionName(name)}`;
  const cached = sectionCache.get(key);
  if (cached) return { ...cached, created: false };

  const sections = await listSections(projectGid);
  const existing = sections.find(
    (section) =>
      normalizeSectionName(section.name) === normalizeSectionName(name),
  );
  if (existing) {
    sectionCache.set(key, existing);
    return { ...existing, created: false };
  }
  const created = await createSection(projectGid, name);
  // El mes nuevo va arriba, antes del más reciente (Asana la crea al final,
  // debajo de «Adicionales»). Si falla, la sección igual sirve.
  if (sections[0]) {
    await insertSectionBefore(projectGid, created.gid, sections[0].gid).catch(
      (error) => console.warn("[asana] no se pudo subir la sección", error),
    );
  }
  sectionCache.set(key, created);
  return { ...created, created: true };
}

// ── Campos personalizados (cacheados por proyecto) ───────────
const fieldCache = new Map<
  string,
  { settings: AsanaCustomFieldSetting[]; expiresAt: number }
>();

export async function getProjectCustomFields(
  projectGid: string,
): Promise<AsanaCustomFieldSetting[]> {
  const cached = fieldCache.get(projectGid);
  if (cached && cached.expiresAt > Date.now()) return cached.settings;
  const settings = await asanaRequest<AsanaCustomFieldSetting[]>(
    "GET",
    `/projects/${encodeURIComponent(projectGid)}/custom_field_settings?opt_fields=custom_field.gid,custom_field.name,custom_field.resource_subtype,custom_field.enum_options.gid,custom_field.enum_options.name,custom_field.enum_options.enabled&limit=100`,
  );
  fieldCache.set(projectGid, {
    settings,
    expiresAt: Date.now() + 10 * 60 * 1_000,
  });
  return settings;
}

/** Valores {gid campo → gid opción} para los enums que existan en el proyecto. */
export async function resolveEnumValues(
  projectGid: string,
  wanted: { field: string; options: string[] }[],
): Promise<Record<string, string>> {
  const settings = await getProjectCustomFields(projectGid);
  const values: Record<string, string> = {};
  for (const item of wanted) {
    const match = findEnumOption(settings, item.field, item.options);
    if (match) values[match.fieldGid] = match.optionGid;
  }
  return values;
}

/** `custom_fields` para crear o actualizar una tarea, desde deseos por nombre. */
export async function resolveCustomFieldValues(
  projectGid: string,
  wishes: CustomFieldWish[],
): Promise<CustomFieldValues> {
  const settings = await getProjectCustomFields(projectGid);
  return buildCustomFieldValues(settings, wishes);
}

/** Actualiza campos personalizados de una tarea (no hace nada si viene vacío). */
export async function setTaskCustomFields(
  taskGid: string,
  values: CustomFieldValues,
) {
  if (!Object.keys(values).length) return;
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { custom_fields: values },
  });
}

/**
 * Fija un campo enum por nombre ("Estado" → "Enviado a cliente") si el campo y
 * la opción existen en el proyecto. Devuelve false si no aplica.
 */
export async function setEnumFieldByName(
  taskGid: string,
  projectGid: string,
  fieldName: string,
  optionNames: string | string[],
): Promise<boolean> {
  const settings = await getProjectCustomFields(projectGid);
  const match = findEnumOption(settings, fieldName, optionNames);
  if (!match) return false;
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { custom_fields: { [match.fieldGid]: match.optionGid } },
  });
  return true;
}

// ── Tareas, comentarios y adjuntos ───────────────────────────
export async function createTask(input: {
  projectGid: string;
  sectionGid?: string | null;
  name: string;
  htmlNotes: string;
  dueOn?: string | null;
  assigneeGid?: string | null;
  customFields?: CustomFieldValues;
}): Promise<{ gid: string; url: string | null }> {
  const task = await asanaRequest<{ gid: string; permalink_url?: string }>(
    "POST",
    "/tasks?opt_fields=gid,permalink_url",
    {
      body: {
        name: input.name.slice(0, 250),
        html_notes: input.htmlNotes,
        // Asana exige `projects` (o workspace/parent) aunque vaya `memberships`:
        // solo con `memberships` responde 400 "You should specify one of
        // workspace, parent, projects".
        projects: [input.projectGid],
        ...(input.sectionGid
          ? {
              memberships: [
                { project: input.projectGid, section: input.sectionGid },
              ],
            }
          : {}),
        ...(input.dueOn ? { due_on: input.dueOn } : {}),
        ...(input.assigneeGid ? { assignee: input.assigneeGid } : {}),
        ...(input.customFields && Object.keys(input.customFields).length
          ? { custom_fields: input.customFields }
          : {}),
      },
    },
  );
  if (!task?.gid) {
    throw new AsanaApiError("Asana devolvió una tarea sin identificador.", 500);
  }
  return { gid: task.gid, url: task.permalink_url ?? null };
}

/**
 * Tareas del proyecto modificadas desde `since`, con su descripción en texto.
 * Pagina hasta `maxPages` páginas de 100 (para buscar referencias recientes).
 */
export async function listRecentTasksWithNotes(
  projectGid: string,
  since: Date,
  maxPages = 3,
): Promise<{ gid: string; name: string; notes: string }[]> {
  const out: { gid: string; name: string; notes: string }[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      project: projectGid,
      modified_since: since.toISOString(),
      limit: "100",
      opt_fields: "gid,name,notes",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<
      { gid: string; name?: string; notes?: string }[]
    >("GET", `/tasks?${params.toString()}`);
    for (const task of envelope?.data ?? []) {
      out.push({
        gid: task.gid,
        name: task.name ?? "",
        notes: task.notes ?? "",
      });
    }
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}

/** Gids de las tareas del proyecto modificadas desde `since` (paginado). */
export async function listModifiedTaskGids(
  projectGid: string,
  since: Date,
  maxPages = 3,
): Promise<string[]> {
  const out: string[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      project: projectGid,
      modified_since: since.toISOString(),
      limit: "100",
      opt_fields: "gid",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<{ gid: string }[]>(
      "GET",
      `/tasks?${params.toString()}`,
    );
    out.push(...(envelope?.data ?? []).map((task) => task.gid));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}

/** Tarea con los campos que usa el informe mensual. */
export type AsanaReportTask = {
  gid: string;
  name?: string;
  created_at?: string;
  completed?: boolean;
  due_on?: string | null;
  parent?: { gid: string } | null;
  memberships?: { section?: { name?: string } | null }[];
  custom_fields?: {
    gid: string;
    name?: string;
    resource_subtype?: string;
    display_value?: string | null;
    number_value?: number | null;
    enum_value?: { name?: string } | null;
    multi_enum_values?: { name?: string }[] | null;
  }[];
};

/**
 * Tareas del proyecto modificadas desde `since` (paginado), con sección,
 * campos y padre, para calcular métricas como el panel de Asana.
 */
export async function listProjectTasksForReport(
  projectGid: string,
  since: Date,
  maxPages = 20,
): Promise<AsanaReportTask[]> {
  const out: AsanaReportTask[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      project: projectGid,
      modified_since: since.toISOString(),
      limit: "100",
      opt_fields:
        "gid,name,created_at,completed,due_on,parent.gid,memberships.section.name,custom_fields.gid,custom_fields.name,custom_fields.resource_subtype,custom_fields.display_value,custom_fields.number_value,custom_fields.enum_value.name,custom_fields.multi_enum_values.name",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<AsanaReportTask[]>(
      "GET",
      `/tasks?${params.toString()}`,
    );
    out.push(...(envelope?.data ?? []));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}

/**
 * Fija un campo numérico por nombre si existe en el proyecto. Devuelve
 * false si el campo no existe o no es numérico.
 */
export async function setNumberFieldByName(
  taskGid: string,
  projectGid: string,
  fieldName: string,
  value: number,
): Promise<boolean> {
  const settings = await getProjectCustomFields(projectGid);
  const field = findCustomField(settings, fieldName);
  if (!field || field.resource_subtype !== "number") return false;
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { custom_fields: { [field.gid]: value } },
  });
  return true;
}

/**
 * Tarea en «Mis tareas» de un usuario (sin proyecto) con subtareas en orden.
 * Para pendientes internos como revisar y enviar el informe mensual.
 */
export async function createMyTask(input: {
  assigneeGid: string;
  name: string;
  htmlNotes: string;
  dueOn: string | null;
  subtasks: { name: string; dueOn?: string | null }[];
}): Promise<{ gid: string; permalinkUrl: string | null }> {
  const workspace = process.env.ASANA_WORKSPACE_GID?.trim();
  if (!workspace) throw new Error("Falta configurar ASANA_WORKSPACE_GID.");
  const task = await asanaRequest<{ gid: string; permalink_url?: string }>(
    "POST",
    "/tasks?opt_fields=gid,permalink_url",
    {
      body: {
        workspace,
        assignee: input.assigneeGid,
        name: input.name,
        html_notes: input.htmlNotes,
        ...(input.dueOn ? { due_on: input.dueOn } : {}),
      },
    },
  );
  // Se crean en orden y se fija la posición explícita (insert_after) para
  // que el checklist quede en el orden de trabajo.
  let previous: string | null = null;
  for (const subtask of input.subtasks) {
    const created: { gid: string } = await asanaRequest<{ gid: string }>(
      "POST",
      `/tasks/${encodeURIComponent(task.gid)}/subtasks`,
      {
        body: {
          name: subtask.name,
          assignee: input.assigneeGid,
          ...(subtask.dueOn ? { due_on: subtask.dueOn } : {}),
        },
      },
    );
    if (previous) {
      await asanaRequest(
        "POST",
        `/tasks/${encodeURIComponent(created.gid)}/setParent`,
        { body: { parent: task.gid, insert_after: previous } },
      ).catch(() => undefined);
    }
    previous = created.gid;
  }
  return { gid: task.gid, permalinkUrl: task.permalink_url ?? null };
}

export async function addStory(taskGid: string, htmlText: string) {
  return asanaRequest<{ gid: string }>(
    "POST",
    `/tasks/${encodeURIComponent(taskGid)}/stories?opt_fields=gid`,
    { body: { html_text: htmlText } },
  );
}

export async function uploadAttachment(
  taskGid: string,
  file: { filename: string; mimeType: string; content: Buffer },
) {
  const form = new FormData();
  form.append("parent", taskGid);
  form.append("resource_subtype", "asana");
  form.append(
    "file",
    new Blob([new Uint8Array(file.content)], { type: file.mimeType }),
    file.filename,
  );
  return asanaRequest<{ gid: string }>("POST", "/attachments?opt_fields=gid", {
    form,
    timeoutMs: 30_000,
  });
}

export type AsanaStory = {
  gid: string;
  text: string | null;
  html_text: string | null;
  resource_subtype: string | null;
  created_at: string | null;
  created_by: { gid: string; name?: string } | null;
  target: { gid: string } | null;
  /** Solo en cambios de campo (`enum_custom_field_changed`). */
  custom_field?: { gid?: string; name?: string } | null;
  new_enum_value?: { gid?: string; name?: string } | null;
  old_enum_value?: { gid?: string; name?: string } | null;
  /** Solo en asignaciones (`assigned`): a quién se asignó. */
  assignee?: { gid?: string; name?: string } | null;
};

const STORY_FIELDS =
  "gid,text,html_text,resource_subtype,created_at,created_by.gid,created_by.name,target.gid,custom_field.gid,custom_field.name,new_enum_value.gid,new_enum_value.name,old_enum_value.name,assignee.gid,assignee.name";

export async function getStory(storyGid: string) {
  return asanaRequest<AsanaStory>(
    "GET",
    `/stories/${encodeURIComponent(storyGid)}?opt_fields=${STORY_FIELDS}`,
  );
}

/** Archivo adjunto a una tarea (subido a Asana o enlazado desde Drive, Box…). */
export type AsanaAttachment = {
  gid: string;
  name: string;
  size?: number | null;
  host?: string | null;
  download_url?: string | null;
  created_at?: string | null;
};

/** Adjuntos de la tarea. `download_url` vence en unos minutos: descargar al tiro. */
export async function listTaskAttachments(taskGid: string, maxPages = 5) {
  const attachments: AsanaAttachment[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      parent: taskGid,
      opt_fields: "name,size,host,download_url,created_at",
      limit: "100",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<AsanaAttachment[]>(
      "GET",
      `/attachments?${params}`,
    );
    attachments.push(...(envelope?.data ?? []));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return attachments;
}

/** Descarga un adjunto subido a Asana (URL firmada, sin token). */
export async function downloadAsanaAttachment(downloadUrl: string) {
  let res: Response;
  try {
    res = await fetch(downloadUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new AsanaApiError("No se pudo descargar el adjunto de Asana.", null);
  }
  if (!res.ok) {
    throw new AsanaApiError(
      `Descarga del adjunto de Asana → HTTP ${res.status}`,
      res.status,
    );
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Todas las stories de la tarea (paginado; tope de seguridad 1.000). */
export async function listTaskStories(taskGid: string, maxPages = 10) {
  const stories: AsanaStory[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      opt_fields: STORY_FIELDS,
      limit: "100",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<AsanaStory[]>(
      "GET",
      `/tasks/${encodeURIComponent(taskGid)}/stories?${params}`,
    );
    stories.push(...(envelope?.data ?? []));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return stories;
}

export type AsanaTaskState = {
  gid: string;
  name?: string;
  completed: boolean;
  due_on?: string | null;
  projects?: { gid: string }[];
  /** Tarea madre si es una subtarea (pieza de una solicitud). */
  parent?: { gid: string } | null;
  custom_fields?: {
    gid: string;
    name?: string;
    display_value?: string | null;
    enum_value?: { gid?: string; name?: string } | null;
  }[];
};

/** Tarea con lo necesario para abrir su hilo de correo (descripción, fecha). */
export type AsanaTaskForThread = AsanaTaskState & {
  notes?: string | null;
  created_at?: string | null;
  permalink_url?: string | null;
};

export async function getTaskForThread(taskGid: string) {
  return asanaRequest<AsanaTaskForThread>(
    "GET",
    `/tasks/${encodeURIComponent(taskGid)}?opt_fields=gid,name,notes,completed,created_at,due_on,permalink_url,parent.gid,projects.gid,custom_fields.gid,custom_fields.name,custom_fields.display_value,custom_fields.enum_value.name`,
  );
}

export async function setTaskName(taskGid: string, name: string) {
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { name },
  });
}

export async function getTaskState(taskGid: string) {
  return asanaRequest<AsanaTaskState>(
    "GET",
    `/tasks/${encodeURIComponent(taskGid)}?opt_fields=gid,name,completed,due_on,projects.gid,parent.gid,custom_fields.gid,custom_fields.name,custom_fields.display_value,custom_fields.enum_value.name`,
  );
}

export type AsanaFieldValue = {
  gid: string;
  name?: string;
  resource_subtype?: string;
  text_value?: string | null;
  number_value?: number | null;
  enum_value?: { gid: string } | null;
  multi_enum_values?: { gid: string }[] | null;
};

export type AsanaTaskFields = {
  gid: string;
  completed?: boolean;
  parent?: { gid: string } | null;
  projects?: { gid: string }[];
  custom_fields?: AsanaFieldValue[];
};

/** Tarea con los valores crudos de sus campos (para copiarlos). */
export async function getTaskFields(taskGid: string) {
  return asanaRequest<AsanaTaskFields>(
    "GET",
    `/tasks/${encodeURIComponent(taskGid)}?opt_fields=gid,completed,parent.gid,projects.gid,custom_fields.gid,custom_fields.name,custom_fields.resource_subtype,custom_fields.text_value,custom_fields.number_value,custom_fields.enum_value.gid,custom_fields.multi_enum_values.gid`,
  );
}

/** Saca la tarea de un proyecto (sigue existiendo, p. ej. como subtarea). */
export async function removeTaskFromProject(
  taskGid: string,
  projectGid: string,
) {
  await asanaRequest(
    "POST",
    `/tasks/${encodeURIComponent(taskGid)}/removeProject`,
    { body: { project: projectGid } },
  );
}

/** Tareas de una sección, en el orden en que se ven en Asana. */
export async function listSectionTasks(
  sectionGid: string,
  maxPages = 5,
): Promise<{ gid: string; name: string }[]> {
  const out: { gid: string; name: string }[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      opt_fields: "gid,name",
      limit: "100",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<
      { gid: string; name?: string }[]
    >("GET", `/sections/${encodeURIComponent(sectionGid)}/tasks?${params}`);
    for (const task of envelope?.data ?? []) {
      out.push({ gid: task.gid, name: task.name ?? "" });
    }
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}

/** Mueve una tarea dentro de su sección, justo antes de otra. */
export async function moveTaskBefore(
  sectionGid: string,
  taskGid: string,
  beforeGid: string,
) {
  await asanaRequest(
    "POST",
    `/sections/${encodeURIComponent(sectionGid)}/addTask`,
    { body: { task: taskGid, insert_before: beforeGid } },
  );
}

/**
 * Ordena la sección por folio, de mayor a menor (la solicitud más nueva
 * primero; las tareas sin folio al final). Devuelve cuántas movió.
 */
export async function sortSectionByFolio(sectionGid: string) {
  const tasks = await listSectionTasks(sectionGid);
  const moves = planFolioOrder(tasks);
  for (const move of moves) {
    await moveTaskBefore(sectionGid, move.task, move.before);
  }
  return moves.length;
}

export type AsanaSubtask = { gid: string; name: string; completed: boolean };

/** Subtareas directas de una tarea (piezas de una solicitud). */
export async function listSubtasks(taskGid: string): Promise<AsanaSubtask[]> {
  const rows = await asanaRequest<
    { gid: string; name?: string; completed?: boolean }[]
  >(
    "GET",
    `/tasks/${encodeURIComponent(taskGid)}/subtasks?opt_fields=gid,name,completed&limit=100`,
  );
  return (rows ?? []).map((row) => ({
    gid: row.gid,
    name: row.name ?? "",
    completed: Boolean(row.completed),
  }));
}

/** Valor visible de un campo de la tarea por nombre (null si no está). */
export function taskFieldValue(task: AsanaTaskState, fieldName: string) {
  const wanted = foldName(fieldName);
  const field = task.custom_fields?.find(
    (item) => foldName(item.name ?? "") === wanted,
  );
  return field?.enum_value?.name ?? field?.display_value ?? null;
}

/** Responsable actual de la tarea (gid y correo), o null si no tiene. */
export async function getTaskAssignee(
  taskGid: string,
): Promise<{ gid: string; email: string | null; name: string | null } | null> {
  const task = await asanaRequest<{
    assignee?: {
      gid: string;
      email?: string | null;
      name?: string | null;
    } | null;
  }>(
    "GET",
    `/tasks/${encodeURIComponent(taskGid)}?opt_fields=assignee.gid,assignee.email,assignee.name`,
  );
  if (!task?.assignee?.gid) return null;
  return {
    gid: task.assignee.gid,
    email: task.assignee.email ?? null,
    name: task.assignee.name ?? null,
  };
}

/** Personas del espacio de trabajo con su correo (paginado). */
export async function listWorkspaceUsers(workspaceGid: string) {
  const users: { gid: string; name: string | null; email: string | null }[] =
    [];
  let offset: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const params = new URLSearchParams({
      opt_fields: "gid,name,email",
      limit: "100",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<
      { gid: string; name?: string | null; email?: string | null }[]
    >("GET", `/workspaces/${encodeURIComponent(workspaceGid)}/users?${params}`);
    for (const user of envelope?.data ?? []) {
      users.push({
        gid: user.gid,
        name: user.name ?? null,
        email: user.email ?? null,
      });
    }
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return users;
}

/** Correo de un usuario de Asana (null si el token no lo puede ver). */
export async function getUserEmail(userGid: string): Promise<string | null> {
  const user = await asanaRequest<{ email?: string | null }>(
    "GET",
    `/users/${encodeURIComponent(userGid)}?opt_fields=email`,
  );
  return user?.email ?? null;
}

/**
 * Propietario del proyecto (encargado de la cuenta): el campo nativo de
 * Asana. Null si no tiene o el token no lo ve.
 */
export async function getProjectOwner(
  projectGid: string,
): Promise<{ gid: string; name: string | null; email: string | null } | null> {
  const project = await asanaRequest<{
    owner?: {
      gid?: string;
      name?: string | null;
      email?: string | null;
    } | null;
  }>(
    "GET",
    `/projects/${encodeURIComponent(projectGid)}?opt_fields=owner.gid,owner.name,owner.email`,
  );
  const owner = project?.owner;
  return owner?.gid
    ? { gid: owner.gid, name: owner.name ?? null, email: owner.email ?? null }
    : null;
}

export async function setTaskAssignee(taskGid: string, userGid: string) {
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { assignee: userGid },
  });
}

export async function setTaskDueOn(taskGid: string, dueOn: string | null) {
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { due_on: dueOn },
  });
}

export async function setTaskCompleted(taskGid: string, completed: boolean) {
  await asanaRequest("PUT", `/tasks/${encodeURIComponent(taskGid)}`, {
    body: { completed },
  });
}

// ── Webhooks ─────────────────────────────────────────────────
export type AsanaWebhookInfo = {
  gid: string;
  active: boolean;
  target: string;
  resource: { gid: string } | null;
};

export async function createWebhook(resourceGid: string, target: string) {
  // Asana hace el handshake contra `target` ANTES de responder esta llamada.
  return asanaRequest<AsanaWebhookInfo>(
    "POST",
    "/webhooks?opt_fields=gid,active,target,resource.gid",
    {
      body: {
        resource: resourceGid,
        target,
        filters: WEBHOOK_FILTERS,
      },
      timeoutMs: 30_000,
    },
  );
}

/**
 * Stories que escucha el webhook de cada tablero: comentarios (ENTREGA,
 * CONSULTA), cambios de Estado (Fuera de alcance → borrador del 07),
 * asignaciones (→ Planificada) y cierres (aviso en Slack).
 */
export const WEBHOOK_FILTERS = [
  ...HANDLED_STORY_SUBTYPES.map((resource_subtype) => ({
    resource_type: "story",
    resource_subtype,
    action: "added",
  })),
  // Tarea nueva en el proyecto → abre el hilo en Slack.
  { resource_type: "task", action: "added" },
];

/** Filtros actuales de un webhook (para saber si hay que actualizarlos). */
export async function getWebhookFilters(webhookGid: string) {
  const hook = await asanaRequest<{
    gid: string;
    active?: boolean;
    filters?: {
      resource_type?: string | null;
      resource_subtype?: string | null;
      action?: string | null;
    }[];
  }>(
    "GET",
    `/webhooks/${encodeURIComponent(webhookGid)}?opt_fields=active,filters.resource_type,filters.resource_subtype,filters.action`,
  );
  return { active: hook?.active ?? false, filters: hook?.filters ?? [] };
}

/** Actualiza los filtros de un webhook existente (sin nuevo handshake). */
export async function updateWebhookFilters(webhookGid: string) {
  return asanaRequest<AsanaWebhookInfo>(
    "PUT",
    `/webhooks/${encodeURIComponent(webhookGid)}?opt_fields=gid,active,target,resource.gid`,
    { body: { filters: WEBHOOK_FILTERS }, timeoutMs: 30_000 },
  );
}

export async function listWebhooks(workspaceGid: string, resourceGid?: string) {
  const params = new URLSearchParams({
    workspace: workspaceGid,
    limit: "100",
    opt_fields: "gid,active,target,resource.gid",
  });
  if (resourceGid) params.set("resource", resourceGid);
  return asanaRequest<AsanaWebhookInfo[]>("GET", `/webhooks?${params}`);
}

export async function deleteWebhook(webhookGid: string) {
  await asanaRequest("DELETE", `/webhooks/${encodeURIComponent(webhookGid)}`);
}

/** Sección por nombre (la crea si no existe). */
export async function ensureSectionByName(
  projectGid: string,
  name: string,
): Promise<AsanaSection & { created: boolean }> {
  const key = `${projectGid}:${normalizeSectionName(name)}`;
  const cached = sectionCache.get(key);
  if (cached) return { ...cached, created: false };
  const sections = await listSections(projectGid);
  const existing = sections.find(
    (section) =>
      normalizeSectionName(section.name) === normalizeSectionName(name),
  );
  if (existing) {
    sectionCache.set(key, existing);
    return { ...existing, created: false };
  }
  const created = await createSection(projectGid, name);
  sectionCache.set(key, created);
  return { ...created, created: true };
}

/** Mueve una tarea a una sección del proyecto. */
export async function addTaskToSection(sectionGid: string, taskGid: string) {
  await asanaRequest(
    "POST",
    `/sections/${encodeURIComponent(sectionGid)}/addTask`,
    { body: { task: taskGid } },
  );
}

/**
 * Garantiza que un campo enum del proyecto tenga la opción `optionName`
 * (p. ej. «Noviembre» en «Mes de Trabajo»). La crea si falta y limpia el caché
 * de campos del proyecto. Devuelve false si el campo no existe en el proyecto.
 */
export async function ensureEnumOption(
  projectGid: string,
  fieldName: string,
  optionName: string,
): Promise<boolean> {
  const settings = await getProjectCustomFields(projectGid);
  if (findEnumOption(settings, fieldName, [optionName])) return true;
  const field = findCustomField(settings, fieldName);
  if (!field || field.resource_subtype !== "enum") return false;
  await asanaRequest(
    "POST",
    `/custom_fields/${encodeURIComponent(field.gid)}/enum_options`,
    { body: { name: optionName, enabled: true } },
  );
  fieldCache.delete(projectGid);
  return true;
}

// ── Proyectos (preparación de proyectos nuevos) ──────────────
export type AsanaProjectInfo = {
  gid: string;
  name: string;
  created_at?: string;
  archived?: boolean;
  html_notes?: string;
  permalink_url?: string;
  team?: { gid: string; name?: string } | null;
  members?: { gid: string; email?: string | null }[];
};

/** Proyectos activos del workspace (paginado), con equipo y descripción. */
export async function listWorkspaceProjects(
  maxPages = 10,
): Promise<AsanaProjectInfo[]> {
  const workspace = process.env.ASANA_WORKSPACE_GID?.trim();
  if (!workspace) throw new Error("Falta configurar ASANA_WORKSPACE_GID.");
  const out: AsanaProjectInfo[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      workspace,
      archived: "false",
      limit: "100",
      opt_fields:
        "gid,name,created_at,archived,html_notes,permalink_url,team.gid,team.name,members.gid,members.email",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<AsanaProjectInfo[]>(
      "GET",
      `/projects?${params}`,
    );
    out.push(...(envelope?.data ?? []));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}

/** Reemplaza la descripción (html) de un proyecto. */
export async function setProjectHtmlNotes(projectGid: string, html: string) {
  await asanaRequest("PUT", `/projects/${encodeURIComponent(projectGid)}`, {
    body: { html_notes: html },
  });
}

/** Tareas (no completadas) de un proyecto, solo gid y nombre. */
export async function listProjectOpenTasks(projectGid: string) {
  const params = new URLSearchParams({
    project: projectGid,
    completed_since: "now",
    limit: "100",
    opt_fields: "gid,name",
  });
  return (
    (await asanaRequest<{ gid: string; name?: string }[]>(
      "GET",
      `/tasks?${params}`,
    )) ?? []
  );
}

export type OpenProjectTask = {
  gid: string;
  name: string;
  due_on: string | null;
  permalink_url?: string;
  assignee?: { name?: string; email?: string } | null;
  memberships?: { section?: { name?: string } | null }[];
  custom_fields?: { name?: string; display_value?: string | null }[];
};

/** Tareas abiertas (de primer nivel) de un proyecto, con responsable y Estado. */
export async function listOpenProjectTasks(
  projectGid: string,
  maxPages = 3,
): Promise<OpenProjectTask[]> {
  const out: OpenProjectTask[] = [];
  let offset: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      project: projectGid,
      completed_since: "now",
      limit: "100",
      opt_fields:
        "gid,name,due_on,permalink_url,assignee.name,assignee.email,memberships.section.name,custom_fields.name,custom_fields.display_value",
    });
    if (offset) params.set("offset", offset);
    const envelope = await asanaRequestEnvelope<OpenProjectTask[]>(
      "GET",
      `/tasks?${params.toString()}`,
    );
    out.push(...(envelope?.data ?? []));
    offset = envelope?.next_page?.offset ?? null;
    if (!offset) break;
  }
  return out;
}
