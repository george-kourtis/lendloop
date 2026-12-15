import type { ButtonVariant } from "@/types/ui";

/**
 * Button styles by variant. Spelled out (not built as `btn-${variant}`) so
 * Tailwind can see every class name in the source.
 */
export const BUTTON_CLASS: Record<ButtonVariant, string> = {
  primary: "btn-primary",
  secondary: "btn-secondary",
  danger: "btn-danger",
};
