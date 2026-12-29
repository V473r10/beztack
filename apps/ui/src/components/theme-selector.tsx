import { useTranslation } from "react-i18next";
import { ThemeList } from "@/components/theme-list";
import { type SwatchColors, ThemeSwatches } from "@/components/theme-swatches";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useTheme } from "@/hooks/use-theme";
import { getThemeLabel } from "@/lib/theme-loader";

const DIALOG_TITLE_ID = "color-theme-dialog-title";

/** The colors the page has now, so the row downloads nothing. */
const CURRENT_COLORS: SwatchColors = {
  background: "var(--background)",
  primary: "var(--primary)",
  secondary: "var(--secondary)",
  accent: "var(--accent)",
};
/** The default theme shows its brand colors, as in the list. */
const DEFAULT_THEME_COLORS: SwatchColors = {
  ...CURRENT_COLORS,
  secondary: "var(--celeste)",
  accent: "var(--sun)",
};

/**
 * The current color theme and the dialog to change it. Nothing here may have an id that starts
 * with `theme-`: `ThemeProvider` removes those elements each time the theme changes.
 */
export function ThemeSelector() {
  const { colorTheme } = useTheme();
  const { t } = useTranslation();

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.appearance.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex items-center gap-3">
        <ThemeSwatches colors={colorTheme === "default" ? DEFAULT_THEME_COLORS : CURRENT_COLORS} />
        <span className="min-w-0 truncate text-sm">{getThemeLabel(colorTheme)}</span>
        <Dialog>
          <DialogTrigger asChild>
            <Button className="ml-auto sm:ml-3" size="sm" variant="outline">
              {t("settings.appearance.changeTheme")}
            </Button>
          </DialogTrigger>
          <DialogContent className="flex max-h-[min(40rem,calc(100dvh-2rem))] flex-col sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                <span id={DIALOG_TITLE_ID}>{t("settings.appearance.dialogTitle")}</span>
              </DialogTitle>
              <DialogDescription>{t("settings.appearance.dialogDescription")}</DialogDescription>
            </DialogHeader>
            <ThemeList labelledBy={DIALOG_TITLE_ID} />
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}
