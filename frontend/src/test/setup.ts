import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { server } from "./server";

// Firebase is never contacted in tests: a signed-in user with a fixed token.
vi.mock("@/shared/lib/firebase", () => ({
  auth: {
    currentUser: {
      getIdToken: (isForceRefresh?: boolean) =>
        Promise.resolve(isForceRefresh ? "refreshed-token" : "test-token"),
      email: "judge@court.in",
    },
  },
}));
vi.mock("firebase/auth", () => ({ signOut: vi.fn(() => Promise.resolve()), onAuthStateChanged: vi.fn() }));

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
});
afterAll(() => server.close());
