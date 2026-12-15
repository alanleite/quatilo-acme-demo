// Light and dark themes: the system's by default, or the person's choice,
// kept in the browser.
import { useCallback, useEffect, useState } from "react";

export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const themeKey = "acme-studio.theme";

type Store = Pick<Storage, "getItem" | "setItem">;

const query = "(prefers-color-scheme: dark)";

const systemTheme = (): Theme =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(query).matches
    ? "dark"
    : "light";

export function readChoice(storage: Store): ThemeChoice {
  try {
    const value = storage.getItem(themeKey);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

export const nextChoice = (choice: ThemeChoice): ThemeChoice =>
  choice === "system" ? "light" : choice === "light" ? "dark" : "system";

export const choiceLabel: Readonly<Record<ThemeChoice, string>> = {
  system: "System theme",
  light: "Light theme",
  dark: "Dark theme",
};

export function useTheme(storage: Store): Readonly<{
  choice: ThemeChoice;
  theme: Theme;
  cycle: () => void;
}> {
  const [choice, setChoice] = useState<ThemeChoice>(() => readChoice(storage));
  const [system, setSystem] = useState<Theme>(systemTheme);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const changed = () => setSystem(media.matches ? "dark" : "light");
    media.addEventListener?.("change", changed);
    return () => media.removeEventListener?.("change", changed);
  }, []);
  const theme = choice === "system" ? system : choice;
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    root.style.colorScheme = theme;
  }, [theme]);
  const cycle = useCallback(() => {
    setChoice((before) => {
      const next = nextChoice(before);
      try {
        storage.setItem(themeKey, next);
      } catch {}
      return next;
    });
  }, [storage]);
  return { choice, theme, cycle };
}

const icons: Readonly<Record<ThemeChoice, string>> = {
  system: "M3 4h18v12H3zM8 20h8M12 16v4",
  light:
    "M12 4V2M12 22v-2M4 12H2M22 12h-2M5.6 5.6 4.2 4.2M19.8 19.8l-1.4-1.4M5.6 18.4l-1.4 1.4M19.8 4.2l-1.4 1.4M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
  dark: "M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z",
};

/** One button that goes system → light → dark. */
export function ThemeButton({
  choice,
  onCycle,
}: {
  choice: ThemeChoice;
  onCycle: () => void;
}) {
  const label = `${choiceLabel[choice]} · switch`;
  return (
    <button
      type="button"
      className="acme-icon-button"
      onClick={onCycle}
      aria-label={label}
      title={label}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={icons[choice]} />
      </svg>
    </button>
  );
}
