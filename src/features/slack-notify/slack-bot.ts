import "server-only";

/**
 * Cliente mínimo de la API de Slack con el token del bot Noma
 * (SLACK_BOT_TOKEN, `xoxb-…`). Es el único camino para publicar avisos: nunca
 * se usa un token de usuario.
 */

const TIMEOUT_MS = 8_000;

export function slackBotConfigured() {
  return Boolean(botToken());
}

function botToken() {
  const token = process.env.SLACK_BOT_TOKEN?.trim();
  // Solo tokens de bot: un token de usuario (xoxp-) no se acepta.
  return token && token.startsWith("xoxb-") ? token : null;
}

type SlackApiResponse = { ok: boolean; error?: string; [key: string]: unknown };

async function slackApi<T extends SlackApiResponse>(
  method: string,
  body: Record<string, unknown>,
  { form = false }: { form?: boolean } = {},
): Promise<T> {
  const token = botToken();
  if (!token) throw new Error("SLACK_BOT_TOKEN no configurado.");
  const response = await fetch(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: form
      ? {
          authorization: `Bearer ${token}`,
          "content-type": "application/x-www-form-urlencoded",
        }
      : {
          authorization: `Bearer ${token}`,
          "content-type": "application/json; charset=utf-8",
        },
    body: form
      ? new URLSearchParams(
          Object.entries(body).map(([k, v]) => [k, String(v)]),
        ).toString()
      : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Slack ${method}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

/** Publica como el bot Noma; con `threadTs`, responde en ese hilo. */
export async function postBotMessage(input: {
  channel: string;
  text: string;
  mrkdwn: string;
  threadTs?: string | null;
}): Promise<{ ts: string; channel: string }> {
  const result = await slackApi<
    SlackApiResponse & { ts?: string; channel?: string }
  >("chat.postMessage", {
    channel: input.channel,
    text: input.text,
    blocks: [
      {
        type: "section",
        text: { type: "mrkdwn", text: input.mrkdwn.slice(0, 2900) },
      },
    ],
    unfurl_links: false,
    unfurl_media: false,
    ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
  });
  if (!result.ok || !result.ts) {
    throw new Error(`Slack chat.postMessage: ${result.error ?? "sin ts"}`);
  }
  return { ts: result.ts, channel: result.channel ?? input.channel };
}

/**
 * Mensaje directo como el bot Noma a una persona (scope `im:write`): con el
 * id de usuario como canal, Slack abre el DM si no existe.
 */
export async function postBotDirectMessage(input: {
  userId: string;
  text: string;
}): Promise<{ ts: string; channel: string }> {
  return postBotMessage({
    channel: input.userId,
    text: input.text,
    mrkdwn: input.text,
  });
}

export type SlackMember = { id: string; name: string; title: string | null };

/** Personas del workspace (sin bots ni cuentas eliminadas), por nombre. */
export async function listWorkspaceMembers(): Promise<SlackMember[]> {
  const members: SlackMember[] = [];
  let cursor = "";
  for (let page = 0; page < 10; page++) {
    const result = await slackApi<
      SlackApiResponse & {
        members?: {
          id: string;
          deleted?: boolean;
          is_bot?: boolean;
          is_app_user?: boolean;
          real_name?: string;
          name?: string;
          profile?: {
            real_name?: string;
            display_name?: string;
            title?: string;
          };
        }[];
        response_metadata?: { next_cursor?: string };
      }
    >(
      "users.list",
      { limit: 200, ...(cursor ? { cursor } : {}) },
      { form: true },
    );
    if (!result.ok) throw new Error(`Slack users.list: ${result.error}`);
    for (const m of result.members ?? []) {
      if (m.deleted || m.is_bot || m.is_app_user || m.id === "USLACKBOT")
        continue;
      const name =
        m.profile?.real_name?.trim() || m.real_name?.trim() || m.name || m.id;
      members.push({ id: m.id, name, title: m.profile?.title?.trim() || null });
    }
    cursor = result.response_metadata?.next_cursor ?? "";
    if (!cursor) break;
  }
  return members.sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** Usuario de Slack por correo (null si no existe o falta el permiso). */
export async function lookupSlackUserByEmail(
  email: string,
): Promise<string | null> {
  const result = await slackApi<SlackApiResponse & { user?: { id?: string } }>(
    "users.lookupByEmail",
    { email },
    { form: true },
  );
  if (!result.ok) {
    if (result.error !== "users_not_found") {
      console.error("[slack-notify:lookup]", result.error);
    }
    return null;
  }
  return result.user?.id ?? null;
}

/** Reemplaza el texto de un mensaje del bot (agrupación de 60 s). */
export async function updateBotMessage(input: {
  channel: string;
  ts: string;
  text: string;
  mrkdwn: string;
}): Promise<void> {
  const result = await slackApi<SlackApiResponse>("chat.update", {
    channel: input.channel,
    ts: input.ts,
    text: input.text,
    blocks: [
      {
        type: "section",
        text: { type: "mrkdwn", text: input.mrkdwn.slice(0, 2900) },
      },
    ],
  });
  if (!result.ok) {
    throw new Error(`Slack chat.update: ${result.error ?? "error"}`);
  }
}

export type BotChannel = {
  id: string;
  name: string;
  isPrivate: boolean;
  /** El bot está en el canal (en los privados, necesario para publicar). */
  isMember: boolean;
};

/**
 * Canales que ve el bot (públicos y los privados donde está invitado),
 * sin archivados. Permisos: channels:read y groups:read.
 */
export async function listBotChannels(): Promise<BotChannel[]> {
  const out: BotChannel[] = [];
  let cursor = "";
  for (let page = 0; page < 10; page += 1) {
    const result = await slackApi<
      SlackApiResponse & {
        channels?: {
          id: string;
          name: string;
          is_private?: boolean;
          is_member?: boolean;
        }[];
        response_metadata?: { next_cursor?: string };
      }
    >(
      "conversations.list",
      {
        types: "public_channel,private_channel",
        exclude_archived: "true",
        limit: "1000",
        ...(cursor ? { cursor } : {}),
      },
      { form: true },
    );
    if (!result.ok) {
      throw new Error(`Slack conversations.list: ${result.error ?? "error"}`);
    }
    for (const channel of result.channels ?? []) {
      out.push({
        id: channel.id,
        name: channel.name,
        isPrivate: Boolean(channel.is_private),
        isMember: Boolean(channel.is_member),
      });
    }
    cursor = result.response_metadata?.next_cursor ?? "";
    if (!cursor) break;
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Correo de un usuario de Slack (permiso users:read.email). */
export async function getSlackUserEmail(
  userId: string,
): Promise<string | null> {
  const result = await slackApi<
    SlackApiResponse & {
      user?: { is_bot?: boolean; profile?: { email?: string } };
    }
  >("users.info", { user: userId }, { form: true });
  if (!result.ok || result.user?.is_bot) return null;
  return result.user?.profile?.email?.toLowerCase() ?? null;
}

export type SlackHistoryMessage = {
  ts: string;
  text: string;
  user?: string;
  botId?: string;
};

/**
 * Mensajes recientes de una conversación (mensaje directo o canal): con
 * `threadTs`, las respuestas de ese hilo; si no, los últimos del canal.
 * Permisos: im:history (directos) o channels:history (canales).
 */
export async function getConversationMessages(input: {
  channel: string;
  threadTs?: string | null;
  limit?: number;
}): Promise<SlackHistoryMessage[]> {
  const limit = String(input.limit ?? 12);
  const result = await slackApi<
    SlackApiResponse & {
      messages?: {
        ts: string;
        text?: string;
        user?: string;
        bot_id?: string;
      }[];
    }
  >(
    input.threadTs ? "conversations.replies" : "conversations.history",
    input.threadTs
      ? { channel: input.channel, ts: input.threadTs, limit }
      : { channel: input.channel, limit },
    { form: true },
  );
  if (!result.ok) {
    throw new Error(`Slack historial: ${result.error ?? "error"}`);
  }
  const messages = (result.messages ?? []).map((m) => ({
    ts: m.ts,
    text: m.text ?? "",
    user: m.user,
    botId: m.bot_id,
  }));
  // conversations.history viene del más nuevo al más antiguo.
  return input.threadTs ? messages : messages.reverse();
}

/**
 * Sube un archivo como el bot Noma y lo comparte en el canal (o en el hilo).
 * Requiere el scope `files:write`.
 */
export async function uploadBotFile(input: {
  channel: string;
  threadTs?: string | null;
  filename: string;
  title: string;
  content: Buffer;
  initialComment?: string;
}): Promise<{ fileId: string }> {
  const ticket = await slackApi<
    SlackApiResponse & { upload_url?: string; file_id?: string }
  >(
    "files.getUploadURLExternal",
    { filename: input.filename, length: input.content.length },
    { form: true },
  );
  if (!ticket.ok || !ticket.upload_url || !ticket.file_id) {
    throw new Error(
      `Slack files.getUploadURLExternal: ${ticket.error ?? "sin url"}`,
    );
  }
  const upload = await fetch(ticket.upload_url, {
    method: "POST",
    body: new Uint8Array(input.content),
    signal: AbortSignal.timeout(30_000),
  });
  if (!upload.ok) {
    throw new Error(`Slack upload: HTTP ${upload.status}`);
  }
  const done = await slackApi<SlackApiResponse>(
    "files.completeUploadExternal",
    {
      files: [{ id: ticket.file_id, title: input.title }],
      channel_id: input.channel,
      ...(input.threadTs ? { thread_ts: input.threadTs } : {}),
      ...(input.initialComment
        ? { initial_comment: input.initialComment }
        : {}),
    },
  );
  if (!done.ok) {
    throw new Error(`Slack files.completeUploadExternal: ${done.error}`);
  }
  return { fileId: ticket.file_id };
}

/** Archivo de Slack (campos que se usan; los clips de audio traen transcripción). */
export type SlackFileInfo = {
  id: string;
  name?: string;
  mimetype?: string;
  filetype?: string;
  subtype?: string;
  url_private_download?: string;
  url_private?: string;
  vtt?: string;
  transcription?: {
    status?: string;
    preview?: { content?: string; has_more?: boolean };
  };
};

/** `files.info` con el token del bot (scope `files:read`). */
export async function getBotFileInfo(fileId: string): Promise<SlackFileInfo> {
  const result = await slackApi<SlackApiResponse & { file?: SlackFileInfo }>(
    "files.info",
    { file: fileId },
    { form: true },
  );
  if (!result.ok || !result.file) {
    throw new Error(`Slack files.info: ${result.error ?? "sin archivo"}`);
  }
  return result.file;
}

/** Descarga un archivo privado de Slack (scope `files:read`). */
export async function downloadBotFile(url: string): Promise<Buffer> {
  const token = botToken();
  if (!token) throw new Error("SLACK_BOT_TOKEN no configurado.");
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Slack descarga: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}
