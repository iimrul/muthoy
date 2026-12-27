// @vitest-environment jsdom
//
// The Search tab of Add Medicine: what it says when a search finds nothing.
//
// The medicine catalogue reaches a phone from a file built into the app
// (db/medicineCatalogLoad.ts), so "nothing found" has three meanings and the
// card has to say which one it is: the catalogue is not on this phone, it is
// still going in, or the medicine is not in it. Every one of them keeps the
// way into Manual Entry.
//
// The medicine below is made up. No row of the catalogue file is used here.
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type {
  MedicineSearchProvider,
  MedicineSearchResult,
} from "../../domain/medicineSearchProvider";
import type { CatalogLoadState } from "../../domain/catalogLoadState";

interface StubProps {
  children?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  value?: string;
  onChangeText?: (value: string) => void;
}

vi.mock("react-native", () => ({
  View: (p: StubProps) => createElement("div", null, p.children),
  Text: (p: StubProps) => createElement("span", null, p.children),
  Pressable: (p: StubProps) =>
    createElement("button", { onClick: p.onPress, "aria-label": p.accessibilityLabel }, p.children),
}));
vi.mock("../../components/ui/AppTextInput", () => ({
  AppTextInput: (p: StubProps) =>
    createElement("input", {
      "aria-label": p.accessibilityLabel,
      value: p.value,
      onChange: (event: { target: { value: string } }) => p.onChangeText?.(event.target.value),
    }),
}));

const { SearchMedicineTab } = await import("../../components/inventory/SearchMedicineTab");
const { setCatalogLoadState } = await import("../../state/catalogLoadState");
const { useLocaleStore } = await import("../../state/localeStore");

const NOT_CONNECTED = "Medicine database not connected yet";
const NOT_CONNECTED_HINT = "Add this medicine manually below for now.";
const NOT_FOUND = "No medicine found with this name";
const NOT_FOUND_HINT = "You can add it manually below.";
const LOADING_HINT =
  "This medicine may not be in yet. Search again in a moment, or add it manually below.";
const SEARCH_FAILED = "Medicine search failed. Try again.";

const MADE_UP: MedicineSearchResult = {
  id: "row-1",
  name: "Qulox",
  generic: "Dalin",
  manufacturer: "Morvan Labs",
  strength: "5 mg",
  dosageForm: "Tablet",
};

const NOTHING: MedicineSearchProvider = { search: async () => [] };
const ONE_MEDICINE: MedicineSearchProvider = { search: async () => [MADE_UP] };
const BROKEN: MedicineSearchProvider = {
  search: async () => {
    throw new Error("the search could not be run");
  },
};

function openTab(provider: MedicineSearchProvider) {
  const onSwitchToManual = vi.fn();
  render(
    createElement(SearchMedicineTab, {
      onSelect: vi.fn(),
      onSwitchToManual,
      onScan: vi.fn(),
      provider,
    }),
  );
  return { onSwitchToManual };
}

async function search(typed: string): Promise<void> {
  await act(async () => {
    fireEvent.change(screen.getByRole("textbox"), { target: { value: typed } });
  });
}

async function searchIn(provider: MedicineSearchProvider) {
  const tab = openTab(provider);
  await search("qulox");
  return tab;
}

function shown(text: string): boolean {
  return screen.queryByText(text) !== null;
}

beforeEach(() => {
  useLocaleStore.setState({ locale: "en" });
  setCatalogLoadState({ phase: "not-loaded" });
});
afterEach(cleanup);

describe("Search tab: a search that finds nothing", () => {
  it("shows no card before anything is typed", () => {
    setCatalogLoadState({ phase: "loaded" });

    openTab(NOTHING);

    expect(shown(NOT_FOUND)).toBe(false);
    expect(shown(NOT_CONNECTED)).toBe(false);
    expect(screen.queryByLabelText("Manual Entry")).toBeNull();
  });

  it("says the catalogue is not on this phone when none was loaded", async () => {
    await searchIn(NOTHING);

    expect(shown(NOT_CONNECTED)).toBe(true);
    expect(shown(NOT_CONNECTED_HINT)).toBe(true);
    expect(shown(NOT_FOUND)).toBe(false);
  });

  it("says no medicine has this name once the catalogue is in", async () => {
    setCatalogLoadState({ phase: "loaded" });

    await searchIn(NOTHING);

    expect(shown(NOT_FOUND)).toBe(true);
    expect(shown(NOT_FOUND_HINT)).toBe(true);
    expect(shown(NOT_CONNECTED)).toBe(false);
    expect(shown(NOT_CONNECTED_HINT)).toBe(false);
  });

  it("says no medicine has this name when rows are on the phone but the load did not finish", async () => {
    setCatalogLoadState({ phase: "incomplete" });

    await searchIn(NOTHING);

    expect(shown(NOT_FOUND)).toBe(true);
    expect(shown(NOT_FOUND_HINT)).toBe(true);
    expect(shown(NOT_CONNECTED)).toBe(false);
    expect(shown(NOT_CONNECTED_HINT)).toBe(false);
  });

  it("says the catalogue is still going in, and how far it is", async () => {
    setCatalogLoadState({ phase: "loading", percent: 37 });

    await searchIn(NOTHING);

    expect(shown("Medicine database is loading (37%)")).toBe(true);
    expect(shown(LOADING_HINT)).toBe(true);
    expect(shown(NOT_FOUND)).toBe(false);
    expect(shown(NOT_CONNECTED)).toBe(false);
  });

  it("writes how far it is in Bangla digits on a Bangla phone", async () => {
    useLocaleStore.setState({ locale: "bn" });
    setCatalogLoadState({ phase: "loading", percent: 37 });

    await searchIn(NOTHING);

    expect(shown("মেডিসিন ডেটাবেস লোড হচ্ছে (৩৭%)")).toBe(true);
  });

  it("changes what it says when the load ends while the card is open", async () => {
    setCatalogLoadState({ phase: "loading", percent: 99 });
    await searchIn(NOTHING);
    expect(shown("Medicine database is loading (99%)")).toBe(true);

    await act(async () => setCatalogLoadState({ phase: "loaded" }));

    expect(shown("Medicine database is loading (99%)")).toBe(false);
    expect(shown(NOT_FOUND)).toBe(true);
  });

  const everyState: [string, CatalogLoadState][] = [
    ["not loaded", { phase: "not-loaded" }],
    ["loading", { phase: "loading", percent: 37 }],
    ["incomplete", { phase: "incomplete" }],
    ["loaded", { phase: "loaded" }],
  ];
  it.each(everyState)("keeps the way into Manual Entry while the catalogue is %s", async (_name, state) => {
    setCatalogLoadState(state);
    const { onSwitchToManual } = await searchIn(NOTHING);

    fireEvent.click(screen.getByLabelText("Manual Entry"));

    expect(onSwitchToManual).toHaveBeenCalledTimes(1);
  });
});

describe("Search tab: results while the catalogue is still going in", () => {
  it("says above the results that more medicines are still coming", async () => {
    setCatalogLoadState({ phase: "loading", percent: 37 });

    await searchIn(ONE_MEDICINE);

    expect(shown("Qulox")).toBe(true);
    expect(shown("Medicine database is loading (37%)")).toBe(true);
    expect(shown(LOADING_HINT)).toBe(false);
    expect(screen.queryByLabelText("Manual Entry")).toBeNull();
  });

  const settledStates: [string, CatalogLoadState][] = [
    ["not loaded", { phase: "not-loaded" }],
    ["incomplete", { phase: "incomplete" }],
    ["loaded", { phase: "loaded" }],
  ];
  it.each(settledStates)("says nothing about loading above the results when the catalogue is %s", async (_name, state) => {
    setCatalogLoadState(state);

    await searchIn(ONE_MEDICINE);

    expect(shown("Qulox")).toBe(true);
    expect(screen.queryByText(/loading/i)).toBeNull();
    // No empty line is drawn where the loading line would be.
    expect(document.querySelector("span:empty")).toBeNull();
  });
});

describe("Search tab: an answer that was found before the catalogue changed", () => {
  /** A catalogue that gives one answer after the other, and keeps what it was asked. */
  function catalogThatAnswers(answers: MedicineSearchResult[][]) {
    const asked: string[] = [];
    const left = [...answers];
    const provider: MedicineSearchProvider = {
      search: async (text) => {
        asked.push(text);
        return left.shift() ?? [];
      },
    };
    return { asked, provider };
  }

  it("searches the same text again when the load ends, and shows a medicine that came in meanwhile", async () => {
    const { asked, provider } = catalogThatAnswers([[], [MADE_UP]]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    await searchIn(provider);
    expect(shown("Qulox")).toBe(false);

    await act(async () => setCatalogLoadState({ phase: "loaded" }));

    expect(asked).toEqual(["qulox", "qulox"]);
    expect(shown("Qulox")).toBe(true);
    expect(shown(NOT_FOUND)).toBe(false);
  });

  const otherChanges: [string, CatalogLoadState, CatalogLoadState][] = [
    ["a load begins", { phase: "not-loaded" }, { phase: "loading", percent: 0 }],
    ["a load ends before the whole file is in", { phase: "loading", percent: 44 }, { phase: "incomplete" }],
    ["a load ends with no row on the phone", { phase: "loading", percent: 0 }, { phase: "not-loaded" }],
  ];
  it.each(otherChanges)("searches the same text again when %s", async (_what, before, after) => {
    const { asked, provider } = catalogThatAnswers([[], []]);
    setCatalogLoadState(before);
    await searchIn(provider);

    await act(async () => setCatalogLoadState(after));

    expect(asked).toEqual(["qulox", "qulox"]);
  });

  it("searches the text as it stands now, not as it was first typed", async () => {
    const { asked, provider } = catalogThatAnswers([[], [], []]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    await searchIn(provider);
    await search("qulox 5");

    await act(async () => setCatalogLoadState({ phase: "loaded" }));

    expect(asked).toEqual(["qulox", "qulox 5", "qulox 5"]);
  });

  it("searches once when a load begins, and not again while that load goes on", async () => {
    const { asked, provider } = catalogThatAnswers([[], [], []]);
    await searchIn(provider);

    await act(async () => setCatalogLoadState({ phase: "loading", percent: 0 }));
    await act(async () => setCatalogLoadState({ phase: "loading", percent: 44 }));

    expect(asked).toEqual(["qulox", "qulox"]);
  });

  it("does not search again while only the percent moves", async () => {
    const { asked, provider } = catalogThatAnswers([[], []]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    await searchIn(provider);

    await act(async () => setCatalogLoadState({ phase: "loading", percent: 38 }));

    expect(asked).toEqual(["qulox"]);
    expect(shown("Medicine database is loading (38%)")).toBe(true);
  });

  it("searches nothing when the load ends and nothing is typed", async () => {
    const { asked, provider } = catalogThatAnswers([[MADE_UP]]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    openTab(provider);

    await act(async () => setCatalogLoadState({ phase: "loaded" }));

    expect(asked).toEqual([]);
    expect(shown("Qulox")).toBe(false);
    expect(shown(NOT_FOUND)).toBe(false);
  });

  it("searches nothing when the load ends after the text was wiped out", async () => {
    const { asked, provider } = catalogThatAnswers([[], [MADE_UP]]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    await searchIn(provider);
    await search("");

    await act(async () => setCatalogLoadState({ phase: "loaded" }));

    expect(asked).toEqual(["qulox"]);
    expect(shown("Qulox")).toBe(false);
    expect(shown(NOT_FOUND)).toBe(false);
  });

  it("asks nothing more once the tab is closed", async () => {
    const { asked, provider } = catalogThatAnswers([[], [MADE_UP]]);
    setCatalogLoadState({ phase: "loading", percent: 37 });
    await searchIn(provider);
    cleanup();

    setCatalogLoadState({ phase: "loaded" });

    expect(asked).toEqual(["qulox"]);
  });
});

describe("Search tab: a search that could not be run", () => {
  it("shows the failure and not the nothing-found card", async () => {
    setCatalogLoadState({ phase: "loaded" });

    await searchIn(BROKEN);

    expect(shown(SEARCH_FAILED)).toBe(true);
    expect(shown(NOT_FOUND)).toBe(false);
    expect(screen.queryByLabelText("Manual Entry")).toBeNull();
  });
});
