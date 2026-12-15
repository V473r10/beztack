import { useCallback, useState } from "react";
import { apiUrl, requestJson } from "@/lib/api-client";

/**
 * Uploads through Beztack's own protocol (docs/adr/0009): ask the API for a
 * link, send the bytes straight to storage, then tell the API it is done.
 * The API refuses a wrong size or type before any bytes are sent.
 */

export type UploadLink =
  | { method: "PUT"; url: string; headers?: Record<string, string> }
  | { method: "POST"; url: string; fields: Record<string, string> };

export type UploadedFile = {
  id: string;
  kind: string;
  size: number;
  type: string;
  state: string;
  /** The stable link, `/files/<id>`. */
  path: string;
  /** The stable link on the API, ready for an `<img src>`. */
  url: string;
};

/** Sends the bytes to the link, reporting progress as a fraction from 0 to 1. */
export type SendBytes = (
  link: UploadLink,
  file: Blob,
  onProgress: (fraction: number) => void,
) => Promise<void>;

/** `XMLHttpRequest`, because `fetch` reports no upload progress. */
export const sendBytesWithProgress: SendBytes = (link, file, onProgress) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(link.method, link.url);
    request.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total);
      }
    });
    request.addEventListener("load", () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`The upload failed (${request.status}).`));
      }
    });
    request.addEventListener("error", () => reject(new Error("The upload failed.")));
    request.addEventListener("abort", () => reject(new Error("The upload was canceled.")));

    if (link.method === "POST") {
      const form = new FormData();
      for (const [name, value] of Object.entries(link.fields)) {
        form.append(name, value);
      }
      form.append("file", file);
      request.send(form);
      return;
    }
    for (const [name, value] of Object.entries(link.headers ?? {})) {
      request.setRequestHeader(name, value);
    }
    request.send(file);
  });

export async function uploadFile(
  file: File,
  options: {
    kind: string;
    onProgress?: (fraction: number) => void;
    sendBytes?: SendBytes;
  },
): Promise<UploadedFile> {
  const sendBytes = options.sendBytes ?? sendBytesWithProgress;
  const upload = await requestJson<{ uploadId: string; link: UploadLink }>("/api/files/uploads", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: options.kind, size: file.size, type: file.type }),
  });

  // A relayed upload's link is relative to the API.
  const link = { ...upload.link, url: new URL(upload.link.url, apiUrl("/")).href };
  await sendBytes(link, file, options.onProgress ?? (() => undefined));

  const { file: uploaded } = await requestJson<{ file: Omit<UploadedFile, "url"> }>(
    `/api/files/uploads/${upload.uploadId}/complete`,
    { method: "POST" },
  );
  return { ...uploaded, url: apiUrl(uploaded.path) };
}

export type FileUploadState =
  | { status: "idle" }
  | { status: "uploading"; progress: number }
  | { status: "done"; file: UploadedFile }
  | { status: "error"; error: unknown };

/** Upload one File of `kind` at a time, with progress. */
export function useFileUpload(kind: string) {
  const [state, setState] = useState<FileUploadState>({ status: "idle" });

  const upload = useCallback(
    async (file: File) => {
      setState({ status: "uploading", progress: 0 });
      try {
        const uploaded = await uploadFile(file, {
          kind,
          onProgress: (progress) => setState({ status: "uploading", progress }),
        });
        setState({ status: "done", file: uploaded });
        return uploaded;
      } catch (error) {
        setState({ status: "error", error });
        return null;
      }
    },
    [kind],
  );

  const reset = useCallback(() => setState({ status: "idle" }), []);

  return { state, upload, reset };
}
