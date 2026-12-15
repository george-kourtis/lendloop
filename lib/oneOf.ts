/**
 * `value` if it is one of `allowed`, otherwise undefined. Narrows a URL
 * query value to the union a Convex query accepts, so a hand-edited URL
 * falls back to the default instead of failing validation.
 */
export function oneOf<T extends string>(
  value: string,
  allowed: readonly T[],
): T | undefined {
  return (allowed as readonly string[]).includes(value)
    ? (value as T)
    : undefined;
}
