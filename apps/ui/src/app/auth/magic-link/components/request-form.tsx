import { Loader2 } from "lucide-react";
import { useCallback, useRef } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAppForm } from "@/components/ui/tanstack-form";
import { focusFirstInvalidField } from "@/lib/form-errors";
import { AuthFormError } from "../../auth-form-error";
import { useRequestMagicLink } from "../hooks/use-request-magic-link";

const getFormSchema = (t: (key: string) => string) =>
  z.object({
    email: z.string().email({ message: t("validation.email.invalid") }),
  });

type MagicLinkRequestFormProps = {
  /** Called with the email once the API accepted the request. */
  onSent: (email: string) => void;
};

export function MagicLinkRequestForm({ onSent }: MagicLinkRequestFormProps) {
  const { t } = useTranslation();
  const { request, isLoading, error: formError } = useRequestMagicLink();
  const formRef = useRef<HTMLFormElement>(null);
  const FormSchema = getFormSchema(t);

  const form = useAppForm({
    validators: { onChange: FormSchema },
    onSubmitInvalid: () => {
      // The errors render on the next frame; then move focus to the first one.
      requestAnimationFrame(() => focusFirstInvalidField(formRef.current));
    },
    defaultValues: { email: "" },
    onSubmit: async ({ value }) => {
      const email = value.email.trim();
      if (await request(email)) {
        onSent(email);
      }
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
            <field.FormItem deferErrors>
              <field.FormLabel>{t("auth.magicLink.form.email")}</field.FormLabel>
              <field.FormControl>
                <Input
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect="off"
                  disabled={isLoading}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                  placeholder={t("form.email.placeholder")}
                  type="email"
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
          {t("auth.magicLink.form.button")}
        </Button>
      </form>
    </form.AppForm>
  );
}
