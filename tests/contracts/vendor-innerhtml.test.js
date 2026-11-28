import { describe, expect, it } from "bun:test";
import { transformVendorSource } from "../../scripts/patch-react-innerhtml.js";

const UNSAFE = "e.innerHTML=n";
const SAFE = 'e.replaceChildren(...Array.from(new DOMParser().parseFromString(n,"text/html").body.childNodes))';
const source = (count) => `prefix;a?.__html!==n&&(${UNSAFE})`.repeat(count);

describe("React vendor innerHTML patch", () => {
  it("rewrites exactly the two dangerouslySetInnerHTML assignments", () => {
    const result = transformVendorSource(source(2));
    expect(result.changed).toBe(true);
    expect(result.sites).toBe(2);
    expect(result.source.includes(UNSAFE)).toBe(false);
    expect(result.source.split(SAFE).length - 1).toBe(2);
  });

  it("is idempotent so repeated builds cannot double-apply it", () => {
    const once = transformVendorSource(source(2)).source;
    const twice = transformVendorSource(once);
    expect(twice.changed).toBe(false);
    expect(twice.source).toBe(once);
  });

  it("fails loudly instead of silently shipping an unreviewed React chunk", () => {
    expect(() => transformVendorSource(source(1))).toThrow(/expected 2/);
    expect(() => transformVendorSource(source(3))).toThrow(/expected 2/);
    expect(() => transformVendorSource("e.innerHTML = n")).toThrow(/expected 2/);
  });

  it("keeps React's constant <script> bootstrap assignment untouched", () => {
    const withLiteral = `a.innerHTML=\`<script><\\/script>\`;` + source(2);
    const result = transformVendorSource(withLiteral);
    expect(result.source.includes('a.innerHTML=`<script><\\/script>`')).toBe(true);
  });
});
