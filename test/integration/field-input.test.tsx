import { expect, test } from "bun:test";
import { isValidElement, type ReactNode } from "react";
import {
  componentMap,
  type FieldPieceProps,
} from "../../src/adapters/page/fields.tsx";
import { parseInput } from "../../src/domain/fields.ts";

type EditEvent = {
  currentTarget: { value: string };
  nativeEvent: { type: string };
};

type Control = {
  onInput?: (event: EditEvent) => void;
  onChange?: (event: EditEvent) => void;
  onBlur?: () => void;
};

function controlOf(node: ReactNode): Control | null {
  if (!isValidElement<{ children?: ReactNode }>(node)) return null;
  if (node.type === "input" || node.type === "textarea")
    return node.props as Control;
  const children = node.props.children;
  for (const child of Array.isArray(children) ? children : [children]) {
    const control = controlOf(child);
    if (control) return control;
  }
  return null;
}

test.each([
  ["text", "Fictitious single line. ".repeat(6).trim(), "short"],
  [
    "textarea",
    "Fictitious first line.\nAnother line of text.\n".repeat(4),
    "short",
  ],
  ["number", "12.50", "6"],
] as const)(
  "%s captures input without a React change, and keeps change-only edits",
  (component, value, replacement) => {
    const received: ReturnType<typeof parseInput>[] = [];
    let blurs = 0;
    const Piece = componentMap[component] as (
      props: FieldPieceProps,
    ) => ReactNode;
    const input = controlOf(
      Piece({
        view: {
          name: "field",
          label: "Field",
          component,
          known: true,
          required: true,
          readOnly: false,
          added: false,
          value: null,
          placeholder: null,
          maxLength: null,
        },
        editable: true,
        draft: undefined,
        labelledBy: "field",
        onType: (text) => received.push(parseInput(component, text, 1)),
        onLeave: () => {
          blurs++;
        },
      }),
    );
    expect(input?.onInput).toBeFunction();
    expect(input?.onChange).toBeFunction();

    const event = { currentTarget: { value }, nativeEvent: { type: "input" } };
    input?.onInput?.(event);
    expect(received).toEqual([
      {
        text: value,
        value: component === "number" ? 12.5 : value,
        version: 1,
        problem: null,
      },
    ]);

    input?.onChange?.(event);
    expect(received).toHaveLength(1);

    input?.onChange?.({
      currentTarget: { value: replacement },
      nativeEvent: { type: "change" },
    });
    expect(received[1]?.text).toBe(replacement);
    expect(blurs).toBe(0);
    input?.onBlur?.();
    expect(blurs).toBe(1);
  },
);
