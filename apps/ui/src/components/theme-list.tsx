import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ThemeSwatches } from "@/components/theme-swatches";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";
import { useTheme } from "@/hooks/use-theme";
import { queryKeys } from "@/lib/query-keys";
import { getAllThemes, type ThemeInfo } from "@/lib/theme-loader";

const SKELETON_ROWS = Array.from({ length: 8 }, (_, index) => index);

type ThemeListProps = {
  /** Id of the element that names the list. */
  labelledBy: string;
};

/** Every color theme. It downloads their CSS files, so mount it only when the person asks for it. */
export function ThemeList({ labelledBy }: ThemeListProps) {
  const { t } = useTranslation();
  const {
    data: themes,
    isPending,
    refetch,
  } = useQuery({
    queryKey: queryKeys.colorThemes.all(),
    queryFn: getAllThemes,
    // The files change only with a new version of the app, and the person has a retry button.
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  if (themes) {
    return <ThemeRadioGroup labelledBy={labelledBy} themes={themes} />;
  }

  if (isPending) {
    return (
      <div className="overflow-hidden" role="status">
        <span className="sr-only">{t("settings.appearance.loading")}</span>
        {SKELETON_ROWS.map((row) => (
          <div className="flex h-11 items-center gap-3 border-b px-2" key={row}>
            <Skeleton className="size-4 rounded-full" />
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-4 w-28" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3" role="alert">
      <p className="text-destructive text-sm">{t("settings.appearance.loadError")}</p>
      <Button onClick={() => refetch()} size="sm" variant="outline">
        {t("settings.appearance.retry")}
      </Button>
    </div>
  );
}

type ThemeRadioGroupProps = ThemeListProps & {
  themes: ThemeInfo[];
};

function ThemeRadioGroup({ labelledBy, themes }: ThemeRadioGroupProps) {
  const { colorTheme, setColorTheme } = useTheme();
  const groupRef = useRef<HTMLDivElement>(null);

  // The list arrives after the dialog opened, so the dialog could not put the focus here.
  useEffect(() => {
    const current = groupRef.current?.querySelector<HTMLElement>(
      "[role=radio][data-state=checked]",
    );
    const target = current ?? groupRef.current?.querySelector<HTMLElement>("[role=radio]");
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "center" });
  }, []);

  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      className="min-h-0 gap-0 overflow-y-auto border-t"
      onValueChange={setColorTheme}
      ref={groupRef}
      value={colorTheme}
    >
      {themes.map(({ name, label, preview }) => (
        <label
          className="flex min-h-11 cursor-pointer items-center gap-3 border-b px-2 text-sm last:border-b-0 hover:bg-accent has-data-[state=checked]:font-semibold"
          key={name}
        >
          <RadioGroupItem value={name} />
          <ThemeSwatches colors={preview} />
          <span className="truncate">{label}</span>
        </label>
      ))}
    </RadioGroup>
  );
}
