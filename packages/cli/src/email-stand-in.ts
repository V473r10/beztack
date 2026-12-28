import type { StandIn } from "./modules.js";

/**
 * Sign-up, invitations and Files send email, so a project without the email
 * module gets this in its place: the same functions, which send nothing and say so.
 */
export const EMAIL_STAND_IN: StandIn = {
  replaces: "@beztack/email",
  path: "apps/api/lib/email.ts",
  specifier: "@/lib/email",
  content: `/**
 * This project was created without the email module, so nothing is sent: a magic
 * link or an invitation does not reach anyone. To send them, call the service you
 * use from here.
 */
export type SendEmailUnifiedProps = {
  type:
    | "magic-link"
    | "welcome"
    | "password-reset"
    | "subscription-confirmation"
    | "organization-invitation";
  to: string;
  data: Record<string, string | undefined>;
};

type EmailResult = { success: boolean; error?: string };

function notSent(what: string): Promise<EmailResult> {
  const error = \`Email not sent (\${what}): this project has no email module. See apps/api/lib/email.ts\`;
  console.error(error);
  return Promise.resolve({ success: false, error });
}

export function send(email: {
  to: string | string[];
  subject: string;
  html: string;
}): Promise<EmailResult> {
  return notSent(email.subject);
}

export function sendEmail(email: SendEmailUnifiedProps): Promise<EmailResult> {
  return notSent(email.type);
}
`,
};
