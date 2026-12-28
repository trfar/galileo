# Touch (iPhone / home screen)

Galileo is a server-backed web app: adding it to the iPhone home screen
launches the same build in standalone mode (no service worker, no
offline cache — the server must be up). Authentication is the same
session cookie as in Safari.

## Layout below 928px

- The sessions sidebar becomes a slide-over drawer: hamburger to open,
  scrim tap to close, and any navigation auto-closes it. First run
  below 928px starts closed.
- The right panel becomes a full-width sheet.
- Left-edge swipe right opens the drawer; dragging the open drawer
  left closes it (horizontal-dominant drags only, so vertical scroll
  is untouched). Right-panel swiping is not implemented yet.

## Tap targets and the keyboard

- Interactive elements get a 44px minimum on coarse pointers
  (`pointer: coarse`); desktop layouts are untouched.
- When the iOS virtual keyboard opens, the composer dock lifts above
  it via `visualViewport` tracking.
- Input font size is 19px by default, above iOS's focus-zoom
  threshold.

## Parity with keyboard actions

Every registry action has a touch affordance except: graph node
navigation (mouse-only by design — deferred), plugin-view custom
controls (host provides none), and session rename (sidebar context
menu). The `:` command line, leader sequences, and `hjkl` are
keyboard-only; touch users use the drawer, top bar, and buttons.
