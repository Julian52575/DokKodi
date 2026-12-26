import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Modal } from "./Modal";

function open(onClose = vi.fn()) {
  render(
    <Modal title="Titre" onClose={onClose}>
      <button>Premier</button>
      <button>Dernier</button>
    </Modal>,
  );
  return { onClose, first: screen.getByText("Premier"), last: screen.getByText("Dernier") };
}

it("keeps the focus inside, both ways", () => {
  const { first, last } = open();
  expect(first).toHaveFocus();
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(last).toHaveFocus();
  fireEvent.keyDown(last, { key: "Tab" });
  expect(first).toHaveFocus();
});

it("keeps the focus inside when WebKitGTK does not name Shift+Tab", () => {
  const { first, last } = open();
  fireEvent.keyDown(first, { key: "Unidentified", keyCode: 9, shiftKey: true });
  expect(last).toHaveFocus();
});

it("closes with Escape", () => {
  const { onClose, first } = open();
  fireEvent.keyDown(first, { key: "Escape" });
  expect(onClose).toHaveBeenCalledOnce();
});
