import type { Theme } from "../../shared/types";
import { json } from "../api";
import { sitePath } from "../base-path";

export interface DesignSnapshot { revision: string; design: Theme }
export interface Draft extends DesignSnapshot { candidateId: string; changes: string[] }
export interface DesignEntry { id: string; createdAt: string; revision: string; changes: string[]; author: { kind: string }; kind: string }
export interface Timeline { candidates: DesignEntry[]; history: DesignEntry[] }
export interface Preview { id: string; previewUrl: string; expiresAt: string }

export class DesignConflict extends Error {}
export async function designRequest<T>(path = "", body?: unknown, method = body ? "POST" : "GET", signal?: AbortSignal): Promise<T> {
  const response = await fetch(sitePath("/api/settings/design" + path), {
    ...json(method, body), signal, headers: { "Content-Type": "application/json" }, credentials: "same-origin", cache: "no-store",
  });
  const data = await response.json();
  if (response.status === 409) {
    const paths = data.changes?.join(", ");
    throw new DesignConflict(`Another editor changed the design${paths ? " (" + paths + ")" : ""}. Your edits are still here. Export a copy before reloading.`);
  }
  if (!response.ok) throw new Error(data.error || "Unable to update the design.");
  return data;
}
