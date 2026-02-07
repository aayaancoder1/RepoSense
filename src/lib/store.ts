/**
 * In-memory store for the currently ingested repository.
 * No database — one repo at a time for this demo.
 */

export type StoredFile = {
  path: string;
  content: string;
};

export type RepoState = {
  repoUrl: string;
  repoName: string; // e.g. "owner/name"
  files: StoredFile[];
  ingestedAt: number;
} | null;

let currentRepo: RepoState = null;

export function getRepo(): RepoState {
  return currentRepo;
}

export function setRepo(repo: RepoState): void {
  currentRepo = repo;
}

export function clearRepo(): void {
  currentRepo = null;
}

/** Build a single context string from stored files for the agent. */
export function getContextForAgent(): string {
  if (!currentRepo || currentRepo.files.length === 0) {
    return "";
  }
  return currentRepo.files
    .map(
      (f) => `--- FILE: ${f.path} ---\n${f.content}\n`
    )
    .join("\n");
}
