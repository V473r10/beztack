import { type ChangeEvent, useId } from "react";
import { Link } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { useFileUpload } from "@/hooks/use-file-upload";
import { isOrganizationRequiredError } from "@/lib/billing-errors";

/** The Template's example File kind, declared in `apps/api/file-kinds.ts`. */
const KIND = "product-photo";
const ACCEPT = "image/jpeg,image/png,image/webp";
const PERCENT = 100;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The upload failed.";
}

/**
 * Example: upload a product photo, a Public File owned by the Active
 * organization, and show it through its stable `/files/<id>` link.
 */
export default function FilesDemo() {
  const inputId = useId();
  const { state, upload, reset } = useFileUpload(KIND);

  function onFileChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      upload(file);
    }
  }

  return (
    <div className="container mx-auto max-w-2xl space-y-8 py-8">
      <div className="space-y-2">
        <h1 className="font-bold text-4xl">Files Demo</h1>
        <p className="text-muted-foreground">
          Upload a product photo. The bytes go straight to storage, and the photo is served through
          its stable link.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Product photo</CardTitle>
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

          {state.status === "done" && (
            <div className="space-y-3">
              <img
                alt="Uploaded product"
                className="max-h-64 rounded-md border"
                src={state.file.url}
              />
              <p className="break-all text-muted-foreground text-sm">
                Stable link: <a href={state.file.url}>{state.file.path}</a>
              </p>
              <Button onClick={reset} variant="outline">
                Upload another
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
