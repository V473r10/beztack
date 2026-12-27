"use client";

import { OTPInput, OTPInputContext } from "input-otp";
import { MinusIcon } from "lucide-react";
import React from "react";

import { cn } from "@/lib/utils";

type OTPSlot = {
  char: string;
  hasFakeCaret: boolean;
  isActive: boolean;
};

type OTPContextType = {
  slots: OTPSlot[];
};

function InputOTP({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string;
}) {
  return (
    <OTPInput
      className={cn("disabled:cursor-not-allowed", className)}
      containerClassName={cn(
        "group/input-otp flex items-center gap-2 has-disabled:opacity-50",
        containerClassName,
      )}
      data-slot="input-otp"
      {...props}
    />
  );
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn("flex min-w-0 items-center gap-1.5", className)}
      data-slot="input-otp-group"
      {...props}
    />
  );
}

function InputOTPSlot({
  index,
  className,
  placeholder,
  ...props
}: React.ComponentProps<"div"> & {
  index: number;
  /** Shown while the slot is empty, for a character the code always has there (a dash). */
  placeholder?: string;
}) {
  const inputOTPContext = React.useContext(
    OTPInputContext as unknown as React.Context<OTPContextType>,
  );
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {};

  return (
    <div
      className={cn(
        // Underline only, like `Input`. The slot shrinks so a long code fits on a phone.
        "relative flex h-10 w-8 min-w-0 items-center justify-center border-input border-b text-lg transition-[color,border-color]",
        "group-has-[[aria-invalid=true]]/input-otp:border-destructive group-has-[[aria-invalid=true]]/input-otp:border-b-2",
        // The real input is invisible and turns its own outline off, so the slot that takes the next
        // character draws the app's two-tone focus ring.
        "data-[active=true]:z-10 data-[active=true]:outline-2 data-[active=true]:outline-(--focus-outer) data-[active=true]:outline-offset-2 data-[active=true]:ring-(color:--focus-inner) data-[active=true]:ring-2",
        className,
      )}
      data-active={isActive}
      data-slot="input-otp-slot"
      {...props}
    >
      {char ?? <span className="text-muted-foreground">{placeholder}</span>}
      {hasFakeCaret && !placeholder && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-4 w-px animate-caret-blink bg-foreground duration-1000" />
        </div>
      )}
    </div>
  );
}

function InputOTPSeparator({ ...props }: React.ComponentProps<"div">) {
  return (
    <div data-slot="input-otp-separator" {...props}>
      <MinusIcon />
    </div>
  );
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator };
