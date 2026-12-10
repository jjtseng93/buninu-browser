// UI Events code names from Chromium ui/events/keycodes/dom/dom_code_data.inc.
// Copyright 2013 The Chromium Authors, BSD-3-Clause; see LICENSES/chromium-keyboard-codes.txt.
export const keyboardCodes = new Set(`
Hyper Super FnLock Suspend Resume Turbo Sleep WakeUp Fn DisplayToggleIntExt KeyA KeyB KeyC KeyD KeyE KeyF
KeyG KeyH KeyI KeyJ KeyK KeyL KeyM KeyN KeyO KeyP KeyQ KeyR KeyS KeyT KeyU KeyV KeyW KeyX KeyY KeyZ
Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Enter Escape Backspace Tab Space
Minus Equal BracketLeft BracketRight Backslash Semicolon Quote Backquote Comma Period Slash CapsLock F1
F2 F3 F4 F5 F6 F7 F8 F9 F10 F11 F12 PrintScreen ScrollLock Pause Insert Home PageUp Delete End PageDown
ArrowRight ArrowLeft ArrowDown ArrowUp NumLock NumpadDivide NumpadMultiply NumpadSubtract NumpadAdd
NumpadEnter Numpad1 Numpad2 Numpad3 Numpad4 Numpad5 Numpad6 Numpad7 Numpad8 Numpad9 Numpad0 NumpadDecimal
IntlBackslash ContextMenu Power NumpadEqual F13 F14 F15 F16 F17 F18 F19 F20 F21 F22 F23 F24 Open Help
Select Again Undo Cut Copy Paste Find AudioVolumeMute AudioVolumeUp AudioVolumeDown NumpadComma IntlRo
KanaMode IntlYen Convert NonConvert Lang1 Lang2 Lang3 Lang4 Lang5 Abort Props NumpadParenLeft
NumpadParenRight NumpadBackspace NumpadMemoryStore NumpadMemoryRecall NumpadMemoryClear NumpadMemoryAdd
NumpadMemorySubtract NumpadClear NumpadClearEntry ControlLeft ShiftLeft AltLeft MetaLeft ControlRight
ShiftRight AltRight MetaRight BrightnessUp BrightnessDown MediaPlay MediaPause MediaRecord
MediaFastForward MediaRewind MediaTrackNext MediaTrackPrevious MediaStop Eject MediaPlayPause MediaSelect
LaunchMail LaunchApp2 LaunchApp1 LaunchControlPanel SelectTask LaunchScreenSaver LaunchAssistant
BrowserSearch BrowserHome BrowserBack BrowserForward BrowserStop BrowserRefresh BrowserFavorites
ZoomToggle MailReply MailForward MailSend KeyboardLayoutSelect ShowAllWindows
`.trim().split(/\s+/));
