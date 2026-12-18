// Errors
export { ErrorCode, type ApiError } from "./errors";

// Common field schemas & helpers
export {
  colorSchemeSchema,
  DEFAULT_VAULT_GROUP_NAME,
  DEFAULT_VAULT_PASSPHRASE,
  generateSlugFromName,
  httpUrlSchema,
  idSchema,
  isHttpOrHttpsAbsoluteUrl,
  isValidUrlTemplate,
  linkIconTypeSchema,
  linkRaritySchema,
  linkSizeSchema,
  lucideIconNameSchema,
  positionSchema,
  reorderKindSchema,
  slugSchema,
  TMP_IMPORT_SLUG_PREFIX,
  VAULT_PAGE_SLUG,
  suggestKindSchema,
  themePresetIdSchema,
  timestampSchema,
  urlTemplateSchema,
} from "./schemas/common";

// Page
export {
  createPageSchema,
  pageResponseSchema,
  pageSchema,
  updatePageSchema,
} from "./schemas/page.schema";

// Group
export {
  createGroupSchema,
  groupResponseSchema,
  groupSchema,
  updateGroupSchema,
} from "./schemas/group.schema";

// Link
export {
  createLinkSchema,
  linkIconTypeFieldSchema,
  linkRarityFieldSchema,
  linkResponseSchema,
  linkSchema,
  linkSizeFieldSchema,
  linkUrlFieldSchema,
  updateLinkSchema,
} from "./schemas/link.schema";

// Engine
export {
  bangTokenSchema,
  createEngineSchema,
  engineResponseSchema,
  engineSchema,
  engineUrlTemplateFieldSchema,
  updateEngineSchema,
} from "./schemas/engine.schema";

// Theme (custom CSS revisions)
export {
  CSS_REVISION_LIMIT,
  CSS_REVISION_PREVIEW_CHARS,
  cssPreview,
  cssRestoreResponseSchema,
  cssRevisionListSchema,
  cssRevisionSchema,
  revisionIdsToPrune,
} from "./schemas/theme.schema";

// Settings
export {
  GUEST_SETTINGS_KEYS,
  GUEST_SETTINGS_KEY_SET,
  SERVER_SETTINGS_KEYS,
  SETTINGS_KEYS,
  SETTINGS_KEY_SET,
  SETTINGS_WRITABLE_KEYS,
  SETTINGS_WRITABLE_KEY_SET,
  guestSettingsKeySchema,
  guestSettingsResponseSchema,
  settingsKeySchema,
  settingsPutSchema,
  settingsResponseSchema,
  settingsValueSchemas,
} from "./schemas/settings.schema";

export * from "./schemas/weather.schema";
export * from "./schemas/vault.schema";

// Wallpaper
export {
  cssColorSubsetSchema,
  isHttpsAbsoluteUrl,
  normalizeWallpaper,
  wallpaperConfigSchema,
  wallpaperImageUrlSchema,
  wallpaperModeSchema,
} from "./schemas/wallpaper.schema";

// Export / Import
export {
  APP_VERSION,
  EXPORT_FORMAT,
  EXPORT_SCHEMA_VERSION,
  IMPORT_SOFT_LIMITS,
  exportBundleSchema,
  exportEngineSchema,
  exportGroupSchema,
  exportLinkSchema,
  exportPageSchema,
  importIncludeSchema,
  importRequestSchema,
  importResponseSchema,
  importStrategySchema,
  normalizeEngineDefaults,
} from "./schemas/export.schema";

// Auth
export {
  authSuccessResponseSchema,
  loginRequestSchema,
  sessionResponseSchema,
  setupRequestSchema,
} from "./schemas/auth.schema";

// Reorder
export {
  reorderItemSchema,
  reorderRequestSchema,
  reorderResponseSchema,
} from "./schemas/reorder.schema";

// Bootstrap / health
export {
  bootstrapResponseSchema,
  healthResponseSchema,
} from "./schemas/bootstrap.schema";

// Types
export type * from "./types/index";
