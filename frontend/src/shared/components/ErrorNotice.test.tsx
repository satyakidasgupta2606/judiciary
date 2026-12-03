import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/lib/apiError";
import { ErrorNotice } from "./ErrorNotice";

describe("ErrorNotice", () => {
  it("shows the message, a hint and the reference when the error is rate_limited", () => {
    render(<ErrorNotice error={new ApiError(429, "rate_limited", "Too many requests.", null, "req-42")} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Too many requests.");
    expect(alert).toHaveTextContent("Please wait a moment");
    expect(alert).toHaveTextContent("Reference: req-42");
  });

  it("calls onRetry when the user presses Try again", async () => {
    const onRetry = vi.fn();
    render(<ErrorNotice error={new Error("offline")} onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not reach the server");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("renders nothing when there is no error", () => {
    const { container } = render(<ErrorNotice error={null} />);
    expect(container).toBeEmptyDOMElement();
  });
});
