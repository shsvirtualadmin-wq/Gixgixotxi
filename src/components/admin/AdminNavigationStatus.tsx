export function AdminNavigationStatus({
  message = 'Opening admin dashboard…',
}: { message?: string }) {
  return (
    <div
      role="status"
      className="mx-auto w-full max-w-xl px-4 py-6 text-sm font-medium text-[var(--text-muted)]"
    >
      {message}
    </div>
  );
}
