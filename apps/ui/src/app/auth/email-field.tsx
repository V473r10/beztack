import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { FormControl, FormItem, FormLabel, FormMessage } from "@/components/ui/tanstack-form";

type EmailFieldProps = {
  /** The `email` field of the form, as its render function gets it. */
  field: {
    state: { value: string };
    handleBlur: () => void;
    handleChange: (value: string) => void;
  };
  label: string;
  disabled?: boolean;
  /**
   * Hint right under the input. Give it the field's `formDescriptionId` (`useFieldContext`) so it is
   * part of the input's accessible description.
   */
  children?: ReactNode;
};

/** The email field of the auth forms. The form owns the validation. */
export function EmailField({ field, label, disabled, children }: EmailFieldProps) {
  const { t } = useTranslation();

  return (
    <FormItem deferErrors>
      <FormLabel>{label}</FormLabel>
      <FormControl>
        <Input
          autoCapitalize="none"
          autoComplete="email"
          autoCorrect="off"
          disabled={disabled}
          onBlur={field.handleBlur}
          onChange={(e) => field.handleChange(e.target.value)}
          placeholder={t("form.email.placeholder")}
          type="email"
          value={field.state.value}
        />
      </FormControl>
      {children}
      <FormMessage />
    </FormItem>
  );
}
