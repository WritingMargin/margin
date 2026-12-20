import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./Button";
import "../admin/dialog-layout.css";
import "./admin-modal.css";

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeLabel?: string;
  busy?: boolean;
  className?: string;
};

export default function AdminModal({ title, onClose, children, closeLabel = "Close dialog", busy, className = "" }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className={`modal editor-button-surface admin-modal ${className}`} aria-labelledby={titleId} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <header className="dialog-header">
      <h2 id={titleId}>{title}</h2>
      <IconButton label={closeLabel} className="modal-close" disabled={busy} onClick={onClose}><X size={18} /></IconButton>
    </header>
    <div className="dialog-body">{children}</div>
  </dialog>;
}
