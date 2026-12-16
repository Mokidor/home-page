import { beforeEach, describe, expect, it } from "vitest";

import { useUiStore } from "./useUiStore";

describe("useUiStore", () => {
  beforeEach(() => {
    useUiStore.setState({
      editMode: false,
      editDragTarget: "links",
      activePageSlug: null,
      selectedEngineId: null,
      locale: "zh-CN",
    });
  });

  it("starts with defaults (no server data fields)", () => {
    const state = useUiStore.getState();
    expect(state.editMode).toBe(false);
    expect(state.editDragTarget).toBe("links");
    expect(state.activePageSlug).toBeNull();
    expect(state.selectedEngineId).toBeNull();
    expect(state.locale).toBe("zh-CN");
    // Must not hold bootstrap / pages / links copies
    expect(Object.keys(state).sort()).toEqual(
      [
        "activePageSlug",
        "editDragTarget",
        "editMode",
        "locale",
        "selectedEngineId",
        "setActivePageSlug",
        "setEditDragTarget",
        "setEditMode",
        "setLocale",
        "setSelectedEngineId",
      ].sort(),
    );
  });

  it("transitions editMode, activePageSlug, selectedEngineId independently", () => {
    useUiStore.getState().setEditMode(true);
    expect(useUiStore.getState().editMode).toBe(true);
    expect(useUiStore.getState().activePageSlug).toBeNull();

    useUiStore.getState().setActivePageSlug("work");
    expect(useUiStore.getState().activePageSlug).toBe("work");
    expect(useUiStore.getState().editMode).toBe(true);

    useUiStore.getState().setSelectedEngineId(42);
    expect(useUiStore.getState().selectedEngineId).toBe(42);

    useUiStore.getState().setEditMode(false);
    useUiStore.getState().setActivePageSlug(null);
    useUiStore.getState().setSelectedEngineId(null);

    const final = useUiStore.getState();
    expect(final.editMode).toBe(false);
    expect(final.activePageSlug).toBeNull();
    expect(final.selectedEngineId).toBeNull();
  });

  it("setEditDragTarget switches links | groups | pages", () => {
    useUiStore.getState().setEditDragTarget("groups");
    expect(useUiStore.getState().editDragTarget).toBe("groups");

    useUiStore.getState().setEditDragTarget("pages");
    expect(useUiStore.getState().editDragTarget).toBe("pages");

    useUiStore.getState().setEditDragTarget("links");
    expect(useUiStore.getState().editDragTarget).toBe("links");
  });

  it("setEditMode(false) resets editDragTarget to links; setEditMode(true) keeps target", () => {
    useUiStore.getState().setEditMode(true);
    useUiStore.getState().setEditDragTarget("groups");
    expect(useUiStore.getState().editDragTarget).toBe("groups");

    // Leaving edit mode resets to links for predictable next entry
    useUiStore.getState().setEditMode(false);
    expect(useUiStore.getState().editMode).toBe(false);
    expect(useUiStore.getState().editDragTarget).toBe("links");

    // Entering edit mode keeps current target (already links after reset)
    useUiStore.getState().setEditMode(true);
    expect(useUiStore.getState().editDragTarget).toBe("links");

    useUiStore.getState().setEditDragTarget("pages");
    // setEditMode(true) again must not wipe target
    useUiStore.getState().setEditMode(true);
    expect(useUiStore.getState().editDragTarget).toBe("pages");
  });
});
