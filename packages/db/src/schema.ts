import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const pages = sqliteTable("pages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  isPrivate: integer("is_private").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const groups = sqliteTable("groups", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pageId: integer("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  collapsed: integer("collapsed").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const links = sqliteTable("links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  groupId: integer("group_id")
    .notNull()
    .references(() => groups.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  url: text("url").notNull(),
  description: text("description"),
  iconType: text("icon_type").notNull().default("favicon"),
  iconValue: text("icon_value"),
  accent: text("accent"),
  size: text("size").notNull().default("1x"),
  rarity: text("rarity"),
  position: integer("position").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const engines = sqliteTable("engines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  urlTemplate: text("url_template").notNull(),
  bang: text("bang").unique(),
  suggestKind: text("suggest_kind"),
  icon: text("icon"),
  position: integer("position").notNull().default(0),
  isDefault: integer("is_default").notNull().default(0),
});

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const cssRevisions = sqliteTable("css_revisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  css: text("css").notNull(),
  createdAt: integer("created_at").notNull(),
});

export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  createdAt: integer("created_at").notNull(),
  expiresAt: integer("expires_at").notNull(),
});

export const loginAttempts = sqliteTable("login_attempts", {
  ip: text("ip").primaryKey(),
  failCount: integer("fail_count").notNull(),
  lockedUntil: integer("locked_until"),
});
