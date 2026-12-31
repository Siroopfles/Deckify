/**
 * Returns React-18-safe `inert` DOM props.
 * React 18 warns on boolean `inert={true}` because it treats `inert` as an
 * unrecognized boolean attribute; `{ inert: "" }` sets the attribute cleanly.
 */
export function inertProps(blocked: boolean): Record<string, unknown> {
  return blocked ? { inert: "" } : {};
}
