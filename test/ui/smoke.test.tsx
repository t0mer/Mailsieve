import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";

describe("ui test harness", () => {
  it("renders a shadcn button", () => {
    render(<Button>Check</Button>);
    expect(screen.getByRole("button", { name: "Check" })).toBeInTheDocument();
  });
});
