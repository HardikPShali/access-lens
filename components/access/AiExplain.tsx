"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CircleStop, Copy, RotateCcw, Sparkles } from "lucide-react";
import { buildExplainRequest } from "@/lib/ai/explain";
import type { PermissionSet, Role } from "@/lib/access/types";
import { useAccess } from "./store";

type Status = "idle" | "streaming" | "done" | "error";

/** Streams a plain-English explanation of the role (or its unsaved draft), its risks and the safest fix. */
export function AiExplain({ role, permissions, isDraft }: { role: Role; permissions: PermissionSet; isDraft: boolean }) {
  const { state } = useAccess();
  const [status, setStatus] = useState<Status>("idle");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  // Cancel an in-flight request on unmount; the parent keys this component by role id.
  useEffect(() => () => abortRef.current?.abort(), []);

  async function start() {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setStatus("streaming");
    setText("");
    setError("");
    try {
      const res = await fetch("/api/ai/explain", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(buildExplainRequest(role, permissions, state)),
        signal: controller.signal,
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error ?? `Request failed (${res.status}).`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        setText((t) => t + decoder.decode(value, { stream: true }));
      }
      setStatus("done");
    } catch (e) {
      if (controller.signal.aborted) {
        setStatus("done");
        return;
      }
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStatus("error");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Explanation copied");
    } catch {
      toast.error("Copy failed. Select the text instead.");
    }
  }

  return (
    <section className="ai-explain" aria-labelledby={`ai-explain-${role.id}`}>
      <div className="ai-explain-head">
        <div>
          <h3 id={`ai-explain-${role.id}`}><Sparkles />Explain in plain English</h3>
          <p>
            An AI summary of what {role.name}{isDraft ? " (with your unsaved changes)" : ""} can do, the risks behind any findings and the safest fix.
            Only permissions and member counts are sent, never names or emails.
          </p>
        </div>
        <div className="ai-explain-actions">
          {status === "done" && text ? <button className="ghost" onClick={copy}><Copy />Copy</button> : null}
          {status === "streaming" ? (
            <button className="ghost" onClick={() => abortRef.current?.abort()}><CircleStop />Stop</button>
          ) : (
            <button className="save" onClick={start}>
              {status === "idle" ? <><Sparkles />Explain role</> : <><RotateCcw />Explain again</>}
            </button>
          )}
        </div>
      </div>
      <div aria-live="polite" aria-busy={status === "streaming"}>
        {status === "error" ? <p className="ai-error" role="alert">{error}</p> : null}
        {text ? <pre className="ai-output">{text}{status === "streaming" ? <span className="caret" aria-hidden="true">▍</span> : null}</pre> : null}
        {status === "streaming" && !text ? <p className="muted-note">Reading the permission matrix…</p> : null}
      </div>
    </section>
  );
}
