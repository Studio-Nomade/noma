import { redirect } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { SlackDmForm } from "@/features/slack-notify/dm-form";
import {
  listWorkspaceMembers,
  slackBotConfigured,
} from "@/features/slack-notify/slack-bot";
import { requireUser } from "@/lib/auth";
import { roleFor } from "@/lib/roles";

export const metadata = { title: "Mensajes directos de Noma" };
export const dynamic = "force-dynamic";

/** Mensaje directo en Slack a personas del equipo, publicado por el bot Noma. */
export default async function SlackDmPage() {
  const user = await requireUser();
  if (!roleFor(user.email).isSuperAdmin) redirect("/");

  const members = slackBotConfigured()
    ? await listWorkspaceMembers().catch((error) => {
        console.error("[slack-dm:members]", error);
        return [];
      })
    : [];

  return (
    <>
      <PageHeader
        title="Mensajes directos de Noma"
        description="Escribe por mensaje directo de Slack a una o varias personas del equipo. Lo publica el bot Noma, nunca una cuenta personal."
      />
      {members.length ? (
        <SlackDmForm members={members} />
      ) : (
        <EmptyState
          icon={MessageSquareText}
          title="Sin personas para mostrar"
          description="El bot de Slack no está configurado o no pudo listar el workspace (scopes users:read e im:write)."
        />
      )}
    </>
  );
}
