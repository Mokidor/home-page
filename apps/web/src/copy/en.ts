/**
 * Beacon UI copy map — en (design doc §B.2).
 * Mirrors the zh-CN dictionary key-for-key. Typed as `Record<CopyKey, string>`
 * so the compiler fails the build if a key is missing or renamed on either side.
 */

import type { CopyKey } from "./zh-CN";

export const en: Record<CopyKey, string> = {
  "weather.title": "Weather & location",
  "weather.short": "Weather",
  "weather.feels": "Feels",
  "weather.failed": "Weather unavailable",
  "weather.retry": "Retry",
  "weather.find": "District, town, road or lat, lon",
  "weather.locate": "Use my location",
  "weather.noGps": "Location unavailable. Check permissions or search manually.",
  "weather.noMatch": "No results. Add a city or enter coordinates.",
  "weather.searchFailed": "Place search is unavailable. Please retry later.",
  "weather.source": "Provider",
  "weather.effects": "Weather effects",
  "weather.auto": "Live weather",
  "weather.off": "Off",
  "weather.clear": "Clear",
  "weather.cloudy": "Cloudy",
  "weather.rain": "Rain",
  "weather.snow": "Snow",
  "weather.fog": "Fog",
  "weather.storm": "Storm",
  "weather.precision": "Road-level location uses nearby weather data. Your preference stays in this browser.",
  "weather.needsKey": " (key required)",
  "home.focus": "Focus mode",
  "home.exitFocus": "Exit focus mode",
  "home.next": "Next wallpaper",
  "home.prev": "Previous wallpaper",
  "home.ridge": "Orbital Ridge",
  "home.fjord": "Aurora Bay",
  "home.sky": "Sky Citadel",
  "home.site": "Site wallpaper",
  "home.empty": "No public pages. Sign in to view your bookmarks.",
  "home.failed": "Unable to load the page",
  "home.command": "Quick access",
  "home.search": "Search the web…",
  "home.engines": "Switch search engine",
  "home.select": "Enter a search term",
  "wallpaper.mode.beacon": "Beacon landscapes",
  "wallpaper.apiHelp": "Use a 4K image, redirect or HTTPS API returning imageUrl, url or image. Resolution depends on the source.",
  // Edit mode
  "edit.toggle.edit": "Edit",
  "edit.toggle.done": "Done",
  "edit.toolbar.newPage": "New page",
  "edit.toolbar.editPage": "Edit page",
  "edit.toolbar.newGroup": "New group",
  "edit.toolbar.sortLinks": "Sort links",
  "edit.toolbar.sortGroups": "Sort groups",
  "edit.toolbar.sortPages": "Sort pages",
  "edit.toolbar.reorderTarget": "Reorder target",
  "edit.drag.loading": "Loading sorter…",
  "edit.panel.formAria": "Edit form",

  // Drag / sort affordances
  "drag.handle": "Drag to reorder",
  "drag.link": "Drag {name}",
  "drag.group": "Drag group {name}",
  "drag.page": "Drag page {name}",
  "drag.dropZone": "Drop links here",

  // Page form
  "form.name": "Name",
  "form.slug": "Slug (optional)",
  "form.slugPlaceholder": "Auto-generated from name",
  "form.privatePage": "Private page",
  "form.cancel": "Cancel",
  "form.savePage": "Save page",
  "form.addPage": "Add page",
  "form.delete": "Delete",

  // Group form
  "form.saveGroup": "Save group",
  "form.addGroup": "Add group",

  // Link form
  "form.title": "Title",
  "form.description": "Description",
  "form.size": "Size",
  "form.rarity": "Border effect",
  "form.rarityAuto": "Random",
  "form.rarity.N": "Frost",
  "form.rarity.R": "Sapphire",
  "form.rarity.SR": "Amethyst",
  "form.rarity.SSR": "Gold",
  "form.rarity.UR": "Prism",
  "form.saveLink": "Save link",
  "form.addLink": "Add link",

  // Confirm dialog
  "confirm.title": "Confirm deletion",
  "confirm.delete": "Delete",
  "confirm.cancel": "Cancel",
  "confirm.message": "Delete “{name}”? This action cannot be undone.",

  // Move buttons
  "move.up": "Move up",
  "move.down": "Move down",
  "move.upShort": "Up",
  "move.downShort": "Down",

  // Settings
  "settings.title": "Settings",
  "settings.open": "Open settings",
  "settings.close": "Close settings",
  "settings.themePreset": "Theme preset",
  "settings.colorScheme": "Color scheme",
  "settings.cardSize": "Card size",
  "settings.language": "Language",
  "settings.scheme.auto": "Auto",
  "settings.scheme.dark": "Dark",
  "settings.scheme.light": "Light",
  "settings.visitorMode": "Visitor mode",
  "settings.visitorAllow": "Allow read-only guest browsing",
  "settings.searchEngines": "Search engines",
  "settings.setDefault": "Set default",
  "settings.delete": "Delete",
  "settings.addEngine": "Add engine",
  "settings.engineName": "Name",
  "settings.engineUrl": "URL template",
  "settings.engineUrlHint":
    "Use {q} for the search term, e.g. https://github.com/search?q={q}",
  "settings.engineBang": "Bang shortcut (optional)",
  "settings.engineBangHint":
    "Without the \"!\" — enter gh to search with !gh your query",
  "settings.engineIcon": "Icon (optional)",
  "settings.engineIconHint":
    "Leave empty to fetch the site's own icon, or enter a Lucide name like Search",
  "settings.noBang": "No bang",
  "settings.isDefault": "(default)",
  "settings.failed": "Failed to load settings",
  "settings.enginesFailed": "Failed to load search engines",
  "settings.invalidEngine": "Invalid engine configuration",

  // Empty state
  "empty.noGroups":
    "No links on this page yet. Create a group to add your first bookmark.",
  "empty.hasGroupsAdmin": "No links yet. Use the + button on a group to add one.",
  "empty.hasGroupsGuest": "No links in these groups yet.",
  "empty.createGroup": "New group",

  // Cards
  "card.edit": "Edit {title}",
  "card.openLink": "Open link",
  "cardSize.label": "Card size",
  "cardSize.compact": "Compact",
  "cardSize.standard": "Standard",
  "cardSize.large": "Large",
  "cardSize.xl": "XL",
  "cardSize.reset": "Reset",

  // Tabs
  "tabs.ariaLabel": "Pages",
  "tabs.addPage": "New page",
  "tabs.editPage": "Edit page {name}",

  // Groups
  "group.edit": "Edit group {name}",
  "group.addLink": "Add link to {name}",
  "group.expand": "Expand group {name}",
  "group.collapse": "Collapse group {name}",

  // Page route
  "page.slugMissing": "Page “{slug}” not found; showing “{fallback}”.",

  // Search
  "search.placeholder": "Search",
  "search.engines": "Search engines",

  // Theme toggle (v3 §D)
  "theme.toLight": "Switch to light theme",
  "theme.toDark": "Switch to dark theme",

  // Greeting buckets
  "greeting.morning": "Good morning",
  "greeting.afternoon": "Good afternoon",
  "greeting.evening": "Good evening",
  "greeting.night": "Up late",

  // Login
  "login.title": "Administrator login",
  "login.password": "Password",
  "login.submit": "Log in",
  "login.pending": "Logging in…",
  "login.entry": "Log in",
  "login.failed": "Login failed",
  "login.wrongPassword": "Wrong password",
  "login.rateLimited": "Too many login attempts; try again later",
  "login.rateLimitedSeconds": "Too many login attempts; try again in {sec}s",

  // Setup wizard
  "setup.title": "Initialize Beacon",
  "setup.lead":
    "Set the administrator password, pick a theme preset, and decide whether guests can browse read-only.",
  "setup.password": "Administrator password",
  "setup.confirm": "Confirm password",
  "setup.confirmMismatch": "Passwords do not match",
  "setup.visitorMode": "Visitor mode (on by default)",
  "setup.submit": "Finish setup",
  "setup.pending": "Submitting…",
  "setup.failed": "Setup failed",
  "setup.loading": "Loading…",
  "setup.loadingWizard": "Loading wizard…",
  "setup.passwordMin": "Password must be at least {n} characters",
  "setup.passwordMax": "Password must be at most {n} characters",

  // Wallpaper section
  "wallpaper.title": "Wallpaper",
  "wallpaper.mode.none": "None",
  "wallpaper.mode.solid": "Solid",
  "wallpaper.mode.gradient": "Gradient",
  "wallpaper.mode.image": "Image",
  "wallpaper.mode.bing": "Bing daily",
  "wallpaper.mode.api": "Custom API",
  "wallpaper.color": "Color",
  "wallpaper.colorStart": "Start color",
  "wallpaper.colorEnd": "End color",
  "wallpaper.angle": "Angle ({angle})",
  "wallpaper.imageUrl": "Image URL",
  "wallpaper.dim": "Dim overlay ({dim})",
  "wallpaper.bingIndex": "Past days",
  "wallpaper.bingToday": "Today",
  "wallpaper.bingDaysAgo": "{n} days ago",
  "wallpaper.apiUrl": "API URL",
  "wallpaper.refreshHours": "Refresh interval (hours)",
  "wallpaper.ambient": "Ambient glow",
  "wallpaper.privacyImage":
    "Note: the browser loads the image directly, so the image host can see visitor IPs. HTTPS only.",
  "wallpaper.privacyBing":
    "Note: the server only fetches image metadata from Bing; the browser still loads the image directly (Bing can see visitor IPs).",
  "wallpaper.privacyApi":
    "Note: the server resolves the image URL from this API (HTTPS only, internal addresses rejected); the browser loads the image directly.",
  "wallpaper.save": "Save wallpaper",
  "wallpaper.saving": "Saving…",
  "wallpaper.saveFailed": "Save failed; please retry",
  "wallpaper.saved": "Wallpaper saved",

  // Data management section
  "data.title": "Data",
  "data.hint": "Export a backup before importing.",
  "data.export": "Export JSON",
  "data.exporting": "Exporting…",
  "data.import": "Import JSON",
  "data.importing": "Importing…",
  "data.exportFailed": "Export failed",
  "data.importFailed": "Import failed",
  "data.fileTooLarge": "File too large (10 MB max); trim it and retry",
  "data.parseFailed": "Failed to parse JSON; check the file format",
  "data.strategyMerge": "Merge (keep existing data)",
  "data.strategyReplace": "Replace (overwrite existing data)",
  "data.includeSettings":
    "Also import appearance settings (overwrites custom CSS, wallpaper, and theme preset)",
  "data.visitorModeHint":
    "Merge imports never change visitor mode; only replace applies the bundle's visitor mode.",
  "data.importSuccess": "Imported: {pages} pages, {groups} groups, {links} links",
  "data.confirmReplaceTitle": "Confirm replace",
  "data.confirmReplaceBody":
    "Replace will overwrite existing pages, groups, and links. Continue?",
  "data.confirmReplace": "Replace",
  "data.scopeLabel": "Export scope",
  "data.scopeFull": "Everything",
  "data.scopePage": "Current page only",

  // Command palette (v3 §F)
  "palette.aria": "Command palette",
  "palette.placeholder": "Type a command or search links…",
  "palette.empty": "No matches",
  "palette.goPage": "Go to page {name}",
  "palette.setPreset": "Theme preset: {name}",
  "palette.setLocale": "Language: {name}",
  "palette.setEngine": "Search engine: {name}",
  "palette.wallpaperBing": "Wallpaper: Bing daily",
  "palette.wallpaperNone": "Wallpaper: none",
  "palette.openLink": "Open {title}",

  // Custom theme CSS
  "css.title": "Custom CSS",
  "css.hint":
    "Custom CSS has the highest priority and can override any theme style. If a rule makes the UI unusable, add ?safecss to the URL to disable it temporarily.",
  "css.openEditor": "Open CSS editor",
  "css.loadingEditor": "Loading editor…",
  "css.editorAria": "Custom CSS editor",
  "css.storedLength": "{n} characters stored",
  "css.save": "Save",
  "css.saving": "Saving…",
  "css.saved": "Saved",
  "css.discard": "Discard changes",
  "css.export": "Export .css",
  "css.import": "Import .css",
  "css.imported": "File loaded — review, then save",
  "css.clear": "Clear custom CSS",
  "css.cleared": "Cleared",
  "css.close": "Collapse",
  "css.statusPreview": "Previewing (not saved yet)",
  "css.statusSaved": "Matches the saved stylesheet",
  "css.history": "History",
  "css.restore": "Restore",
  "css.restored": "Restored",
  "css.emptyRevision": "(empty)",
  "css.safeModeActive":
    "Safe mode: custom CSS is disabled for this page load. Remove ?safecss from the URL once it is fixed.",
  "css.errorTooLong": "CSS is too long ({detail})",
  "css.errorBraces": "Unbalanced braces — check that every { has a matching }",
  "css.errorFileTooLarge": "File too large (512 KB max)",
  "css.errorFileRead": "Could not read the file",

  // Hidden group vault
  "vault.badge": "Hidden group",
  "vault.count": "{n} links",
  "vault.addLink": "Add link",
  "vault.manage": "Manage",
  "vault.doneManage": "Done",
  "vault.lock": "Lock & hide",
  "vault.emptyAdmin": "No links in this hidden group yet. Add one below.",
  "vault.emptyGuest": "No links in this hidden group yet. Sign in as admin to manage links.",
  "vault.loading": "Opening hidden group…",

  // Settings: Hidden group vault
  "settings.vault": "Hidden Group Entry",
  "settings.vault.enable": "Enable search-bar passphrase entry",
  "settings.vault.statusCustom": "Custom passphrase",
  "settings.vault.statusDefault": "Default passphrase (888)",
  "settings.vault.linkCount": "{n} links saved",
  "settings.vault.groupName": "Hidden group name",
  "settings.vault.groupNamePlaceholder": "Private group",
  "settings.vault.passphrase": "Unlock passphrase",
  "settings.vault.passphrasePlaceholder": "Leave blank to keep current (default 888)",
  "settings.vault.save": "Save settings",
  "settings.vault.resetPassphrase": "Reset to default (888)",
  "settings.vault.saved": "Hidden group settings saved",
  "settings.vault.resetDone": "Reset to default passphrase (888)",
  "settings.vault.groupNameRequired": "Please enter a hidden group name",
  "settings.vault.hint":
    "Enter the passphrase in the home search bar and press Enter or click the search button to open the hidden group without searching. Stored server-side only.",
};

export default en;
