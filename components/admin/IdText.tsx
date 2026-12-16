/** A document ID in small monospace, selectable for copy-paste. */
export function IdText({ id }: { id: string }) {
  return (
    <span className="font-mono text-xs break-all text-sand-500 select-all">
      {id}
    </span>
  );
}
