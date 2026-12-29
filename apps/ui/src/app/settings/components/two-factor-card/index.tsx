import { RefreshCw, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { TOUR_STEP_IDS } from "@/lib/tour-constants";
import { RegeneratedCodesDialog } from "./regenerated-codes-dialog";
import { SetupSection } from "./setup-section";

type TwoFactorCardProps = {
  isEnabled: boolean;
  isSubmitting: boolean;
  showSetup: boolean;
  totpURI: string | null;
  backupCodes: string[] | null;
  totpCode: string;
  isVerifying: boolean;
  isCodeWrong: boolean;
  hasConfirmedBackupCodes: boolean;
  showRegeneratedCodes: boolean;
  regeneratedCodes: string[] | null;
  onToggle: (enabled: boolean) => void;
  onCopyBackupCodes: () => void;
  onDownloadBackupCodes: () => void;
  onConfirmBackupCodes: (confirmed: boolean) => void;
  onTotpCodeChange: (value: string) => void;
  onVerifyTotp: () => void;
  onRegenerateBackupCodes: () => void;
  onCopyRegeneratedCodes: () => void;
  onDownloadRegeneratedCodes: () => void;
  onCloseRegeneratedCodes: () => void;
};

export function TwoFactorCard({
  isEnabled,
  isSubmitting,
  showSetup,
  totpURI,
  backupCodes,
  totpCode,
  isVerifying,
  isCodeWrong,
  hasConfirmedBackupCodes,
  showRegeneratedCodes,
  regeneratedCodes,
  onToggle,
  onCopyBackupCodes,
  onDownloadBackupCodes,
  onConfirmBackupCodes,
  onTotpCodeChange,
  onVerifyTotp,
  onRegenerateBackupCodes,
  onCopyRegeneratedCodes,
  onDownloadRegeneratedCodes,
  onCloseRegeneratedCodes,
}: TwoFactorCardProps) {
  const { t } = useTranslation();

  return (
    <>
      <Card id={TOUR_STEP_IDS.Settings.TwoFactor.CARD}>
        <CardHeader>
          <CardTitle>{t("account.settings.twoFactor.title")}</CardTitle>
          <CardDescription>{t("account.settings.twoFactor.description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            className="flex w-fit items-center gap-3"
            id={TOUR_STEP_IDS.Settings.TwoFactor.SWITCH}
          >
            <Label htmlFor="two-factor-switch">{t("account.settings.twoFactor.enable")}</Label>
            <Switch
              checked={isEnabled}
              disabled={isSubmitting}
              id="two-factor-switch"
              onCheckedChange={onToggle}
            />
          </div>

          {!(isEnabled || showSetup) && (
            <p className="text-muted-foreground text-sm">
              {t("account.settings.twoFactor.willPrompt")}
            </p>
          )}

          {totpURI && backupCodes && showSetup && (
            <SetupSection
              backupCodes={backupCodes}
              hasConfirmedBackupCodes={hasConfirmedBackupCodes}
              isCodeWrong={isCodeWrong}
              isVerifying={isVerifying}
              onConfirmBackupCodes={onConfirmBackupCodes}
              onCopyBackupCodes={onCopyBackupCodes}
              onDownloadBackupCodes={onDownloadBackupCodes}
              onTotpCodeChange={onTotpCodeChange}
              onVerifyTotp={onVerifyTotp}
              totpCode={totpCode}
              totpURI={totpURI}
            />
          )}

          {isEnabled && !showSetup && (
            <>
              <div className="flex gap-2 text-sm">
                <ShieldCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <div className="space-y-1">
                  <p className="font-semibold">{t("account.settings.twoFactor.enabledTitle")}</p>
                  <p className="text-muted-foreground">
                    {t("account.settings.twoFactor.alreadyEnabled")}
                  </p>
                </div>
              </div>
              <div className="space-y-3 border-t pt-4">
                <h3 className="font-semibold text-sm">
                  {t("account.settings.twoFactor.regenerate.title")}
                </h3>
                <p className="text-muted-foreground text-sm">
                  {t("account.settings.twoFactor.regenerate.description")}
                </p>
                <Button
                  disabled={isSubmitting}
                  onClick={onRegenerateBackupCodes}
                  size="sm"
                  variant="outline"
                >
                  <RefreshCw aria-hidden="true" />
                  {t("account.settings.twoFactor.regenerate.button")}
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {showRegeneratedCodes && regeneratedCodes && (
        <RegeneratedCodesDialog
          codes={regeneratedCodes}
          hasConfirmed={hasConfirmedBackupCodes}
          onClose={onCloseRegeneratedCodes}
          onConfirm={onConfirmBackupCodes}
          onCopy={onCopyRegeneratedCodes}
          onDownload={onDownloadRegeneratedCodes}
          open={showRegeneratedCodes}
        />
      )}
    </>
  );
}
