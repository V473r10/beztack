import { QRCodeCanvas } from "qrcode.react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BackupCodesDisplay, SavedCodesCheckbox } from "./backup-codes-display";
import { TotpVerification } from "./totp-verification";

const QR_CODE_SIZE_PX = 200;

type SetupStepProps = {
  number: number;
  title: string;
  children: ReactNode;
};

function SetupStep({ number, title, children }: SetupStepProps) {
  return (
    <li className="grid grid-cols-[2rem_1fr] items-baseline gap-y-4 border-t py-6 last:pb-0">
      <span aria-hidden="true" className="font-black font-display text-3xl leading-none">
        {number}
      </span>
      <h3 className="font-semibold">{title}</h3>
      <div className="col-span-2 min-w-0 space-y-4 sm:col-span-1 sm:col-start-2">{children}</div>
    </li>
  );
}

type SetupSectionProps = {
  totpURI: string;
  backupCodes: string[];
  totpCode: string;
  isVerifying: boolean;
  isCodeWrong: boolean;
  hasConfirmedBackupCodes: boolean;
  onCopyBackupCodes: () => void;
  onDownloadBackupCodes: () => void;
  onConfirmBackupCodes: (confirmed: boolean) => void;
  onTotpCodeChange: (value: string) => void;
  onVerifyTotp: () => void;
};

export function SetupSection({
  totpURI,
  backupCodes,
  totpCode,
  isVerifying,
  isCodeWrong,
  hasConfirmedBackupCodes,
  onCopyBackupCodes,
  onDownloadBackupCodes,
  onConfirmBackupCodes,
  onTotpCodeChange,
  onVerifyTotp,
}: SetupSectionProps) {
  const { t } = useTranslation();

  return (
    <ol>
      <SetupStep number={1} title={t("account.settings.twoFactor.scanTitle")}>
        <p className="text-muted-foreground text-sm">
          {t("account.settings.twoFactor.scanQrCode")}
        </p>
        {/* White in both themes: apps do not read a light code on a dark background. */}
        <div className="w-fit bg-white p-2">
          <QRCodeCanvas
            aria-label={t("account.settings.twoFactor.qrCodeLabel")}
            bgColor="#ffffff"
            fgColor="#000000"
            level="M"
            marginSize={1}
            role="img"
            size={QR_CODE_SIZE_PX}
            value={totpURI}
          />
        </div>
      </SetupStep>

      <SetupStep number={2} title={t("account.settings.twoFactor.backupCodes")}>
        <BackupCodesDisplay
          codes={backupCodes}
          onCopy={onCopyBackupCodes}
          onDownload={onDownloadBackupCodes}
          warning={t("account.settings.twoFactor.backupCodesWarning")}
        />
        <SavedCodesCheckbox
          checked={hasConfirmedBackupCodes}
          id="backup-codes-saved"
          onChange={onConfirmBackupCodes}
        />
      </SetupStep>

      <SetupStep number={3} title={t("account.settings.twoFactor.verifyAuthenticatorApp")}>
        <TotpVerification
          hasConfirmedBackupCodes={hasConfirmedBackupCodes}
          isCodeWrong={isCodeWrong}
          isVerifying={isVerifying}
          onCodeChange={onTotpCodeChange}
          onVerify={onVerifyTotp}
          totpCode={totpCode}
        />
      </SetupStep>
    </ol>
  );
}
