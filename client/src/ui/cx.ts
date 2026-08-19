/**
 * Tiny class-name joiner. The kit has no styling runtime and no `clsx` dependency:
 * every class it joins comes from a CSS Module, so this is all the "CSS-in-JS" that exists.
 */
export function cx(...parts: readonly (string | false | null | undefined)[]): string | undefined {
  const joined = parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ');
  return joined.length > 0 ? joined : undefined;
}
