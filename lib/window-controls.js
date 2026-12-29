// WebDriver §11.8. A headless window has no decorations. Minimizing it
// hides its current document tree without changing the CSS viewport.
const bounds = {width:0, height:0, x:-0x80000000, y:-0x80000000};
function updateRect(rect, update) {
  // A visibilitychange listener can restore the window synchronously,
  // before the minimize command has returned its saved coordinates.
  if (update == null) return rect;
  if (typeof update !== 'object') throw TypeError('Expected a window rectangle');
  for (const [field, minimum] of Object.entries(bounds)) {
    const value = update[field];
    if (value == null) continue;
    if (!Number.isFinite(value) || value < minimum || value > 0x7fffffff)
      throw TypeError('Invalid window ' + field);
    // Keep automation-created surfaces within the compositor's practical
    // size range. A minimized window still has a non-empty viewport.
    rect[field] = minimum === 0 ? Math.max(1,Math.min(4096,Math.trunc(value))) : Math.trunc(value);
  }
  return rect;
}

export function windowControls(current, state, viewport) {
  function target(href) {
    const host = current();
    if (!host) throw Error('No active browsing context');
    return href == null ? host : host.targetForDocument(href,true);
  }
  function rect(host) {
    if (host !== current()) return host.call('windowRect');
    return {x:state.x,y:state.y,width:viewport.width,height:viewport.height};
  }
  return {
    async getWindowRect(href) {
      return rect(target(href));
    },
    async minimizeWindow(href) {
      const host = target(href);
      if (host === current()) state.minimized = true;
      await host.setTabVisible(false);
      return rect(host);
    },
    async setWindowRect(update, href) {
      const host = target(href);
      const previous = await rect(host);
      const next = updateRect({...previous}, update);
      const changed = Object.keys(next).some(key=>previous[key] !== next[key]);
      if (host === current()) {
        state.minimized = false;
        await host.setTabVisible(true);
        if (changed) {
          state.x = next.x;
          state.y = next.y;
          await state.resize(next.width, next.height, viewport.deviceScaleFactor);
        }
      } else {
        await host.setTabVisible(true);
        if (changed) await host.resizeAuxiliaryWindow(next);
      }
      return rect(host);
    },
  };
}
