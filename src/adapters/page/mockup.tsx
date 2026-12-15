import { type CSSProperties, useMemo, useState } from "react";
import { valueText } from "../../domain/fields.ts";
import { mockupPoint, type Point, previewPoint } from "../../domain/mockup.ts";
import type { FieldPieceProps, ReviewContext } from "./fields.tsx";
import { mockupDocument } from "./mockup-document.ts";
import { useLoad } from "./screens/load.ts";

const center: Point = { x: 0.5, y: 0.5 };
const arrowOffset: Readonly<Record<string, Point>> = {
  ArrowDown: { x: 0, y: 0.02 },
  ArrowUp: { x: 0, y: -0.02 },
  ArrowLeft: { x: -0.02, y: 0 },
  ArrowRight: { x: 0.02, y: 0 },
};

const at = ({ x, y }: Point): CSSProperties => ({
  left: `${x * 100}%`,
  top: `${y * 100}%`,
});

export function MockupPiece({ view, review }: FieldPieceProps) {
  return review ? (
    <MockupPreview key={review.scope} title={view.label} review={review} />
  ) : (
    <Unavailable value={valueText(view.value)} />
  );
}

function Unavailable({ value }: { value: string }) {
  return (
    <>
      <p className="app-empty">HTML preview unavailable.</p>
      {value && <pre className="app-mockup__value">{value}</pre>}
    </>
  );
}

function MockupPreview({
  title,
  review,
}: {
  title: string;
  review: ReviewContext;
}) {
  const { path, pick, scope } = review;
  const loaded = useLoad(() => review.readFile(path), scope);
  const source = useMemo(() => {
    if (loaded.data === null) return null;
    try {
      return mockupDocument(loaded.data);
    } catch {
      return null;
    }
  }, [loaded.data]);
  const [cursor, setCursor] = useState(center);
  const [opened, setOpened] = useState<string | null>(null);
  if (loaded.refusal || (loaded.data !== null && source === null))
    return <Unavailable value={path} />;
  if (source === null) return <p className="app-empty">Loading preview…</p>;

  const pending = mockupPoint(review.anchor, path);
  const pins = review.comments.flatMap((comment, index) => {
    const point = mockupPoint(comment.anchor, path);
    return point ? [{ comment, point, number: index + 1 }] : [];
  });
  const selected = pins.find(({ comment }) => comment.id === opened)?.comment;
  return (
    <figure className="app-mockup">
      <figcaption className="cz-caption">
        {path} · Static preview
        {pick ? " · Select a point to comment on." : ""}
      </figcaption>
      <div className="app-mockup__scroll">
        <div className="app-mockup__frame">
          <iframe
            title={title}
            sandbox=""
            referrerPolicy="no-referrer"
            tabIndex={-1}
            srcDoc={source}
          />
          {pick && (
            <button
              type="button"
              className="app-mockup__surface"
              aria-label={`Mark a point at ${Math.round(cursor.x * 100)}%, ${Math.round(cursor.y * 100)}%. Use the arrow keys to move.`}
              onKeyDown={(event) => {
                if (!Object.hasOwn(arrowOffset, event.key)) return;
                const offset = arrowOffset[event.key];
                event.preventDefault();
                setCursor((point) =>
                  previewPoint(point.x + offset.x, point.y + offset.y),
                );
              }}
              onClick={(event) => {
                const bounds = event.currentTarget.getBoundingClientRect();
                const point =
                  event.detail === 0
                    ? cursor
                    : previewPoint(
                        (event.clientX - bounds.left) / bounds.width,
                        (event.clientY - bounds.top) / bounds.height,
                      );
                setCursor(point);
                pick({ file: path, data: point });
              }}
            >
              <span
                className="app-mockup__cursor"
                style={at(cursor)}
                aria-hidden="true"
              >
                +
              </span>
            </button>
          )}
          {pins.map(({ comment, point, number }) => (
            <button
              type="button"
              key={comment.id}
              style={at(point)}
              className="app-mockup__pin"
              aria-label={`Comment ${number} by ${comment.person}`}
              aria-pressed={opened === comment.id}
              onClick={() =>
                setOpened(opened === comment.id ? null : comment.id)
              }
            >
              {number}
            </button>
          ))}
          {pending && (
            <span
              className="app-mockup__pin app-mockup__pin--draft"
              style={at(pending)}
              aria-hidden="true"
            >
              +
            </span>
          )}
        </div>
      </div>
      {selected && (
        <p className="app-mockup__selection" aria-live="polite">
          <strong>{selected.person}: </strong>
          {selected.text}
        </p>
      )}
    </figure>
  );
}
