# Access Lens

Access Lens is a visual workspace for designing, testing and auditing role-based access before permission mistakes reach production.

## The problem

Access control is usually spread across policy files, database rows and tribal knowledge. That makes a small permission change difficult to review and easy to get wrong. Access Lens gives product, security and engineering teams one understandable view of the system.

## Product capabilities

- **Roles** – search, create (blank or copied), rename, recolor, duplicate and delete roles (members are reassigned). Edit a permission matrix across six resources; unsaved drafts are kept per role, highlighted cell by cell and reviewable in one "View changes" diff.
- **Least-privilege analysis** – seven guardrails (privilege escalation, append-only audit log, separation of duties, external-member writes, destructive actions, blind writes, stale API keys) run live against saved roles and drafts.
- **Approvals** – changes that introduce high or critical findings become change requests that a *different* admin must approve (four-eyes rule).
- **Permission simulator** – check whether any person can perform an action, optionally including unsaved drafts, and see how many people hold that access.
- **People** – invite (with external-domain warnings), change roles, suspend, reactivate, accept invites and remove members; filter by role, status or text.
- **Policies** – severity summary, findings with one-click fixes, guardrail toggles, an effective-access overview and export of a compiled, versioned policy JSON.
- **Audit log** – every change is recorded; filter by category, actor or text, grouped by day, exportable as CSV.
- **Settings** – workspace identity, company domain, approval policy, stale-key window, "acting as" admin switch, API key create/rotate/revoke, backup export/import (validated) and demo reset.
- **Explain in plain English (AI)** – on any role, "Explain role" sends its permissions (including unsaved drafts), the draft diff, guardrail findings and member counts to a language model, which streams back what the role can do, why each risk matters and the smallest fix. No names or emails leave the browser.
- **⌘K command palette**, hash-based navigation, mobile tab bar, keyboard focus styles and reduced-motion support.

## Engineering decisions

- The domain lives in `lib/access/` as plain TypeScript: `engine.ts` (evaluation, diffing, guardrail analysis, policy compilation), `reducer.ts` (pure state transitions that also write the audit trail) and `seed.ts` (synthetic workspace).
- `components/access/store.tsx` wraps the reducer in React context, persists to `localStorage` and validates imports with Zod.
- Findings are derived from state rather than stored, so they can never drift from the permissions they describe.
- The app renders client-side only after mount, which avoids hydration mismatches with browser-stored data.
- Radix primitives (Checkbox, Dialog, Switch) and cmdk provide accessible controls.

## AI explanation: how it works

- `lib/ai/explain.ts` builds the request from the same engine the UI uses: grants per resource with sensitivity, resources with no access, the draft diff and the live guardrail findings. Members are sent only as counts (total, external, suspended), never names or emails. It is pure TypeScript and unit-tested, including the streaming parser.
- The prompt is written for a non-technical reader such as a manager or auditor, forbids invented risks, and asks for the smallest permission change that removes the most serious finding.
- `worker/ai.ts` exposes `POST /api/ai/explain` on the Cloudflare Worker. It validates and size-limits the request, calls an OpenAI-compatible Chat Completions endpoint with `stream: true`, and re-streams only the text. The API key never reaches the browser.
- Free by default: it uses Google's free Gemini API tier through its OpenAI-compatible endpoint. Set `AI_BASE_URL` to switch to OpenAI, Azure OpenAI or Groq.

### Configure (free)

1. Create a free Gemini API key in Google AI Studio (https://aistudio.google.com/apikey).
2. **Vercel (live site):** in the project's Settings → Environment Variables, add `AI_API_KEY` with that key, then redeploy. `api/ai/explain.ts` is a Vercel Edge Function that serves `POST /api/ai/explain` with the same handler as the Worker.
3. **Cloudflare (optional):** `npx wrangler secret put AI_API_KEY`.

Optional variables: `AI_MODEL` (default `gemini-flash-latest`), `AI_BASE_URL`, `AI_API_VERSION` (Azure). For local development put `AI_API_KEY=...` in a `.dev.vars` file (git-ignored). Without a key the feature shows a "not configured" message.

## Run locally

```bash
npm ci
npm run dev
```

## Verify

```bash
npm run build
npm run lint
npm test   # builds, then runs the engine and reducer tests in tests/
```

## Next step

A production version would compile the visual policy into a versioned authorization model, evaluate it server-side and require approval for changes that introduce privilege escalation.
