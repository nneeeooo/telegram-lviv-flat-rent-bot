import { describe, expect, test } from "bun:test";
import { parseFlatFiltersFromSearchParams } from "../filter-params";
import { inZone, shortStreetName } from "../streets";

describe("streets helpers", () => {
  test("shortStreetName strips prefix or suffix", () => {
    expect(shortStreetName("вулиця Євгена Коновальця")).toBe("Євгена Коновальця");
    expect(shortStreetName("Глибока вулиця")).toBe("Глибока");
    expect(shortStreetName("площа Берестейської унії")).toBe("Берестейської унії");
  });

  test("inZone detects points inside and outside Frankivskyi hull", () => {
    expect(inZone(49.8295, 24.005)).toBe(true);
    expect(inZone(49.86, 24.05)).toBe(false);
  });
});

describe("parseFlatFiltersFromSearchParams", () => {
  test("parses multi-value streets, rooms, bounds, and defaults", () => {
    const sp = new URLSearchParams(
      "streets=Коновальця,Бандери&rooms=1,studio&currency=USD&maxPrice=550&bounds=23.99,49.82,24.02,49.84&hideScam=true"
    );
    const parsed = parseFlatFiltersFromSearchParams(sp, { hideHidden: true });
    expect(parsed.streets).toEqual(["Коновальця", "Бандери"]);
    expect(parsed.rooms).toEqual([1, 0]);
    expect(parsed.currency).toBe("USD");
    expect(parsed.maxPrice).toBe(550);
    expect(parsed.bounds).toEqual([23.99, 49.82, 24.02, 49.84]);
    expect(parsed.hideScam).toBe(true);
    expect(parsed.hideHidden).toBe(true);
    expect(parsed.sort).toBe("newest");
  });

  test("ignores invalid bounds", () => {
    const sp = new URLSearchParams("bounds=23.99,bad,24.02,49.84");
    const parsed = parseFlatFiltersFromSearchParams(sp);
    expect(parsed.bounds).toBeUndefined();
  });
});
