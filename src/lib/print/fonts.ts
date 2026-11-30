/**
 * The print iframe is a separate document, so it does not see the app's
 * stylesheets. next/font ships its fonts as `@font-face` rules with hashed
 * family names plus a class that defines `--font-cairo` / `--font-inter`; both
 * are copied across so the printout uses the same typefaces as the screen.
 */
export function collectFontCss(doc: Document = document): string {
  const out: string[] = [];
  for (const sheet of Array.from(doc.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // cross-origin sheet
    }
    for (const rule of Array.from(rules)) {
      const text = rule.cssText;
      if (rule.type === CSSRule.FONT_FACE_RULE || /--font-(cairo|inter|poppins)/.test(text)) out.push(text);
    }
  }
  return out.join("\n");
}

/** The `__variable_*` classes next/font puts on <body>. */
export function fontVariableClasses(doc: Document = document): string {
  return Array.from(doc.body.classList).filter((c) => c.startsWith("__variable")).join(" ");
}
