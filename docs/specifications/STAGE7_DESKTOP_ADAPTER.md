# Stage 7 — Windows Desktop Adapter

**Status: LIVE ACCEPTED (2026-12-06), with Windows foreground restrictions documented.** This document defines the dedicated interactive-session adapter. It does not authorize hidden monitoring, secure-desktop interaction, elevation or persistence.

## Purpose and boundary

Provide typed, request-scoped access to the current user's interactive Windows desktop from the RCommander Host. The Host must run in a non-zero interactive session and on the ordinary `Default` input desktop. If the session is disconnected, locked, switched to Winlogon/UAC secure desktop, or otherwise unavailable, calls fail closed with `DESKTOP_NOT_INTERACTIVE`. The adapter never attempts to switch desktops or bypass Windows security.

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

The focus call reports `focused: false` with `FOCUS_DENIED` and bounded foreground diagnostics when Windows rejects the request or the target does not become the foreground window. Diagnostics include only target/foreground HWND and PID plus the `SetForegroundWindow` return value; they do not include window titles or user content. The adapter does not use `AttachThreadInput`, synthetic input, or other foreground-lock workarounds.

A user-initiated `Alt+Tab` chord may be used to bring a known disposable test window to the foreground. This chord is not treated as proof of focus: the caller must then verify the exact target HWND/PID through `desktop_window_focus` and send text only after the returned foreground HWND/PID match the target. No automatic text fallback is permitted after a focus failure.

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

**Accepted for the implemented Stage 7 scope.** Evidence recorded on 2026-12-06:

1. Local validation: `npm run check` completed with exit code 0; TypeScript typecheck and build passed; full regression passed (23 test files, 152 tests passed, 3 skipped, 0 failed); 58-tool MCP SDK smoke passed.
2. Live Secure MCP Tunnel: Host reported version `0.2.0`, desktop capability enabled and all 58 tools registered. All seven `desktop_*` tools were invoked. Monitor discovery, window enumeration, JPEG screenshot delivery, mouse movement, window restore/close controls and prohibited Ctrl+Alt+Delete rejection were verified.
3. Disposable-window focus and Unicode input: a separately launched Notepad++ test instance was manually activated with `Alt+Tab`; the focus call then returned `focused: true` and matching target/foreground HWND and PID. Only after that verification, the adapter sent a 57-character Unicode test string. The window title gained the unsaved-document marker. A second `Alt+Tab` + exact focus verification + Unicode marker sequence also succeeded. The test document was left unsaved for user inspection; no existing user document was targeted or saved.
4. Foreground caveat: programmatic focus alone was denied in earlier attempts while Chrome was foreground. The adapter now reports bounded foreground diagnostics and does not bypass Windows foreground restrictions. User-initiated activation followed by explicit foreground verification is the validated workflow.
5. The negative Ctrl+Alt+Delete guard was verified live. Session 0/secure-desktop transitions and live stale-HWND rejection were not forced against the user's active desktop; those remain covered by fail-closed design/unit-level validation rather than destructive live tests.

Stage 7 is accepted. Stage 6 — Windows Launcher has not been started by this acceptance record.

## Implementation notes

The seven tools are registered by `src/desktop.ts`. Native operations run in a short-lived PowerShell child using Windows Forms and User32 P/Invoke; no persistent helper process is installed. The helper checks the Host process session, `SystemInformation.UserInteractive`, and the name of the input desktop returned by `OpenInputDesktop` before each operation. Only `Default` is accepted.

Screenshots use `Graphics.CopyFromScreen`, scale to the requested bound, encode JPEG in memory and return MCP image content. Window identities are revalidated before each focus/control action. Mouse uses the physical virtual-screen rectangle and one bounded action. Keyboard uses an explicit virtual-key allowlist and SendInput Unicode input; key-down operations always release in a finally block. The implementation exposes no key-state query or hooks.
