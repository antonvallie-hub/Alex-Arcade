'use strict';
// Bolt Buddy "smart brain" socket. A FUTURE, OPTIONAL, parent-enabled online brain could plug in here; today this is a stub that is
// always OFF and does nothing: no network request, no timer, no storage. The conversation code asks it for an answer first and
// falls back to the built-in offline brain whenever it returns null, so nothing else needs to change if a real one is ever added.
//   SmartBrain.enabled      - always false in this build (the parent corner shows the switch greyed out)
//   SmartBrain.ask(ctx)     - Promise<null | { clip?: string, parts?: array, text?: string }>  (stub: resolves null at once)
//   ctx = { heard, intent, kidName, memory } (nothing is sent anywhere by this stub)
(function (root) {
  const SmartBrain = {
    enabled: false,
    available: () => false,
    ask: () => Promise.resolve(null),
    // a real brain must come with its own parent consent screen and set this; the stub refuses to be switched on
    setEnabled: () => false,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = SmartBrain; else root.SmartBrain = SmartBrain;
})(typeof window !== 'undefined' ? window : globalThis);
