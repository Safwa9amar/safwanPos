import { describe, expect, it } from "vitest";
import { sanitizeReportHtml } from "@/components/reports/sanitize-report-html";

describe("sanitizeReportHtml", () => {
  it("keeps the report's structure and Tailwind classes", () => {
    const html = '<h2 class="text-lg">Sales</h2><p>Top: <strong>Milk</strong></p><table><tr><td class="p-2">120</td></tr></table>';
    expect(sanitizeReportHtml(html)).toBe(html);
  });
  it.each([
    ['<img src=x onerror="alert(1)">', ""],
    ["<script>alert(1)</script><p>ok</p>", "<p>ok</p>"],
    ['<p onclick="alert(1)" style="color:red" data-x="1" aria-label="y" class="c">t</p>', '<p class="c">t</p>'],
    ['<a href="javascript:alert(1)">x</a>', "x"],
    ['<iframe src="https://evil"></iframe><p>ok</p>', "<p>ok</p>"],
    ["<style>body{display:none}</style><p>ok</p>", "<p>ok</p>"],
    ['<svg><script>alert(1)</script></svg><p>ok</p>', "<p>ok</p>"],
    ['<form action="/x"><input value="y"><button>go</button></form><p>ok</p>', "<p>ok</p>"],
  ])("neutralises %s", (input, expected) => {
    expect(sanitizeReportHtml(input)).toBe(expected);
  });
  it("keeps only the body of a whole document", () => {
    expect(sanitizeReportHtml("<html><head><title>T</title><script>x()</script></head><body><p>hi</p></body></html>")).toBe("<p>hi</p>");
  });
  it("returns an empty string for nothing", () => {
    expect(sanitizeReportHtml(null)).toBe("");
    expect(sanitizeReportHtml(undefined)).toBe("");
  });
});
