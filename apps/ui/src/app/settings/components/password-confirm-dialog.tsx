import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FieldError } from "./field-error";
import { PasswordInput } from "@/app/auth/password-input";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TOTP_CODE_LENGTH } from "../lib/constants";
import type { TwoFactorAction } from "../types/settings-state";
import { TotpCodeInput } from "./totp-code-input";

/** A whole sentence per action: one built from pieces does not work in Spanish. */
const DESCRIPTION_KEYS: Record<TwoFactorAction, string> = {
  enable: "account.settings.twoFactor.passwordDialog.description.enable",
  disable: "account.settings.twoFactor.passwordDialog.description.disable",
  regenerate: "account.settings.twoFactor.passwordDialog.description.regenerate",
};

type PasswordConfirmDialogProps = {
  open: boolean;
  action: TwoFactorAction | null;
  password: string;
  totpCode?: string;
  isSubmitting: boolean;
  /** The last try failed because of the password. */
  isPasswordWrong?: boolean;
  /** The last try failed because of the authenticator code. */
  isCodeWrong?: boolean;
  onPasswordChange: (value: string) => void;
  onTotpCodeChange?: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
};

export function PasswordConfirmDialog(props: PasswordConfirmDialogProps) {
  const { open, action, isSubmitting, onCancel } = props;
  const { t } = useTranslation();

  // The action is cleared when the dialog closes; its text stays while it fades out.
  const [shownAction, setShownAction] = useState(action);
  if (action && action !== shownAction) {
    setShownAction(action);
  }

  return (
    <Dialog
      onOpenChange={(isOpen) => {
        if (!(isOpen || isSubmitting)) {
          onCancel();
        }
      }}
      open={open}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("account.settings.twoFactor.passwordDialog.title")}</DialogTitle>
          <DialogDescription>{shownAction && t(DESCRIPTION_KEYS[shownAction])}</DialogDescription>
        </DialogHeader>
        <PasswordConfirmForm {...props} action={shownAction} />
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog shows, so a password made visible is hidden again next time. */
function PasswordConfirmForm({
  open,
  action,
  password,
  totpCode = "",
  isSubmitting,
  isPasswordWrong = false,
  isCodeWrong = false,
  onPasswordChange,
  onTotpCodeChange,
  onConfirm,
  onCancel,
}: PasswordConfirmDialogProps) {
  const { t } = useTranslation();
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  const totpCodeRef = useRef<HTMLInputElement>(null);
  const wasSubmitting = useRef(false);
  const passwordErrorId = useId();
  const codeErrorId = useId();

  // The fields are disabled while submitting, which drops the focus. If the dialog stays open
  // after a failure, it goes to the field that was cleared.
  useEffect(() => {
    if (open && wasSubmitting.current && !isSubmitting) {
      if (!password) {
        passwordRef.current?.focus();
      } else if (action === "disable" && !totpCode) {
        totpCodeRef.current?.focus();
      }
    }
    wasSubmitting.current = isSubmitting;
  }, [open, isSubmitting, password, totpCode, action]);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    onConfirm();
  };

  // While something is missing the button is disabled, and a browser does not submit such a form:
  // Enter still has to reach `onConfirm`, which says what is missing.
  const handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      onConfirm();
    }
  };

  return (
    <form className="grid gap-6" noValidate onSubmit={handleSubmit}>
      <div className="space-y-2">
        <Label htmlFor="password-confirm">
          {t("account.settings.twoFactor.passwordDialog.password")}
        </Label>
        <PasswordInput
          aria-describedby={passwordErrorId}
          aria-invalid={isPasswordWrong}
          autoComplete="current-password"
          disabled={isSubmitting}
          id="password-confirm"
          isVisible={isPasswordVisible}
          onChange={(e) => onPasswordChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onVisibleChange={setIsPasswordVisible}
          ref={passwordRef}
          value={password}
        />
        <FieldError
          id={passwordErrorId}
          message={
            isPasswordWrong ? t("account.settings.twoFactor.passwordDialog.wrongPassword") : null
          }
        />
      </div>
      {action === "disable" && (
        <div className="space-y-2">
          <Label htmlFor="totp-code-confirm">
            {t("account.settings.twoFactor.passwordDialog.totpCode")}
          </Label>
          <TotpCodeInput
            aria-describedby={codeErrorId}
            aria-invalid={isCodeWrong}
            disabled={isSubmitting}
            id="totp-code-confirm"
            onChange={(value) => onTotpCodeChange?.(value)}
            onKeyDown={handleKeyDown}
            ref={totpCodeRef}
            value={totpCode}
          />
          <FieldError
            id={codeErrorId}
            message={isCodeWrong ? t("account.settings.twoFactor.wrongCode") : null}
          />
        </div>
      )}
      <DialogFooter>
        <Button disabled={isSubmitting} onClick={onCancel} type="button" variant="outline">
          {t("account.settings.twoFactor.passwordDialog.cancel")}
        </Button>
        <Button
          disabled={
            isSubmitting ||
            !password ||
            (action === "disable" && totpCode.length !== TOTP_CODE_LENGTH)
          }
          type="submit"
        >
          {isSubmitting
            ? t("account.settings.twoFactor.passwordDialog.confirming")
            : t("account.settings.twoFactor.passwordDialog.confirm")}
        </Button>
      </DialogFooter>
    </form>
  );
}
