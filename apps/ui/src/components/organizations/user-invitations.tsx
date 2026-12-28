import type { TFunction } from "i18next";
import { Building2, Check, Clock, Crown, Shield, User, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useAcceptInvitation,
  useRejectInvitation,
  useUserInvitations,
} from "@/hooks/use-organizations";
import { type OrganizationInvitation, roleLabel } from "@/lib/organization-types";
import { formatDate as formatProjectDate, formatRelativeFromNow } from "@/lib/format";
import { cn } from "@/lib/utils";

// Time calculation constants
const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MILLISECONDS_PER_HOUR = MILLISECONDS_PER_SECOND * SECONDS_PER_MINUTE * MINUTES_PER_HOUR;
const HOURS_PER_DAY = 24;
const DAYS_PER_WEEK = 7;

type UserInvitationsProps = {
  className?: string;
};

// Simple date formatting utility
const formatDate = (date: Date | string) => {
  return formatProjectDate(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

const formatRelativeTime = (date: Date | string, t: TFunction) => {
  const now = new Date();
  const targetDate = new Date(date);
  const diffInHours = Math.floor((targetDate.getTime() - now.getTime()) / MILLISECONDS_PER_HOUR);

  if (diffInHours < 1) {
    return t("organizations.invitations.expiresSoon");
  }

  const diffInDays = Math.floor(diffInHours / HOURS_PER_DAY);
  if (diffInDays < DAYS_PER_WEEK) {
    return t("organizations.invitations.expiresIn", { when: formatRelativeFromNow(date) });
  }

  return t("organizations.invitations.expiresOn", { date: formatDate(date) });
};

const ROLE_ICONS: Record<string, typeof User> = { owner: Crown, admin: Shield };

type InvitationRowProps = {
  invitation: OrganizationInvitation;
  isAnswering: boolean;
  onAccept: () => void;
  onDecline: () => void;
};

function InvitationRow({ invitation, isAnswering, onAccept, onDecline }: InvitationRowProps) {
  const { t } = useTranslation();
  const RoleIcon = ROLE_ICONS[invitation.role] ?? User;
  const name = invitation.organization?.name || t("organizations.invitations.organization");

  return (
    <li className="flex flex-col gap-4 border-t py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {invitation.organization?.logo ? (
          <img
            alt=""
            className="size-10 shrink-0 object-cover"
            height={40}
            src={invitation.organization.logo}
            width={40}
          />
        ) : (
          <Building2 aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        )}
        <div className="min-w-0 space-y-1 text-muted-foreground text-sm">
          <p className="wrap-anywhere font-semibold text-base text-foreground">{name}</p>
          <p className="flex flex-wrap items-center gap-x-1.5">
            {t("organizations.invitations.invitedAs")}
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <RoleIcon aria-hidden="true" className="size-4" />
              {roleLabel(t, invitation.role)}
            </span>
          </p>
          <p className="flex items-center gap-1.5">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            {formatRelativeTime(invitation.expiresAt, t)}
          </p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
        <Button disabled={isAnswering} onClick={onDecline} variant="outline">
          <X aria-hidden="true" />
          {t("organizations.invitations.decline")}
        </Button>
        <Button disabled={isAnswering} onClick={onAccept}>
          <Check aria-hidden="true" />
          {t("organizations.invitations.accept")}
        </Button>
      </div>
    </li>
  );
}

type InvitationsSectionProps = {
  className?: string;
  title: string;
  children: ReactNode;
};

function InvitationsSection({ className, title, children }: InvitationsSectionProps) {
  return (
    <Card className={cn("gap-3", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function UserInvitations({ className }: UserInvitationsProps) {
  const { t } = useTranslation();
  const [invitationToAccept, setInvitationToAccept] = useState<OrganizationInvitation | null>(null);
  const [invitationToReject, setInvitationToReject] = useState<OrganizationInvitation | null>(null);

  const { data: invitations, isPending, refetch } = useUserInvitations();
  const acceptInvitation = useAcceptInvitation();
  const rejectInvitation = useRejectInvitation();

  const pendingInvitations = (invitations ?? []).filter((inv) => {
    const isExpired = new Date(inv.expiresAt) < new Date();
    return inv.status === "pending" && !isExpired;
  });

  const confirmAcceptInvitation = async () => {
    if (!invitationToAccept) {
      return;
    }

    try {
      await acceptInvitation.mutateAsync(invitationToAccept.id);
      setInvitationToAccept(null);
    } catch {
      // Error handling is done in the mutation
    }
  };

  const confirmRejectInvitation = async () => {
    if (!invitationToReject) {
      return;
    }

    try {
      await rejectInvitation.mutateAsync(invitationToReject.id);
      setInvitationToReject(null);
    } catch {
      // Error handling is done in the mutation
    }
  };

  // As tall as the usual answer, no invitations, so the page does not jump.
  if (isPending) {
    return (
      <InvitationsSection
        className={className}
        title={t("organizations.invitations.userSectionTitle")}
      >
        <Skeleton className="h-5 w-64 max-w-full" />
      </InvitationsSection>
    );
  }

  if (!invitations) {
    return (
      <InvitationsSection
        className={className}
        title={t("organizations.invitations.userSectionTitle")}
      >
        <div className="flex flex-wrap items-center gap-3" role="alert">
          <p className="text-destructive text-sm">{t("organizations.invitations.userLoadError")}</p>
          <Button onClick={() => refetch()} size="sm" variant="outline">
            {t("organizations.invitations.userRetry")}
          </Button>
        </div>
      </InvitationsSection>
    );
  }

  if (pendingInvitations.length === 0) {
    return (
      <InvitationsSection
        className={className}
        title={t("organizations.invitations.userSectionTitle")}
      >
        <p className="text-muted-foreground text-sm">
          {t("organizations.invitations.userEmptyDescription")}
        </p>
      </InvitationsSection>
    );
  }

  return (
    <>
      <InvitationsSection
        className={className}
        title={t("organizations.invitations.userTitle", { count: pendingInvitations.length })}
      >
        <p className="mb-4 text-muted-foreground text-sm">
          {t("organizations.invitations.userDescription")}
        </p>
        <ul>
          {pendingInvitations.map((invitation) => (
            <InvitationRow
              invitation={invitation}
              isAnswering={acceptInvitation.isPending || rejectInvitation.isPending}
              key={invitation.id}
              onAccept={() => setInvitationToAccept(invitation)}
              onDecline={() => setInvitationToReject(invitation)}
            />
          ))}
        </ul>
      </InvitationsSection>

      {/* Accept Invitation Confirmation Dialog */}
      <AlertDialog
        onOpenChange={(open) => !open && setInvitationToAccept(null)}
        open={!!invitationToAccept}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("organizations.invitations.acceptTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("organizations.invitations.acceptConfirm", {
                organization: invitationToAccept?.organization?.name,
                role: roleLabel(t, invitationToAccept?.role ?? ""),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={acceptInvitation.isPending}
              onClick={confirmAcceptInvitation}
            >
              {t("organizations.invitations.acceptTitle")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reject Invitation Confirmation Dialog */}
      <AlertDialog
        onOpenChange={(open) => !open && setInvitationToReject(null)}
        open={!!invitationToReject}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("organizations.invitations.declineTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("organizations.invitations.declineConfirm", {
                organization: invitationToReject?.organization?.name,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("organizations.invitations.keepInvitation")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={rejectInvitation.isPending}
              onClick={confirmRejectInvitation}
            >
              {t("organizations.invitations.declineTitle")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
