// The courses that a player can pick: courses/catalog.json at the root of the
// repository. One hole is one day. The iOS and Android apps read the same file.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export interface Layout {
  id: string;
  name: string;
  detail: string;
  pars: number[];
}

/** From src/ (dev, tests) and from dist/ (the image), the file is two folders up. */
export const DEFAULT_CATALOG = resolve(import.meta.dirname, "../../courses/catalog.json");

export function loadCatalog(path = DEFAULT_CATALOG): Layout[] {
  const data = JSON.parse(readFileSync(path, "utf8")) as { courses: Layout[] };
  for (const c of data.courses) {
    if (c.pars.length !== 18 || !c.pars.every(Number.isInteger)) {
      throw new Error(`catalog: ${c.id} must have 18 whole-number pars`);
    }
  }
  return data.courses;
}
