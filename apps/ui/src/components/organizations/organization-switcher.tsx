import { Building2, Check, ChevronsUpDown, Plus, Settings } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  useActiveOrganization,
  useOrganizations,
  useSetActiveOrganization,
} from "@/hooks/use-organizations";
import type { Organization } from "@/lib/organization-types";
import { cn } from "@/lib/utils";
import { CreateOrganizationDialog } from "./create-organization-dialog";

type OrganizationSwitcherProps = {
  className?: string;
  onCreateOrganization?: () => void;
  onManageOrganizations?: () => void;
};

export function OrganizationSwitcher({
  className,
  onCreateOrganization,
  onManageOrganizations,
}: OrganizationSwitcherProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [showCreateDialog, setShowCreateDialog] = useState(false);

  const { data: organizations = [], isLoading: isLoadingOrganizations } = useOrganizations();
  const { data: activeOrganization, isLoading: isLoadingActive } = useActiveOrganization();
  const setActiveOrganization = useSetActiveOrganization();

  const handleSelectOrganization = (organization: Organization) => {
    if (organization.id !== activeOrganization?.id) {
      setActiveOrganization.mutate(organization.id);
    }
    setOpen(false);
  };

  const handleCreateClick = () => {
    setOpen(false);
    if (onCreateOrganization) {
      onCreateOrganization();
    } else {
      setShowCreateDialog(true);
    }
  };

  const handleManageClick = () => {
    setOpen(false);
    if (onManageOrganizations) {
      onManageOrganizations();
    }
  };

  if (isLoadingOrganizations || isLoadingActive) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <div className="size-8 animate-pulse bg-muted" />
        <div className="h-4 w-32 animate-pulse bg-muted" />
      </div>
    );
  }

  if (!organizations.length) {
    return (
      <div className={cn("flex items-center gap-2", className)}>
        <Button className="justify-start" onClick={handleCreateClick} variant="outline">
          <Plus aria-hidden="true" />
          {t("organizations.createDialog.title")}
        </Button>
        <CreateOrganizationDialog onOpenChange={setShowCreateDialog} open={showCreateDialog} />
      </div>
    );
  }

  return (
    <>
      <Popover onOpenChange={setOpen} open={open}>
        <PopoverTrigger asChild>
          <Button
            aria-expanded={open}
            aria-label={t("organizations.switcher.select")}
            className={cn("w-[200px] justify-between", className)}
            role="combobox"
            variant="outline"
          >
            <div className="flex min-w-0 items-center gap-2">
              <Building2 aria-hidden="true" />
              <span className="truncate">
                {activeOrganization?.name || t("organizations.switcher.select")}
              </span>
            </div>
            <ChevronsUpDown aria-hidden="true" className="ml-auto opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[200px] p-0">
          <Command>
            <CommandInput placeholder={t("organizations.switcher.search")} />
            <CommandList>
              <CommandEmpty>{t("organizations.switcher.empty")}</CommandEmpty>
              <CommandGroup heading={t("organizations.switcher.heading")}>
                {organizations.map((organization) => (
                  <CommandItem
                    className="text-sm"
                    key={organization.id}
                    onSelect={() => handleSelectOrganization(organization)}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {organization.logo ? (
                        <img
                          alt={organization.name}
                          className="size-5 object-cover"
                          height={20}
                          src={organization.logo}
                          width={20}
                        />
                      ) : (
                        <Building2 aria-hidden="true" />
                      )}
                      <span className="truncate">{organization.name}</span>
                    </div>
                    <Check
                      className={cn(
                        "ml-auto size-4",
                        activeOrganization?.id === organization.id ? "opacity-100" : "opacity-0",
                      )}
                    />
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem onSelect={handleCreateClick}>
                  <Plus aria-hidden="true" />
                  {t("organizations.createDialog.title")}
                </CommandItem>
                {onManageOrganizations && (
                  <CommandItem onSelect={handleManageClick}>
                    <Settings aria-hidden="true" />
                    {t("organizations.switcher.manage")}
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <CreateOrganizationDialog onOpenChange={setShowCreateDialog} open={showCreateDialog} />
    </>
  );
}
