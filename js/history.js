'use strict';
/* The phone's back button.
   The app is one web page, so it writes its own steps into the phone's history:
   - every page (Home, Livestock, Chat…) is a step;
   - an open popup, or an open conversation on a phone, is one more step on top of its page.
   Back then closes the popup, leaves the conversation, or returns to the page before, like a native app.
   Below the first page sits one "edge" step. Landing on it means back was pressed with nowhere left to go
   in the app: we stay, ask for a second press, and only that second press leaves. */
const AppHistory = (() => {
  const EXIT_WINDOW = 2500;   // ms to press back a second time to leave
  let ignorePops = 0;         // our own history.back() / forward() calls, not the person's
  let exitArmedUntil = 0, queued = false;

  /* The top thing on the page that back should close: a popup, then select mode, then a chat conversation (phone). */
  const layerNow = () => $('#overlay')?.innerHTML ? 'popup'
    : ui.pick ? 'pick'
    : ui.view === 'chat' && isPhone() && ui.chat.pane === 'thread' ? 'thread' : null;
  const RANK = { thread: 1, pick: 1, popup: 2 };   // a popup can open on top of the others
  const step = (view, layer = null) => ({ noo: 1, view, layer });
  const url = view => `${location.pathname}#${view}`;

  /* Called once the farm opens. Replacing the current entry also drops ?code=… left by the Google sign-in. */
  function start(view) {
    history.scrollRestoration = 'manual';
    history.replaceState({ noo: 1, edge: true }, '', location.pathname);
    if (view !== 'home') history.pushState(step('home'), '', url('home'));   // back from a shortcut (#chat) lands on Home
    history.pushState(step(view), '', url(view));
  }

  /* Make the history match the screen. Runs once after the current action has finished. */
  function sync() { if (!queued) { queued = true; setTimeout(apply, 0); } }
  function apply() {
    queued = false;
    if (!ui.authed || fullScreenOpen()) return;
    const cur = history.state, want = step(ui.view, layerNow());
    if (!cur?.noo) return;
    if (cur.edge) {                                    // back was pressed once on the first page
      if (Date.now() < exitArmedUntil) return;         // still waiting for the second press
      history.pushState(step(want.view), '', url(want.view));
      if (want.layer) history.pushState(want, '', url(want.view));
      return;
    }
    if (cur.view === want.view) {
      if (cur.layer === want.layer) return;
      // a popup opened on top: one more step. Something closed (×, Cancel, Save): take its step off.
      if (want.layer && (!cur.layer || RANK[want.layer] > RANK[cur.layer])) history.pushState(want, '', url(want.view));
      else { ignorePops++; history.back(); }   // the next check runs when the phone has moved back
      return;
    }
    if (cur.layer) history.replaceState(step(want.view), '', url(want.view));   // a popup led to another page: the page takes the popup's step
    else history.pushState(step(want.view), '', url(want.view));
    if (want.layer) history.pushState(want, '', url(want.view));
  }

  window.addEventListener('popstate', e => {
    if (ignorePops) { ignorePops--; sync(); return; }   // our own step back: check whether more needs closing
    const st = e.state;
    const top = fullScreenOpen();
    if (top && !st?.fullscreen) { top.close(true); return; }   // back closes the photo viewer or the camera first
    if (!ui.authed || !st?.noo) return;
    if (st.edge) {
      exitArmedUntil = Date.now() + EXIT_WINDOW;
      toast(`Press back again to leave ${NOO.shortName}.`);
      setTimeout(apply, EXIT_WINDOW + 50);             // no second press: put the guard step back
      return;
    }
    if (st.layer !== 'popup' && $('#overlay').innerHTML) closeOverlay();
    if (st.layer !== 'pick' && ui.pick) endPick();
    if (st.layer === 'thread' && ui.chat.ch) ui.chat.pane = 'thread';
    else if (ui.chat.pane === 'thread') { ui.chat.pane = 'list'; ui.chat.reply = null; ui.chat.picker = null; }
    const moved = st.view !== ui.view && allowed(st.view);
    if (moved) ui.view = st.view;
    render();
    if (moved) window.scrollTo(0, 0);
  });

  /* Full-screen layers (the photo viewer, the tag scanner) sit above everything, popups included, as their own step.
     Each has isOpen() and close(fromBack). */
  const FULL_SCREEN = () => [Viewer, Scanner];
  const fullScreenOpen = () => FULL_SCREEN().find(x => x.isOpen());
  function pushFullScreen() { if (ui.authed && history.state?.noo) history.pushState({ ...history.state, fullscreen: true }, '', location.href); }
  function popFullScreen() { if (history.state?.fullscreen) { ignorePops++; history.back(); } sync(); }

  return { start, sync, pushFullScreen, popFullScreen };
})();
