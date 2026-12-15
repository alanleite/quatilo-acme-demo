import { expect, test } from "bun:test";
import { createStepDraftBook } from "../../src/adapters/page/step-drafts.ts";
import { createStepWriteLock } from "../../src/adapters/page/step-write-lock.ts";

function browserStorage() {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

test("unmount and return to a step without blur: keep the latest locally typed text and the same write queue", () => {
  const book = createStepDraftBook(browserStorage());
  const open = () => book.step("maya", "run", "register");
  const original = open();
  original.type("seen", "textarea", "The old text", 2);
  original.type("seen", "textarea", "Latest text\nand second line", 2);

  const returned = open();
  expect(returned.getSnapshot().seen).toMatchObject({
    text: "Latest text\nand second line",
    version: 2,
  });
  expect(returned.write).toBe(original.write);
  expect(book.step("maya", "run", "frame").getSnapshot()).toEqual({});
});

test("reload or reopen without blur: recover local text and version only for the same account and step", () => {
  const storage = browserStorage();
  const before = createStepDraftBook(storage).step("maya", "run", "register");
  before.type("seen", "textarea", "Stored before leaving", 1);
  before.type("estimate", "number", "Not a number yet", 1);
  before.type("seen", "textarea", "", 1);

  const restarted = createStepDraftBook(storage);
  const recovered = restarted.step("maya", "run", "register").getSnapshot();
  expect(recovered.seen).toMatchObject({ text: "", version: 1 });
  expect(recovered.estimate).toMatchObject({
    component: "number",
    text: "Not a number yet",
  });
  expect(restarted.step("leo", "run", "register").getSnapshot()).toEqual({});
  expect(
    restarted.step("maya", "another-run", "register").getSnapshot(),
  ).toEqual({});
});

test("an older acknowledgement cannot erase a later edit, even in another page", () => {
  const storage = browserStorage();
  const oldPage = createStepDraftBook(storage).step("maya", "run", "register");
  oldPage.type("seen", "textarea", "First value", 1);
  const submitted = oldPage.getSnapshot();

  const newPage = createStepDraftBook(storage).step("maya", "run", "register");
  newPage.type("seen", "textarea", "New value", 1);
  oldPage.discard(submitted);

  expect(oldPage.getSnapshot().seen?.text).toBe("New value");
  expect(
    createStepDraftBook(storage).step("maya", "run", "register").getSnapshot()
      .seen?.text,
  ).toBe("New value");
  newPage.discard(newPage.getSnapshot());
  expect(
    createStepDraftBook(storage).step("maya", "run", "register").getSnapshot(),
  ).toEqual({});
});

test("blocked browser storage is reported and only the open app keeps the draft", () => {
  const storage = {
    ...browserStorage(),
    setItem: () => {
      throw new Error("quota");
    },
  };
  const book = createStepDraftBook(storage);
  const editor = book.step("maya", "run", "register");
  expect(editor.type("seen", "textarea", "Temporary text", 1)).toBe(false);
  expect(book.step("maya", "run", "register").getSnapshot().seen?.text).toBe(
    "Temporary text",
  );
  expect(
    createStepDraftBook(storage).step("maya", "run", "register").getSnapshot(),
  ).toEqual({});
});

test("a reaction snapshot cannot be reused after a newer edit in another tab", () => {
  const storage = browserStorage();
  const original = createStepDraftBook(storage).step("maya", "run", "register");
  original.type("seen", "textarea", "Old", 1);
  const submitted = original.getSnapshot();
  expect(original.matches(submitted, 1)).toBe(true);

  const other = createStepDraftBook(storage).step("maya", "run", "register");
  other.type("seen", "textarea", "New", 1);
  expect(original.matches(submitted, 1)).toBe(false);
  expect(original.getSnapshot().seen?.text).toBe("New");
});

test("an acknowledged blur can clear its draft without invalidating a queued reaction of the same edit", () => {
  const editor = createStepDraftBook(browserStorage()).step(
    "maya",
    "run",
    "register",
  );
  editor.type("seen", "textarea", "Confirmed", 1);
  const submitted = editor.getSnapshot();
  editor.acknowledge(submitted);
  editor.discard(submitted);
  expect(editor.matches(submitted, 1)).toBe(true);

  editor.type("seen", "textarea", "", 1);
  expect(editor.matches(submitted, 1)).toBe(false);
});

test("explicit sign-out clears that account's drafts, including steps not opened after reload", () => {
  const storage = browserStorage();
  const before = createStepDraftBook(storage);
  before
    .step("maya", "run", "register")
    .type("seen", "textarea", "Private to Maya", 1);
  before
    .step("leo", "run", "register")
    .type("seen", "textarea", "Private to Leo", 1);

  const reopened = createStepDraftBook(storage);
  reopened.clear("maya");
  expect(reopened.step("maya", "run", "register").getSnapshot()).toEqual({});
  expect(reopened.step("leo", "run", "register").getSnapshot().seen?.text).toBe(
    "Private to Leo",
  );
});

test("if browser write coordination is unavailable the app never starts the request", async () => {
  const lock = createStepWriteLock(null);
  let requests = 0;
  await expect(
    lock("maya/run/register", async () => {
      requests += 1;
    }),
  ).rejects.toThrow("Step write coordination is unavailable");
  expect(requests).toBe(0);
});

test("a save acknowledged after leaving can refresh the newly mounted editor", () => {
  const book = createStepDraftBook(browserStorage());
  const original = book.step("maya", "run", "register");
  original.type("seen", "textarea", "Pending", 1);
  let refreshes = 0;
  const unsubscribe = original.onSave(() => {
    refreshes += 10;
  });
  unsubscribe();

  const returned = book.step("maya", "run", "register");
  returned.onSave(() => {
    refreshes += 1;
  });
  original.acknowledge(original.getSnapshot());
  expect(refreshes).toBe(1);
  expect(returned.getSnapshot().seen?.text).toBe("Pending");
});
