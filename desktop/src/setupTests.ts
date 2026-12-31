import { vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);

// The QuickJS engine is in Rust (tested there): here a plugin runs in the FakeWorker instead.
vi.mock("@/plugins/runtime", () => ({
  createSandbox: (code: string) => new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" }))),
}));
