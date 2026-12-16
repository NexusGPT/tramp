import { describe, expect, it } from "vitest";
import { collectRoutes, folderOf } from "./collect-routes";

const screen = async () => ({ default: () => null });

describe("a screen folder that breaks the route contract is left out and named", () => {
  it("takes the folder name as the route id", () => {
    expect(folderOf("../routes/bill-4-1-bills/route.tsx")).toBe("bill-4-1-bills");
  });

  it("names each broken folder and keeps the good ones", () => {
    const { routes, problems } = collectRoutes({
      "../routes/a-good/route.tsx": { path: "/good", screen, menu: { label: "Good", icon: "list", order: 10 } },
      "../routes/b-nodefault/route.tsx": undefined,
      "../routes/c-noslash/route.tsx": { path: "bad", screen },
      "../routes/d-twice/route.tsx": { path: "/good", screen },
      "../routes/e-noicon/route.tsx": { path: "/e", screen, menu: { label: "E", order: 20 } },
      "../routes/f-nogroup/route.tsx": { path: "/f", screen, menu: { label: "F", group: "nowhere", order: 1 } },
      "../routes/g-param/route.tsx": { path: "/g/:id", screen, menu: { label: "G", icon: "bill", order: 2 } },
    });
    expect(routes.map((r) => r.id)).toEqual(["a-good", "e-noicon", "f-nogroup", "g-param"]);
    expect(problems).toEqual([
      "b-nodefault: route.tsx must default-export defineRoute({ path, screen })",
      'c-noslash: path "bad" must start with "/"',
      'd-twice: path "/good" is already taken by a-good',
      "e-noicon: a top-level menu line needs an icon",
      'f-nogroup: menu group "nowhere" does not exist',
      'g-param: a menu line cannot open "/g/:id" (it needs a value)',
    ]);
  });
});
