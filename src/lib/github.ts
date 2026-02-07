/**
 * GitHub repository ingestion.
 * Fetches file tree and contents for prioritized paths (README, package.json, src/, app/, config).
 * Skips large/binary files. Uses in-memory store (no DB).
 */

import { StoredFile } from "./store";

const MAX_FILE_SIZE_BYTES = 100_000; // 100KB
const MAX_FILES = 120; // cap total files for context window
const BINARY_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "ico", "webp", "svg", "woff", "woff2",
  "ttf", "eot", "mp4", "webm", "mp3", "wav", "pdf", "zip", "gz", "bin",
]);

export type IngestResult =
  | { ok: true; repoName: string; files: StoredFile[] }
  | { ok: false; error: string };

let loggedTokenPresence = false;

/**
 * Log GITHUB_TOKEN presence once per process (boolean only; never log the token).
 */
function logTokenPresenceIfNeeded(): void {
  if (loggedTokenPresence) return;
  loggedTokenPresence = true;
  const present = Boolean(process.env.GITHUB_TOKEN);
  console.log("[GitHub] GITHUB_TOKEN present at runtime:", present);
}

/**
 * GitHub API request with full logging. Logs URL, method, status; on 403 logs response body.
 * Uses Bearer token (required for fine-grained PATs) and correct Accept headers.
 */
async function githubFetch(
  url: string,
  options: RequestInit & { method?: string }
): Promise<Response> {
  logTokenPresenceIfNeeded();
  const method = options.method ?? "GET";
  const res = await fetch(url, options);
  console.log("[GitHub] Request:", method, url, "->", res.status);
  if (res.status === 403) {
    const clone = res.clone();
    const text = await clone.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // keep as string
    }
    console.log("[GitHub] 403 response body:", body);
    const acceptedPerms = res.headers.get("X-Accepted-GitHub-Permissions");
    if (acceptedPerms) {
      console.log("[GitHub] 403 X-Accepted-GitHub-Permissions:", acceptedPerms);
    }
    const rateLimitRemaining = res.headers.get("X-RateLimit-Remaining");
    if (rateLimitRemaining !== null) {
      console.log("[GitHub] 403 X-RateLimit-Remaining:", rateLimitRemaining);
    }
  }
  return res;
}

/**
 * Build headers for GitHub API. Uses "Authorization: Bearer <token>" (required for fine-grained PATs).
 */
function githubHeaders(accept: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept };
  const token = process.env.GITHUB_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * Parse GitHub URL into owner/repo and optional branch.
 * Supports: https://github.com/owner/repo, https://github.com/owner/repo/, .../repo.git
 */
export function parseGitHubUrl(url: string): { owner: string; repo: string; branch: string } | null {
  const trimmed = url.trim();
  const match = trimmed.match(
    /github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/|$|\s|#)/
  );
  if (!match) return null;
  const [, owner, repo] = match;
  const branch = "HEAD"; // default; we'll use API default branch
  return { owner, repo, branch };
}

function isBinary(path: string): boolean {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return BINARY_EXTENSIONS.has(ext);
}

/** Priority score: higher = fetch first. README and package.json at top, then src/app, then config. */
function priority(path: string): number {
  const lower = path.toLowerCase();
  if (lower === "readme" || lower === "readme.md" || lower.endsWith("/readme.md")) return 100;
  if (lower === "package.json" || lower.endsWith("/package.json")) return 95;
  if (lower.startsWith("src/") || lower.startsWith("app/")) return 80;
  if (
    lower.includes("config") ||
    lower.endsWith("tsconfig.json") ||
    lower.endsWith("next.config.js") ||
    lower.endsWith("next.config.mjs") ||
    lower.endsWith("next.config.ts")
  )
    return 70;
  return 10;
}

type TreeItem = { path: string; type: string; size?: number; sha?: string };

/**
 * Parse 403 response to distinguish rate limit vs permission and return a clear error message.
 * GitHub: 403 can be rate limit (message contains "rate limit" or "API rate limit")
 * or insufficient permissions (X-Accepted-GitHub-Permissions or message about permissions).
 */
function errorFrom403(
  body: unknown,
  acceptedPerms: string | null,
  context: string
): string {
  const msg = typeof body === "object" && body !== null && "message" in body
    ? String((body as { message: string }).message)
    : String(body);
  const lower = msg.toLowerCase();
  if (lower.includes("rate limit") || lower.includes("api rate limit exceeded")) {
    return `GitHub API rate limit exceeded (${context}). Set GITHUB_TOKEN in .env.local for higher limits, or wait and retry.`;
  }
  if (acceptedPerms) {
    return `GitHub API 403: missing permission for ${context}. Required permission(s): ${acceptedPerms}. Ensure GITHUB_TOKEN is a fine-grained PAT with Repository access and at least "Contents: Read-only" (and "Metadata: Read-only" for repo info).`;
  }
  return `GitHub API 403 at ${context}: ${msg || "Forbidden. Ensure GITHUB_TOKEN has Repository Contents: Read-only (and Metadata: Read-only) for this repo."}`;
}

/**
 * Fetch recursive tree for repo default branch.
 * Endpoints: GET /repos (metadata), GET /repos/.../git/trees (tree). Both require Bearer token for fine-grained PATs.
 */
async function fetchTree(owner: string, repo: string): Promise<{ branch: string; tree: TreeItem[] }> {
  const accept = "application/vnd.github.v3+json";
  const repoUrl = `https://api.github.com/repos/${owner}/${repo}`;
  const repoRes = await githubFetch(repoUrl, {
    method: "GET",
    headers: githubHeaders(accept),
  });
  if (!repoRes.ok) {
    if (repoRes.status === 404) throw new Error("Repository not found");
    if (repoRes.status === 403) {
      const text = await repoRes.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        //
      }
      const acceptedPerms = repoRes.headers.get("X-Accepted-GitHub-Permissions");
      throw new Error(errorFrom403(body, acceptedPerms, "GET /repos (repo metadata)"));
    }
    throw new Error(`GitHub API error: ${repoRes.status}`);
  }
  const repoData = (await repoRes.json()) as { default_branch: string };
  const branch = repoData.default_branch;

  const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`;
  const treeRes = await githubFetch(treeUrl, {
    method: "GET",
    headers: githubHeaders(accept),
  });
  if (!treeRes.ok) {
    if (treeRes.status === 403) {
      const text = await treeRes.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {
        //
      }
      const acceptedPerms = treeRes.headers.get("X-Accepted-GitHub-Permissions");
      throw new Error(errorFrom403(body, acceptedPerms, "GET /repos/.../git/trees (file tree)"));
    }
    throw new Error(`Failed to fetch tree: ${treeRes.status}`);
  }
  const treeData = (await treeRes.json()) as { tree: Array<{ path: string; type: string; size?: number; sha?: string }> };
  return { branch, tree: treeData.tree };
}

/**
 * Fetch raw file content. Uses GitHub Contents API with Accept: application/vnd.github.raw.
 */
async function fetchFileContent(owner: string, repo: string, branch: string, path: string): Promise<string> {
  const url = `https://api.github.com/repos/${owner}/${repo}/contents/${path}?ref=${branch}`;
  const res = await githubFetch(url, {
    method: "GET",
    headers: githubHeaders("application/vnd.github.raw"),
  });
  if (!res.ok) return "";
  return res.text();
}

export async function ingestRepo(repoUrl: string): Promise<IngestResult> {
  const parsed = parseGitHubUrl(repoUrl);
  if (!parsed) {
    return { ok: false, error: "Invalid GitHub repository URL" };
  }

  const { owner, repo } = parsed;

  try {
    const { branch, tree } = await fetchTree(owner, repo);
    const files: TreeItem[] = tree.filter(
      (f) =>
        f.type === "blob" &&
        !isBinary(f.path) &&
        (f.size ?? 0) <= MAX_FILE_SIZE_BYTES
    );

    files.sort((a, b) => priority(b.path) - priority(a.path));
    const toFetch = files.slice(0, MAX_FILES);

    const stored: StoredFile[] = [];
    for (const f of toFetch) {
      const content = await fetchFileContent(owner, repo, branch, f.path);
      if (content.length <= MAX_FILE_SIZE_BYTES) {
        stored.push({ path: f.path, content });
      }
    }

    return {
      ok: true,
      repoName: `${owner}/${repo}`,
      files: stored,
    };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Unknown error";
    return { ok: false, error: message };
  }
}
