/** What the password dialog confirms. */
export type TwoFactorAction = "enable" | "disable" | "regenerate";

export type SettingsState = {
  profile: {
    username: string;
    email: string;
  };
  twoFactor: {
    isEnabled: boolean;
    isPasswordDialogOpen: boolean;
    passwordInput: string;
    dialogTotpCode: string;
    action: TwoFactorAction | null;
    isSubmitting: boolean;
    totpURI: string | null;
    backupCodes: string[] | null;
    totpCode: string;
    showTotpVerification: boolean;
    isVerifyingTotp: boolean;
    hasConfirmedBackupCodes: boolean;
    showRegeneratedCodes: boolean;
    regeneratedCodes: string[] | null;
  };
};
