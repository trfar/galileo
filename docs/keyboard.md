# Keyboard shortcuts

**Alt** (left or right) is the primary modifier on every platform; on macOS
⌘ is accepted as an alias. Ctrl never produces a binding — it belongs to
the browser, the OS, and text editing (Ctrl+Z undo, Ctrl+Enter submit).
Press **?** outside a text field for the in-app cheat sheet. See [Getting started](getting-started.md) for setup.

## Default key map

| Action | Binding |
|---|---|
| Toggle dictation | Alt+D |
| Open settings | Alt+, |
| Model selector | Alt+K |
| Cycle thinking level | Shift+Tab |
| Toggle sessions sidebar | Alt+B |
| Toggle right panel | Alt+Shift+B |
| Close right panel tab | Alt+W (while focused in a right-panel tab) |
| Search sessions | Alt+Shift+F |
| Focus the panel to the left / right | h / l (Alt+Left / Alt+Right alias) |
| Scroll up / down while held | k / j |
| Scroll up / down half a page | u / d |
| Scroll to top / bottom | gg / G |
| Insert (focus first field) | i |
| Command line | : (Space + Space also opens it) |
| Graph view | Alt+G |
| New session | Alt+N |
| New practice session | Space + p |
| Rename current session | F2 |
| Toggle all your thinking in the session | Alt+T |
| Toggle all Why explanations and Recall/Explain Answer disclosures in the session | Alt+Y |
| Toggle all agent thinking in the session | Unbound |
| Open Session Structure | Unbound |
| Find in session / search graph or chains view | Alt+F, Space+f, or / |
| Shortcut cheat sheet | ? (Space + ? also) |

Surface-specific actions require their surface to be mounted. Any action can
be rebound to a single key such as **/**.

## Where shortcuts work

A **global** shortcut works wherever focus is, including the side panel, plugin
windows and full-page views, unless a dialog such as Settings or a menu is
open. A **chat** shortcut (model selector, thinking level, rename, the
disclosure toggles, side question, Session Structure) works anywhere on a chat
page, including its side panel, while the chat is not behind a full-page view.
The model selector and thinking level need their control on screen.

While something is recording and its own Stop button is out of sight (behind a
full-page view or a dialog, or in a hidden panel or tab), the app shows another
one: in the top bar of a session or plugin view, else near the top centre of the
window, clear of the sidebar's top buttons when there is room between them.
It keeps the dictated text, as the recording's own button does. While it shows
over a dialog, **Toggle dictation** does exactly what that button does, for
whichever recording it names, and never starts one. A single-key binding
does this too, except while typing in a field. With the action unbound, click
the button or close the dialog.

Whatever is focused goes first. A side question keeps its own keys, including
dictation, and an editor that uses **Shift+Tab** keeps it. Shortcuts without Alt
or Alt, such as **?** and **F2**, do not fire while typing. Space stays with a
focused button or checkbox, and arrows, Home, End, Page Up and Page Down stay
with a focused slider. After a shortcut handles a press, holding the key does
nothing more until it is released, except for the scroll shortcuts and plugin
actions that repeat.

A plugin view's own shortcut goes before an open question, and before an app
shortcut on the same key, while focus is inside that view (or on nothing while
the view covers the page). Settings says which action it takes priority over.
Outside the view the app shortcut runs.

In an active lesson, **Alt+J** opens the side-question editor. Reopening remembers
your last Pin or Unpin choice in browser storage. The desktop app may forget this
choice after a restart. When floating, the editor opens above the composer or the
question or practice dock that replaces it, overlapping the dock if space is tight.

In an active chat, **Alt+Y** also toggles Why from the composer. **⌘/Ctrl+Shift+Z**
redoes a composer edit.

**Settings → Keyboard** displays the registry and offers Rebind, per-action
Reset, and Reset all controls. Only the shortcuts you changed are saved, on this
device and not in the learning-data settings file. A browser keeps them in
localStorage (`galileo:keymap`). The desktop app keeps them in
`ui-preferences-shortcuts.json` in its profile folder, because its localStorage
starts empty on each launch; if that file is damaged, shortcuts are the defaults
and the file is left as it is. While the file can't be read or written, Settings →
Keyboard says that changes will be lost on restart. Contextual
question keys are shown as **Fixed — part of this screen**, not rebindable.
While a question is using **1–9**, Space or the arrows, those go to the question
before any app shortcut. **Enter**, **Tab** and **Esc** are reserved; an action
can only be reset to one that is its default. Two app actions cannot share a
key: Rebind and Reset name the action already using it. If an older saved
setting has such a pair, the row that does not fire says so.
Tab and Esc also have dedicated handling outside ordinary registry dispatch.

## Normal mode

**Normal** is focus-derived, not a mode state: you are in Normal whenever
focus is on a non-text surface (the panel container, the transcript, a
button). Bare keys do nothing while typing — they belong to the field.

- **Esc** from a text field leaves it for Normal: focus lands on the
  panel container. Field-local Esc actions still win first (dictation
  stop, rename cancel, the Other-input blur).
- **`i`** from Normal enters the active surface's first text field —
  the same first stop **Tab** takes from outside the chain.

Once in Normal, the bare-key layer is live: `hjkl`, `d`/`u`, `gg`/`G`,
sequences, and `:`.

## Sequences and the leader

Sequences are two keys within 650ms. The leader is **Space** (left or
right): the second key picks the action.

| Sequence | Action |
|---|---|
| Space + n / p | New teaching / practice session |
| Space + g | Graph view |
| Space + s | Search sessions |
| Space + f | Find |
| Space + m | Model selector |
| Space + d | Toggle dictation |
| Space + , | Open settings |
| Space + b | Toggle sidebar |
| Space + e | Toggle right panel |
| Space + r | Rename session |
| Space + t | Cycle thinking level |
| Space + ? | Cheat sheet |
| Space + Space | Command line |
| gg / G | Scroll to top / bottom |

An unmatched second key cancels the sequence and is processed fresh.
In Settings → Keyboard, pressing a bare first key waits for a second
key (or 650ms, which saves it as a single binding).

## Command line

**`:`** from Normal opens a bottom command line. **Enter** runs, **Esc**
cancels, **↑/↓** walk history (kept per device). Commands:

`:new` `:practice` `:graph` `:home` `:sessions` `:find` `:model`
`:settings` `:dictate` `:rename` `:next` `:prev` `:help` `:q`

`:q` goes home (a browser cannot quit). An unknown name fuzzy-opens
the first session whose title contains it (`:Statistics`); no match
reports an error in the bar. `:help` opens the cheat sheet, which
lists every command.

## Moving between panels

The sidebar, the page and the side panel sit side by side. In Normal,
**h** and **l** move focus one panel over; **Alt+Left** and **Alt+Right**
(⌥ on macOS) stay as fixed aliases that also work from fields. They skip
a hidden panel without opening it, stop at the outer ones, and return
to where focus last was in that panel. Arriving does not choose a
control, so **Enter** runs the page's main action. A control you had
already reached by keyboard, with no click since, keeps its focus ring
and **Enter** presses it. In a text field with text, a combination that
edits text stays with the field: Option+Left/Right jumps by word on
macOS. Windows and Linux jump by word with Ctrl+arrow, so Alt+Left/Right
switches panels from any field there. The same rule applies if you
rebind these actions; an empty field keeps none of them.

A keyboard move between areas flashes an outline around where you
landed, for as long as the band on a passage you jump to: the panel for
h/l or Alt+Left/Right, and the field or answer list for **Tab**. At an
outer panel, h/l or Alt+Left/Right flashes the one you are in. Clicks do
not flash. What **Space** or **Enter** will act on stays marked, as the
walked answer row or the focus ring.

## Scrolling

In Normal, **k** / **j** scroll line by line (holding one scrolls
steadily), **u** / **d** jump half a page, and **gg** / **G** jump to
the top / bottom. They move the scroll area around the focused
control, else the largest one in the panel or floating window you are
in, else the page's. Scrolling up stops the transcript following a
reply, as the mouse wheel does; scrolling back to the bottom resumes
it. All six are rebindable in **Settings → Keyboard**.

macOS may not report that a key was released while Alt (Option) is held. A
continuous scroll bound with Alt therefore also stops when the key stops
repeating: with key repeat turned off it scrolls for under a second.

Ctrl produces no binding here, so **Ctrl+D** does nothing in the app;
**Alt+D** (⌘+D on macOS) toggles dictation unless you rebind it.

## Right panel shortcuts

**Alt+Shift+B** uses the right panel's Hide/Show controls. It keeps open tabs
and their drafts and does nothing if there are no tabs.

**Alt+W** closes the active right-panel tab, just like its X, when keyboard
focus is in the tab strip or the active tab's content (including an editor or
side-question composer). A new press elsewhere leaves the existing window
shortcut alone.
Ctrl+W closes the browser tab and never reaches the app; Alt+W is free, so
the binding works in a browser tab as well as in the desktop app. If a
browser reserves Alt+W, use the right-panel tab's X or rebind the action to
an available chord in **Settings → Keyboard**.

Bind **Open Session Structure** in **Settings → Keyboard** to open the tab and
focus its first control from a teaching session, including from another right-panel tab.
If the **Session structure** tab itself is focused, **Arrow Down** enters the outline. In the outline,
**Up/Down** and **Home/End** move between controls, and **Enter/Space** activate
the focused control. Tab keeps its existing behavior.

## Keyboard layouts

Shortcut matching and Settings rebinding use the same normalization. With
**Alt** (or ⌘ on macOS) held, a single non-ASCII character falls back to its
physical **A–Z or comma** key position when the event supplies that code. For
example, Russian Alt+`л` at `KeyK` matches **Alt+K**, and ⌘+`б` at `Comma`
matches **Alt+,**. This also covers non-ASCII characters produced by Alt/Option,
such as Option+K reporting `˚` at `KeyK` and normalizing to `alt+k`.

ASCII characters still follow the reported character, not the physical position:
an AZERTY event reporting `q` at `KeyA` stays `alt+q`. Bare typing is unchanged.
Other physical codes and named keys (including dead keys) keep their existing
handling; this is not a guarantee for every OS/IME or layout-specific key.

## Focus and Esc

- **Tab** does not use the browser's normal focus traversal. On composer-bearing
  pages it cycles the live text fields forward, wrapping to the first. In a
  session the order is reading-thinking → active dock fields → composer,
  including only fields currently mounted. From elsewhere it enters the first
  field. The expanded select-question dock has its own rows↔thinking cycle below.
- **Shift+Tab** cycles the model's thinking level, including while typing; it is
  not backward focus traversal. Dialogs contain focus without adding a Tab loop.
- A focused plugin editor can claim **Tab** and **Shift+Tab** for its own binding,
  such as indentation, instead of a host field, row, or thinking action.
- **Esc** acts on the active field or topmost surfaced layer first: for example,
  leave a field, dismiss a menu/dialog, or close Find. Handlers claim the event
  so one Esc does not also act on lower layers. With no layer claiming it, the
  fallback closes the cheat sheet or cancels dictation (discarding its pending
  transcript) before reaching the chat's confirmation to dismiss a pending
  question/problem or abort a running turn. Confirmed turn abort signals the
  server, including for background turns; it also detaches any local stream.

To keep dictated text, stop dictation with **Alt+D** / Stop rather than the
fallback Esc cancellation. If the recorder cannot confirm it received the end
of the audio, it keeps any transcript it recovered in the draft and pauses the
pending action so you can review the text before continuing.

Tab and Shift+Tab do not move focus in the right panel; Shift+Tab still cycles
the thinking level unless the focused content uses it. Inactive tabs cannot
receive focus.
An embedded document (such as an iframe) owns its own key events.
Ctrl+Tab/Ctrl+Shift+Tab switch companion entries while focus is inside the panel
and the chords reach the app renderer; ordinary Chrome/Chromium browser chrome
reserves them for browser-tab navigation. Click a companion tab, or use Left/Right/
Home/End while a companion tab is focused, as the browser fallback.
An eligible unhandled Esc closes the active entry rather than aborting a turn.
Global, chat and eligible plugin action shortcuts work from the panel, and Enter
runs the page's main action (see below). Dictation from the panel goes to the
open question's thinking field, else the message box, and focus stays where it
is. Native Side Questions retain their own close, Enter and dictation behavior.
The separator uses Left/Right to resize.

With eligible tutor text selected and the selection toolbar visible, plain Tab from
the transcript (or neutral document focus) enters its first enabled action. Left/Right,
Up/Down and Home/End move between enabled native and plugin buttons; Enter/Space
activate the focused action. Escape dismisses the toolbar without falling through to
turn abort or dictation cancellation. A foreground dialog/view/menu still takes
precedence; focused fields and the right panel retain their own bindings.

## Enter and submission

- In the **chat composer**, **question answer/thinking fields**, and **practice
  thinking field**, **Enter submits**; **Shift+Enter** inserts a newline;
  **⌘/Ctrl+Enter** also submits. Select questions still need a valid selection,
  Other answer or I don't know, as applicable. Chat and opening messages,
  text answers and native practice thinking can submit text, pasted images, or both.
  Submission is disabled during compaction.
- The composer's action follows its state: send text/images (or steer a running
  turn), Stop when busy with no sendable content, or **Next problem** when empty
  in the practice pause.
- The single-line **Other…** answer submits on Enter, including Shift+Enter.
- Search and menu fields keep their Enter.

### Enter from elsewhere on the page

Outside a text field, plain **Enter** runs the page's main action, wherever
focus is: the transcript, sidebar, side panel or a plugin view. The first of
these that applies:

1. open a closed, waiting check;
2. submit the open question or practice response, if it is ready;
3. do what the message box's button would do: send its text or images, or go to
   the **Next problem**. It never presses **Stop**.

An open question that is not ready does nothing; Enter does not fall through to
the message box. A main action must be on the current page and not behind a
full-page view, dialog or menu.

A focused control keeps Enter when the keyboard put focus on it: Tab, arrows,
Home or End moved there, or focus came back to a control that already counted
with no mouse, pen or touch use in between. Such a control shows its focus
ring. Enter never presses a control that was clicked, or one the app focused by
itself (for example the next tab after closing one). Dialogs and menus always
keep native Enter. A focused side question keeps Enter even with nothing to send.
Space still presses a focused button or toggles a focused disclosure, however it
was focused.

- From an open, focused tool summary, **→** moves into the first payload box
  and then to the second if present. **←** returns toward the summary. **↑/↓**
  scroll within the focused box. Enter in a payload box reached this way does
  not submit or reveal a pending question.
- In **Thinking while reading**, Enter / ⌘/Ctrl+Enter opens the waiting check;
  otherwise Enter makes a newline and ⌘/Ctrl+Enter leaves the field.
- Interactive demos are embedded documents: keys pressed inside one, Enter
  included, do not reach the app. Click outside it first.

## Question dock

While a select question is expanded and active:

- **↑/↓** walk answer rows: options first, then **I don't know** (quiz) or
  **Other…** (ask). The walk stops at either end; it does not wrap.
- **1–9** select or toggle the visible row at that position, including **I don't know** and **Other…**. Selecting does not submit; Enter submits. Digits also work from the side panel and floating plugin windows while the question is visible, unless the focused content uses them. Digits keep their normal meaning in text fields, drop-down lists, plugin answer lists, side questions and during composition; a focused switch, checkbox, radio button or slider does not use them. Space, arrows and Tab stay with the side panel or window that has focus.
- **Space** acts like clicking the walked row: toggles a multi-select option or
  picks a single-select option. Selecting Other focuses its input; Space on an
  already selected Other row deselects it without erasing its text.
- **←/→** adjust quiz confidence through its stops, except on **I don't know**.
- **Tab** toggles between the thinking field and walked (or first) answer row.
  Focus follows the arrow walk while in the rows. The confidence slider is not
  part of this cycle. **Shift+Tab** remains the thinking-level shortcut.
- Arrows and Space keep their text-editing meaning in typing fields; Alt/Ctrl/⌘
  combinations do not walk the dock. In Other, **Esc** leaves the input but
  keeps the answer selected.

Open text questions have no answer-row machine; their answer field uses the
submission conventions above.

## Pasting learner images

In the learner composer (Home, New session and an ongoing session) and in
native question and practice editors, paste PNG, JPEG, WebP or GIF clipboard
images with **⌘/Ctrl+V**. Remove an attachment with its thumbnail's X. A select
question's images accompany its thinking, not its selection. Accepted
submissions clear their captured attachments; unaccepted submissions keep
them for retry. Images require an image-capable model. Opening attachments
travel in memory to the new session with the opening message. If the browser
loads a new document instead, the composer keeps any opening text and asks
you to paste the images again; it does not send the incomplete message.
Unsent images are not saved on reload or restart. Side questions,
reading-thinking and plugin editors do not have this clipboard feature.
File-path attachment chips and drag-and-drop keep their existing behavior.

## Chains view

- **Alt+F** focuses the chains search while the view is open, rather than the
  graph search underneath it. **↓** from that field enters the first result;
  the other arrows retain their text-editing meaning there.
- **↑/↓** move between siblings in the current layer, skipping expanded
  descendants and stopping at either end without wrapping.
- **→** expands the highlighted row and enters its first child: folders →
  sources → chains → propositions. A leaf stays where it is.
- **←** returns to the parent and collapses that parent's contents. At the top
  level, it collapses the highlighted row if open.
- **Space** toggles the highlighted row's checkbox, where available. Ordinary
  browsing selects whole sources/folders; practice's Pick nodes also offers
  chain/proposition checkboxes. Text inputs retain normal Space behavior.
- Clicking blank space below the tree clears row focus/highlighting, not checked
  items. Creating a folder clears any search and focuses the new folder.
- The whole active row is highlighted and scrolled into view. This focus is
  separate from checkbox selection; navigation does not select graph nodes.
  Clicking a row establishes the navigation position. Rename inputs keep their
  normal text-editing arrow keys; foreground menus/dialogs take priority.

## Search and menus

- **Sessions search (Alt+Shift+F):** opens the sidebar if needed and focuses its
  search field. **↑/↓** walk the filtered sessions with wrap; **Enter** opens the
  walked row, or the first match if none was walked, then leaves the field.
  **Esc** leaves the field without clearing the query.
- **Model search menus:** focus stays in search. **↑/↓** walk filtered results
  without wrap; the first ↓ starts at the first result, the first ↑ at the last.
  **Enter** picks the walked result or the first result. Editing the query resets
  the walk. If no models match and **Refresh** is available,
  **↓** focuses that button, **Enter** activates it, and **↑** or activation
  returns focus to search. Menus without a search field instead move button focus
  with wrapping **↑/↓**, support **Home/End**, and use native **Enter** activation.
- **Find (Alt+F, Space+f, or `/`):** in the graph, focuses node search;
  with the chains view open, focuses that view's search instead. In a
  session, opens a literal, case-insensitive search of displayed session
  text, including offscreen scroll content but excluding hidden/collapsed
  content, draft fields, and embedded documents. **Enter / Shift+Enter** in
  the Find field move to the next/previous match with wrap; **n** / **N**
  do the same from outside the Find field while Find is open. **Esc**
  closes Find, clears highlights, and restores prior focus. Reopening
  retains the query and reading position within that session; changing
  sessions resets Find. A foreground menu/dialog takes priority.

## Maintainer entry points

The [registry](../src/core/keyboard.ts) defines defaults/persistence; the
[window dispatcher](../components/keyboard-shortcuts.tsx) routes registry actions.
[Panel focus](../components/panel-focus.ts) and
[keyboard scrolling](../components/key-scroll.ts) work on any element marked
`data-galileo-panel`.
Contextual behavior lives with its surface: question/practice docks, composer,
menus, Find, and [chains navigation](../components/chain-navigation.ts).
