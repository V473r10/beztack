import { Eye, EyeOff } from "lucide-react";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type PasswordInputProps = Omit<ComponentProps<typeof Input>, "type"> & {
  /** Show the password as text. The form owns it, so its password fields change together. */
  isVisible: boolean;
  onVisibleChange: (isVisible: boolean) => void;
};

/** Password input with its show/hide button. Other props, like the ones `FormControl` adds, go to the input. */
export function PasswordInput({
  className,
  isVisible,
  onVisibleChange,
  ...props
}: PasswordInputProps) {
  const { t } = useTranslation();
  const Icon = isVisible ? EyeOff : Eye;

  return (
    <div className="relative">
      <Input {...props} className={cn("pr-10", className)} type={isVisible ? "text" : "password"} />
      <button
        aria-label={isVisible ? t("form.password.hide") : t("form.password.show")}
        className="-translate-y-1/2 absolute top-1/2 right-0 flex size-7 items-center justify-center text-muted-foreground hover:text-foreground"
        onClick={() => onVisibleChange(!isVisible)}
        type="button"
      >
        <Icon aria-hidden="true" className="size-4" />
      </button>
    </div>
  );
}
