import { Building2, Plus, Users } from "lucide-react";
import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import {
  CreateOrganizationDialog,
  InviteMemberDialog,
  MemberList,
  OrganizationList,
  OrganizationSettings,
  PendingInvitations,
} from "@/components/organizations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  useActiveOrganization,
  useOrganizationMembers,
  useOrganizations,
} from "@/hooks/use-organizations";
import { authClient } from "@/lib/auth-client";
import { type Organization, roleLabel } from "@/lib/organization-types";

const TABS = ["overview", "members", "invitations", "settings"];

type ActiveOrganizationCardProps = {
  organization: Organization;
  memberCount: number;
  role: string;
};

function ActiveOrganizationCard({ organization, memberCount, role }: ActiveOrganizationCardProps) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("organizations.page.activeTitle")}</CardTitle>
        <CardDescription>
          {t("organizations.page.activeDescription", { name: organization.name })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-start gap-4">
          <div className="flex size-16 shrink-0 items-center justify-center bg-muted">
            {organization.logo ? (
              <img
                alt={organization.name}
                className="size-16 object-cover"
                height={64}
                src={organization.logo}
                width={64}
              />
            ) : (
              <Building2 aria-hidden="true" className="size-8 text-muted-foreground" />
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <h2 className="wrap-anywhere font-semibold text-xl">{organization.name}</h2>
            <p className="wrap-anywhere text-muted-foreground">{`@${organization.slug}`}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground text-sm">
              <div className="flex items-center gap-1">
                <Users aria-hidden="true" className="size-4" />
                <span>{t("organizations.page.memberCount", { count: memberCount })}</span>
              </div>
              <span>
                <Trans
                  components={{ strong: <strong /> }}
                  i18nKey="organizations.page.yourRole"
                  values={{ role: roleLabel(t, role) }}
                />
              </span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function NoOrganizations({ onCreate }: { onCreate: () => void }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3">
        <h2 className="font-semibold text-xl">{t("organizations.page.emptyTitle")}</h2>
        <p className="max-w-md text-muted-foreground text-sm">
          {t("organizations.page.emptyDescription")}
        </p>
        <Button onClick={onCreate}>
          <Plus aria-hidden="true" />
          {t("organizations.page.emptyCreate")}
        </Button>
      </CardContent>
    </Card>
  );
}

export default function OrganizationsPage() {
  const { t } = useTranslation();
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  // In the URL, not in state: switching organization mounts the page again (the route checks the
  // new role), and the gear of another organization has to land on its settings.
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab") ?? "";
  const activeTab = TABS.includes(tabParam) ? tabParam : TABS[0];
  const setActiveTab = (tab: string) => setSearchParams({ tab }, { replace: true });
  const { data: session } = authClient.useSession();
  const { data: organizations = [] } = useOrganizations();
  const { data: activeOrganization } = useActiveOrganization();
  const { data: members = [] } = useOrganizationMembers(activeOrganization?.id);

  // Get current user's role in the active organization
  const currentUserMember = members.find((member) => member.userId === session?.user?.id);
  const currentUserRole = currentUserMember?.role || "member";

  const canManageMembers = currentUserRole === "owner" || currentUserRole === "admin";
  const canEditOrganization = currentUserRole === "owner" || currentUserRole === "admin";
  const canDeleteOrganization = currentUserRole === "owner";

  const handleCreateOrganization = () => {
    setShowCreateDialog(true);
  };

  const handleInviteMembers = () => {
    setShowInviteDialog(true);
  };

  return (
    <div className="space-y-6 p-4 md:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="wrap-anywhere pb-1 font-black text-4xl leading-none lg:text-5xl">
            {t("organizations.page.title")}
          </h1>
          <p className="text-muted-foreground">{t("organizations.page.description")}</p>
        </div>
        <Button onClick={handleCreateOrganization}>
          <Plus aria-hidden="true" />
          {t("organizations.createDialog.title")}
        </Button>
      </div>

      {(() => {
        if (activeOrganization) {
          return (
            <Tabs className="space-y-6" onValueChange={setActiveTab} value={activeTab}>
              <div className="flex items-center justify-between">
                <TabsList className="flex w-full max-w-md gap-1 sm:gap-4">
                  <TabsTrigger value="overview">
                    {t("organizations.page.tabs.overview")}
                  </TabsTrigger>
                  <TabsTrigger value="members">{t("organizations.page.tabs.members")}</TabsTrigger>
                  <TabsTrigger value="invitations">
                    {t("organizations.page.tabs.invitations")}
                  </TabsTrigger>
                  <TabsTrigger value="settings">
                    {t("organizations.page.tabs.settings")}
                  </TabsTrigger>
                </TabsList>
              </div>

              <TabsContent className="space-y-6" value="overview">
                <ActiveOrganizationCard
                  memberCount={members.length}
                  organization={activeOrganization}
                  role={currentUserRole}
                />

                {/* With one organization there is nothing to switch to. */}
                {organizations.length > 1 && (
                  <Card>
                    <CardHeader>
                      <CardTitle>{t("organizations.page.allTitle")}</CardTitle>
                      <CardDescription>{t("organizations.page.allDescription")}</CardDescription>
                    </CardHeader>
                    <CardContent>
                      <OrganizationList onManageOrganization={() => setActiveTab("settings")} />
                    </CardContent>
                  </Card>
                )}
              </TabsContent>

              <TabsContent className="space-y-6" value="members">
                <MemberList
                  currentUserId={session?.user?.id}
                  currentUserRole={currentUserRole}
                  onInviteMembers={canManageMembers ? handleInviteMembers : undefined}
                  organizationId={activeOrganization.id}
                />
              </TabsContent>

              <TabsContent className="space-y-6" value="invitations">
                <PendingInvitations
                  canCancelInvitations={canManageMembers}
                  onInviteMembers={canManageMembers ? handleInviteMembers : undefined}
                  organizationId={activeOrganization.id}
                />
              </TabsContent>

              <TabsContent className="space-y-6" value="settings">
                <OrganizationSettings
                  canDelete={canDeleteOrganization}
                  canEdit={canEditOrganization}
                  organization={activeOrganization}
                  userRole={currentUserRole}
                />
              </TabsContent>
            </Tabs>
          );
        }

        if (organizations.length > 0) {
          return (
            /* No active organization but has organizations */
            <Card>
              <CardHeader>
                <CardTitle>{t("organizations.page.selectTitle")}</CardTitle>
                <CardDescription>{t("organizations.page.selectDescription")}</CardDescription>
              </CardHeader>
              <CardContent>
                <OrganizationList />
              </CardContent>
            </Card>
          );
        }

        return <NoOrganizations onCreate={handleCreateOrganization} />;
      })()}

      {/* Dialogs */}
      <CreateOrganizationDialog onOpenChange={setShowCreateDialog} open={showCreateDialog} />

      {activeOrganization && (
        <InviteMemberDialog
          currentUserRole={currentUserRole}
          onOpenChange={setShowInviteDialog}
          open={showInviteDialog}
          organizationId={activeOrganization.id}
        />
      )}
    </div>
  );
}
