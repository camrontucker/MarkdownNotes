/**
 * The tree / table view's message for text that can't be read. With `onEditText` (the editor pane is
 * hidden) it offers a link that opens the editor at the problem.
 */
export function ParseError({ format, error, onEditText }: { format: string; error: string; onEditText?: () => void }) {
  return (
    <div className="json-error">
      <strong>Not valid {format}</strong>
      <span>{error}</span>
      {onEditText && (
        <button className="json-error-edit" onClick={onEditText}>
          Edit the {format}
        </button>
      )}
    </div>
  );
}
