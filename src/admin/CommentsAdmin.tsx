import { useId, useState } from "react";
import { BookOpen, Flag, Inbox, MessageCircle, MessagesSquare } from "lucide-react";
import { api } from "../api";
import { Button } from "../components/Button";
import Empty from "../components/Empty";
import InnerTabs from "../components/InnerTabs";
import Select from "../components/Select";
import FlagReview from "../readers/FlagsAdmin";
import {
  inboxPreview,
  inboxSummary,
  type InboxAction,
  type InboxFilter,
  type InboxItem,
  type InboxPage,
  type InboxType,
} from "../readers/inbox";
import QuestionModeration, { CommentModeration } from "./QuestionModeration";
import { useCommentsAdmin } from "./useCommentsAdmin";
import { date } from "./date";
import "../blog/passage-interactions.css";
import "./comments-admin.css";

type Props = {
  notify: (message: string) => void;
  filter: InboxFilter;
  kind: InboxType;
  onChange: (filter: InboxFilter, kind: InboxType) => void;
};

export default function CommentsAdmin(props: Props) {
  const { filter, kind, notify } = props;
  const state = useCommentsAdmin(filter, kind);
  const { page, loading, error, refresh } = state;
  const id = useId();
  return <section className="reader-inbox" aria-label="Reader inbox">
    <InboxFilters {...props} id={id} counts={page?.counts} />
    <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${filter}`} tabIndex={0} aria-busy={loading}>
      {error && <div role="alert" className="error-box">
        {error} <Button onClick={refresh}>Try again</Button>
      </div>}
      {loading && !page && <p className="small-text" role="status">Loading inbox…</p>}
      {page && <>
        {!page.items.length && <InboxEmpty filter={filter} kind={kind} />}
        {page.items.map((item, index) =>
          <InboxRow key={item.id} item={item} initiallyOpen={filter === "pending" && index === 0}
            disabled={loading || !!error} refresh={refresh} notify={notify} />
        )}
        <InboxPagination {...state} />
      </>}
    </div>
  </section>;
}

function InboxPagination({ page, pageNumber, pageCount, previous, next, loading }: ReturnType<typeof useCommentsAdmin>) {
  if (!page || (pageNumber === 1 && !page.hasMore)) return null;
  return <nav className="reader-pagination" aria-label="Inbox pages">
    <Button disabled={pageNumber === 1 || loading} onClick={previous}>Previous</Button>
    <span>Page {pageNumber} of {pageCount}</span>
    <Button disabled={!page.hasMore || loading} onClick={next}>Next</Button>
  </nav>;
}

function InboxFilters({ filter, kind, onChange, counts, id }: Props & { counts?: InboxPage["counts"]; id: string }) {
  return <div className="inbox-filters">
    <InnerTabs<InboxFilter>
      idPrefix={id}
      panelId={() => `${id}-panel`}
      label="Filter inbox"
      numbered={false}
      tabs={[
        { value: "pending", label: "Needs attention", count: counts?.pending },
        { value: "all", label: "All", count: counts?.total },
      ]}
      value={filter}
      onChange={next => onChange(next, kind)}
    />
    <Select aria-label="Filter by type" value={kind} onChange={event => onChange(filter, event.target.value as InboxType)}>
      <option value="all">All types</option>
      <option value="questions">Passage questions</option>
      <option value="comments">Article comments</option>
      <option value="flags">Suggested fixes</option>
      <option value="guides">Guide reports</option>
      {kind === "feedback" && <option value="feedback">Fixes and guide reports</option>}
    </Select>
  </div>;
}

function InboxEmpty({ filter, kind }: Pick<Props, "filter" | "kind">) {
  if (kind !== "all")
    return <Empty icon={<Inbox />} title="No matching items" text="Choose All types to see the rest of your inbox." />;
  return filter === "pending"
    ? <Empty icon={<Inbox />} title="You’re all caught up" text="New questions, approvals, suggested fixes and guide reports will appear here." />
    : <Empty icon={<Inbox />} title="No conversations yet" text="Reader questions, comments and reports will appear here. Private notes stay with the reader." />;
}

const icons = { questions: MessagesSquare, comment: MessageCircle, flag: Flag, guide: BookOpen };

type RowProps = {
  item: InboxItem;
  initiallyOpen: boolean;
  disabled: boolean;
  refresh: () => void;
  notify: Props["notify"];
};

export function InboxRow({ item, initiallyOpen, disabled, refresh, notify }: RowProps) {
  const [state, setState] = useState(initiallyOpen ? "open" : "new");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const Icon = icons[item.kind];
  const run: InboxAction = async (path, init, message) => {
    if (busy || disabled) return false;
    setError("");
    setBusy(true);
    try {
      await api(path, init);
      notify(message);
      refresh();
      return true;
    } catch (cause) {
      setError((cause as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return <details className="reader-detail inbox-row" open={state === "open"}
    onToggle={event => setState(event.currentTarget.open ? "open" : "closed")}>
    <summary className="inbox-summary">
      <Icon size={16} aria-hidden="true" />
      <span className="inbox-label">
        <span>{item.postTitle}</span>
        <span className="small-text">
          {inboxSummary(item)} · <time dateTime={item.createdAt}>{date(item.createdAt)}</time>
        </span>
        {state !== "open" && <span className="small-text inbox-preview">“{inboxPreview(item)}”</span>}
      </span>
      {item.pin && <span className="status-pill">Pinned</span>}
    </summary>
    <div className="reader-detail-body">
      {state !== "new" && <fieldset disabled={busy || disabled}>
        <InboxDetail item={item} run={run} notify={notify} refresh={refresh} />
      </fieldset>}
      {error && <p className="error-box" role="alert">
        {error} <Button onClick={() => { setError(""); refresh(); }}>Refresh inbox</Button>
      </p>}
    </div>
  </details>;
}

function InboxDetail({ item, run, notify, refresh }: Pick<RowProps, "item" | "notify" | "refresh"> & { run: InboxAction }) {
  if (item.flag)
    return <FlagReview key={item.flag.status} flag={item.flag} run={run} refresh={refresh} notify={notify} />;
  if (item.kind === "comment")
    return <CommentModeration comment={item.comments[0]} run={run} />;
  return <QuestionModeration key={item.revision} item={item} run={run} />;
}
