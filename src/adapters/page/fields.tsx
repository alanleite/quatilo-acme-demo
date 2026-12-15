// The component map: one piece per catalog component the app shows, keyed by
// the component's name in the catalog. A company adds the components of its
// own catalog here. A field whose component is not in the map is still shown,
// with its name, its value as data and a note (CI-003).
import type { ComponentType, SyntheticEvent } from "react";
import type { ApiRefusal, Comment, CommentAnchor } from "../../domain/api.ts";
import type { Draft, FieldView } from "../../domain/fields.ts";
import { valueText } from "../../domain/fields.ts";
import { Chip } from "./kit/elements.tsx";
import type { PointPicker } from "./kit/review.tsx";
import { MockupPiece } from "./mockup.tsx";

export type ReviewContext = Readonly<{
  scope: string;
  path: string;
  comments: readonly Comment[];
  readFile: (path: string) => Promise<string | ApiRefusal>;
  pick?: PointPicker;
  anchor?: CommentAnchor;
}>;

export type FieldPieceProps = Readonly<{
  view: FieldView;
  /** The person may change this input now. */
  editable: boolean;
  /** What the person typed and has not saved, if anything. */
  draft: Draft | undefined;
  onType: (text: string) => void;
  onLeave: () => void;
  review?: ReviewContext;
  /** Id of the heading that names the field, for the control's label. */
  labelledBy: string;
}>;

const Paragraphs = ({ text }: { text: string }) => (
  <div className="app-value">
    {text.split(/\n{2,}/).map((part, index) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: paragraphs of one value keep their order
      <p key={index} style={{ whiteSpace: "pre-wrap" }}>
        {part}
      </p>
    ))}
  </div>
);

const Empty = ({ readOnly }: { readOnly: boolean }) => (
  <p className="app-empty">{readOnly ? "No value yet." : "Not filled in."}</p>
);

const shownText = (props: FieldPieceProps) =>
  props.draft === undefined ? valueText(props.view.value) : props.draft.text;

function fieldInputEvents(onType: FieldPieceProps["onType"]) {
  type EditEvent = SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>;
  return {
    onInput: (event: EditEvent) => onType(event.currentTarget.value),
    onChange: (event: EditEvent) => {
      if (event.nativeEvent.type !== "input") onType(event.currentTarget.value);
    },
  };
}

const Problem = ({ draft }: { draft: Draft | undefined }) =>
  draft?.problem ? (
    <p className="cz-field__error" role="alert">
      {draft.problem}
    </p>
  ) : null;

function TextPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly || !props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={view.readOnly} />
    ) : (
      <Paragraphs text={text} />
    );
  }
  return (
    <div className="cz-field">
      <input
        className="cz-input"
        type="text"
        aria-label={props.view.label}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        maxLength={view.maxLength ?? undefined}
        {...fieldInputEvents(props.onType)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

function TextareaPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly || !props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={view.readOnly} />
    ) : (
      <Paragraphs text={text} />
    );
  }
  return (
    <div className="cz-field">
      <textarea
        className="cz-textarea"
        rows={5}
        aria-label={props.view.label}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        maxLength={view.maxLength ?? undefined}
        {...fieldInputEvents(props.onType)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

function NumberPiece(props: FieldPieceProps) {
  const { view } = props;
  if (view.readOnly || !props.editable) {
    const text = valueText(view.value);
    return text === "" ? (
      <Empty readOnly={view.readOnly} />
    ) : (
      <p className="app-value app-value--number">{text}</p>
    );
  }
  return (
    <div className="cz-field">
      <input
        className="cz-input"
        type="text"
        inputMode="decimal"
        aria-label={props.view.label}
        aria-invalid={props.draft?.problem ? true : undefined}
        value={shownText(props)}
        placeholder={view.placeholder ?? undefined}
        {...fieldInputEvents(props.onType)}
        onBlur={props.onLeave}
      />
      <Problem draft={props.draft} />
    </div>
  );
}

/** The catalog components this app shows, by name. */
export const componentMap: Readonly<
  Record<string, ComponentType<FieldPieceProps>>
> = {
  text: TextPiece,
  textarea: TextareaPiece,
  number: NumberPiece,
  mockup: MockupPiece,
};

export const knownComponents: readonly string[] = Object.keys(componentMap);

const outputLabels = new Map([
  ["mockup", "AI-generated mockup"],
  ["text", "AI-generated text"],
  ["textarea", "AI-generated text"],
  ["number", "AI-generated number"],
]);

export function addedFieldChip(view: FieldView) {
  if (!view.added) return null;
  const label = view.readOnly
    ? (outputLabels.get(view.component) ?? "AI-generated content")
    : "AI-generated question";
  return <Chip variant="suggested" label={label} />;
}

/** The note on a field whose component the map does not hold; its values follow as data. */
export const UnknownNote = ({ component }: { component: string }) => (
  <p>
    Component <code>{component}</code> has no dedicated view; showing raw
    values:
  </p>
);

/** A field of a component the map does not hold: its value as data, and why. */
function UnknownPiece({ view }: FieldPieceProps) {
  return (
    <div className="app-unknown">
      <p>
        Component <code>{view.component}</code> has no dedicated view; showing
        the raw value:
      </p>
      <pre>{view.value === null ? "(no value)" : valueText(view.value)}</pre>
    </div>
  );
}

/** The piece for a field, from the map, or the fallback for an unknown component. */
export function FieldBody(props: FieldPieceProps) {
  const Piece = Object.hasOwn(componentMap, props.view.component)
    ? (componentMap[props.view.component] ?? UnknownPiece)
    : UnknownPiece;
  return <Piece {...props} />;
}
