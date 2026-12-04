"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { handleActionError, type ActionResult } from "@/lib/actions";
import { roleFor } from "@/lib/roles";
import { postBotDirectMessage, slackBotConfigured } from "./slack-bot";

const dmSchema = z.object({
  userIds: z
    .array(z.string().regex(/^[UW][A-Z0-9]{6,}$/, "Elige a quién escribir."))
    .min(1, "Elige al menos una persona."),
  text: z.string().trim().min(1, "Escribe el mensaje.").max(4000),
});

/**
 * Envía un mensaje directo como el bot Noma a una o varias personas del
 * workspace. Solo Dirección. Cada persona recibe su propio DM.
 */
export async function sendSlackDirectMessages(
  input: z.input<typeof dmSchema>,
): Promise<ActionResult<{ sent: number; failed: string[] }>> {
  try {
    const user = await requireUser();
    if (!roleFor(user.email).isSuperAdmin) {
      throw new Error("Acción no autorizada: requiere Dirección.");
    }
    if (!slackBotConfigured()) {
      throw new Error("El bot de Slack de Noma no está configurado.");
    }
    const data = dmSchema.parse(input);
    const failed: string[] = [];
    let sent = 0;
    for (const userId of data.userIds) {
      try {
        await postBotDirectMessage({ userId, text: data.text });
        sent++;
      } catch (error) {
        console.error("[slack-dm]", userId, error);
        failed.push(userId);
      }
    }
    return { ok: true, data: { sent, failed } };
  } catch (err) {
    return handleActionError(err, "sendSlackDirectMessages");
  }
}
