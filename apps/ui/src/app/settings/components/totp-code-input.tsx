import type { ComponentProps } from "react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { TOTP_CODE_LENGTH } from "../lib/constants";

type TotpCodeInputProps = Omit<
  ComponentProps<typeof InputOTP>,
  "maxLength" | "children" | "render"
>;

/** The six digits of an authenticator app, in two groups of three. */
export function TotpCodeInput(props: TotpCodeInputProps) {
  return (
    <InputOTP {...props} maxLength={TOTP_CODE_LENGTH}>
      <InputOTPGroup>
        <InputOTPSlot index={0} />
        <InputOTPSlot index={1} />
        <InputOTPSlot index={2} />
      </InputOTPGroup>
      <InputOTPGroup>
        <InputOTPSlot index={3} />
        <InputOTPSlot index={4} />
        <InputOTPSlot index={5} />
      </InputOTPGroup>
    </InputOTP>
  );
}
