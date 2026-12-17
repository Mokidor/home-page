import type { z } from "zod";

import type { setupRequestSchema, loginRequestSchema, sessionResponseSchema, authSuccessResponseSchema } from "../schemas/auth.schema";
import type { bootstrapResponseSchema, healthResponseSchema } from "../schemas/bootstrap.schema";
import type {
  createEngineSchema,
  engineSchema,
  updateEngineSchema,
} from "../schemas/engine.schema";
import type {
  createGroupSchema,
  groupSchema,
  updateGroupSchema,
} from "../schemas/group.schema";
import type {
  createLinkSchema,
  linkSchema,
  updateLinkSchema,
} from "../schemas/link.schema";
import type {
  createPageSchema,
  pageSchema,
  updatePageSchema,
} from "../schemas/page.schema";
import type {
  reorderItemSchema,
  reorderRequestSchema,
  reorderResponseSchema,
} from "../schemas/reorder.schema";
import type {
  guestSettingsResponseSchema,
  settingsPutSchema,
  settingsResponseSchema,
} from "../schemas/settings.schema";
import type {
  ColorScheme,
  LinkIconType,
  LinkRarity,
  LinkSize,
  ReorderKind,
  SuggestKind,
  ThemePresetId,
} from "../schemas/common";

export type { ColorScheme, LinkIconType, LinkRarity, LinkSize, ReorderKind, SuggestKind, ThemePresetId };
export type { ErrorCode, ApiError } from "../errors";
export type { GuestSettingsKey, SettingsKey } from "../schemas/settings.schema";

// Pages
export type Page = z.infer<typeof pageSchema>;
export type CreatePageInput = z.infer<typeof createPageSchema>;
export type UpdatePageInput = z.infer<typeof updatePageSchema>;
export type PageResponse = Page;

// Groups
export type Group = z.infer<typeof groupSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;
export type GroupResponse = Group;

// Links
export type Link = z.infer<typeof linkSchema>;
export type CreateLinkInput = z.infer<typeof createLinkSchema>;
export type UpdateLinkInput = z.infer<typeof updateLinkSchema>;
export type LinkResponse = Link;

// Engines
export type Engine = z.infer<typeof engineSchema>;
export type CreateEngineInput = z.infer<typeof createEngineSchema>;
export type UpdateEngineInput = z.infer<typeof updateEngineSchema>;
export type EngineResponse = Engine;

// Settings
export type SettingsPutInput = z.infer<typeof settingsPutSchema>;
export type SettingsResponse = z.infer<typeof settingsResponseSchema>;
export type GuestSettingsResponse = z.infer<typeof guestSettingsResponseSchema>;

// Auth
export type SetupRequest = z.infer<typeof setupRequestSchema>;
export type LoginRequest = z.infer<typeof loginRequestSchema>;
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
export type AuthSuccessResponse = z.infer<typeof authSuccessResponseSchema>;

// Reorder
export type ReorderItem = z.infer<typeof reorderItemSchema>;
export type ReorderRequest = z.infer<typeof reorderRequestSchema>;
export type ReorderResponse = z.infer<typeof reorderResponseSchema>;

// Bootstrap / health
export type BootstrapResponse = z.infer<typeof bootstrapResponseSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;

// Wallpaper
export type {
  WallpaperConfig,
  WallpaperMode,
} from "../schemas/wallpaper.schema";

// Export / Import
export type {
  ExportBundle,
  ExportEngine,
  ExportGroup,
  ExportLink,
  ExportPage,
  ImportInclude,
  ImportRequest,
  ImportResponse,
  ImportStrategy,
} from "../schemas/export.schema";

// Theme (custom CSS revisions)
export type {
  CssRestoreResponse,
  CssRevision,
  CssRevisionList,
} from "../schemas/theme.schema";
