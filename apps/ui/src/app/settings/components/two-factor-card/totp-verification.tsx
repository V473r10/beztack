import { type KeyboardEvent, useId } from "react";
import { useTranslation } from "react-i18next";
import { FieldError } from "../field-error";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TOTP_CODE_LENGTH } from "../../lib/constants";
import { TotpCodeInput } from "../totp-code-input";

type TotpVerificationProps = {
  totpCode: string;
  isVerifying: boolean;
  /** The last code sent was not the right one. */
  isCodeWrong?: boolean;
  hasConfirmedBackupCodes: boolean;
  onCodeChange: (value: string) => void;
  onVerify: () => void;
};

export function TotpVerification({
  totpCode,
  isVerifying,
  isCodeWrong = false,
  hasConfirmedBackupCodes,
  onCodeChange,
  onVerify,
}: TotpVerificationProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();

  const handleKeyDown = (e: KeyboardEvent) => {
    // Enter waits for the same things as the button; the code's length has its own message.
    if (e.key === "Enter" && hasConfirmedBackupCodes && !isVerifying) {
      onVerify();
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>{t("account.settings.twoFactor.enter6DigitCode")}</Label>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <TotpCodeInput
          aria-describedby={`${errorId} ${hintId}`}
          aria-invalid={isCodeWrong}
          id={inputId}
          onChange={onCodeChange}
          onKeyDown={handleKeyDown}
          value={totpCode}
        />
        <Button
          disabled={isVerifying || totpCode.length !== TOTP_CODE_LENGTH || !hasConfirmedBackupCodes}
          onClick={onVerify}
        >
          {isVerifying
            ? t("account.settings.twoFactor.verifying")
            : t("account.settings.twoFactor.verifyAndComplete")}
        </Button>
      </div>
      <FieldError
        id={errorId}
        message={isCodeWrong ? t("account.settings.twoFactor.wrongCode") : null}
      />
      <p className="text-muted-foreground text-sm empty:hidden" id={hintId}>
        {hasConfirmedBackupCodes ? null : t("account.settings.twoFactor.saveCodesFirst")}
      </p>
    </div>
  );
}
