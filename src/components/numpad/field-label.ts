const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").replace(/\s*[*:：]\s*$/, "").trim();

/** What the field is for, for the pad's "typing into" line: aria-label, its <label for>, the label just above it, then the placeholder. */
export function fieldLabel(el: HTMLInputElement): string {
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return aria;

  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const text = clean(by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" "));
    if (text) return text;
  }

  if (el.id) {
    const forLabel = Array.from(document.getElementsByTagName("label")).find((l) => l.htmlFor === el.id);
    const text = clean(forLabel?.textContent);
    if (text) return text;
  }

  let parent = el.parentElement;
  for (let depth = 0; depth < 3 && parent; depth++, parent = parent.parentElement) {
    const labels = Array.from(parent.getElementsByTagName("label")).filter((l) => {
      if (l.contains(el) || !(l.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
      // A label that names another field is not ours.
      return !l.htmlFor || l.htmlFor === el.id || !document.getElementById(l.htmlFor);
    });
    const text = clean(labels[labels.length - 1]?.textContent);
    if (text) return text;
  }

  return clean(el.getAttribute("placeholder"));
}
