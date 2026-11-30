import { z } from "zod";
import type { GenerateStructuredInput } from "./provider";

/**
 * Partes puras de la salida estructurada con Claude (sin `server-only`, para
 * poder probarlas): el cuerpo de la llamada y la lectura de la respuesta.
 */

export const DEFAULT_REQUESTS_ANTHROPIC_MODEL = "claude-sonnet-5-5";

const UNSUPPORTED_NUMBER_KEYS = [
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
];

/**
 * Quita los límites numéricos: la salida estructurada de Claude los rechaza
 * («For 'integer' type, properties maximum, minimum are not supported») y Zod
 * los agrega solo con `.int()`. La validación con Zod de la respuesta sigue.
 */
function stripNumberBounds(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripNumberBounds);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  const obj = node as Record<string, unknown>;
  const numeric = obj.type === "integer" || obj.type === "number";
  for (const [key, value] of Object.entries(obj)) {
    if (numeric && UNSUPPORTED_NUMBER_KEYS.includes(key)) continue;
    out[key] = stripNumberBounds(value);
  }
  return out;
}

/** JSON Schema para `output_config.format` (objeto, sin `$schema`). */
export function outputJsonSchema(schema: z.ZodType) {
  const json = stripNumberBounds(
    z.toJSONSchema(schema, { target: "draft-7" }),
  ) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

/**
 * Cuerpo de la llamada a Claude con JSON outputs (`output_config.format`).
 *
 * Claude Sonnet/Opus 5.5 rechazan `tool_choice` forzado ("tool"/"any") con un
 * 400, así que la salida estructurada va por JSON outputs: la respuesta trae un
 * bloque de texto con el JSON que cumple el schema. El razonamiento siempre
 * está activo en estos modelos; `effort` controla cuánto (bajo para extraer).
 */
export function anthropicStructuredBody<T>(
  input: GenerateStructuredInput<T>,
  env: Record<string, string | undefined> = process.env,
) {
  return {
    model:
      env.REQUESTS_ANTHROPIC_MODEL?.trim() || DEFAULT_REQUESTS_ANTHROPIC_MODEL,
    max_tokens: input.maxOutputTokens ?? 8_192,
    system: input.instructions,
    messages: [{ role: "user", content: input.input }],
    output_config: {
      effort: env.REQUESTS_ANTHROPIC_EFFORT?.trim() || "low",
      format: {
        type: "json_schema",
        schema: outputJsonSchema(input.schema as z.ZodType),
      },
    },
  };
}

/** Bloque de system con caché opcional (contexto estable: catálogo, memoria). */
export type ClaudeSystemBlock = { text: string; cache?: boolean };

export type ClaudeStructuredRequest = {
  model: string;
  effort: string;
  maxTokens: number;
  system: ClaudeSystemBlock[];
  input: string;
  schema: z.ZodType;
};

/**
 * Cuerpo general con JSON outputs y bloques de system. Los bloques marcados con
 * `cache` llevan `cache_control` (caché efímera de 5 min): así varias llamadas
 * seguidas del cotizador reutilizan el catálogo y la memoria sin re-cobrarlos.
 */
export function claudeStructuredBody(request: ClaudeStructuredRequest) {
  return {
    model: request.model,
    max_tokens: request.maxTokens,
    system: request.system
      .filter((block) => block.text.trim())
      .map((block) => ({
        type: "text" as const,
        text: block.text,
        ...(block.cache
          ? { cache_control: { type: "ephemeral" as const } }
          : {}),
      })),
    messages: [{ role: "user" as const, content: request.input }],
    output_config: {
      effort: request.effort,
      format: {
        type: "json_schema" as const,
        schema: outputJsonSchema(request.schema),
      },
    },
  };
}

export type AnthropicMessage = {
  model?: string;
  content?: { type: string; text?: string }[];
  stop_reason?: string;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
    cache_creation_input_tokens?: number;
  };
};

/** Tokens de la respuesta de Claude (0 si faltan). */
export function usageFromMessage(body: AnthropicMessage) {
  const usage = body.usage ?? {};
  const n = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.round(value))
      : 0;
  return {
    inputTokens: n(usage.input_tokens),
    outputTokens: n(usage.output_tokens),
    cacheReadTokens: n(usage.cache_read_input_tokens),
    cacheWriteTokens: n(usage.cache_creation_input_tokens),
  };
}

/** Extrae y valida el JSON del bloque de texto (ignora bloques de razonamiento). */
export function parseStructuredMessage<T>(
  body: AnthropicMessage,
  schema: GenerateStructuredInput<T>["schema"],
): T {
  const stop = body.stop_reason ?? "?";
  const text = (body.content ?? [])
    .filter((item) => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("")
    .trim();
  if (!text) {
    throw new Error(
      `Claude no devolvió una salida estructurada (stop_reason: ${stop}).`,
    );
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error(`Salida de Claude no es JSON (stop_reason: ${stop}).`);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    // Rutas y códigos de Zod, sin valores del correo.
    const issues = parsed.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join(".") || "(raíz)"}:${issue.code}`)
      .join(", ");
    throw new Error(
      `Salida de Claude inválida (stop_reason: ${stop}; ${issues}).`,
    );
  }
  return parsed.data;
}
