import { useQuery } from "@tanstack/react-query";
import { apiUrl, requestJson } from "@/lib/api-client";
import { queryKeys } from "@/lib/query-keys";
import type { UploadedFile } from "./use-file-upload";

/**
 * Attachments (docs/adr/0008): a record of this project reaches its Files
 * only through them, never through a storage URL. Each record type is
 * declared, with its checks, in `apps/api/file-kinds.ts`.
 */

/** A record: its declared record type and its id. */
export type RecordRef = { type: string; id: string };

/** One of a record's Attachments: a slot, such as `photo`, and its File. */
export type Attachment = { slot: string; file: UploadedFile };

type ApiFile = Omit<UploadedFile, "url">;

function withUrl(file: ApiFile): UploadedFile {
  return { ...file, url: apiUrl(file.path) };
}

/** Attach an uploaded File to a record's slot; `replace` removes the slot's other Files. */
export async function attachFile(input: {
  fileId: string;
  record: RecordRef;
  slot: string;
  replace?: boolean;
}): Promise<UploadedFile> {
  const { file } = await requestJson<{ file: ApiFile }>("/api/files/attachments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileId: input.fileId,
      recordType: input.record.type,
      recordId: input.record.id,
      slot: input.slot,
      replace: input.replace,
    }),
  });
  return withUrl(file);
}

/** A record's Attachments, oldest first. Pass `null` while the record is not known. */
export function useRecordAttachments(record: RecordRef | null) {
  return useQuery({
    queryKey: queryKeys.files.attachments(record?.type ?? "", record?.id ?? ""),
    queryFn: async (): Promise<Attachment[]> => {
      const query = new URLSearchParams({
        recordType: record?.type ?? "",
        recordId: record?.id ?? "",
      });
      const { attachments } = await requestJson<{
        attachments: Array<{ slot: string; file: ApiFile }>;
      }>(`/api/files/attachments?${query}`);
      return attachments.map(({ slot, file }) => ({ slot, file: withUrl(file) }));
    },
    enabled: record !== null,
  });
}
