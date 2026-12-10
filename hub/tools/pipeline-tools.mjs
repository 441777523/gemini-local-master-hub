import { z } from "zod";

const FORBIDDEN_PATH_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function resolveDotPath(obj, dotPath) {
  if (!dotPath) return obj;
  let cur = obj;
  for (const seg of String(dotPath).split(".")) {
    if (FORBIDDEN_PATH_KEYS.has(seg)) return undefined;
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    if (!Object.prototype.hasOwnProperty.call(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

function lookupTemplateExpr(expr, stepMap) {
  const m = String(expr || "").trim().match(/^steps\.([a-zA-Z0-9_-]+)(?:\.(text|json(?:\.([a-zA-Z0-9_.-]+))?))?$/);
  if (!m) return undefined;
  const rec = stepMap.get(m[1]);
  if (!rec) return undefined;
  const field = m[2] || "text";
  if (field === "text") return rec.text;
  if (field === "json") return rec.json;
  if (field.startsWith("json.")) return resolveDotPath(rec.json, m[3]);
  return undefined;
}

function interpolateValue(val, stepMap) {
  if (typeof val === "string") {
    const exact = val.match(/^\{\{\s*([^}]+)\s*\}\}$/);
    if (exact) {
      const resolved = lookupTemplateExpr(exact[1], stepMap);
      return resolved !== undefined ? resolved : val;
    }
    return val.replace(/\{\{\s*([^}]+)\s*\}\}/g, (full, expr) => {
      const resolved = lookupTemplateExpr(expr, stepMap);
      if (resolved === undefined) return full;
      return typeof resolved === "string" ? resolved : JSON.stringify(resolved);
    });
  }
  if (Array.isArray(val)) return val.map((item) => interpolateValue(item, stepMap));
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      if (FORBIDDEN_PATH_KEYS.has(k)) continue;
      out[k] = interpolateValue(v, stepMap);
    }
    return out;
  }
  return val;
}

export function registerPipelineTools(server, ctx) {
  const { audit, invokeInternalTool } = ctx;

  // 51. Declarative multi-step pipeline orchestrator (safe Code Mode without vm/eval)
  server.tool(
    "run_pipeline",
    "Execute an ordered sequence of 1-15 Hub tool calls in a single MCP round-trip (safe declarative Code Mode with zero vm/eval). Reference earlier outputs via '{{steps.0.text}}', '{{steps.<id>.json.field}}'. Every step runs through full Security Policy, Resource Lock, Secret Shield, and Audit middleware.",
    {
      steps: z.array(z.object({
        id: z.string().optional().describe("Optional step alias (e.g. 'search') for '{{steps.search.json...}}'"),
        tool: z.string().describe("Registered Hub tool name (cannot call 'run_pipeline' recursively)"),
        arguments: z.record(z.string(), z.any()).optional().default({}).describe("Tool arguments; supports '{{steps.<idxOrId>.text}}' or '{{steps.<idxOrId>.json.path}}'"),
        continueOnError: z.boolean().optional().default(false)
      })).min(1).max(15).describe("Ordered steps to execute"),
      stopOnError: z.boolean().optional().default(true).describe("Stop pipeline on first failed step unless step.continueOnError=true"),
      returnAllSteps: z.boolean().optional().default(false).describe("Include compact text output for intermediate steps (default false: only summaries + final step output)"),
      maxOutputChars: z.number().int().min(1000).max(48000).optional().default(24000)
    },
    async ({ steps, stopOnError, returnAllSteps, maxOutputChars }, extra) => {
      audit("run_pipeline", { stepCount: steps.length, tools: steps.map((s) => s.tool).slice(0, 10) });
      const started = Date.now();
      const stepMap = new Map();
      const stepSummaries = [];
      let failed = false;
      let lastText = "";
      let lastMediaBlocks = [];
      const allMediaBlocks = [];
      const MAX_ATTACHED_MEDIA = 8;

      for (let i = 0; i < steps.length; i++) {
        const st = steps[i];
        const stepId = st.id || String(i);
        if (st.tool === "run_pipeline") {
          const errMsg = "Recursive run_pipeline calls are not allowed.";
          stepSummaries.push({ index: i, id: stepId, tool: st.tool, ok: false, error: errMsg });
          failed = true;
          if (stopOnError && !st.continueOnError) break;
          continue;
        }

        const resolvedArgs = interpolateValue(st.arguments || {}, stepMap);
        const t0 = Date.now();
        let res;
        try {
          res = await invokeInternalTool(st.tool, resolvedArgs, extra);
        } catch (err) {
          res = { content: [{ type: "text", text: `[pipeline step error] ${err?.message || err}` }], isError: true };
        }
        const rawBlocks = Array.isArray(res?.content) ? res.content : [];
        const textBlocks = rawBlocks
          .filter((b) => b?.type === "text" && typeof b.text === "string")
          .map((b) => b.text);
        const nonTextBlocks = rawBlocks.filter((b) => b && typeof b === "object" && b.type !== "text");
        const mediaTypes = nonTextBlocks.map((b) => b.mimeType || b.type || "unknown");
        const text = textBlocks.join("\n");
        let parsedJson = null;
        if (textBlocks.length) {
          try { parsedJson = JSON.parse(textBlocks[0]); } catch {
            try { parsedJson = JSON.parse(text); } catch {}
          }
        }
        const semanticFail = Boolean(
          parsedJson &&
          typeof parsedJson === "object" &&
          !Array.isArray(parsedJson) &&
          (parsedJson.ok === false || parsedJson.allPassed === false)
        );
        const ok = !res?.isError && !semanticFail;
        const rec = {
          text,
          json: parsedJson,
          ok,
          ...(nonTextBlocks.length ? { mediaCount: nonTextBlocks.length, mediaTypes } : {})
        };
        stepMap.set(String(i), rec);
        if (st.id) stepMap.set(st.id, rec);
        lastText = text;
        lastMediaBlocks = nonTextBlocks;
        for (const blk of nonTextBlocks) {
          if (allMediaBlocks.length < MAX_ATTACHED_MEDIA) allMediaBlocks.push(blk);
        }

        const perStepCap = Math.min(3000, Math.max(200, Math.floor(maxOutputChars / Math.max(2, steps.length))));
        const summary = {
          index: i,
          id: stepId,
          tool: st.tool,
          ok,
          durationMs: Date.now() - t0,
          outputChars: text.length,
          ...(nonTextBlocks.length ? { mediaCount: nonTextBlocks.length, mediaTypes } : {}),
          ...(returnAllSteps || !ok ? { output: text.slice(0, perStepCap) } : {})
        };
        stepSummaries.push(summary);
        if (!ok) {
          failed = true;
          if (stopOnError && !st.continueOnError) break;
        }
      }

      const succeededSteps = stepSummaries.filter((s) => s.ok).length;
      const failedSteps = stepSummaries.length - succeededSteps;
      const attachedMedia = (returnAllSteps ? allMediaBlocks : lastMediaBlocks).slice(0, MAX_ATTACHED_MEDIA);
      const budgetForFinal = Math.max(1000, maxOutputChars - JSON.stringify(stepSummaries).length - 400);
      let finalOutput = lastText.length > budgetForFinal
        ? lastText.slice(0, budgetForFinal) + `\n... [truncated at ${budgetForFinal} chars by run_pipeline]`
        : lastText;
      if (!finalOutput && attachedMedia.length > 0) {
        const types = attachedMedia.map((b) => b.mimeType || b.type || "binary").join(", ");
        finalOutput = `[${attachedMedia.length} non-text content block(s) attached: ${types}]`;
      }

      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: !failed,
              completedSteps: succeededSteps,
              executedSteps: stepSummaries.length,
              failedSteps,
              totalSteps: steps.length,
              elapsedMs: Date.now() - started,
              ...(attachedMedia.length ? { attachedMediaCount: attachedMedia.length } : {}),
              steps: stepSummaries,
              finalOutput
            }, null, 2)
          },
          ...attachedMedia
        ],
        ...(failed ? { isError: true } : {})
      };
    }
  );
}
