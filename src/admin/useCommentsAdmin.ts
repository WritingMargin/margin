import { useEffect, useState } from "react";
import { api } from "../api";
import type { InboxFilter, InboxPage, InboxType } from "../readers/inbox";

const pageSize = 20;

type Response = {
  path: string;
  version: number;
  data?: InboxPage;
  error?: string;
};

export function useCommentsAdmin(filter: InboxFilter, kind: InboxType) {
  const scope = `${filter}:${kind}`;
  const [position, setPosition] = useState({ scope, offset: 0 });
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<Response>();
  const offset = position.scope === scope ? position.offset : 0;
  const path = `/readers/inbox?status=${filter}&kind=${kind}&offset=${offset}`;

  useEffect(() => setPosition({ scope, offset: 0 }), [scope]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    api<InboxPage>(path, { signal }).then(data => {
      if (signal.aborted) return;
      // Resolving the last item on a page can remove that page entirely.
      if (!data.items.length && offset) {
        const last = Math.max(0, Math.floor((data.counts.selected - 1) / pageSize));
        setPosition({ scope, offset: Math.min(last * pageSize, offset - pageSize) });
        return;
      }
      setResult({ path, version, data });
    }).catch(cause => {
      if (signal.aborted) return;
      setResult(last => ({
        path, version,
        data: last?.path === path ? last.data : undefined,
        error: (cause as Error).message,
      }));
    });
    return () => controller.abort();
  }, [path, version, scope, offset]);

  // Preserve open rows and other unsent replies during same-page refreshes.
  const current = result?.path === path ? result : undefined;
  const page = current?.data;
  return {
    page,
    loading: current?.version !== version,
    error: current?.version === version ? current.error : undefined,
    refresh: () => setVersion(value => value + 1),
    pageNumber: offset / pageSize + 1,
    pageCount: page ? Math.ceil(page.counts.selected / pageSize) : 0,
    previous: () => setPosition({ scope, offset: Math.max(0, offset - pageSize) }),
    next: () => setPosition({ scope, offset: offset + pageSize }),
  };
}
