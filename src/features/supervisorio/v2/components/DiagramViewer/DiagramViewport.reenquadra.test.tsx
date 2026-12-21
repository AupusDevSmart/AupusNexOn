import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DiagramViewport } from "./DiagramViewport";
import { useDiagramStore } from "../../hooks/useDiagramStore";

describe("DiagramViewport: reenquadra quando a largura muda", () => {
  let avisar: () => void = () => {};
  let largura = 900;
  const fit = vi.fn();
  const original = useDiagramStore.getState();

  beforeEach(() => {
    largura = 900;
    fit.mockClear();
    vi.stubGlobal("ResizeObserver", class {
      constructor(cb: () => void) { avisar = cb; }
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => largura);
    useDiagramStore.setState({ fitToContent: fit, editor: { ...original.editor, mode: "view" } });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    useDiagramStore.setState(original, true);
  });

  it("largura nova reenquadra; mesma largura não", () => {
    render(<DiagramViewport>{null}</DiagramViewport>);
    act(() => avisar());
    expect(fit).not.toHaveBeenCalled();
    largura = 700;
    act(() => avisar());
    expect(fit).toHaveBeenCalledTimes(1);
  });

  it("editando, mantém o zoom de quem edita", () => {
    useDiagramStore.setState({ editor: { ...original.editor, mode: "edit" } });
    render(<DiagramViewport>{null}</DiagramViewport>);
    largura = 700;
    act(() => avisar());
    expect(fit).not.toHaveBeenCalled();
  });
});
