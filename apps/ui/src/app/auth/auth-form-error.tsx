type AuthFormErrorProps = {
  message: string | null;
  /** For the `aria-describedby` of the input the message is about. */
  id?: string;
};

/**
 * Form-level error of an auth form. The live region stays mounted while empty
 * so screen readers announce the message when it appears.
 */
export function AuthFormError({ message, id }: AuthFormErrorProps) {
  return (
    <div aria-atomic="true" aria-live="polite" id={id}>
      {message ? <p className="font-medium text-destructive text-sm">{message}</p> : null}
    </div>
  );
}
