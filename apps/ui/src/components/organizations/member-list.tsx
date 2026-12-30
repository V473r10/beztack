import { MoreHorizontal, Plus, UserMinus } from "lucide-react";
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
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  useOrganizationMembers,
  useRemoveMember,
  useUpdateMemberRole,
} from "@/hooks/use-organizations";
import { assignableRoles, type OrganizationMember, roleLabel } from "@/lib/organization-types";
import { formatDate as formatProjectDate } from "@/lib/format";
import { getInitials } from "@/lib/initials";
import { RoleIcon } from "./role-icon";

// Simple date formatting utility
const formatDate = (date: Date | string) => {
  return formatProjectDate(date, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
};

type MemberListProps = {
  organizationId: string;
  currentUserRole?: string;
  currentUserId?: string;
  onInviteMembers?: () => void;
};

const getRoleBadgeVariant = (role: string) => {
  switch (role) {
    case "owner":
      return "default" as const;
    case "admin":
      return "secondary" as const;
    default:
      return "outline" as const;
  }
};

function MemberRole({ role }: { role: string }) {
  const { t } = useTranslation();
  return (
    <Badge variant={getRoleBadgeVariant(role)}>
      <RoleIcon role={role} />
      {roleLabel(t, role)}
    </Badge>
  );
}

function MemberIdentity({ member }: { member: OrganizationMember }) {
  const { t } = useTranslation();
  return (
    <>
      <Avatar className="size-8">
        <AvatarImage src={member.user.image ?? undefined} />
        <AvatarFallback>{getInitials(member.user)}</AvatarFallback>
      </Avatar>
      <div className="wrap-anywhere min-w-0">
        <div className="font-medium">
          {member.user.name?.trim() || t("organizations.members.invitedUser")}
        </div>
        <div className="text-muted-foreground text-sm">{member.user.email}</div>
      </div>
    </>
  );
}

type MemberActionsProps = {
  member: OrganizationMember;
  currentUserRole: string;
  canEdit: boolean;
  canRemove: boolean;
  onUpdateRole: (member: OrganizationMember, newRole: string) => void;
  onRemove: (member: OrganizationMember) => void;
};

/** The "..." menu of one member; nothing when the viewer may do nothing with them. */
function MemberActions({
  member,
  currentUserRole,
  canEdit,
  canRemove,
  onUpdateRole,
  onRemove,
}: MemberActionsProps) {
  const { t } = useTranslation();

  if (!(canEdit || canRemove)) {
    return null;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t("organizations.members.actionsFor", {
            member: member.user.name?.trim() || member.user.email,
          })}
          className="size-8"
          size="icon"
          variant="ghost"
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t("organizations.members.columns.actions")}</DropdownMenuLabel>
        {canEdit &&
          assignableRoles(currentUserRole).map(
            (role) =>
              role !== member.role && (
                <DropdownMenuItem key={role} onClick={() => onUpdateRole(member, role)}>
                  <RoleIcon role={role} />
                  {t("organizations.members.makeRole", { role: roleLabel(t, role) })}
                </DropdownMenuItem>
              ),
          )}
        {canRemove && (
          <>
            {canEdit && <DropdownMenuSeparator />}
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onRemove(member)}
            >
              <UserMinus aria-hidden="true" />
              {t("organizations.members.remove")}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type MemberViewProps = {
  members: OrganizationMember[];
  renderActions: (member: OrganizationMember) => ReactNode;
};

/** Phones: one ruled row per member, with the menu always in view. */
function MemberRows({ members, renderActions }: MemberViewProps) {
  const { t } = useTranslation();
  return (
    <ul>
      {members.map((member) => (
        <li className="flex items-start gap-3 border-t py-4 last:pb-0" key={member.id}>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center gap-3">
              <MemberIdentity member={member} />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-11 text-muted-foreground text-sm">
              <MemberRole role={member.role} />
              <span>
                {t("organizations.members.columns.joined")} {formatDate(member.createdAt)}
              </span>
            </div>
          </div>
          {renderActions(member)}
        </li>
      ))}
    </ul>
  );
}

function MemberTable({ members, renderActions }: MemberViewProps) {
  const { t } = useTranslation();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="pl-0">{t("organizations.members.columns.member")}</TableHead>
          <TableHead>{t("organizations.members.columns.role")}</TableHead>
          <TableHead className="hidden lg:table-cell">
            {t("organizations.members.columns.joined")}
          </TableHead>
          <TableHead className="w-px">{t("organizations.members.columns.actions")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {members.map((member) => (
          <TableRow key={member.id}>
            <TableCell className="whitespace-normal pl-0">
              <div className="flex items-center gap-3">
                <MemberIdentity member={member} />
              </div>
            </TableCell>
            <TableCell>
              <MemberRole role={member.role} />
            </TableCell>
            <TableCell className="hidden text-muted-foreground text-sm lg:table-cell">
              {formatDate(member.createdAt)}
            </TableCell>
            <TableCell>{renderActions(member)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function MemberListSkeleton() {
  return (
    <Card>
      <CardHeader>
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-48 max-w-full" />
      </CardHeader>
      <CardContent>
        <ul>
          {Array.from({ length: 5 }).map(() => (
            <li
              className="flex items-center gap-3 border-t py-4 last:pb-0"
              key={`member-skeleton-${crypto.randomUUID()}`}
            >
              <Skeleton className="size-8 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-48 max-w-full" />
              </div>
              <Skeleton className="h-6 w-16" />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

export function MemberList({
  organizationId,
  currentUserRole = "member",
  currentUserId,
  onInviteMembers,
}: MemberListProps) {
  const { t } = useTranslation();
  const [memberToRemove, setMemberToRemove] = useState<OrganizationMember | null>(null);
  const [memberToUpdate, setMemberToUpdate] = useState<{
    member: OrganizationMember;
    newRole: string;
  } | null>(null);

  const { data: members = [], isLoading } = useOrganizationMembers(organizationId);
  const removeMember = useRemoveMember();
  const isMobile = useIsMobile();
  const updateMemberRole = useUpdateMemberRole();

  const canManageMembers = currentUserRole === "owner" || currentUserRole === "admin";
  const isOwner = currentUserRole === "owner";

  const canEditMember = (member: OrganizationMember) => {
    if (member.userId === currentUserId) {
      return false; // Can't edit self
    }
    if (member.role === "owner") {
      return isOwner; // Only owner can edit owner
    }
    return canManageMembers;
  };

  const canRemoveMember = (member: OrganizationMember) => {
    if (member.userId === currentUserId) {
      return false; // Can't remove self
    }
    if (member.role === "owner") {
      return false; // Can't remove owner
    }
    return canManageMembers;
  };

  const handleUpdateRole = (member: OrganizationMember, newRole: string) => {
    if (newRole === member.role) {
      return;
    }

    setMemberToUpdate({ member, newRole });
  };

  const confirmUpdateRole = async () => {
    if (!memberToUpdate) {
      return;
    }

    try {
      await updateMemberRole.mutateAsync({
        organizationId,
        memberId: memberToUpdate.member.id,
        data: { role: memberToUpdate.newRole as "admin" | "member" | "owner" },
      });
      setMemberToUpdate(null);
    } catch {
      // Error handling is done in the mutation
    }
  };

  const handleRemoveMember = (member: OrganizationMember) => {
    setMemberToRemove(member);
  };

  const confirmRemoveMember = async () => {
    if (!memberToRemove) {
      return;
    }

    try {
      await removeMember.mutateAsync({
        organizationId,
        memberId: memberToRemove.id,
      });
      setMemberToRemove(null);
    } catch {
      // Error handling is done in the mutation
    }
  };

  if (isLoading) {
    return <MemberListSkeleton />;
  }

  const MembersView = isMobile ? MemberRows : MemberTable;
  const renderActions = (member: OrganizationMember) => (
    <MemberActions
      canEdit={canEditMember(member)}
      canRemove={canRemoveMember(member)}
      currentUserRole={currentUserRole}
      member={member}
      onRemove={handleRemoveMember}
      onUpdateRole={handleUpdateRole}
    />
  );

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>{t("organizations.members.title", { count: members.length })}</CardTitle>
              <CardDescription>{t("organizations.members.description")}</CardDescription>
            </div>
            {canManageMembers && onInviteMembers && (
              <Button onClick={onInviteMembers}>
                <Plus aria-hidden="true" />
                {t("organizations.members.invite")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <MembersView members={members} renderActions={renderActions} />
        </CardContent>
      </Card>

      {/* Remove Member Confirmation Dialog */}
      <AlertDialog
        onOpenChange={(open) => !open && setMemberToRemove(null)}
        open={!!memberToRemove}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("organizations.members.remove")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("organizations.members.removeConfirm", {
                member: memberToRemove?.user.name || memberToRemove?.user.email,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={removeMember.isPending}
              onClick={confirmRemoveMember}
            >
              {t("organizations.members.remove")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Update Role Confirmation Dialog */}
      <AlertDialog
        onOpenChange={(open) => !open && setMemberToUpdate(null)}
        open={!!memberToUpdate}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("organizations.members.updateRoleTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("organizations.members.updateRoleConfirm", {
                member: memberToUpdate?.member.user.name || memberToUpdate?.member.user.email,
                from: roleLabel(t, memberToUpdate?.member.role ?? ""),
                to: roleLabel(t, memberToUpdate?.newRole ?? ""),
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={updateMemberRole.isPending} onClick={confirmUpdateRole}>
              {t("organizations.members.updateRole")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
