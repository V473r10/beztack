import { Loader2 } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { useAppForm } from "@/components/ui/tanstack-form";
import { focusFirstInvalidField } from "@/lib/form-errors";
import { AuthFormError } from "../../auth-form-error";
import { submitSignIn } from "../../auth-submissions";
import { EmailField } from "../../email-field";
import { PasswordInput } from "../../password-input";

const MIN_PASSWORD_LENGTH = 8;

const getFormSchema = (t: (key: string) => string) =>
  z.object({
    email: z.string().email({ message: t("validation.email.invalid") }),
    password: z.string().min(MIN_PASSWORD_LENGTH, { message: t("validation.password.length") }),
  });

export function SignInForm() {
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);
  const FormSchema = getFormSchema(t);

  const form = useAppForm({
    validators: { onChange: FormSchema },
    onSubmitInvalid: () => {
      // The errors render on the next frame; then move focus to the first one.
      requestAnimationFrame(() => focusFirstInvalidField(formRef.current));
    },
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setIsLoading(true);
      setFormError(null);
      const error = await submitSignIn(value, location.search, { t, navigate, queryClient });
      setFormError(error);
      setIsLoading(false);
    },
  });

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      e.stopPropagation();
      form.handleSubmit();
    },
    [form],
  );

  return (
    <form.AppForm>
      <form className="space-y-4" noValidate onSubmit={handleSubmit} ref={formRef}>
        <form.AppField name="email">
          {(field) => (
            <EmailField disabled={isLoading} field={field} label={t("auth.signIn.form.email")} />
          )}
        </form.AppField>

        <form.AppField name="password">
          {(field) => (
            <field.FormItem deferErrors>
              <field.FormLabel>{t("auth.signIn.form.password")}</field.FormLabel>
              <field.FormControl>
                <PasswordInput
                  autoComplete="current-password"
                  disabled={isLoading}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  isVisible={showPassword}
                  onVisibleChange={setShowPassword}
                  value={field.state.value}
                />
              </field.FormControl>
              <field.FormMessage />
            </field.FormItem>
          )}
        </form.AppField>

        <AuthFormError message={formError} />

        <Button className="w-full" disabled={isLoading} type="submit">
          {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {t("auth.signIn.form.button")}
        </Button>
      </form>
    </form.AppForm>
  );
}
