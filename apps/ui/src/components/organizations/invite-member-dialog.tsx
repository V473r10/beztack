import { Loader2 } from "lucide-react";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppForm } from "@/components/ui/tanstack-form";
import { useInviteMember, useTeams } from "@/hooks/use-organizations";
import {
  assignableRoles,
  type InviteMemberData,
  inviteMemberSchema,
  roleDescription,
  roleLabel,
} from "@/lib/organization-types";
import { RoleIcon } from "./role-icon";

type InviteMemberDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organizationId: string;
  /** The inviter's own role, which decides the roles they can offer. */
  currentUserRole: string;
};

export function InviteMemberDialog({
  open,
  onOpenChange,
  organizationId,
  currentUserRole,
}: InviteMemberDialogProps) {
  const { t } = useTranslation();
  const inviteMember = useInviteMember();
  const { data: teams = [] } = useTeams(organizationId);

  const form = useAppForm({
    validators: { onChange: inviteMemberSchema(t) },
    defaultValues: {
      email: "",
      role: "member",
      teamId: "",
    } as InviteMemberData,
    onSubmit: async ({ value }) => {
      try {
        await inviteMember.mutateAsync({
          organizationId,
          data: {
            ...value,
            teamId: value.teamId || undefined,
          },
        });
        onOpenChange(false);
        form.reset();
      } catch {
        // Error handling is done in the mutation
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

  // Reset form when dialog closes
  useEffect(() => {
    if (!open) {
      form.reset();
    }
  }, [open, form]);

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>{t("organizations.invite.title")}</DialogTitle>
          <DialogDescription>{t("organizations.invite.description")}</DialogDescription>
        </DialogHeader>
        <form.AppForm>
          <form className="min-w-0 space-y-4" onSubmit={handleSubmit}>
            <form.AppField name="email">
              {(field) => (
                <field.FormItem className="min-w-0">
                  <field.FormLabel>{t("organizations.invite.email")}</field.FormLabel>
                  <field.FormControl>
                    <Input
                      disabled={inviteMember.isPending}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="colleague@company.com"
                      type="email"
                      value={field.state.value}
                    />
                  </field.FormControl>
                  <field.FormDescription>
                    {t("organizations.invite.emailHelp")}
                  </field.FormDescription>
                  <field.FormMessage />
                </field.FormItem>
              )}
            </form.AppField>

            <form.AppField name="role">
              {(field) => (
                <field.FormItem className="min-w-0">
                  <field.FormLabel>{t("organizations.invite.role")}</field.FormLabel>
                  <Select
                    disabled={inviteMember.isPending}
                    onValueChange={(value) =>
                      field.handleChange(value as "admin" | "member" | "owner")
                    }
                    value={field.state.value}
                  >
                    <field.FormControl>
                      <SelectTrigger className="w-full min-w-0">
                        {/* Name only: the description would wrap the trigger, so it sits below. */}
                        <SelectValue placeholder={t("organizations.invite.rolePlaceholder")}>
                          <RoleIcon role={field.state.value} />
                          {roleLabel(t, field.state.value)}
                        </SelectValue>
                      </SelectTrigger>
                    </field.FormControl>
                    <SelectContent className="max-w-(--radix-select-trigger-width)">
                      {assignableRoles(currentUserRole).map((role) => (
                        <SelectItem className="py-3" key={role} value={role}>
                          <div className="flex items-start gap-3 text-left">
                            <RoleIcon className="mt-0.5" role={role} />
                            <div className="min-w-0">
                              <p className="font-medium leading-tight">{roleLabel(t, role)}</p>
                              <p className="text-muted-foreground text-sm leading-snug">
                                {roleDescription(t, role)}
                              </p>
                            </div>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <field.FormDescription>
                    {roleDescription(t, field.state.value)}
                  </field.FormDescription>
                  <field.FormMessage />
                </field.FormItem>
              )}
            </form.AppField>

            {teams.length > 0 && (
              <form.AppField name="teamId">
                {(field) => (
                  <field.FormItem className="min-w-0">
                    <field.FormLabel>{t("organizations.invite.team")}</field.FormLabel>
                    <Select
                      disabled={inviteMember.isPending}
                      onValueChange={field.handleChange}
                      value={field.state.value}
                    >
                      <field.FormControl>
                        <SelectTrigger className="!h-auto w-full min-w-0 py-3 *:data-[slot=select-value]:min-w-0">
                          <SelectValue placeholder={t("organizations.invite.teamPlaceholder")} />
                        </SelectTrigger>
                      </field.FormControl>
                      <SelectContent>
                        {teams.map((team) => (
                          <SelectItem key={team.id} value={team.id}>
                            {team.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <field.FormDescription>
                      {t("organizations.invite.teamHelp")}
                    </field.FormDescription>
                    <field.FormMessage />
                  </field.FormItem>
                )}
              </form.AppField>
            )}

            <DialogFooter>
              <Button
                disabled={inviteMember.isPending}
                onClick={() => onOpenChange(false)}
                type="button"
                variant="outline"
              >
                {t("common.cancel")}
              </Button>
              <Button disabled={inviteMember.isPending} type="submit">
                {inviteMember.isPending && <Loader2 aria-hidden="true" className="animate-spin" />}
                {t("organizations.invite.send")}
              </Button>
            </DialogFooter>
          </form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
