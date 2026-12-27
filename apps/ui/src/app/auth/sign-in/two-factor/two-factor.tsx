import { Key, Loader2, Shield, TriangleAlert } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { env } from "@/env";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { withNext } from "@/lib/auth-redirect";
import { AuthFormError } from "../../auth-form-error";
import { AuthHeader } from "../../auth-header";
import { submitBackupCode, submitTotp } from "../../auth-submissions";

const BACKUP_CODE_LENGTH = 11;
const FOCUS_DELAY_MS = 50;
const PRIMARY_FORMAT = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;
const TOTP_CODE_LENGTH = 6;

const TwoFactor = () => {
  const { t } = useTranslation();
  const [totpCode, setTotpCode] = useState("");
  const [backupCode, setBackupCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [verificationMethod, setVerificationMethod] = useState<"totp" | "backup">("totp");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const location = useLocation();

  const errorId = useId();
  const totpContainerRef = useRef<HTMLDivElement>(null);
  const backupContainerRef = useRef<HTMLDivElement>(null);

  const clearAndFocusTotpInput = () => {
    setTotpCode("");
    // Wait for React to re-render and InputOTP to reset before focusing
    setTimeout(() => {
      const input = totpContainerRef.current?.querySelector("input");
      input?.focus();
      input?.click();
    }, FOCUS_DELAY_MS);
  };

  const clearAndFocusBackupInput = () => {
    setBackupCode("");
    // Wait for React to re-render and InputOTP to reset before focusing
    setTimeout(() => {
      const input = backupContainerRef.current?.querySelector("input");
      input?.focus();
      input?.click();
    }, FOCUS_DELAY_MS);
  };

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setIsLoading(true);
    setFormError(null);
    const error = await submitTotp(totpCode, location.search, { t, navigate, queryClient });
    setIsLoading(false);
    if (error) {
      setFormError(error);
      clearAndFocusTotpInput();
    }
  };

  const handleBackupCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();

    setFormError(null);
    if (backupCode.length !== BACKUP_CODE_LENGTH || !isValidBackupCode(backupCode)) {
      const message = t("notifications.twoFactor.errors.invalidBackupFormat");
      toast.error(message);
      setFormError(message);
      clearAndFocusBackupInput();
      return;
    }

    setIsLoading(true);
    const error = await submitBackupCode(backupCode, location.search, { t, navigate, queryClient });
    setIsLoading(false);
    if (error) {
      setFormError(error);
      clearAndFocusBackupInput();
    }
  };

  const isValidBackupCode = (value: string) => {
    // Primary format: 5 characters, dash, 5 characters (total 11)
    const primaryFormat = PRIMARY_FORMAT;
    return primaryFormat.test(value);
  };

  const handleBackupCodeChange = (value: string) => {
    // Allow alphanumeric and dash, max 11 characters (preserve original case)
    const formattedValue = value.replace(/[^A-Za-z0-9-]/g, "").slice(0, BACKUP_CODE_LENGTH);
    setBackupCode(formattedValue);
  };

  return (
    <>
      <title>{t("auth.signIn.twoFactor.pageTitle", { appName: env.VITE_APP_NAME })}</title>
      <AuthHeader
        description={t("auth.signIn.twoFactor.description")}
        title={t("auth.signIn.twoFactor.title")}
      />

      <Card className="w-full">
        <CardContent>
          <Tabs
            className="gap-4"
            onValueChange={(value) => {
              setVerificationMethod(value as "totp" | "backup");
              setFormError(null);
            }}
            value={verificationMethod}
          >
            {/* Columns follow the labels: two equal halves are too narrow for Spanish on a phone. */}
            <TabsList className="grid w-full grid-cols-[auto_auto] justify-stretch">
              <TabsTrigger className="text-xs sm:text-sm" value="totp">
                <Shield aria-hidden="true" className="hidden sm:block" />
                {t("auth.signIn.twoFactor.authenticatorApp")}
              </TabsTrigger>
              <TabsTrigger className="text-xs sm:text-sm" value="backup">
                <Key aria-hidden="true" className="hidden sm:block" />
                {t("auth.signIn.twoFactor.backupCode")}
              </TabsTrigger>
            </TabsList>

            <TabsContent className="space-y-4" value="totp">
              <p className="text-center text-muted-foreground text-sm">
                {t("auth.signIn.twoFactor.totpDescription")}
              </p>
              <form className="space-y-4" onSubmit={handleTotpSubmit}>
                <div className="space-y-2 text-center" ref={totpContainerRef}>
                  <InputOTP
                    aria-describedby={errorId}
                    aria-invalid={formError !== null}
                    aria-label={t("auth.signIn.twoFactor.totpInputLabel")}
                    autoFocus
                    containerClassName="justify-center"
                    disabled={isLoading}
                    maxLength={6}
                    onChange={(value) => setTotpCode(value)}
                    pattern="[0-9]*"
                    value={totpCode}
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                    </InputOTPGroup>
                    <InputOTPSeparator />
                    <InputOTPGroup>
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                      <InputOTPSlot index={5} />
                    </InputOTPGroup>
                  </InputOTP>
                  <AuthFormError id={errorId} message={formError} />
                </div>
                <Button
                  className="w-full"
                  disabled={isLoading || totpCode.length !== TOTP_CODE_LENGTH}
                  type="submit"
                >
                  {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("auth.signIn.twoFactor.verifyCode")}
                </Button>
              </form>
            </TabsContent>

            <TabsContent className="space-y-4" value="backup">
              <div className="space-y-2 text-center text-sm">
                <p className="text-muted-foreground">
                  {t("auth.signIn.twoFactor.backupCodeDescription")}
                </p>
                <p className="flex items-center justify-center gap-2">
                  <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
                  {t("auth.signIn.twoFactor.backupCodeWarning")}
                </p>
              </div>
              <form className="space-y-4" onSubmit={handleBackupCodeSubmit}>
                <div className="space-y-2 text-center" ref={backupContainerRef}>
                  <InputOTP
                    aria-describedby={errorId}
                    aria-invalid={formError !== null}
                    aria-label={t("auth.signIn.twoFactor.backupCodeInputLabel")}
                    // Codes are case-sensitive letters and digits: input-otp defaults to numeric.
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoFocus
                    containerClassName="justify-center gap-1.5"
                    disabled={isLoading}
                    inputMode="text"
                    maxLength={11}
                    onChange={handleBackupCodeChange}
                    spellCheck={false}
                    value={backupCode}
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                    </InputOTPGroup>
                    {/* The dash is typed too: its slot has to show focus like the others. */}
                    <InputOTPSlot
                      className="w-4 shrink-0 border-transparent"
                      index={5}
                      placeholder="-"
                    />
                    <InputOTPGroup>
                      <InputOTPSlot index={6} />
                      <InputOTPSlot index={7} />
                      <InputOTPSlot index={8} />
                      <InputOTPSlot index={9} />
                      <InputOTPSlot index={10} />
                    </InputOTPGroup>
                  </InputOTP>
                  <AuthFormError id={errorId} message={formError} />
                </div>
                <Button
                  className="w-full"
                  disabled={isLoading || !isValidBackupCode(backupCode)}
                  type="submit"
                >
                  {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {t("auth.signIn.twoFactor.verifyBackupCode")}
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        </CardContent>
        <CardFooter className="justify-center">
          <Button
            className="h-auto p-0"
            disabled={isLoading}
            onClick={() => navigate(withNext("/auth/sign-in", location.search))}
            variant="link"
          >
            {t("auth.signIn.backToSignIn")}
          </Button>
        </CardFooter>
      </Card>
    </>
  );
};

export default TwoFactor;
