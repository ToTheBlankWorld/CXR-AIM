import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Badge } from "./badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./card";
import { Input } from "./input";
import { Label } from "./label";
import { Skeleton } from "./skeleton";

afterEach(cleanup);

describe("Input", () => {
  it("renders a textbox and reports typed values", () => {
    const onChange = (event: React.ChangeEvent<HTMLInputElement>) => event.target.value;
    render(<Input placeholder="Session name" onChange={onChange} />);
    const input = screen.getByPlaceholderText("Session name");
    fireEvent.change(input, { target: { value: "Lane 3" } });
    expect((input as HTMLInputElement).value).toBe("Lane 3");
  });

  it("supports the disabled state", () => {
    render(<Input disabled placeholder="Locked" />);
    expect((screen.getByPlaceholderText("Locked") as HTMLInputElement).disabled).toBe(true);
  });
});

describe("Label", () => {
  it("associates with its control via htmlFor (native activation is browser behavior)", () => {
    render(
      <>
        <Label htmlFor="unit-input">Unit number</Label>
        <Input id="unit-input" />
      </>
    );
    const label = screen.getByText("Unit number");
    expect(label.getAttribute("for")).toBe("unit-input");
    expect(document.getElementById("unit-input")).not.toBeNull();
  });
});

describe("Card", () => {
  it("renders header, title, description and content", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Live group</CardTitle>
          <CardDescription>Extreme spread and mean radius</CardDescription>
        </CardHeader>
        <CardContent>42.0 mm</CardContent>
      </Card>
    );
    expect(screen.getByText("Live group")).toBeDefined();
    expect(screen.getByText("Extreme spread and mean radius")).toBeDefined();
    expect(screen.getByText("42.0 mm")).toBeDefined();
  });
});

describe("Badge", () => {
  it("applies semantic token styling per variant", () => {
    render(<Badge variant="error">Camera offline</Badge>);
    expect(screen.getByText("Camera offline").className).toContain("text-error-val");
  });

  it("defaults to the neutral variant", () => {
    render(<Badge>Queued</Badge>);
    expect(screen.getByText("Queued").className).toContain("bg-surface-secondary");
  });
});

describe("Skeleton", () => {
  it("is hidden from assistive technology", () => {
    render(<Skeleton data-testid="skeleton" />);
    expect(screen.getByTestId("skeleton").getAttribute("aria-hidden")).toBe("true");
  });
});
