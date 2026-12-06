import { useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, useId, useState } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { attachFile, type RecordRef, useRecordAttachments } from "@/hooks/use-attachments";
import { useFileUpload } from "@/hooks/use-file-upload";
import { useActiveOrganization } from "@/hooks/use-organizations";
import { isOrganizationRequiredError } from "@/lib/billing-errors";
import { queryKeys } from "@/lib/query-keys";

/** The Template's example File kind, declared in `apps/api/file-kinds.ts`. */
const KIND = "product-photo";
/**
 * The Template's example record type, also declared in `file-kinds.ts`:
 * each organization's one example product, whose id is the organization's.
 */
const RECORD_TYPE = "example-product";
const SLOT = "photo";
const ACCEPT = "image/jpeg,image/png,image/webp";
const PERCENT = 100;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The upload failed.";
}

/**
 * Example: upload a product photo, a Public File owned by the Active
 * organization, attach it to the organization's example product, and show
 * the product's photo through its Attachment and stable `/files/<id>` link.
 * Uploading again replaces the photo; the old one goes to the trash.
 */
export default function FilesDemo() {
  const inputId = useId();
  const queryClient = useQueryClient();
  const { state, upload } = useFileUpload(KIND);
  const { data: organization } = useActiveOrganization();
  const product: RecordRef | null = organization
    ? { type: RECORD_TYPE, id: organization.id }
    : null;
  const { data: attachments } = useRecordAttachments(product);
  const photo = attachments?.find((attachment) => attachment.slot === SLOT)?.file;
  const [attachError, setAttachError] = useState<unknown>(null);

  async function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setAttachError(null);
    if (!file) {
      return;
    }
    const uploaded = await upload(file);
    if (!(uploaded && product)) {
      return;
    }
    try {
      await attachFile({ fileId: uploaded.id, record: product, slot: SLOT, replace: true });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.files.attachments(product.type, product.id),
      });
    } catch (error) {
      setAttachError(error);
    }
  }

  return (
    <div className="container mx-auto max-w-2xl space-y-8 py-8">
      <div className="space-y-2">
        <h1 className="font-bold text-4xl">Files Demo</h1>
        <p className="text-muted-foreground">
          Upload a photo for your organization's example product. The bytes go straight to storage,
          the photo is attached to the product, and the product shows it through its stable link.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Example product photo</CardTitle>
          <CardDescription>JPEG, PNG or WebP, up to 5 MB.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={inputId}>Photo</Label>
            <Input
              accept={ACCEPT}
              disabled={state.status === "uploading"}
              id={inputId}
              onChange={onFileChosen}
              type="file"
            />
          </div>

          {state.status === "uploading" && (
            <div className="space-y-1">
              <Progress value={Math.round(state.progress * PERCENT)} />
              <p className="text-muted-foreground text-sm">
                Uploading… {Math.round(state.progress * PERCENT)}%
              </p>
            </div>
          )}

          {state.status === "error" &&
            (isOrganizationRequiredError(state.error) ? (
              <Alert>
                <AlertTitle>Create an organization first</AlertTitle>
                <AlertDescription>
                  Product photos belong to an organization.{" "}
                  <Link className="underline" to="/organizations">
                    Go to Organizations
                  </Link>
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <AlertTitle>Upload refused</AlertTitle>
                <AlertDescription>{errorMessage(state.error)}</AlertDescription>
              </Alert>
            ))}

          {attachError !== null && (
            <Alert variant="destructive">
              <AlertTitle>Attaching refused</AlertTitle>
              <AlertDescription>{errorMessage(attachError)}</AlertDescription>
            </Alert>
          )}

          {photo && (
            <div className="space-y-3">
              <img alt="Example product" className="max-h-64 rounded-md border" src={photo.url} />
              <p className="break-all text-muted-foreground text-sm">
                Stable link: <a href={photo.url}>{photo.path}</a>
              </p>
              <p className="text-muted-foreground text-sm">
                Uploading another photo replaces this one, which goes to the trash.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
