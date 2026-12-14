/**
 * Preload for the UAT server only (node --require): "now" starts at UAT_FAKE_NOW and then runs normally, so the server
 * is on the standard date of the sample set (11/12/2026 09:00 Viet Nam). Only JavaScript's clock moves; `now()` in the
 * database does not. Does nothing without UAT_FAKE_NOW.
 */
const target = process.env.UAT_FAKE_NOW;
if (target) {
  const Real = Date;
  const offset = Real.parse(target) - Real.now();
  if (Number.isNaN(offset)) throw new Error('UAT_FAKE_NOW is not a date');
  function FakeDate(...args) {
    if (!new.target) return new Real(Real.now() + offset).toString();
    return Reflect.construct(Real, args.length ? args : [Real.now() + offset], new.target);
  }
  FakeDate.prototype = Real.prototype;
  Object.setPrototypeOf(FakeDate, Real);
  FakeDate.now = () => Real.now() + offset;
  globalThis.Date = FakeDate;
}
