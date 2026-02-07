/**
 * RepoSense Agent (Lyzr via curl)
 *
 * This module integrates the RepoSense agent created in Lyzr Studio
 * using the curl API executed from Node.js.
 */

import { exec } from "child_process";
import { getContextForAgent } from "./store";

export type AskResult =
  | { ok: true; answer: string }
  | { ok: false; error: string };

export async function runAgent(question: string): Promise<AskResult> {
  const context = getContextForAgent();

  const apiKey = process.env.LYZR_API_KEY;
  const agentId = process.env.LYZR_AGENT_ID;

  if (!apiKey || !agentId) {
    return { ok: false, error: "LYZR_API_KEY or LYZR_AGENT_ID is not set" };
  }

  if (!context.trim()) {
    return { ok: false, error: "No repository has been ingested yet" };
  }

  const payload = JSON.stringify({
    agent_id: agentId,
    input: {
      repo_context: context,
      question,
    },
  });

  const curlCommand = `
    curl -s -X POST https://api.lyzr.ai/v1/agents/run \
      -H "Authorization: Bearer ${apiKey}" \
      -H "Content-Type: application/json" \
      -d '${payload.replace(/'/g, "'\\''")}'
  `;

  return new Promise((resolve) => {
    exec(curlCommand, { maxBuffer: 10 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        resolve({ ok: false, error: error.message });
        return;
      }

      if (stderr) {
        resolve({ ok: false, error: stderr });
        return;
      }

      try {
        const data = JSON.parse(stdout);

        const answer =
          data?.output?.response ??
          data?.output?.text ??
          data?.response ??
          data?.text;

        if (!answer || typeof answer !== "string") {
          resolve({
            ok: false,
            error: "Invalid response format from Lyzr agent",
          });
          return;
        }

        resolve({ ok: true, answer: answer.trim() });
      } catch (e) {
        resolve({
          ok: false,
          error: "Failed to parse Lyzr response",
        });
      }
    });
  });
}
