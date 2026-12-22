// The hint pool, shared by every picture. Store.HINTS says how many she starts
// with, how many a finished picture earns, and the most she can hold.
const Hints = (() => {
  const $ = (id) => document.getElementById(id);
  let left = Store.HINTS.start;

  function show(n) {
    left = n;
    $('hintCount').textContent = left;
    $('find').classList.toggle('empty', !left);
    $('find').setAttribute('aria-label', `Hint, ${left} left`);
  }

  const load = async () => { try { show(await Store.hints()); } catch { /* keep the last known count */ } };

  // Returns false when there are none left.
  function use() {
    if (!left) return false;
    show(left - 1);
    Store.useHint().catch(() => {});
    return true;
  }

  // Each picture pays out once. Returns how many hints it added.
  async function earn(id) {
    try {
      const { added, left: now } = await Store.earnHints(id);
      show(now);
      return added;
    } catch {
      return 0;
    }
  }

  // Returns how many were added.
  async function add(more) {
    try {
      const { added, left: now } = await Store.addHints(more);
      show(now);
      return added;
    } catch {
      return 0;
    }
  }

  show(left);
  load();
  return { use, earn, add, load, left: () => left };
})();
