import { analyzeRole, diffPermissions, isExternal } from "../access/engine.ts";
import type { AccessState, PermissionSet, Role } from "../access/types.ts";

/** Hard cap on the request body the worker accepts. */
export const MAX_REQUEST_BYTES = 20_000;

export type ExplainRequest = {
  role: string;
  description: string;
  isDraft: boolean;
  grants: { resource: string; sensitivity: string; actions: string[] }[];
  noAccess: string[];
  draftChanges: { resource: string; action: string; change: "added" | "removed" }[];
  findings: { severity: string; title: string; detail: string }[];
  members: { total: number; external: number; suspended: number };
  approvalRequired: boolean;
};

/**
 * Builds the compact request the AI explains: what the role (or its unsaved draft) can do on each
 * resource, what changed, which guardrails it breaks and how many people hold it.
 * Member names and emails are never sent; only counts. Pure and unit-tested.
 */
export function buildExplainRequest(role: Role, permissions: PermissionSet, state: AccessState): ExplainRequest {
  const resourceName = (id: string) => state.resources.find((r) => r.id === id)?.name ?? id;
  const members = state.people.filter((p) => p.roleId === role.id);
  const changes = diffPermissions(role.permissions, permissions);
  return {
    role: role.name,
    description: role.description.slice(0, 300),
    isDraft: changes.length > 0,
    grants: state.resources
      .filter((r) => (permissions[r.id] ?? []).length > 0)
      .map((r) => ({ resource: r.name, sensitivity: r.sensitivity, actions: [...(permissions[r.id] ?? [])] })),
    noAccess: state.resources.filter((r) => !(permissions[r.id] ?? []).length).map((r) => r.name),
    draftChanges: changes.map((c) => ({ resource: resourceName(c.resourceId), action: c.action, change: c.change })),
    findings: analyzeRole(role, permissions, state).map(({ severity, title, detail }) => ({ severity, title, detail })),
    members: {
      total: members.length,
      external: members.filter((p) => isExternal(p, state.settings.domain)).length,
      suspended: members.filter((p) => p.status === "suspended").length,
    },
    approvalRequired: state.settings.requireApproval,
  };
}

export const SYSTEM_PROMPT = `You are a security engineer explaining a role in a role-based access control system to a non-technical manager or auditor.
Use only the facts given. Never invent resources, permissions, people or risks.
Write plain text (no markdown tables, no code fences), under 230 words, with exactly these headings on their own lines:
In plain English
Risks
Safest fix
Under "In plain English", describe what someone with this role can and cannot do, in everyday language, grouped by resource.
Under "Risks", explain each finding and why it matters for the business; if there are none, say the role passes every active guardrail.
Under "Safest fix", give the smallest permission change that removes the most serious risk, naming the exact resource and action. If the input is a draft, say whether it can be saved as it is.`;

export function explainUserMessage(req: ExplainRequest): string {
  return [
    `Role: ${req.role}${req.isDraft ? " (unsaved draft)" : ""}`,
    `Description: ${req.description || "none"}`,
    `Grants:\n${req.grants.map((g) => `- ${g.resource} (${g.sensitivity} sensitivity): ${g.actions.join(", ")}`).join("\n") || "- none"}`,
    `No access: ${req.noAccess.join(", ") || "none"}`,
    req.isDraft ? `Draft changes:\n${req.draftChanges.map((c) => `- ${c.change} ${c.action} on ${c.resource}`).join("\n")}` : "Draft changes: none",
    `Guardrail findings:\n${req.findings.map((f) => `- [${f.severity}] ${f.title}: ${f.detail}`).join("\n") || "- none"}`,
    `Members: ${req.members.total} total, ${req.members.external} external, ${req.members.suspended} suspended`,
    `Four-eyes approval for high-risk changes: ${req.approvalRequired ? "on" : "off"}`,
  ].join("\n\n");
}

/**
 * Extracts the text deltas from a chunk of an OpenAI-compatible server-sent event stream.
 * Returns the text found and any incomplete trailing line to prepend to the next chunk.
 */
export function parseSseChunk(buffer: string): { text: string; rest: string; done: boolean } {
  const lines = buffer.split("\n");
  const rest = lines.pop() ?? "";
  let text = "";
  let done = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") {
      done = true;
      continue;
    }
    try {
      const delta = JSON.parse(data)?.choices?.[0]?.delta?.content;
      if (typeof delta === "string") text += delta;
    } catch {
      // Ignore keep-alives and malformed lines rather than breaking the stream.
    }
  }
  return { text, rest, done };
}
