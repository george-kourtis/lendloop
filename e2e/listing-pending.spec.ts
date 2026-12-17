import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { card, listTool, removeTool } from "./loans";

/** Hold one real mutation on the wire, then release it to the test backend. */
async function holdMutation(page: Page, path: string) {
  let release: () => void = () => undefined;
  let received: () => void = () => undefined;
  let held = false;
  const ready = new Promise<void>((resolve) => {
    received = resolve;
  });
  await page.routeWebSocket(
    (url) => url.hostname === "127.0.0.1" && url.port === "3310",
    (socket) => {
      const server = socket.connectToServer();
      socket.onMessage((message) => {
        const request: unknown =
          typeof message === "string" ? JSON.parse(message) : null;
        if (
          !held &&
          typeof request === "object" &&
          request !== null &&
          "type" in request &&
          request.type === "Mutation" &&
          "udfPath" in request &&
          request.udfPath === path
        ) {
          held = true;
          release = () => server.send(message);
          received();
        } else {
          server.send(message);
        }
      });
    },
  );
  return {
    ready,
    release() {
      const send = release;
      release = () => undefined;
      send();
    },
  };
}

test("an edit stays open while its save is pending @writes", async ({
  lender,
}) => {
  const original = `E2E pending edit ${Date.now()}`;
  const edited = `${original} saved`;
  const mutation = await holdMutation(lender, "tools:update");
  try {
    await listTool(lender, original);
    await card(lender, original).getByRole("button", { name: "Edit" }).click();
    const form = lender.getByRole("form", { name: `Edit ${original}` });
    await form.getByLabel("Name").fill(edited);
    await form.getByRole("button", { name: "Save changes" }).click();
    await mutation.ready;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(form.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await expect(
      lender.getByRole("button", { name: "Edit", exact: true }).first(),
    ).toBeDisabled();
    // Focus stays on the save button, so a real Escape reaches the form.
    await expect(form.getByRole("button", { name: "Saving…" })).toBeFocused();
    await lender.keyboard.press("Escape");
    await expect(form).toBeVisible();

    mutation.release();
    await expect(form).toHaveCount(0);
    await expect(card(lender, edited)).toBeVisible();
    await expect(
      card(lender, edited).getByRole("button", { name: "Edit" }),
    ).toBeFocused();
  } finally {
    mutation.release();
    await removeTool(lender, edited);
    await removeTool(lender, original);
  }
});

test("a pending new listing stays visible at 375px @writes", async ({
  lender,
}) => {
  const name = `E2E pending create ${Date.now()}`;
  const mutation = await holdMutation(lender, "tools:create");
  try {
    await lender.setViewportSize({ width: 375, height: 812 });
    await lender.goto("/listings");
    const toggle = lender.getByRole("button", { name: "List a tool" });
    await expect(lender.getByText("Loading…")).toHaveCount(0);
    if ((await toggle.getAttribute("aria-expanded")) === "false") {
      await toggle.click();
    }
    const form = lender.getByRole("form", { name: "List a tool" });
    await form.getByLabel("Name").fill(name);
    await form.getByRole("button", { name: "List tool" }).click();
    await mutation.ready;
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(toggle).toBeDisabled();
    await expect(form.getByRole("button", { name: "Saving…" })).toBeFocused();
    await lender.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(form).toBeVisible();

    mutation.release();
    await expect(
      lender.getByRole("status").filter({ hasText: `${name} is listed.` }),
    ).toBeVisible();
    await expect(toggle).toBeEnabled();
  } finally {
    mutation.release();
    await removeTool(lender, name);
  }
});

test("while a request is sending, no other request form opens @writes", async ({
  lender,
  borrower,
}) => {
  // Names that don't contain each other, so each card matches only itself.
  const stamp = Date.now();
  const first = `E2E request A ${stamp}`;
  const second = `E2E request B ${stamp}`;
  const mutation = await holdMutation(borrower, "loans:request");
  try {
    await listTool(lender, first);
    await listTool(lender, second);
    await borrower.goto("/tools");
    await card(borrower, first)
      .getByRole("button", { name: "Request to borrow" })
      .click();
    const form = borrower.getByRole("form", {
      name: `Request to borrow ${first}`,
    });
    await form.getByRole("button", { name: "Send request" }).click();
    await mutation.ready;
    await expect(form).toHaveAttribute("aria-busy", "true");
    // Opening it would let the first request's completion close it.
    const other = card(borrower, second).getByRole("button", {
      name: "Request to borrow",
    });
    await expect(other).toBeDisabled();

    mutation.release();
    await expect(
      card(borrower, first).getByText("Request pending."),
    ).toBeVisible();
    await expect(other).toBeEnabled();
  } finally {
    mutation.release();
    await removeTool(lender, second);
    await removeTool(lender, first);
  }
});
