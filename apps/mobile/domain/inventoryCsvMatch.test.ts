import { describe, expect, it } from "vitest";
import { matchCsvRows, type CsvMatchRow, type ExistingMedicineForMatch } from "./inventoryCsvMatch";

let nextRow = 2;
const row = (over: Partial<CsvMatchRow> = {}): CsvMatchRow => {
  const rowNumber = nextRow++;
  return {
    rowNumber,
    name: "Napa",
    generic: "Paracetamol",
    manufacturer: "Beximco",
    batchNo: `B-${rowNumber}`,
    type: "tablet",
    ...over,
  };
};
const medicine = (id: string, type: string | null): ExistingMedicineForMatch => ({
  id, name: "Napa", generic: "Paracetamol", manufacturer: "Beximco Pharmaceuticals Ltd.", type,
});

describe("a blank form in a file that states one", () => {
  it("takes the one form the file states for that medicine: one new medicine, not two", () => {
    const { rows, issues } = matchCsvRows([row({ type: "tablet" }), row({ type: null })], [], []);
    expect(issues).toEqual([]);
    expect(rows.map((r) => [r.type, r.action])).toEqual([["tablet", "create_medicine"], ["tablet", "add_batch"]]);
    expect(rows[0]?.medicineKey).toBe(rows[1]?.medicineKey);
  });

  it("asks for the form when the file states two", () => {
    const blank = row({ type: null });
    const { rows, issues } = matchCsvRows([row({ type: "tablet" }), row({ type: "capsule" }), blank], [], []);
    expect(rows).toHaveLength(2);
    expect(issues).toEqual([{
      rowNumber: blank.rowNumber, medicineName: "Napa", code: "ambiguous_medicine", column: "type", value: "tablet, capsule",
    }]);
  });

  it("does not borrow a form from another company's medicine of the same name", () => {
    const { rows } = matchCsvRows([row({ type: "tablet" }), row({ type: null, manufacturer: "Square" })], [], []);
    expect(rows.map((r) => r.type)).toEqual(["tablet", null]);
  });
});

describe("which inventory medicine a row joins", () => {
  it("joins a legacy medicine whose stored form says nothing ('Allopathic' reads as none)", () => {
    const { rows } = matchCsvRows([row({ type: "capsule" })], [medicine("m-legacy", "Allopathic")], []);
    expect(rows[0]).toMatchObject({ action: "add_batch", medicineId: "m-legacy" });
  });

  it("asks a blank row for its form when the shop has a tablet and one with no form", () => {
    const blank = row({ type: null });
    const { issues } = matchCsvRows([blank], [medicine("m-tab", "tablet"), medicine("m-none", null)], []);
    expect(issues).toEqual([{
      rowNumber: blank.rowNumber, medicineName: "Napa", code: "ambiguous_medicine", column: "type", value: "tablet",
    }]);
  });

  it("asks a blank row for its form when the shop has a tablet and a capsule", () => {
    const { issues } = matchCsvRows([row({ type: null })], [medicine("m-tab", "tablet"), medicine("m-cap", "Cap.")], []);
    expect(issues[0]).toMatchObject({ code: "ambiguous_medicine", value: "tablet, capsule" });
  });

  it("says the inventory itself is duplicated when no form can pick one", () => {
    const twins = [medicine("m-1", "tablet"), medicine("m-2", "Tab")];
    expect(matchCsvRows([row({ type: "tablet" })], twins, []).issues[0]).toMatchObject({ code: "duplicate_inventory_medicine" });
    expect(matchCsvRows([row({ type: null })], twins, []).issues[0]).toMatchObject({ code: "duplicate_inventory_medicine" });
    const formless = [medicine("m-3", null), medicine("m-4", "Allopathic")];
    expect(matchCsvRows([row({ type: null })], formless, []).issues[0]).toMatchObject({ code: "duplicate_inventory_medicine" });
  });

  it("refuses two rows that would land the same batch on one medicine, though their keys differ", () => {
    // Both join the medicine with no form recorded: a second B-1 there would
    // break the (medicine, batch) key at import with no row number.
    const first = row({ type: "capsule", batchNo: "B-1" });
    const second = row({ type: "syrup", batchNo: "b-1" });
    const { rows, issues } = matchCsvRows([first, second], [medicine("m-none", null)], []);
    expect(rows).toHaveLength(1);
    expect(issues).toEqual([{
      rowNumber: second.rowNumber, medicineName: "Napa", code: "duplicate_row", column: "batch_no", value: "b-1",
    }]);
  });

  it("refuses a batch the medicine already holds", () => {
    const { issues } = matchCsvRows(
      [row({ batchNo: "x-9" })], [medicine("m-tab", "tablet")], [{ medicineId: "m-tab", batchNo: "X-9" }],
    );
    expect(issues[0]).toMatchObject({ code: "batch_exists", value: "x-9" });
  });
});
