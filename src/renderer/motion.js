// Small animations, adapted from Anthony's animation hub (larosa023.github.io/animation-hub):
// Multiview shuffle, Prism's split-color entrance, Badge bump, Catch up to live,
// Shield block, Recording frame, Messages sliding in and Drawer push.
// Each one belongs to something you just did, moves only with transform and
// opacity (no layout work while video plays), lasts well under a second and
// cleans up after itself. None run with Settings → Performance → Animations
// off, when Windows is set to show fewer animations, or while Prism is hidden.
(() => {
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const calm = () => still.matches || document.hidden || window.PRISM_MOTION === false;
  const SPRING = 'cubic-bezier(.5,1.25,.4,1)', OUT = 'cubic-bezier(.2,.9,.3,1)', POP = 'cubic-bezier(.3,1.8,.5,1)';
  const SPLIT = (x) => `drop-shadow(${-x}px 0 #9b6bff) drop-shadow(${x}px 0 #5ee7ff)`;

  // Multiview shuffle: where each tile is now, before the layout changes...
  function snap(els) {
    if (calm()) return null;
    const m = new Map();
    for (const el of els) if (el?.isConnected && el.offsetWidth) m.set(el, el.getBoundingClientRect());
    return m;
  }
  // ...then each tile glides (and grows or shrinks) from there to its new place.
  // Tiles that weren't there before come in with Prism's entrance.
  function flip(before, els, { enterNew = false } = {}) {
    if (!before || calm()) return;
    for (const el of els) {
      if (!el?.isConnected || !el.offsetWidth) continue;
      const a = before.get(el), b = el.getBoundingClientRect();
      if (!a) { if (enterNew) enter(el); continue; }
      const dx = a.left - b.left, dy = a.top - b.top, sx = a.width / b.width, sy = a.height / b.height;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < .01 && Math.abs(sy - 1) < .01) continue;
      el.animate([{ transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` }, { transformOrigin: '0 0', transform: 'none' }],
        { duration: 550, easing: SPRING });
    }
  }

  // Prism's entrance: slides in while its purple and cyan copies close up into one.
  function enter(el) {
    if (!el || calm()) return;
    el.animate([{ transform: 'translateX(34px)', opacity: 0, filter: SPLIT(24) }, { transform: 'none', opacity: 1, filter: SPLIT(0) }],
      { duration: 600, easing: OUT });
  }

  // Badge bump: a count that just changed swells for a moment.
  function bump(el) {
    if (!el || calm() || !el.offsetWidth) return;
    el.animate([{ transform: 'none' }, { transform: 'scale(1.35)', offset: .35 }, { transform: 'none' }], { duration: 400, easing: POP });
  }

  // Catch up to live: a LIVE chip pops in the corner and a bar sweeps up to the edge.
  function live(tile) {
    if (!tile || calm()) return;
    tile.querySelector(':scope > .mo-live')?.remove();
    const box = document.createElement('div');
    box.className = 'mo-live';
    box.innerHTML = '<b><em></em>LIVE</b><i></i>';
    tile.append(box);
    box.querySelector('b').animate([{ transform: 'scale(.4)', opacity: 0 }, { transform: 'scale(1.14)', opacity: 1, offset: .5 }, { transform: 'none', opacity: 1 }],
      { duration: 380, easing: OUT });
    box.querySelector('i').animate([{ transform: 'scaleX(.42)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.7,0,.2,1)' });
    box.animate([{ opacity: 1 }, { opacity: 1, offset: .75 }, { opacity: 0 }], { duration: 1400 }).onfinish = () => box.remove();
  }

  // Shield block: the ad-break note comes in with a little shield that takes the hit.
  const SHIELD = '<svg class="mo-shield" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/></svg>';
  function shield(note) {
    if (!note) return;
    if (!note.querySelector('.mo-shield')) note.insertAdjacentHTML('afterbegin', SHIELD);
    if (calm()) return;
    note.animate([{ transform: 'translateY(8px)', opacity: 0, filter: SPLIT(10) }, { transform: 'none', opacity: 1, filter: SPLIT(0) }], { duration: 450, easing: OUT });
    note.querySelector('.mo-shield').animate([{ transform: 'none' }, { transform: 'translateX(-3px) scale(1.25)', offset: .3 }, { transform: 'none' }],
      { duration: 500, delay: 250, easing: POP });
  }

  // Recording frame: corner marks and a blinking REC while a clip is saved. Returns stop().
  function rec(tile) {
    if (!tile || calm()) return () => {};
    const box = document.createElement('div');
    box.className = 'mo-rec';
    box.innerHTML = '<p><i></i>REC</p>';
    tile.append(box);
    box.animate([{ opacity: 0, transform: 'scale(1.04)' }, { opacity: 1, transform: 'none' }], { duration: 250, easing: OUT });
    return () => { box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 }).onfinish = () => box.remove(); };
  }

  // Drawer push and drop-downs: a panel opening slides in from its edge.
  function drawer(el, from = 'top') {
    if (!el || calm() || !el.offsetWidth) return;
    const t = { top: 'translateY(-8px) scale(.97)', right: 'translateX(40px)', bottom: 'translateY(12px) scale(.96)' }[from];
    el.animate([{ transform: t, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: from === 'right' ? 320 : 220, easing: OUT });
  }

  // Messages sliding in: only when chat is calm (a few lines at once), so a
  // busy chat never animates hundreds of lines.
  function lines(nodes) {
    if (calm() || nodes.length > 3) return;
    for (const n of nodes) if (n.nodeType === 1) n.classList.add('mo-in');
  }

  window.Motion = { calm, snap, flip, enter, bump, live, shield, rec, drawer, lines };
})();
