# Stage 7 — Windows Desktop Adapter

**Status: IMPLEMENTED LOCALLY / LIVE ACCEPTANCE PENDING.** This document defines the dedicated interactive-session adapter. It does not authorize hidden monitoring, secure-desktop interaction, elevation or persistence.

## Purpose and boundary

Provide typed, request-scoped access to the current user's interactive Windows desktop from the Zone MCP Host. The Host must run in a non-zero interactive session and on the ordinary `Default` input desktop. If the session is disconnected, locked, switched to Winlogon/UAC secure desktop, or otherwise unavailable, calls fail closed with `DESKTOP_NOT_INTERACTIVE`. The adapter never attempts to switch desktops or bypass Windows security.

All calls execute under the Host account and token. Windows ACL/UAC and foreground-window restrictions remain authoritative. No service, scheduled task, startup persistence, background agent, keyboard hook, keylogger, screen polling or durable input queue is permitted.

## Tool surface

| Tool | Contract |
|---|---|
| `desktop_monitors` | Enumerate attached displays: stable device name, primary flag, physical bounds and work area. |
| `desktop_windows` | Enumerate visible top-level windows in the Host session; bounded to 100. Return HWND, PID, process name, process creation identity, title and bounds. Do not return command lines. |
| `desktop_screenshot` | Capture one selected monitor (primary by default), downscale to a bounded image, return image content plus metadata. No background capture or file retention. |
| `desktop_window_focus` | Restore and focus an exact HWND only after revalidating HWND + PID + process creation identity and session. |
| `desktop_window_control` | Minimize, maximize, restore or post WM_CLOSE to an exact revalidated window. No force termination. |
| `desktop_mouse` | Request-scoped move, click, drag and scroll using physical virtual-desktop coordinates. Bound coordinates to attached display bounds and validate the active desktop before input. |
| `desktop_keyboard` | Request-scoped key press, bounded hold, chord and Unicode text entry. No key-state monitoring or capture. Chords always release keys in reverse order in a finally path. No persistent key-down state. |

## Input bounds

- One input operation per call; no macros, loops, scripts, recurring actions or background sequences.
- Mouse coordinates must be inside the current virtual desktop; click count 1–2; scroll delta bounded to ±1200.
- Keyboard text is capped at 4,000 UTF-16 code units. Chords are limited to four allowlisted keys. Holds are capped at 1,000 ms.
- Reject Windows-key chords and secure-attention sequences. Do not offer Ctrl+Alt+Delete, Win+L, or other lock/secure-desktop shortcuts.
- Key names are a documented allowlist (letters, digits, navigation/editing keys, modifiers and F1–F12); arbitrary virtual-key codes are not accepted.
- Before input, revalidate active session and default input desktop. When a target window is supplied, revalidate its process identity and session before focusing it.

## Safety and privacy

- No keyboard hooks, raw input listeners, clipboard reads, password extraction, hidden surveillance or screen recording.
- Screenshots are returned only in response to an explicit tool call, are bounded in resolution/encoding, and are not written to disk by the adapter.
- Do not interact with UAC consent UI, Winlogon, lock screen, credential providers or other secure desktops.
- Do not attempt to bypass UIPI/integrity-level restrictions. A blocked foreground/focus/input operation returns a stable error.
- No raw screenshot bytes, typed text, window titles or full tool arguments in logs. Audit metadata may include tool name, outcome, duration and bounded non-sensitive identifiers.
- Desktop capability status is true only when the desktop adapter is registered on Windows; runtime availability is checked per call.

## Acceptance

1. Unit tests cover schema bounds, key allowlists, prohibited chords, coordinate validation and stable error mapping without sending real user input.
2. Typecheck, build, full regression and MCP SDK smoke pass with all desktop tools registered.
3. Live read-only calls verify monitor discovery, window enumeration and screenshot image delivery through the running Host.
4. Live input acceptance uses a disposable, explicitly launched test window; confirms focus, mouse, keyboard and window-close behavior without touching existing user documents or saving test content.
5. Negative live checks verify Session 0/secure-desktop denial and stale HWND/process identity rejection where safely testable.
6. Refresh the ChatGPT MCP registry and invoke every Stage 7 tool through the Secure MCP Tunnel before marking the stage accepted.

No claim of acceptance is made until all applicable checks above have evidence.

## Implementation notes

The seven tools are registered by `src/desktop.ts`. Native operations run in a short-lived PowerShell child using Windows Forms and User32 P/Invoke; no persistent helper process is installed. The helper checks the Host process session, `SystemInformation.UserInteractive`, and the name of the input desktop returned by `OpenInputDesktop` before each operation. Only `Default` is accepted.

Screenshots use `Graphics.CopyFromScreen`, scale to the requested bound, encode JPEG in memory and return MCP image content. Window identities are revalidated before each focus/control action. Mouse uses the physical virtual-screen rectangle and one bounded action. Keyboard uses an explicit virtual-key allowlist and SendInput Unicode input; key-down operations always release in a finally block. The implementation exposes no key-state query or hooks.

Local evidence so far: TypeScript typecheck and build passed; 4 desktop unit tests passed; SDK smoke listed 58 tools and verified monitor enumeration, window enumeration, JPEG screenshot content and rejection of Ctrl+Alt+Delete. A direct native-helper check also confirmed monitor discovery and 640×360 screenshot encoding. The Secure Tunnel live acceptance and disposable-window input tests remain pending.
