import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_REQUEST_BYTES, buildExplainRequest, explainUserMessage, parseSseChunk } from "../lib/ai/explain.ts";
import { createSeed } from "../lib/access/seed.ts";

const NOW = new Date("2026-10-21T12:00:00Z");
const seed = createSeed(NOW);
const role = seed.roles[0];

test("saved role: grants, no draft changes, member counts only", () => {
  const req = buildExplainRequest(role, role.permissions, seed);
  assert.equal(req.isDraft, false);
  assert.equal(req.draftChanges.length, 0);
  assert.equal(req.grants.length + req.noAccess.length, seed.resources.length);
  const json = JSON.stringify(req);
  for (const p of seed.people) assert.ok(!json.includes(p.email), "never sends member emails");
  assert.ok(json.length < MAX_REQUEST_BYTES);
});

test("draft that adds a risky grant is marked as a draft and lists the change and new findings", () => {
  const sensitive = seed.resources.find((r) => r.sensitivity === "high");
  const draft = { ...role.permissions, [sensitive.id]: ["view", "create", "edit", "delete"] };
  const req = buildExplainRequest(role, draft, seed);
  assert.equal(req.isDraft, true);
  assert.ok(req.draftChanges.some((c) => c.change === "added" && c.resource === sensitive.name));
  assert.match(explainUserMessage(req), /\(unsaved draft\)/);
});

test("SSE parser joins deltas and keeps partial lines", () => {
  const a = parseSseChunk('data: {"choices":[{"delta":{"content":"In "}}]}\ndata: {"choices":[{"delta":{"content":"plain"}}]}\ndata: {"ch');
  assert.equal(a.text, "In plain");
  const b = parseSseChunk(a.rest + 'oices":[{"delta":{"content":"!"}}]}\ndata: [DONE]\n');
  assert.equal(b.text, "!");
  assert.equal(b.done, true);
});
