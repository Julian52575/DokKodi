import { describe, expect, it } from "vitest";
import { sanitizeMetadata, sanitizeMetadataQuery, sanitizeSourceResults } from "./hooks";

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const hosts = ["archive.org"];
const ok = { id: "a", title: "Sintel", streamUrl: "https://archive.org/download/a/a.mp4", license: "CC BY 3.0" };

describe("sanitizeSourceResults", () => {
  it("keeps a valid result and its optional fields", () => {
    const [r] = sanitizeSourceResults([{ ...ok, year: 2010.4, poster: PNG, credit: "IA", extra: "x" }], hosts);
    expect(r).toEqual({ ...ok, year: 2010, poster: PNG, credit: "IA" });
  });

  it("is empty when the plugin answers something else than a list", () => {
    expect(sanitizeSourceResults("x", hosts)).toEqual([]);
    expect(sanitizeSourceResults({ ...ok }, hosts)).toEqual([]);
  });

  it.each([
    ["no license (only legal contents)", { ...ok, license: "" }],
    ["no title", { ...ok, title: undefined }],
    ["no id", { ...ok, id: 3 }],
    ["a stream on another host", { ...ok, streamUrl: "https://evil.example.com/x.mp4" }],
    ["a look-alike host", { ...ok, streamUrl: "https://archive.org.evil.io/x.mp4" }],
    ["a plain http stream", { ...ok, streamUrl: "http://archive.org/x.mp4" }],
    ["a file: stream", { ...ok, streamUrl: "file:///etc/passwd" }],
    ["a stream that is not a url", { ...ok, streamUrl: "nope" }],
    ["not an object", "x"],
  ])("drops a result with %s", (_l, r) => {
    expect(sanitizeSourceResults([r], hosts)).toEqual([]);
  });

  it("ignores a remote poster, a bad year, and limits the count", () => {
    const [r] = sanitizeSourceResults([{ ...ok, poster: "https://evil.example.com/p.png", year: 12 }], hosts);
    expect(r.poster).toBeUndefined();
    expect(r.year).toBeUndefined();
    const many = Array.from({ length: 100 }, (_, i) => ({ ...ok, id: String(i) }));
    expect(sanitizeSourceResults(many, hosts)).toHaveLength(20);
  });
});

describe("sanitizeMetadata", () => {
  it("keeps clean fields", () => {
    expect(
      sanitizeMetadata({ title: "T", overview: "O", poster: PNG, cast: ["A", "", 3, "B"], genres: ["G"], rating: 7.5, runtime: 14.2, credit: "C" }),
    ).toEqual({ title: "T", overview: "O", poster: PNG, cast: ["A", "B"], genres: ["G"], rating: 7.5, runtime: 14, credit: "C" });
  });

  it("needs a title and an object", () => {
    expect(sanitizeMetadata(null)).toBeNull();
    expect(sanitizeMetadata("x")).toBeNull();
    expect(sanitizeMetadata({ overview: "no title" })).toBeNull();
  });

  it("drops bad values and limits lists", () => {
    const m = sanitizeMetadata({ title: "T", poster: "javascript:1", rating: 99, runtime: -1, cast: Array(100).fill("x"), genres: "no" })!;
    expect(m.poster).toBeUndefined();
    expect(m.rating).toBeUndefined();
    expect(m.runtime).toBeUndefined();
    expect(m.cast).toHaveLength(20);
    expect(m.genres).toEqual([]);
  });
});

describe("sanitizeMetadataQuery", () => {
  it("normalizes what the app sends to plugins", () => {
    expect(sanitizeMetadataQuery({ title: "Sintel", year: 2010.2, kind: "movie" })).toEqual({ title: "Sintel", year: 2010, kind: "movie" });
    expect(sanitizeMetadataQuery({ title: "x", kind: "weird" })).toEqual({ title: "x", kind: "movie" });
    expect(sanitizeMetadataQuery(null)).toEqual({ title: "", kind: "movie" });
  });
});
