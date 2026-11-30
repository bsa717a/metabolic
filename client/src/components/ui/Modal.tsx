import { Card } from './Card';

export function Modal({
  open,
  title,
  children,
  onClose
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-slate-950/30 p-4"
      onClick={onClose}
      role="presentation"
    >
      <Card className="w-full max-w-lg text-app-text" onClick={(event) => event.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-app-text">{title}</h2>
          <button type="button" className="text-sm font-semibold text-app-text" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </Card>
    </div>
  );
}
