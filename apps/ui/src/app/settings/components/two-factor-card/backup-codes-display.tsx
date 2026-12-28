import { Copy, Download, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

type BackupCodesDisplayProps = {
  codes: string[];
  warning: string;
  onCopy: () => void;
  onDownload: () => void;
};

/** The backup codes, shown once, with the ways to save them. */
export function BackupCodesDisplay({
  codes,
  warning,
  onCopy,
  onDownload,
}: BackupCodesDisplayProps) {
  const { t } = useTranslation();

  return (
    <div className="space-y-4">
      <p className="flex gap-2 text-sm">
        <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {warning}
      </p>
      <ul className="grid grid-cols-2 gap-x-6 border-t font-mono text-sm">
        {codes.map((code) => (
          <li className="border-b py-2" key={code}>
            {code}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button onClick={onCopy} size="sm" variant="outline">
          <Copy aria-hidden="true" />
          {t("account.settings.twoFactor.regeneratedCodes.copy")}
        </Button>
        <Button onClick={onDownload} size="sm" variant="outline">
          <Download aria-hidden="true" />
          {t("account.settings.twoFactor.regeneratedCodes.download")}
        </Button>
      </div>
    </div>
  );
}

type SavedCodesCheckboxProps = {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
};

/** The person has to tick it before going on: the codes are not shown again. */
export function SavedCodesCheckbox({ id, checked, onChange }: SavedCodesCheckboxProps) {
  const { t } = useTranslation();

  return (
    <div className="flex items-start gap-2">
      <Checkbox checked={checked} id={id} onCheckedChange={(value) => onChange(value === true)} />
      <Label className="leading-snug" htmlFor={id}>
        {t("account.settings.twoFactor.confirmSavedCodes")}
      </Label>
    </div>
  );
}
