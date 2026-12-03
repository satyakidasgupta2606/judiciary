import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { API, server } from "@/test/server";
import { uploadFile } from "./upload";

describe("uploadFile", () => {
  it("rejects a file over the size limit without sending it", async () => {
    const file = new File(["x".repeat(20)], "big.pdf", { type: "application/pdf" });
    await expect(uploadFile("/files", file, { maxBytes: 10 })).rejects.toMatchObject({
      code: "payload_too_large",
    });
  });

  it("sends the file with extra fields and headers when it is valid", async () => {
    let received: { category: string | null; key: string | null; filename: string | null } | null = null;
    server.use(
      http.post(`${API}/cases/c1/documents`, async ({ request }) => {
        const form = await request.formData();
        const file = form.get("file");
        received = {
          category: form.get("category") as string | null,
          key: request.headers.get("Idempotency-Key"),
          filename: typeof file === "object" && file !== null ? file.name : null,
        };
        return HttpResponse.json({ ok: true }, { status: 202 });
      }),
    );
    const file = new File(["%PDF-1.4"], "order.pdf", { type: "application/pdf" });
    await expect(
      uploadFile("/cases/c1/documents", file, {
        extraFields: { category: "orders" },
        headers: { "Idempotency-Key": "k-12345678" },
      }),
    ).resolves.toEqual({ ok: true });
    expect(received).toEqual({ category: "orders", key: "k-12345678", filename: "order.pdf" });
  });
});
