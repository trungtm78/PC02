/**
 * Preload for a UAT server whose clock the runner SETS while it runs (the scenarios that read one record on several
 * days): "now" starts at UAT_FAKE_NOW and runs normally; a message `{ uatNow: <ISO> }` from the parent process moves
 * it. Like fake-clock.cjs only JavaScript's clock moves, `now()` in the database does not.
 */
const Real = Date;
let offset = Real.parse(process.env.UAT_FAKE_NOW || '') - Real.now();
if (Number.isNaN(offset)) offset = 0;

function FakeDate(...args) {
  if (!new.target) return new Real(Real.now() + offset).toString();
  return Reflect.construct(Real, args.length ? args : [Real.now() + offset], new.target);
}
FakeDate.prototype = Real.prototype;
Object.setPrototypeOf(FakeDate, Real);
FakeDate.now = () => Real.now() + offset;
globalThis.Date = FakeDate;

if (process.send) {
  process.on('message', (message) => {
    const at = Real.parse(message?.uatNow ?? '');
    if (Number.isNaN(at)) return;
    offset = at - Real.now();
    process.send({ uatNowSet: message.uatNow });
  });
}
