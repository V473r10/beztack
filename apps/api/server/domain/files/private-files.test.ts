import { describe, expect, it } from "vitest";
import { FilesError } from "./contract";
import { createFilesTestModule } from "./testing";

const MEMBER = { userId: "user_member", activeOrganizationId: "org_1" };
const PRODUCT = { type: "test-product", id: "product_1" };
const INVOICE = new TextEncoder().encode("%PDF-1.4\n%%EOF\n");

function world(options: Parameters<typeof createFilesTestModule>[0] = {}) {
  return createFilesTestModule({
    memberships: [{ userId: MEMBER.userId, organizationId: "org_1" }],
    records: { product_1: { organizationId: "org_1" } },
    ...options,
  });
}

async function refusal(promise: Promise<unknown>): Promise<FilesError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof FilesError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a refusal");
}

/** An invoice of org_1, attached to its product. */
async function attachedInvoice(files: ReturnType<typeof world>) {
  const file = await files.upload(MEMBER, "invoice", INVOICE, "application/pdf");
  await files.attach({ actor: MEMBER, fileId: file.id, record: PRODUCT, slot: "invoice" });
  return file;
}

describe("reading a Private File", () => {
  it("sends a viewer the record allows to a link that expires, never to a storage URL", async () => {
    const files = world();
    const file = await attachedInvoice(files);

    const link = await files.resolveLink(file.id, { viewer: async () => MEMBER });

    expect(link).toMatchObject({ type: "signed" });
    if (link.type !== "signed") {
      throw new Error("expected a signed link");
    }
    expect(link.expiresAt.getTime()).toBeGreaterThan(files.now().getTime());
    expect(link.url).not.toContain("memory://");
    expect(await files.browser.read(link.url)).toEqual(INVOICE);
  });

  it("refuses everyone else as if the File did not exist", async () => {
    const files = world({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: "user_other", organizationId: "org_2" },
      ],
    });
    const file = await attachedInvoice(files);
    const outsider = { userId: "user_other", activeOrganizationId: "org_2" };
    const missing = await refusal(files.resolveLink("missing", { viewer: async () => MEMBER }));

    for (const viewer of [outsider, null]) {
      const refused = await refusal(files.resolveLink(file.id, { viewer: async () => viewer }));
      expect(refused).toMatchObject({ code: "file_not_found", message: missing.message });
    }
    // Without a viewer at all, nobody is allowed.
    expect(await refusal(files.resolveLink(file.id))).toMatchObject({ code: "file_not_found" });
  });

  it("lets a non-member read it when a record's read check allows them, as in a customer portal", async () => {
    const client = { userId: "user_client", activeOrganizationId: null };
    const files = world({
      records: { product_1: { organizationId: "org_1", readers: [client.userId] } },
    });
    const file = await attachedInvoice(files);

    const link = await files.resolveLink(file.id, { viewer: async () => client });

    expect(link.type).toBe("signed");
    if (link.type === "signed") {
      expect(await files.browser.read(link.url)).toEqual(INVOICE);
    }
  });

  it("is readable while pending by its Uploader only", async () => {
    const files = world({
      memberships: [
        { userId: MEMBER.userId, organizationId: "org_1" },
        { userId: "user_colleague", organizationId: "org_1" },
      ],
    });
    const file = await files.upload(MEMBER, "invoice", INVOICE, "application/pdf");
    const colleague = { userId: "user_colleague", activeOrganizationId: "org_1" };

    const link = await files.resolveLink(file.id, { viewer: async () => MEMBER });

    expect(link.type).toBe("signed");
    expect(
      await refusal(files.resolveLink(file.id, { viewer: async () => colleague })),
    ).toMatchObject({ code: "file_not_found" });
  });

  it("answers unavailable once the File is trashed", async () => {
    const files = world();
    const file = await attachedInvoice(files);
    const link = await files.resolveLink(file.id, { viewer: async () => MEMBER });

    await files.detach({ actor: MEMBER, fileId: file.id, record: PRODUCT, slot: "invoice" });

    expect(await refusal(files.resolveLink(file.id, { viewer: async () => MEMBER }))).toMatchObject(
      { code: "file_not_found" },
    );
    if (link.type === "signed") {
      expect(await refusal(files.browser.read(link.url))).toMatchObject({
        code: "file_not_found",
      });
    }
  });
});

describe("a Private File's signed link", () => {
  async function signedLink(files: ReturnType<typeof world>) {
    const file = await attachedInvoice(files);
    const link = await files.resolveLink(file.id, { viewer: async () => MEMBER });
    if (link.type !== "signed") {
      throw new Error("expected a signed link");
    }
    return link;
  }

  it("serves the bytes until it expires, and no longer after", async () => {
    const files = world();
    const link = await signedLink(files);

    files.advance(link.expiresAt.getTime() - files.now().getTime());
    expect(await files.browser.read(link.url)).toEqual(INVOICE);

    files.advance(1);
    expect(await refusal(files.browser.read(link.url))).toMatchObject({ code: "file_not_found" });
  });

  it("expires shortly, in at most five minutes", async () => {
    const files = world();
    const link = await signedLink(files);

    expect(link.expiresAt.getTime() - files.now().getTime()).toBeLessThanOrEqual(5 * 60 * 1000);
  });

  it("refuses a link whose expiry or signature was changed, or that names another File", async () => {
    const files = world();
    const link = await signedLink(files);
    const other = await signedLink(files);
    const url = new URL(link.url, "http://api.test");
    const later = new URL(url);
    later.searchParams.set("expires", String(link.expiresAt.getTime() + 60 * 60 * 1000));
    const forged = new URL(url);
    forged.searchParams.set("signature", "forged");
    const elsewhere = new URL(other.url, "http://api.test");
    elsewhere.search = url.search;

    for (const tampered of [later, forged, elsewhere]) {
      expect(await refusal(files.browser.read(tampered.toString()))).toMatchObject({
        code: "file_not_found",
      });
    }
  });
});

describe("the File kinds declaration", () => {
  it("refuses a kind whose visibility differs from its storage instance's", async () => {
    const files = world({
      kinds: {
        leaky: {
          label: "Leaky invoices",
          owner: "organization",
          visibility: "private",
          storage: "public",
          maxSize: 1024,
          types: ["application/pdf"],
        },
      },
    });

    await expect(
      files.requestUpload({ actor: MEMBER, kind: "leaky", size: 10, type: "application/pdf" }),
    ).rejects.toThrow(/private kind "leaky" is stored on "public", a public storage instance/);
  });
});
