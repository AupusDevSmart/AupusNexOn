import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { DivisoriaPaineis, limitarLeituras } from "./DivisoriaPaineis";

function Grade({ onChange }: { onChange: (n: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} data-testid="grade">
      <DivisoriaPaineis gradeRef={ref} valor={45} onChange={onChange} />
    </div>
  );
}

describe("limitarLeituras", () => {
  it("prende nos limites e volta ao padrão com valor guardado inválido", () => {
    expect(limitarLeituras(10)).toBe(30);
    expect(limitarLeituras(90)).toBe(60);
    expect(limitarLeituras(52.34)).toBe(52.3);
    expect(limitarLeituras("abc")).toBe(45);
    expect(limitarLeituras(null)).toBe(45);
    expect(limitarLeituras(NaN)).toBe(45);
  });
});

describe("DivisoriaPaineis", () => {
  it("arrasta pela variável CSS e só grava ao soltar", () => {
    const onChange = vi.fn();
    render(<Grade onChange={onChange} />);
    const grade = screen.getByTestId("grade");
    grade.getBoundingClientRect = () => ({ right: 1000, width: 1000 }) as DOMRect;
    const barra = screen.getByRole("separator");
    fireEvent.pointerDown(barra, { button: 0, clientX: 550 });
    fireEvent.pointerMove(barra, { clientX: 500 });
    expect(grade.style.getPropertyValue("--leituras")).toBe("50%");
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(barra);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(50);
  });

  it("setas, limites e duplo clique", () => {
    const onChange = vi.fn();
    render(<Grade onChange={onChange} />);
    const barra = screen.getByRole("separator");
    fireEvent.keyDown(barra, { key: "ArrowLeft" });
    fireEvent.keyDown(barra, { key: "ArrowRight" });
    fireEvent.keyDown(barra, { key: "End" });
    fireEvent.doubleClick(barra);
    expect(onChange.mock.calls.flat()).toEqual([47, 43, 30, 45]);
  });
});
