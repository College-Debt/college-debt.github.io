import { HttpError } from "./types";

export interface RepoTarget {
  owner: string;
  repo: string;
  branch: string;
}

export interface GitTreeEntry {
  path: string;
  mode: string;
  type: "blob" | "tree" | "commit";
  sha: string;
  size?: number;
}

interface GitTreeResponse {
  sha: string;
  tree: GitTreeEntry[];
  truncated?: boolean;
}

export interface TreeUpdateItem {
  path: string;
  mode: "100644";
  type: "blob";
  sha?: string | null;
  content?: string;
}

const SLUG_PATTERN = /^[a-z0-9_.\-]{1,64}$/;

export function resourceRepoTarget(env: Env): RepoTarget {
  return {
    owner: env.GITHUB_OWNER || "College-Debt",
    repo: env.GITHUB_REPO || "resource-pack",
    branch: env.GITHUB_BRANCH || "main",
  };
}

export function audioRepoTarget(env: Env): RepoTarget {
  return {
    owner: env.GITHUB_OWNER || "College-Debt",
    repo: env.AUDIO_GITHUB_REPO || "audio-pack",
    branch: env.GITHUB_BRANCH || "main",
  };
}

export function sanitizeSlug(raw: string): string {
  const s = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_.\-]/g, "")
    .replace(/^[_\.\-]+|[_\.\-]+$/g, "");
  return s || "unnamed";
}

export function assertValidSlug(slug: string, label = "Item"): string {
  if (!SLUG_PATTERN.test(slug) || slug === "." || slug === "..") {
    throw new HttpError(400, `Invalid ${label.toLowerCase()} slug.`);
  }
  return slug;
}

export function componentText(val: string | { text?: string } | undefined, fallback: string): string {
  if (typeof val === "string") return val;
  if (val && typeof val === "object" && typeof val.text === "string") return val.text;
  return fallback;
}

export function decodeGitBlobUtf8(base64Content: string): string {
  const cleaned = base64Content.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    parts.push(String.fromCharCode(...slice));
  }
  return btoa(parts.join(""));
}

export async function githubFetch<T>(
  env: Env,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = (env.GITHUB_TOKEN || "").trim();
  if (!token) {
    throw new HttpError(503, "Worker GITHUB_TOKEN secret has not been configured yet.");
  }

  const url = `https://api.github.com${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "cdsmp-paintings-api/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {}),
    },
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { message: text };
    }
  }

  if (!res.ok) {
    const ghMsg =
      json && typeof json === "object" && "message" in json && typeof (json as { message?: unknown }).message === "string"
        ? (json as { message: string }).message
        : `GitHub API error (${res.status})`;
    if (res.status === 409 || res.status === 422) {
      throw new HttpError(res.status, ghMsg);
    }
    if (res.status === 404) {
      throw new HttpError(404, ghMsg);
    }
    throw new HttpError(502, `GitHub API error: ${ghMsg}`);
  }

  return json as T;
}

export async function createBlobBase64(
  env: Env,
  target: RepoTarget,
  base64Content: string,
): Promise<string> {
  const created = await githubFetch<{ sha: string }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/blobs`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: base64Content, encoding: "base64" }),
    },
  );
  return created.sha;
}

export async function getBranchHeadAndTree(
  env: Env,
  target: RepoTarget,
): Promise<{
  headCommitSha: string;
  baseTreeSha: string;
  tree: GitTreeEntry[];
}> {
  const ref = await githubFetch<{ object: { sha: string } }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/ref/heads/${encodeURIComponent(target.branch)}`,
  );
  const headCommitSha = ref.object.sha;
  const commit = await githubFetch<{ tree: { sha: string } }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/commits/${headCommitSha}`,
  );
  const baseTreeSha = commit.tree.sha;
  const treeRes = await githubFetch<GitTreeResponse>(
    env,
    `/repos/${target.owner}/${target.repo}/git/trees/${baseTreeSha}?recursive=1`,
  );
  return {
    headCommitSha,
    baseTreeSha,
    tree: Array.isArray(treeRes.tree) ? treeRes.tree : [],
  };
}

export async function readBlobJson<T>(
  env: Env,
  target: RepoTarget,
  sha: string,
): Promise<T | null> {
  const blob = await githubFetch<{ content?: string }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/blobs/${sha}`,
  );
  if (!blob.content) return null;
  try {
    return JSON.parse(decodeGitBlobUtf8(blob.content)) as T;
  } catch {
    return null;
  }
}

export async function commitTreeUpdate(
  env: Env,
  target: RepoTarget,
  baseTreeSha: string,
  parentCommitSha: string,
  message: string,
  treeUpdates: TreeUpdateItem[],
): Promise<string> {
  const createdTree = await githubFetch<{ sha: string }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/trees`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeUpdates,
      }),
    },
  );
  const createdCommit = await githubFetch<{ sha: string }>(
    env,
    `/repos/${target.owner}/${target.repo}/git/commits`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message,
        tree: createdTree.sha,
        parents: [parentCommitSha],
      }),
    },
  );
  await githubFetch(
    env,
    `/repos/${target.owner}/${target.repo}/git/refs/heads/${encodeURIComponent(target.branch)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sha: createdCommit.sha,
        force: false,
      }),
    },
  );
  return createdCommit.sha;
}

export async function withCommitRetry<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt < 2 && err instanceof HttpError && (err.status === 409 || err.status === 422)) {
        continue;
      }
      throw err;
    }
  }
  throw new HttpError(409, "Concurrent update conflict; please retry.");
}

export async function dispatchWorkflow(
  env: Env,
  target: RepoTarget,
  workflowFile: string,
): Promise<string> {
  await githubFetch<void>(
    env,
    `/repos/${target.owner}/${target.repo}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref: target.branch }),
    },
  );
  return `https://github.com/${target.owner}/${target.repo}/actions/workflows/${workflowFile}`;
}
