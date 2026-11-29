import sanitizeHtml from "sanitize-html";

/**
 * Sanitiser for the AI business report's HTML.
 *
 * THREAT MODEL — do not "simplify" this away.
 *
 * The report body is attacker-influenced HTML that we render with
 * `dangerouslySetInnerHTML`, and it crosses a privilege boundary:
 *
 *   1. a CASHIER (or anyone who can create a product) controls product names,
 *      which are free text;
 *   2. `getBusinessReport` serialises those names into the model prompt;
 *   3. the prompt instructs the model to answer with raw HTML — so a name like
 *      `<img src=x onerror=fetch('/api/...')>` comes back inside the markup,
 *      either echoed verbatim or happily "formatted" by the model;
 *   4. the HTML is persisted to `Report.content` and rendered in the ADMIN
 *      owner's session, on the same origin as the session cookie.
 *
 * Because the report is SAVED, a single poisoned product name re-executes
 * every time the owner opens that report — it is stored XSS, not reflected.
 * The model is not a trust boundary: it has no obligation to escape anything,
 * and prompt wording cannot be relied on to stop it emitting an event handler.
 *
 * The allowlist is therefore positive, not a blocklist: only the tags the
 * report actually needs survive (headings, paragraphs, lists, emphasis and
 * tables), and the only attribute kept is `class`, because the prompt asks the
 * model to style with Tailwind classes. Everything that can execute or load —
 * script/style/iframe/object/embed/form, `on*` handlers, `style`, `href`/`src`
 * carriers, data URIs — is dropped.
 *
 * Call it on the way IN (before it is saved) *and* at every render
 * site: sanitising on write alone would leave every row saved before this
 * existed live, and sanitising on read alone leaves hostile HTML sitting in the
 * database waiting for the next consumer that forgets.
 */

/** Structural + inline formatting tags an AI report legitimately uses. */
const ALLOWED_TAGS = [
  "h1", "h2", "h3", "h4", "h5", "h6",
  "p", "br", "hr", "div", "span", "section",
  "ul", "ol", "li",
  "strong", "b", "em", "i", "u", "small", "blockquote", "code", "pre",
  "table", "thead", "tbody", "tfoot", "tr", "th", "td", "caption", "colgroup", "col",
];

/**
 * Only `class` survives. It is needed because the prompt asks for Tailwind
 * classes, and a class name cannot execute on its own. Note that dropping
 * `style` is deliberate: CSS can exfiltrate and can be used for clickjacking
 * overlays even without script.
 */
const ALLOWED_ATTR = ["class"];

/**
 * Redundant next to a positive allowlist, and kept on purpose: if someone ever
 * widens ALLOWED_TAGS in a hurry, these must still never come back.
 */
const FORBID_TAGS = [
  "script", "style", "iframe", "frame", "frameset", "object", "embed", "applet",
  "form", "input", "textarea", "select", "option", "button",
  "link", "base", "meta", "svg", "math", "template", "noscript",
];

const FORBID_ATTR = ["style", "srcset", "formaction", "action", "href", "src", "xlink:href"];

/**
 * Returns HTML that is safe to hand to `dangerouslySetInnerHTML`.
 *
 * Runs in both a Server Action and a Client Component. `sanitize-html` is plain
 * JS (htmlparser2), so it behaves the same on the server and in the browser —
 * `isomorphic-dompurify` pulled jsdom into the server bundle, and jsdom's
 * ESM-only dependencies crashed every /reports page on Vercel (ERR_REQUIRE_ESM).
 */
export function sanitizeReportHtml(html: string | null | undefined): string {
  if (!html) return "";

  return sanitizeHtml(html, {
    // Positive allowlist; FORBID_TAGS can never be allowed even if ALLOWED_TAGS grows.
    allowedTags: ALLOWED_TAGS.filter((t) => !FORBID_TAGS.includes(t)),
    allowedAttributes: { "*": ALLOWED_ATTR.filter((a) => !FORBID_ATTR.includes(a)) },
    // No attribute may carry a URL, and no URL scheme is allowed anywhere.
    allowedSchemes: [],
    allowedSchemesByTag: {},
    allowedSchemesAppliedToAttributes: [],
    allowProtocolRelative: false,
    allowVulnerableTags: false,
    // Drop these tags together with their text (scripts, styles, forms, the <head>
    // of a whole document the model may return); other unknown tags are unwrapped.
    nonTextTags: [...FORBID_TAGS, "head", "title"],
    disallowedTagsMode: "discard",
    parser: { lowerCaseTags: true, lowerCaseAttributeNames: true },
  });
}
