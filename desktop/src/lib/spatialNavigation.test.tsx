import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { handleArrowKeys } from "./spatialNavigation";

function Grid() {
  return (
    <div onKeyDown={(e) => handleArrowKeys(e, { smooth: false })}>
      <input aria-label="search" />
      <div data-nav-row>
        <button data-nav-item>a1</button>
        <button data-nav-item>a2</button>
      </div>
      <div data-nav-row />
      <ul data-nav-row>
        <li><button data-nav-item>b1</button></li>
        <li><button data-nav-item>b2</button></li>
        <li><button data-nav-item>b3</button></li>
      </ul>
    </div>
  );
}

it("moves inside a row and between rows, skipping empty ones", async () => {
  const user = userEvent.setup();
  render(<Grid />);
  screen.getByText("a1").focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("a2")).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText("a2")).toHaveFocus();
  await user.keyboard("{ArrowDown}");
  expect(screen.getByText("b2")).toHaveFocus();
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowUp}");
  expect(screen.getByText("a2")).toHaveFocus();
  await user.keyboard("{ArrowLeft}{ArrowUp}");
  expect(screen.getByText("a1")).toHaveFocus();
  await user.keyboard("{Shift>}{ArrowRight}{/Shift}{Enter}");
  expect(screen.getByText("a1")).toHaveFocus();
});

it("leaves other keys and elements alone", async () => {
  const user = userEvent.setup();
  render(<Grid />);
  await user.click(screen.getByLabelText("search"));
  await user.keyboard("{ArrowDown}");
  expect(screen.getByLabelText("search")).toHaveFocus();
});
