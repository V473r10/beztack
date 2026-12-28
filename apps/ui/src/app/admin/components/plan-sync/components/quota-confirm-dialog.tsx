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
import { quotaChangeWarning } from "../helpers";
import type { usePlanSave } from "../hooks";

/** Asks the App admin to confirm a plan change that lowers Storage quotas. */
export function QuotaConfirmDialog({ planSave }: { planSave: ReturnType<typeof usePlanSave> }) {
  const { preview, confirm, cancel } = planSave;
  return (
    <AlertDialog onOpenChange={(open) => !open && cancel()} open={Boolean(preview)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Lower Storage quotas?</AlertDialogTitle>
          <AlertDialogDescription>
            {preview && quotaChangeWarning(preview)} Their uploads stop at once and a grace period
            starts, which does not use up their yearly allowance.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={confirm}>Lower the quotas</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
