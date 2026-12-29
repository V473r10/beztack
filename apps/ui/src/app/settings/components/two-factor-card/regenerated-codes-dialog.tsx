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
import { BackupCodesDisplay, SavedCodesCheckbox } from "./backup-codes-display";

type RegeneratedCodesDialogProps = {
  open: boolean;
  codes: string[];
  hasConfirmed: boolean;
  onCopy: () => void;
  onDownload: () => void;
  onConfirm: (confirmed: boolean) => void;
  onClose: () => void;
};

export function RegeneratedCodesDialog({
  open,
  codes,
  hasConfirmed,
  onCopy,
  onDownload,
  onConfirm,
  onClose,
}: RegeneratedCodesDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog
      onOpenChange={(isOpen) => {
        if (!isOpen && hasConfirmed) {
          onClose();
        }
      }}
      open={open}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("account.settings.twoFactor.regeneratedCodes.title")}</DialogTitle>
          <DialogDescription>
            {t("account.settings.twoFactor.regeneratedCodes.description")}
          </DialogDescription>
        </DialogHeader>
        {/* Only this part scrolls: the way out stays in view. Its padding leaves room for focus rings. */}
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto border-y px-2 py-4">
          <BackupCodesDisplay
            codes={codes}
            onCopy={onCopy}
            onDownload={onDownload}
            warning={t("account.settings.twoFactor.regeneratedCodes.warning")}
          />
        </div>
        <SavedCodesCheckbox
          checked={hasConfirmed}
          id="regenerated-codes-saved"
          onChange={onConfirm}
        />
        <DialogFooter>
          <Button disabled={!hasConfirmed} onClick={onClose}>
            {t("account.settings.twoFactor.regeneratedCodes.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
