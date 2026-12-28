type FieldErrorProps = {
  /** The field points here with `aria-describedby`. */
  id: string;
  message: string | null;
};

/**
 * What is wrong with a field, right below it. Not a live region: a toast already announces the
 * failure, and a dialog with one inside stays exposed to screen readers under the next dialog.
 */
export function FieldError({ id, message }: FieldErrorProps) {
  return (
    <p className="text-destructive text-sm empty:hidden" id={id}>
      {message}
    </p>
  );
}
