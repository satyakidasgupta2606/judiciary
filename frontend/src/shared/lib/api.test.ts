import { delay, http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { API, server } from "@/test/server";
import { api } from "./api";
import { ApiError } from "./apiError";

describe("api", () => {
  it("sends the bearer token and throws the envelope as ApiError when the API returns 404", async () => {
    let authorization: string | null = null;
    server.use(
      http.get(`${API}/cases/x`, ({ request }) => {
        authorization = request.headers.get("Authorization");
        return HttpResponse.json(
          { code: "case_not_found", message: "Case not found.", details: null, request_id: "rid123" },
          { status: 404 },
        );
      }),
    );
    const error = await api.get("/cases/x").catch((caught: unknown) => caught);
    expect(authorization).toBe("Bearer test-token");
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 404,
      code: "case_not_found",
      message: "Case not found.",
      requestId: "rid123",
    });
  });

  it("retries once with a refreshed token when the API returns 401", async () => {
    const tokens: (string | null)[] = [];
    server.use(
      http.get(`${API}/me`, ({ request }) => {
        tokens.push(request.headers.get("Authorization"));
        return tokens.length === 1
          ? HttpResponse.json({ code: "invalid_token", message: "expired" }, { status: 401 })
          : HttpResponse.json({ id: "u1", email: "judge@court.in" });
      }),
    );
    await expect(api.get("/me")).resolves.toMatchObject({ id: "u1" });
    expect(tokens).toEqual(["Bearer test-token", "Bearer refreshed-token"]);
  });

  it("throws a timeout error when the server answers too slowly", async () => {
    server.use(
      http.get(`${API}/slow`, async () => {
        await delay(200);
        return HttpResponse.json({});
      }),
    );
    await expect(api.get("/slow", { timeoutMs: 20 })).rejects.toMatchObject({ code: "timeout" });
  });
});
