import { useQueryClient } from "@tanstack/react-query";
import { Building2, Loader2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { type InvitationPreview, useInvitationPreview } from "@/hooks/use-invitation-preview";
import { authClient } from "@/lib/auth-client";
import { getSignInPath } from "@/lib/auth-redirect";
import { formatDate } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";

const KNOWN_ROLES = new Set(["member", "admin", "owner"]);

/**
 * Invitation acceptance page, reached from the invitation email
 * (`/accept-invitation/:id`). Shows the Organization, the role, the status and
 * the expiry from the public preview; accepting needs a session, and
 * better-auth checks that the session's email is the invited one.
 */
export default function AcceptInvitation() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const { data: session, isPending: isSessionPending } = authClient.useSession();
  const { data: invitation, isLoading, error } = useInvitationPreview(id);

  if (isSessionPending || isLoading) {
    return (
      <Centered>
        <h1 className="sr-only">{t("invitation.loading")}</h1>
        <Loader2 aria-hidden="true" className="size-8 animate-spin self-center" />
      </Centered>
    );
  }

  if (!id || error || !invitation) {
    return <Unavailable message={t("invitation.notFound")} />;
  }

  if (invitation.status !== "pending") {
    const key = `invitation.status.${invitation.status}`;
    return <Unavailable message={t(key, { defaultValue: t("invitation.notFound") })} />;
  }

  if (new Date(invitation.expiresAt) < new Date()) {
    return <Unavailable message={t("invitation.expired")} />;
  }

  return (
    <Centered>
      <InvitationHeader invitation={invitation} />
      <Card>
        <CardContent className="space-y-4">
          {session ? <InvitationActions invitation={invitation} /> : <SignInPrompt />}
        </CardContent>
      </Card>
    </Centered>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    // The bottom padding is for the demo banner, which would cover the last button on a phone.
    <div className="flex min-h-screen items-center justify-center px-4 pt-10 pb-24">
      <div className="flex w-full max-w-md flex-col gap-8">{children}</div>
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h1 className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl">{children}</h1>
  );
}

function InvitationHeader({ invitation }: { invitation: InvitationPreview }) {
  const { t } = useTranslation();
  const role = KNOWN_ROLES.has(invitation.role)
    ? t(`invitation.roles.${invitation.role}`)
    : invitation.role;

  return (
    <div className="space-y-4">
      {invitation.organization.logo ? (
        <img
          alt=""
          className="size-16 object-cover"
          height={64}
          src={invitation.organization.logo}
          width={64}
        />
      ) : (
        <div className="flex size-16 items-center justify-center bg-muted">
          <Building2 aria-hidden="true" className="size-8" />
        </div>
      )}
      <Heading>{t("invitation.title", { organization: invitation.organization.name })}</Heading>
      <p className="text-lg text-muted-foreground">
        {t("invitation.role", { role })}{" "}
        {t("invitation.expires", { date: formatDate(invitation.expiresAt) })}
      </p>
    </div>
  );
}

function SignInPrompt() {
  const { t } = useTranslation();
  const location = useLocation();
  // Both auth pages send the user back here once they have a session.
  const signInPath = getSignInPath(location);
  const signUpPath = signInPath.replace("/auth/sign-in", "/auth/sign-up");

  return (
    <>
      <p className="text-muted-foreground text-sm">{t("invitation.signInPrompt")}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button asChild className="sm:flex-1">
          <Link to={signInPath}>{t("invitation.signIn")}</Link>
        </Button>
        <Button asChild className="sm:flex-1" variant="outline">
          <Link to={signUpPath}>{t("invitation.signUp")}</Link>
        </Button>
      </div>
    </>
  );
}

type OrganizationInvitationClient = {
  acceptInvitation(input: {
    invitationId: string;
  }): Promise<{ data: { member: { organizationId: string } } | null; error: unknown }>;
  setActive(input: { organizationId: string }): Promise<unknown>;
};

/**
 * Accept the Invitation and make its Organization the Active organization.
 * Returns the joined Organization id, or `null` when better-auth refused (for
 * example the session's email is not the invited one).
 */
export async function joinOrganization(
  client: OrganizationInvitationClient,
  invitationId: string,
): Promise<string | null> {
  const { data, error } = await client.acceptInvitation({ invitationId });
  if (error || !data) {
    return null;
  }
  const organizationId = data.member.organizationId;
  await client.setActive({ organizationId });
  return organizationId;
}

function InvitationActions({ invitation }: { invitation: InvitationPreview }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<"accept" | "decline" | null>(null);
  const [failed, setFailed] = useState(false);

  const refreshOrganizations = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.organizations.list() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organizations.userInvitations() }),
      queryClient.invalidateQueries({ queryKey: queryKeys.organizations.active() }),
    ]);
  };

  const accept = async () => {
    setPending("accept");
    setFailed(false);
    const joined = await joinOrganization(authClient.organization, invitation.id);
    setPending(null);
    if (!joined) {
      setFailed(true);
      return;
    }
    await refreshOrganizations();
    toast.success(t("invitation.accepted", { organization: invitation.organization.name }));
    navigate("/", { replace: true });
  };

  const decline = async () => {
    setPending("decline");
    setFailed(false);
    const { error } = await authClient.organization.rejectInvitation({
      invitationId: invitation.id,
    });
    setPending(null);
    if (error) {
      setFailed(true);
      return;
    }
    await refreshOrganizations();
    toast.success(t("invitation.declined"));
    navigate("/", { replace: true });
  };

  const signOut = async () => {
    await authClient.signOut();
    navigate(0);
  };

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button className="sm:flex-1" disabled={pending !== null} onClick={accept}>
          {pending === "accept" && <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />}
          {t("invitation.accept")}
        </Button>
        <Button
          className="sm:flex-1"
          disabled={pending !== null}
          onClick={decline}
          variant="outline"
        >
          {t("invitation.decline")}
        </Button>
      </div>
      {failed && (
        <div className="space-y-2" role="alert">
          <p className="text-destructive text-sm">{t("invitation.actionFailed")}</p>
          <p className="text-muted-foreground text-sm">
            {t("invitation.wrongAccount")}{" "}
            <button className="underline" onClick={signOut} type="button">
              {t("invitation.signOut")}
            </button>
          </p>
        </div>
      )}
    </>
  );
}

function Unavailable({ message }: { message: string }) {
  const { t } = useTranslation();
  return (
    <Centered>
      <div className="space-y-4">
        <Heading>{t("invitation.unavailableTitle")}</Heading>
        <p className="text-lg text-muted-foreground">{message}</p>
      </div>
      <Button asChild className="w-full">
        <Link to="/">{t("invitation.goHome")}</Link>
      </Button>
    </Centered>
  );
}
