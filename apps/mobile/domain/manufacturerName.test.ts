import { describe, expect, it } from "vitest";
import { isSimilarManufacturer, manufacturerKey } from "./manufacturerName";

describe("one company, however a sheet spells it", () => {
  it("drops only the words that say 'a drug company'", () => {
    expect(manufacturerKey("Square")).toBe("square");
    expect(manufacturerKey("SQUARE PHARMACEUTICALS LTD.")).toBe("square");
    expect(manufacturerKey("Square Pharma Limited")).toBe("square");
    expect(manufacturerKey("Incepta Pharmaceuticals Ltd")).toBe(manufacturerKey("Incepta Pharmaceuticals Limited"));
  });

  it("keeps the words that tell two companies apart", () => {
    expect(manufacturerKey("ACI")).not.toBe(manufacturerKey("ACI HealthCare"));
    expect(manufacturerKey("Drug International")).not.toBe(manufacturerKey("International"));
    expect(isSimilarManufacturer("ACI", "ACI HealthCare")).toBe(false);
  });

  it("keeps a name made only of legal words rather than erasing it", () => {
    expect(manufacturerKey("Pharma Ltd")).toBe("pharma ltd");
    expect(manufacturerKey("  ")).toBe("");
    expect(manufacturerKey(null)).toBe("");
  });

  it("reads a Bangla name whole: vowel signs and the hasanta are part of it", () => {
    // Without \p{M} both of these collapsed to the same broken key.
    expect(manufacturerKey("বেক্সিমকো")).not.toBe(manufacturerKey("বাক্সামকো"));
    expect(manufacturerKey("বেক্সিমকো")).toBe("বেক্সিমকো");
  });

  it("ignores zero-width joiners and Unicode composition differences", () => {
    expect(manufacturerKey("বেক্‍সিমকো")).toBe(manufacturerKey("বেক্সিমকো"));
    expect(manufacturerKey("Café")).toBe(manufacturerKey("Café"));
  });
});

describe("a near miss is flagged, never merged", () => {
  it("flags a typo and a missing space", () => {
    expect(isSimilarManufacturer("Square", "Sqaure")).toBe(true);
    expect(isSimilarManufacturer("Health Care", "Healthcare")).toBe(true);
  });

  it("does not flag the same company or an unrelated one", () => {
    expect(isSimilarManufacturer("Square", "SQUARE PHARMACEUTICALS LTD.")).toBe(false);
    expect(isSimilarManufacturer("Healthcare Pharma", "HealthCare")).toBe(false);
    expect(isSimilarManufacturer("Square", "Renata")).toBe(false);
    expect(isSimilarManufacturer("", "Square")).toBe(false);
  });

  it("allows only one slip in a short name", () => {
    expect(isSimilarManufacturer("ACI", "ACE")).toBe(true);
    expect(isSimilarManufacturer("ACI", "AXE")).toBe(false);
  });
});
