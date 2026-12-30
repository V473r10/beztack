import type { TFunction } from "i18next";
import { AlertCircle, Clock, Plus, X } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCancelInvitation, useOrganizationInvitations } from "@/hooks/use-organizations";
import { type OrganizationInvitation, roleLabel } from "@/lib/organization-types";
import { formatDate as formatProjectDate, formatRelativeFromNow } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RoleIcon } from "./role-icon";

// Time calculation constants
const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const MINUTES_PER_HOUR = 60;
const MILLISECONDS_PER_HOUR = MILLISECONDS_PER_SECOND * SECONDS_PER_MINUTE * MINUTES_PER_HOUR;
const HOURS_PER_DAY = 24;
const DAYS_PER_WEEK = 7;

type PendingInvitationsProps = {
  organizationId: string;
  canCancelInvitations?: boolean;
  /** Given to those who may invite; the empty state offers it. */
  onInviteMembers?: () => void;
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
  const diffInHours = Math.floor((now.getTime() - targetDate.getTime()) / MILLISECONDS_PER_HOUR);

  if (diffInHours < 1) {
    return t("organizations.invitations.lessThanHour");
  }

  const diffInDays = Math.floor(diffInHours / HOURS_PER_DAY);
  if (diffInDays < DAYS_PER_WEEK) {
    return formatRelativeFromNow(date);
  }

  return formatDate(date);
};

const isPast = (date: Date | string) => new Date(date) < new Date();

function InvitationRole({ role }: { role: string }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2">
      <RoleIcon role={role} />
      {roleLabel(t, role)}
    </span>
  );
}

/** The list only holds pending invitations, so one is either still open or expired. */
function InvitationStatus({ isExpired }: { isExpired: boolean }) {
  const { t } = useTranslation();
  const Icon = isExpired ? AlertCircle : Clock;
  return (
    <Badge variant={isExpired ? "destructive" : "secondary"}>
      <Icon aria-hidden="true" />
      {isExpired
        ? t("organizations.invitations.status.expired")
        : t("organizations.invitations.status.pending")}
    </Badge>
  );
}

function InvitationExpiry({ expiresAt }: { expiresAt: Date | string }) {
  const { t } = useTranslation();
  const date = formatDate(expiresAt);
  return isPast(expiresAt) ? (
    <span className="text-destructive">{t("organizations.invitations.expiredOn", { date })}</span>
  ) : (
    <span>{t("organizations.invitations.expiresOn", { date })}</span>
  );
}

type CancelButtonProps = {
  invitation: OrganizationInvitation;
  disabled: boolean;
  onCancel: (invitation: OrganizationInvitation) => void;
};

/** Nothing for an expired invitation: there is nothing left to cancel. */
function CancelButton({ invitation, disabled, onCancel }: CancelButtonProps) {
  const { t } = useTranslation();

  if (isPast(invitation.expiresAt)) {
    return null;
  }

  return (
    <Button
      aria-label={t("organizations.invitations.cancelFor", { email: invitation.email })}
      className="size-8"
      disabled={disabled}
      onClick={() => onCancel(invitation)}
      size="icon"
      variant="ghost"
    >
      <X aria-hidden="true" />
    </Button>
  );
}

type InvitationViewProps = {
  invitations: OrganizationInvitation[];
  /** Absent for those who may not cancel. */
  renderCancel?: (invitation: OrganizationInvitation) => ReactNode;
};

/** Phones: one ruled row per invitation, with cancel always in view. */
function InvitationRows({ invitations, renderCancel }: InvitationViewProps) {
  const { t } = useTranslation();
  return (
    <ul>
      {invitations.map((invitation) => {
        const isExpired = isPast(invitation.expiresAt);
        return (
          <li className="flex items-start gap-3 border-t py-4 last:pb-0" key={invitation.id}>
            <div className="min-w-0 flex-1 space-y-2 text-sm">
              <p className="wrap-anywhere font-medium">{invitation.email}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <InvitationRole role={invitation.role} />
                <InvitationStatus isExpired={isExpired} />
              </div>
              <p className="flex flex-wrap gap-x-3 text-muted-foreground">
                <span>
                  {t("organizations.invitations.columns.sent")}{" "}
                  {formatRelativeTime(invitation.createdAt, t)}
                </span>
                <InvitationExpiry expiresAt={invitation.expiresAt} />
              </p>
            </div>
            {renderCancel?.(invitation)}
          </li>
        );
      })}
    </ul>
  );
}

/** Below `lg` the sidebar leaves little width, so role and expiry go under the email. */
function InvitationTable({ invitations, renderCancel }: InvitationViewProps) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-0">{t("organizations.invitations.columns.email")}</TableHead>
          <TableHead className="hidden lg:table-cell">
            {t("organizations.invitations.columns.role")}
          </TableHead>
          <TableHead>{t("organizations.invitations.columns.status")}</TableHead>
          <TableHead className="hidden lg:table-cell">
            {t("organizations.invitations.columns.sent")}
          </TableHead>
          <TableHead className="hidden lg:table-cell">
            {t("organizations.invitations.columns.expires")}
          </TableHead>
          {renderCancel && (
            <TableHead className="w-px">{t("organizations.invitations.columns.actions")}</TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {invitations.map((invitation) => {
          const isExpired = isPast(invitation.expiresAt);
          return (
            <TableRow key={invitation.id}>
              <TableCell className="wrap-anywhere whitespace-normal pl-0 font-medium">
                {invitation.email}
                <div className="mt-1 flex flex-wrap gap-x-3 font-normal text-muted-foreground text-xs lg:hidden">
                  <InvitationRole role={invitation.role} />
                  <InvitationExpiry expiresAt={invitation.expiresAt} />
                </div>
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                <InvitationRole role={invitation.role} />
              </TableCell>
              <TableCell>
                <InvitationStatus isExpired={isExpired} />
              </TableCell>
              <TableCell className="hidden text-muted-foreground text-sm lg:table-cell">
                {formatRelativeTime(invitation.createdAt, t)}
              </TableCell>
              <TableCell className="hidden text-muted-foreground text-sm lg:table-cell">
                <span className={cn(isExpired && "text-destructive")}>
                  {formatDate(invitation.expiresAt)}
                </span>
              </TableCell>
              {renderCancel && <TableCell>{renderCancel(invitation)}</TableCell>}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function NoInvitations({ onInviteMembers }: { onInviteMembers?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="space-y-1">
        <h2 className="font-semibold">{t("organizations.invitations.emptyTitle")}</h2>
        <p className="text-muted-foreground text-sm">
          {t("organizations.invitations.emptyDescription")}
        </p>
      </div>
      {onInviteMembers && (
        <Button onClick={onInviteMembers}>
          <Plus aria-hidden="true" />
          {t("organizations.members.invite")}
        </Button>
      )}
    </div>
  );
}

function PendingInvitationsSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </CardHeader>
      <CardContent>
        <ul>
          {Array.from({ length: 3 }).map(() => (
            <li
              className="flex items-center justify-between gap-3 border-t py-4 last:pb-0"
              key={`invitation-skeleton-${crypto.randomUUID()}`}
            >
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-6 w-16" />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function PendingInvitations({
  organizationId,
  canCancelInvitations = false,
  onInviteMembers,
}: PendingInvitationsProps) {
  const { t } = useTranslation();
  const [invitationToCancel, setInvitationToCancel] = useState<OrganizationInvitation | null>(null);

  const { data: invitations = [], isLoading } = useOrganizationInvitations(organizationId);
  const cancelInvitation = useCancelInvitation();
  const isMobile = useIsMobile();

  const pendingInvitations = invitations.filter((inv) => inv.status === "pending");

  const handleCancelInvitation = (invitation: OrganizationInvitation) => {
    setInvitationToCancel(invitation);
  };

  const confirmCancelInvitation = async () => {
    if (!invitationToCancel) {
      return;
    }

    try {
      await cancelInvitation.mutateAsync({
        invitationId: invitationToCancel.id,
      });
      setInvitationToCancel(null);
    } catch {
      // Error handling is done in the mutation
    }
  };

  if (isLoading) {
    return <PendingInvitationsSkeleton />;
  }

  const InvitationsView = isMobile ? InvitationRows : InvitationTable;
  const renderCancel = (invitation: OrganizationInvitation) => (
    <CancelButton
      disabled={cancelInvitation.isPending}
      invitation={invitation}
      onCancel={handleCancelInvitation}
    />
  );
  const hasInvitations = pendingInvitations.length > 0;

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>
            {t("organizations.invitations.pendingTitle", { count: pendingInvitations.length })}
          </CardTitle>
          {hasInvitations && (
            <CardDescription>{t("organizations.invitations.pendingDescription")}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          {hasInvitations ? (
            <InvitationsView
              invitations={pendingInvitations}
              renderCancel={canCancelInvitations ? renderCancel : undefined}
            />
          ) : (
            <NoInvitations onInviteMembers={onInviteMembers} />
          )}
        </CardContent>
      </Card>

      {/* Cancel Invitation Confirmation Dialog */}
      <AlertDialog
        onOpenChange={(open) => !open && setInvitationToCancel(null)}
        open={!!invitationToCancel}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("organizations.invitations.cancelTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("organizations.invitations.cancelConfirm", { email: invitationToCancel?.email })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("organizations.invitations.keep")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={cancelInvitation.isPending}
              onClick={confirmCancelInvitation}
            >
              {t("organizations.invitations.cancelAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
