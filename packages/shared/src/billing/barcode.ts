/**
 * Product codes as scanners report them. A 12-digit UPC-A code and the same code with a 0 in front (EAN-13) are one
 * label: iPhones report the longer form, Android phones and most hand scanners the shorter one.
 */

/** Every way the same label may have been stored. */
export function barcodeForms(code: string): string[] {
  const c = code.trim();
  if (/^\d{12}$/.test(c)) return [c, `0${c}`];
  if (/^0\d{12}$/.test(c)) return [c, c.slice(1)];
  return [c];
}

/** What looks wrong with a code, or null. Advice only: shops also use codes of their own. */
export function barcodeProblem(code: string): string | null {
  const c = code.trim();
  if (!/^(\d{8}|\d{12,14})$/.test(c)) return null;
  // GS1 check digit: weights 3 and 1 in turn, from the right.
  const sum = [...c.slice(0, -1)].reverse().reduce((a, d, i) => a + Number(d) * (i % 2 ? 1 : 3), 0);
  return (10 - (sum % 10)) % 10 === Number(c.at(-1)) ? null : 'The last digit does not fit the others. Check the code, or scan it again.';
}
