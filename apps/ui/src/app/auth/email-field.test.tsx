// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { useAppForm, useFieldContext } from "@/components/ui/tanstack-form";
import { EmailField } from "./email-field";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Hint() {
  const { formDescriptionId } = useFieldContext();
  return <p id={formDescriptionId}>{"Use a real domain"}</p>;
}

function TestForm({ withHint = false }: { withHint?: boolean }) {
  const form = useAppForm({
    validators: { onChange: z.object({ email: z.string().email({ message: "Not an email" }) }) },
    defaultValues: { email: "" },
  });
  return (
    <form.AppForm>
      <form.AppField name="email">
        {(field) => (
          <EmailField field={field} label="Work email">
            {withHint ? <Hint /> : null}
          </EmailField>
        )}
      </form.AppField>
    </form.AppForm>
  );
}

function emailInput(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="email"]');
  if (!input) {
    throw new Error("The email input is not on the page");
  }
  return input;
}

/** Text of the elements the input points at with `aria-describedby`. */
function descriptionOf(input: HTMLInputElement): string {
  return (input.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ")
    .trim();
}

async function type(input: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("EmailField", () => {
  it("labels the input with the given text and lets the browser fill it in", async () => {
    await act(async () => root.render(<TestForm />));

    const input = emailInput();
    expect(input.labels?.[0]?.textContent).toBe("Work email");
    expect(input.autocomplete).toBe("email");
  });

  it("shows the error only after the user leaves the field, tied to the input", async () => {
    await act(async () => root.render(<TestForm />));
    const input = emailInput();

    await type(input, "ada");
    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(container.textContent).not.toContain("Not an email");

    await act(async () => input.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(descriptionOf(input)).toBe("Not an email");
  });

  it("puts a hint right under the input, as part of its description", async () => {
    await act(async () => root.render(<TestForm withHint />));

    const input = emailInput();
    expect(descriptionOf(input)).toBe("Use a real domain");
    expect(input.nextElementSibling?.textContent).toBe("Use a real domain");
  });
});
