import { Building2, Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useActiveOrganization,
  useOrganizations,
  useSetActiveOrganization,
} from "@/hooks/use-organizations";
import type { Organization } from "@/lib/organization-types";

type OrganizationListProps = {
  onSelectOrganization?: (organization: Organization) => void;
  /** Called once the organization is the active one: every section of the page is about that one. */
  onManageOrganization?: (organization: Organization) => void;
  showActions?: boolean;
};

export function OrganizationList({
  onSelectOrganization,
  onManageOrganization,
  showActions = true,
}: OrganizationListProps) {
  const { t } = useTranslation();
  const { data: organizations = [], isLoading } = useOrganizations();
  const { data: activeOrganization, refetch: refetchActive } = useActiveOrganization();
  const setActiveOrganization = useSetActiveOrganization();

  const handleSelectOrganization = (organization: Organization) => {
    if (onSelectOrganization) {
      onSelectOrganization(organization);
    } else {
      setActiveOrganization.mutate(organization.id);
    }
  };

  const handleManageOrganization = async (organization: Organization) => {
    if (activeOrganization?.id !== organization.id) {
      try {
        await setActiveOrganization.mutateAsync(organization.id);
      } catch {
        // Error handling is done in the mutation
        return;
      }
      // Until the page has the new one, it would show the settings of the previous one.
      const { data } = await refetchActive();
      if (data?.id !== organization.id) {
        return;
      }
    }
    onManageOrganization?.(organization);
  };

  if (isLoading) {
    return (
      <ul>
        {Array.from({ length: 3 }).map(() => (
          <li
            className="flex flex-col gap-3 border-t py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
            key={`skeleton-${crypto.randomUUID()}`}
          >
            <div className="flex items-center gap-3">
              <Skeleton className="size-12 rounded-none" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
            <Skeleton className="h-8 w-28" />
          </li>
        ))}
      </ul>
    );
  }

  if (!organizations.length) {
    return (
      <div className="space-y-1">
        <p className="font-semibold">{t("organizations.list.emptyTitle")}</p>
        <p className="text-muted-foreground text-sm">{t("organizations.list.emptyDescription")}</p>
      </div>
    );
  }

  return (
    <ul>
      {organizations.map((organization) => (
        <li
          className="flex flex-wrap items-center gap-3 border-t py-4 last:pb-0"
          key={organization.id}
        >
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
            <div className="flex size-12 shrink-0 items-center justify-center bg-muted">
              {organization.logo ? (
                <img
                  alt={organization.name}
                  className="size-12 object-cover"
                  height={48}
                  src={organization.logo}
                  width={48}
                />
              ) : (
                <Building2 aria-hidden="true" className="size-6 text-muted-foreground" />
              )}
            </div>
            <div className="min-w-0">
              <p className="wrap-anywhere font-semibold text-lg">{organization.name}</p>
              <p className="wrap-anywhere text-muted-foreground text-sm">{`@${organization.slug}`}</p>
            </div>
            {activeOrganization?.id === organization.id && (
              <Badge variant="secondary">{t("organizations.list.active")}</Badge>
            )}
          </div>
          {showActions && (
            <div className="ml-auto flex shrink-0 gap-2">
              {activeOrganization?.id !== organization.id && (
                <Button
                  disabled={setActiveOrganization.isPending}
                  onClick={() => handleSelectOrganization(organization)}
                  size="sm"
                  variant="outline"
                >
                  {setActiveOrganization.isPending
                    ? t("organizations.list.switching")
                    : t("organizations.list.switchTo")}
                </Button>
              )}
              {onManageOrganization && (
                <Button
                  aria-label={t("organizations.list.manage", { name: organization.name })}
                  disabled={setActiveOrganization.isPending}
                  onClick={() => handleManageOrganization(organization)}
                  size="sm"
                  variant="ghost"
                >
                  <Settings aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
