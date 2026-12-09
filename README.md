# Popup as Tab

Popup as Tab converts popup windows into regular tabs in your current browser window.

## Features

- Automatically convert popup windows into regular tabs.
- Add converted tabs to the opener’s tab group when applicable.
- Add exclusions for websites, specific pages, or wildcard URL patterns that should remain as popup windows.
- Configure where converted popups and new tabs appear. Converted popups can stay in their original order or appear next to the opener, while new tabs can open next to the current tab or in the browser’s default position.
- With New tab position set to Beside current, press `Alt+T` to open and activate a new tab at the far right of the current window. The shortcut is inactive with Browser default.
- Restore a converted tab to a popup window with `Alt+P` or `Restore popup window` in the extension menu. The popup uses its original size and position when available.

## Permissions

- `alarms`: clears temporary diagnostic badges after a set time, even if the service worker restarts.
- Extension management tabs and embedded options follow **New tab position** by default. For standalone options tabs, click **Allow detection of standalone options pages** in the popup to grant the optional `management` permission.
- `storage`: saves the enabled state, placement preferences, exclusion rules, diagnostics, and session state.
- `tabs`: identifies, reads, moves, orders, activates, and groups popup and New Tab pages.

## Support

https://ko-fi.com/coffee320ml
