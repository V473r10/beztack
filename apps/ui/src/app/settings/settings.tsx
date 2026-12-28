import { useCallback, useEffect, useReducer } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { UserInvitations } from "@/components/organizations";
import { ThemeSelector } from "@/components/theme-selector";
import { isPasswordError, isTotpCodeError } from "@/lib/auth-error-messages";
import { PasswordConfirmDialog } from "./components/password-confirm-dialog";
import { ProfileCard } from "./components/profile-card";
import { TwoFactorCard } from "./components/two-factor-card";
import { useProfileMutation } from "./hooks/use-profile-mutation";
import { useSettingsTour } from "./hooks/use-settings-tour";
import {
  useBackupCodesRegenerate,
  useTotpVerification,
  useTwoFactorMutation,
} from "./hooks/use-two-factor";
import { useUserSession } from "./hooks/use-user-session";
import { copyBackupCodesToClipboard, downloadBackupCodes } from "./lib/backup-codes";
import { INITIAL_SETTINGS_STATE, TOTP_CODE_LENGTH } from "./lib/constants";
import { settingsReducer } from "./lib/settings-reducer";
import type { TwoFactorAction } from "./types/settings-state";

export function Settings() {
  const { t } = useTranslation();
  const [state, dispatch] = useReducer(settingsReducer, INITIAL_SETTINGS_STATE);

  // Data fetching
  const userQuery = useUserSession();

  // Mutations
  const profileMutation = useProfileMutation(userQuery.data?.email);
  const twoFactorMutation = useTwoFactorMutation(
    dispatch,
    state.twoFactor.action === "regenerate" ? null : state.twoFactor.action,
    t,
  );
  const totpVerificationMutation = useTotpVerification(dispatch, t);
  const backupCodesRegenerateMutation = useBackupCodesRegenerate(dispatch, t);

  // Tour initialization
  useSettingsTour();

  // Sync user data with state. Two effects, so that a two-factor change does not
  // reset a name or an email being edited.
  const { name, email, twoFactorEnabled } = userQuery.data ?? {};
  const hasUser = Boolean(userQuery.data);
  useEffect(() => {
    if (hasUser) {
      dispatch({ type: "SET_USER_DATA", payload: { username: name || "", email: email || "" } });
    }
  }, [hasUser, name, email]);
  useEffect(() => {
    if (hasUser) {
      dispatch({ type: "SET_2FA_ENABLED", enabled: twoFactorEnabled ?? false });
    }
  }, [hasUser, twoFactorEnabled]);

  // Profile handlers
  const handleProfileSave = useCallback(() => {
    profileMutation.mutate({
      username: state.profile.username,
      email: state.profile.email,
    });
  }, [profileMutation, state.profile]);

  // Two-factor handlers. A failure of an earlier try says nothing about the next one.
  const openPasswordDialog = (action: TwoFactorAction) => {
    twoFactorMutation.reset();
    backupCodesRegenerateMutation.reset();
    totpVerificationMutation.reset();
    dispatch({ type: "OPEN_PASSWORD_DIALOG", action });
  };

  const handlePasswordConfirm = useCallback(() => {
    if (!(state.twoFactor.action && state.twoFactor.passwordInput)) {
      toast.error(t("notifications.twoFactor.errors.passwordRequired"));
      return;
    }

    if (
      state.twoFactor.action === "disable" &&
      state.twoFactor.dialogTotpCode.length !== TOTP_CODE_LENGTH
    ) {
      toast.error(t("notifications.twoFactor.errors.totpRequired"));
      return;
    }

    // Handle regenerate action separately
    if (state.twoFactor.action === "regenerate") {
      backupCodesRegenerateMutation.mutate(state.twoFactor.passwordInput);
      return;
    }

    twoFactorMutation.mutate({
      action: state.twoFactor.action,
      password: state.twoFactor.passwordInput,
      totpCode: state.twoFactor.dialogTotpCode || undefined,
    });
  }, [
    twoFactorMutation,
    backupCodesRegenerateMutation,
    state.twoFactor.action,
    state.twoFactor.passwordInput,
    state.twoFactor.dialogTotpCode,
  ]);

  const handleTotpVerification = useCallback(() => {
    if (state.twoFactor.totpCode.length !== TOTP_CODE_LENGTH) {
      toast.error(t("notifications.twoFactor.errors.invalidCode"));
      return;
    }

    totpVerificationMutation.mutate(state.twoFactor.totpCode);
  }, [totpVerificationMutation, state.twoFactor.totpCode, t]);

  // Backup codes handlers
  const handleCopyBackupCodes = useCallback(() => {
    if (state.twoFactor.backupCodes) {
      copyBackupCodesToClipboard(state.twoFactor.backupCodes);
    }
  }, [state.twoFactor.backupCodes]);

  const handleDownloadBackupCodes = useCallback(() => {
    if (state.twoFactor.backupCodes) {
      downloadBackupCodes(state.twoFactor.backupCodes);
    }
  }, [state.twoFactor.backupCodes]);

  // Regenerated backup codes handlers
  const handleCopyRegeneratedCodes = useCallback(() => {
    if (state.twoFactor.regeneratedCodes) {
      copyBackupCodesToClipboard(state.twoFactor.regeneratedCodes);
    }
  }, [state.twoFactor.regeneratedCodes]);

  const handleDownloadRegeneratedCodes = useCallback(() => {
    if (state.twoFactor.regeneratedCodes) {
      downloadBackupCodes(state.twoFactor.regeneratedCodes);
    }
  }, [state.twoFactor.regeneratedCodes]);

  const handleCloseRegeneratedCodes = useCallback(() => {
    dispatch({ type: "CLOSE_REGENERATED_CODES" });
  }, []);

  const passwordDialogError =
    state.twoFactor.action === "regenerate"
      ? backupCodesRegenerateMutation.error
      : twoFactorMutation.error;

  return (
    // The bottom padding is for the demo banner, which would cover the last button on a phone.
    <div className="container mx-auto space-y-6 px-4 pt-4 pb-20 md:pt-8">
      <h1 className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl">
        {t("account.settings.title")}
      </h1>

      {/* Invitations this user received: every user, whatever their Organization role. */}
      <UserInvitations />

      <ProfileCard
        email={state.profile.email}
        isPending={profileMutation.isPending}
        onEmailChange={(value) => dispatch({ type: "SET_PROFILE_FIELD", field: "email", value })}
        onSave={handleProfileSave}
        onUsernameChange={(value) =>
          dispatch({ type: "SET_PROFILE_FIELD", field: "username", value })
        }
        username={state.profile.username}
      />

      <TwoFactorCard
        backupCodes={state.twoFactor.backupCodes}
        hasConfirmedBackupCodes={state.twoFactor.hasConfirmedBackupCodes}
        isCodeWrong={isTotpCodeError(totpVerificationMutation.error ?? {})}
        isEnabled={state.twoFactor.isEnabled}
        isSubmitting={state.twoFactor.isSubmitting}
        isVerifying={state.twoFactor.isVerifyingTotp}
        onCloseRegeneratedCodes={handleCloseRegeneratedCodes}
        onConfirmBackupCodes={(confirmed) =>
          dispatch({ type: "SET_BACKUP_CODES_CONFIRMED", confirmed })
        }
        onCopyBackupCodes={handleCopyBackupCodes}
        onCopyRegeneratedCodes={handleCopyRegeneratedCodes}
        onDownloadBackupCodes={handleDownloadBackupCodes}
        onDownloadRegeneratedCodes={handleDownloadRegeneratedCodes}
        onRegenerateBackupCodes={() => openPasswordDialog("regenerate")}
        onToggle={(enabled) => openPasswordDialog(enabled ? "enable" : "disable")}
        onTotpCodeChange={(value) => dispatch({ type: "SET_TOTP_CODE", value })}
        onVerifyTotp={handleTotpVerification}
        regeneratedCodes={state.twoFactor.regeneratedCodes}
        showRegeneratedCodes={state.twoFactor.showRegeneratedCodes}
        showSetup={state.twoFactor.showTotpVerification}
        totpCode={state.twoFactor.totpCode}
        totpURI={state.twoFactor.totpURI}
      />

      <ThemeSelector />

      <PasswordConfirmDialog
        action={state.twoFactor.action}
        isCodeWrong={isTotpCodeError(passwordDialogError ?? {})}
        isPasswordWrong={isPasswordError(passwordDialogError ?? {})}
        isSubmitting={state.twoFactor.isSubmitting}
        onCancel={() => dispatch({ type: "CLOSE_PASSWORD_DIALOG" })}
        onConfirm={handlePasswordConfirm}
        onPasswordChange={(value) => dispatch({ type: "SET_PASSWORD", value })}
        onTotpCodeChange={(value) => dispatch({ type: "SET_DIALOG_TOTP_CODE", value })}
        open={state.twoFactor.isPasswordDialogOpen}
        password={state.twoFactor.passwordInput}
        totpCode={state.twoFactor.dialogTotpCode}
      />
    </div>
  );
}

export default Settings;
