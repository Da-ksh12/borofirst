/**
 * Mobile numbers: digits only, at most ten.
 *
 * One listener for the whole app instead of a fix in every form. Any text box that is a phone field
 * (type="tel", inputmode="tel", autocomplete="tel", or a name/id that says phone or mobile) is cleaned
 * as the person types or pastes: letters, spaces and symbols are dropped, a pasted "+91" or leading 0
 * is removed, and the rest is cut at ten digits.
 *
 * The cleaned value is written with the browser's own setter (not React's patched one), so React still
 * sees a change and its state stays in step with what is on screen. Add `data-phone-free` to a box that
 * may legitimately hold something else (a branch landline with an STD code).
 */
const PHONE_NAME = /(^|[^a-z])(phone|mobile|mob|contact_?no)([^a-z]|$)/i;

function isPhoneBox(el: Element): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.hasAttribute("data-phone-free")) return false;
  const type = (el.getAttribute("type") ?? "text").toLowerCase();
  if (type !== "text" && type !== "tel") return false;
  return (
    type === "tel" ||
    (el.getAttribute("inputmode") ?? "").toLowerCase() === "tel" ||
    (el.getAttribute("autocomplete") ?? "").toLowerCase() === "tel" ||
    PHONE_NAME.test(el.name || "") ||
    PHONE_NAME.test(el.id || "")
  );
}

export function cleanMobile(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.length > 10 && d.startsWith("91")) d = d.slice(2);
  if (d.length > 10 && d.startsWith("0")) d = d.slice(1);
  return d.slice(0, 10);
}

const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

export function installPhoneGuard(): void {
  if (typeof document === "undefined" || !nativeValue) return;
  document.addEventListener(
    "input",
    (e) => {
      const el = e.target as Element | null;
      if (!el || !isPhoneBox(el) || (e as InputEvent).isComposing) return;
      const clean = cleanMobile(el.value);
      if (clean !== el.value) nativeValue.call(el, clean);
    },
    true,
  );
  document.addEventListener(
    "focusin",
    (e) => {
      const el = e.target as Element | null;
      if (el && isPhoneBox(el)) {
        el.setAttribute("inputmode", "numeric");
        el.setAttribute("autocomplete", "tel-national");
      }
    },
    true,
  );
}
