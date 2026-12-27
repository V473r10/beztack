import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import {
  type AuthError,
  isPasswordError,
  isTotpCodeError,
  readAuthError,
} from "@/lib/auth-error-messages";
import type { UserSession } from "./use-user-session";
import type { SettingsAction } from "../types/settings-action";
import { twoFactorErrorKey, twoFactorErrorMessage } from "@/lib/two-factor-errors";
import { queryKeys } from "@/lib/query-keys";

type TwoFactorEnableSuccessData = {
  totpURI: string;
  backupCodes: string[];
};

type TwoFactorMutationParams = {
  action: "enable" | "disable";
  password: string;
  totpCode?: string;
};

/** Throws a failed better-auth result with its code and status, which decide what the person reads. */
function throwIfFailed(result: unknown): void {
  const error = readAuthError(result);
  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code, status: error.status });
  }
}

/**
 * Puts the new two-factor state in the cached user, so that Settings never shows the old one,
 * then asks the API for the session again.
 */
function twoFactorChanged(queryClient: QueryClient, twoFactorEnabled: boolean): void {
  queryClient.setQueryData<UserSession>(
    queryKeys.userSession.all(),
    (user) => user && { ...user, twoFactorEnabled },
  );
  queryClient.invalidateQueries({ queryKey: queryKeys.userSession.all() });
}

export function useTwoFactorMutation(
  dispatch: React.Dispatch<SettingsAction>,
  currentAction: "enable" | "disable" | null,
  t: TFunction,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ action, password, totpCode }: TwoFactorMutationParams) => {
      // When disabling 2FA, verify TOTP code first
      if (action === "disable") {
        if (!totpCode) {
          throw new Error("TOTP code is required to disable 2FA");
        }

        // Verify TOTP code before disabling
        const verifyResponse = await authClient.twoFactor.verifyTotp({
          code: totpCode,
        });

        throwIfFailed(verifyResponse);
      }

      // Proceed with enable/disable
      const response =
        action === "enable"
          ? await authClient.twoFactor.enable({ password })
          : await authClient.twoFactor.disable({ password });

      throwIfFailed(response);

      return { action, data: response.data };
    },
    onMutate: () => {
      dispatch({ type: "START_SUBMITTING" });
    },
    onSuccess: ({ action, data }) => {
      if (action === "enable" && data) {
        const enableData = data as TwoFactorEnableSuccessData;
        dispatch({
          type: "SET_2FA_SETUP_DATA",
          totpURI: enableData.totpURI,
          backupCodes: enableData.backupCodes,
        });
        dispatch({ type: "SHOW_TOTP_VERIFICATION" });
        toast.success(t("notifications.twoFactor.enableSuccess"));
      } else {
        dispatch({ type: "SET_2FA_ENABLED", enabled: false });
        twoFactorChanged(queryClient, false);
        dispatch({ type: "CLEAR_2FA_SETUP_DATA" });
        toast.success(t("notifications.twoFactor.disableSuccess"));
      }
      dispatch({ type: "CLOSE_PASSWORD_DIALOG" });
    },
    onError: (error: AuthError) => {
      const fallbackKey =
        currentAction === "enable"
          ? "notifications.twoFactor.errors.enableFailed"
          : "notifications.twoFactor.errors.disableFailed";
      toast.error(twoFactorErrorMessage(t, error, fallbackKey));

      if (isPasswordError(error)) {
        dispatch({ type: "SET_PASSWORD", value: "" });
      } else if (isTotpCodeError(error)) {
        dispatch({ type: "SET_DIALOG_TOTP_CODE", value: "" });
      } else {
        dispatch({ type: "CLOSE_PASSWORD_DIALOG" });
      }

      if (currentAction === "enable") {
        dispatch({ type: "CLEAR_2FA_SETUP_DATA" });
      }
    },
    onSettled: () => {
      dispatch({ type: "STOP_SUBMITTING" });
    },
  });
}

export function useTotpVerification(dispatch: React.Dispatch<SettingsAction>, t: TFunction) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (code: string) => {
      const response = await authClient.twoFactor.verifyTotp({ code });
      throwIfFailed(response);
      return response.data;
    },
    onMutate: () => {
      dispatch({ type: "START_TOTP_VERIFICATION" });
    },
    onSuccess: () => {
      toast.success(t("notifications.twoFactor.verifySuccess"));
      dispatch({ type: "SET_2FA_ENABLED", enabled: true });
      dispatch({ type: "HIDE_TOTP_VERIFICATION" });
      twoFactorChanged(queryClient, true);
    },
    onError: (error: AuthError) => {
      // An unknown code never shows the server's text. A rate limit has no code.
      const fallbackKey = "notifications.twoFactor.errors.verificationFailed";
      const message = error.code
        ? t(twoFactorErrorKey(error.code))
        : twoFactorErrorMessage(t, error, fallbackKey);
      toast.error(message);
      dispatch({ type: "SET_TOTP_CODE", value: "" });
    },
    onSettled: () => {
      dispatch({ type: "STOP_TOTP_VERIFICATION" });
    },
  });
}

type RegenerateBackupCodesResponse = {
  backupCodes: string[];
};

export function useBackupCodesRegenerate(dispatch: React.Dispatch<SettingsAction>, t: TFunction) {
  return useMutation({
    mutationFn: async (password: string) => {
      const response = await authClient.twoFactor.generateBackupCodes({
        password,
      });
      throwIfFailed(response);
      return response.data as RegenerateBackupCodesResponse;
    },
    onMutate: () => {
      dispatch({ type: "START_SUBMITTING" });
    },
    onSuccess: (data) => {
      dispatch({ type: "SET_REGENERATED_CODES", codes: data.backupCodes });
      dispatch({ type: "CLOSE_PASSWORD_DIALOG" });
      toast.success(t("notifications.twoFactor.regenerateSuccess"));
    },
    onError: (error: AuthError) => {
      const fallbackKey = "notifications.twoFactor.errors.regenerateFailed";
      toast.error(twoFactorErrorMessage(t, error, fallbackKey));

      if (isPasswordError(error)) {
        dispatch({ type: "SET_PASSWORD", value: "" });
      } else {
        dispatch({ type: "CLOSE_PASSWORD_DIALOG" });
      }
    },
    onSettled: () => {
      dispatch({ type: "STOP_SUBMITTING" });
    },
  });
}
