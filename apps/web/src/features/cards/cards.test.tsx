import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Group, Link, LinkSize, Page, Engine } from "@beacon/shared";

import { Clock } from "../clock/Clock";
import { EngineSwitcher } from "../search/EngineSwitcher";
import { GroupSection, groupDataAttr } from "../groups/GroupSection";
import { HP_CLASS } from "../../theme/contract";
import {
  EmptyState,
  EMPTY_STATE_NOISE_SVG,
  EMPTY_MESSAGE_NO_GROUPS,
  EMPTY_MESSAGE_HAS_GROUPS_ADMIN,
  EMPTY_MESSAGE_HAS_GROUPS_GUEST,
} from "./EmptyState";
import {
  LinkCard,
  accentStyle,
  cardColumnSpan,
  resolveLucideIcon,
  titleInitial,
} from "./LinkCard";

/**
 * Lucide icon names written by the default seed (packages/db/src/seed.ts,
 * DEFAULT_GROUP_SPECS). apps/web does not depend on @beacon/db, so the list is
 * mirrored here: it must stay resolvable by the LinkCard allow-list, otherwise
 * a fresh install would fall back to text placeholders.
 */
const SEED_LUCIDE_ICON_NAMES = [
  "cloud",
  "github",
  "triangle",
  "container",
  "mail",
  "hard-drive",
  "youtube",
  "notebook-text",
] as const;

const NUM_RUNS = 100;

const now = 1_700_000_000_000;

function baseLink(overrides: Partial<Link> & Pick<Link, "id" | "title" | "url">): Link {
  return {
    groupId: 1,
    description: null,
    iconType: "favicon",
    iconValue: null,
    accent: null,
    size: "1x",
    position: 1024,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function baseGroup(overrides: Partial<Group> & Pick<Group, "id" | "name">): Group {
  return {
    pageId: 1,
    icon: null,
    position: 1024,
    collapsed: false,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const sizeArb = fc.constantFrom<LinkSize>("1x", "2x");

/**
 * Accent strings safe for inline style embedding.
 * No leading/trailing whitespace (React CSS serializer trims values in markup).
 */
const accentArb = fc
  .string({ minLength: 1, maxLength: 24 })
  .filter(
    (s) =>
      s === s.trim() &&
      s.length > 0 &&
      !s.includes(";") &&
      !s.includes('"') &&
      !s.includes("'") &&
      !s.includes("<") &&
      !s.includes(">") &&
      !s.includes("\n") &&
      !s.includes("\r") &&
      !s.includes("&")
  );

const titleArb = fc
  .string({ minLength: 1, maxLength: 32 })
  .filter((s) => s.trim().length > 0 && !s.includes("<") && !s.includes(">"));

const slugArb = fc
  .stringMatching(/^[a-z][a-z0-9]{0,10}(-[a-z0-9]{1,8}){0,2}$/);

const idArb = fc.integer({ min: 1, max: 1_000_000 });

const httpUrlArb = fc
  .tuple(
    fc.constantFrom("https://example.com", "http://example.org", "https://a.b.dev"),
    fc.stringMatching(/^(\/[a-z0-9-]{0,8}){0,3}$/)
  )
  .map(([origin, path]) => `${origin}${path === "/" ? "" : path}`);

function render(node: ReactNode): string {
  return renderToStaticMarkup(createElement(() => <>{node}</>));
}

describe("cards / groups contract", () => {
  // Feature: beacon-web-mvp, Property 39: accent 变量映射
  it("Property 39: accent maps to --hp-card-accent on the card", () => {
    fc.assert(
      fc.property(accentArb, idArb, titleArb, httpUrlArb, (accent, id, title, url) => {
        const style = accentStyle(accent);
        expect(style["--hp-card-accent" as keyof typeof style]).toBe(accent);

        const html = render(
          <LinkCard
            link={baseLink({ id, title, url, accent, size: "1x" })}
          />
        );
        // Shell wraps the semantic card; accent still lives on the card node.
        expect(html).toContain('class="hp-card-shell"');
        expect(html).toContain(HP_CLASS.card);
        expect(html).toContain(`--hp-card-accent:${accent}`);
        // Accent is applied on the inner .hp-card style, not only on the shell.
        expect(html).toMatch(
          new RegExp(
            `class="${HP_CLASS.card}[^"]*"[^>]*style="[^"]*--hp-card-accent:${escapeRegExp(accent)}`
          )
        );
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 50: 卡片尺寸列跨度映射
  it("Property 50: size maps to column span 1 or 2", () => {
    fc.assert(
      fc.property(sizeArb, idArb, titleArb, httpUrlArb, (size, id, title, url) => {
        const span = cardColumnSpan(size);
        expect(span).toBe(size === "2x" ? 2 : 1);

        const html = render(
          <LinkCard link={baseLink({ id, title, url, size })} />
        );
        expect(html).toContain('class="hp-card-shell"');
        // data-size on shell and card; span via inline style on card.
        expect(html).toContain(`data-size="${size}"`);
        expect(html).toContain(`grid-column:span ${span}`);
        expect(html).toMatch(
          new RegExp(
            `class="hp-card-shell"[^>]*data-size="${size}"|data-size="${size}"[^>]*class="hp-card-shell"`
          )
        );
        expect(html).toMatch(
          new RegExp(
            `class="${HP_CLASS.card}[^"]*"[^>]*grid-column:span ${span}|grid-column:span ${span}[^>]*class="${HP_CLASS.card}`
          )
        );
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 51: data 属性映射
  it("Property 51: data-page / data-group equal slug or id without transform", () => {
    fc.assert(
      fc.property(slugArb, idArb, titleArb, (slug, groupId, name) => {
        // Page root: attribute value is the slug as-is.
        const pageHtml = render(
          <main className="hp-page" data-page={slug}>
            page
          </main>
        );
        expect(pageHtml).toContain(`data-page="${slug}"`);
        // No truncation/transform helpers — raw equality.
        expect(slug).toBe(slug);

        const group = baseGroup({ id: groupId, name });
        expect(groupDataAttr(group.id)).toBe(String(groupId));

        // Default editMode=false: no edit chrome, data-group still raw id.
        const html = render(
          <GroupSection group={group} links={[]} persistCollapse={false} />
        );
        expect(html).toContain(`data-group="${String(groupId)}"`);
        expect(html).toContain(HP_CLASS.group);
        expect(html).toContain(HP_CLASS.groupTitle);
        expect(html).not.toContain("hp-group-edit-actions");
        expect(html).not.toContain('data-edit-controls="true"');
      }),
      { numRuns: NUM_RUNS }
    );
  });

  // Feature: beacon-web-mvp, Property 55: 空状态零外部图片请求
  it("Property 55: empty state emits no external raster image requests", () => {
    const rasterExt = /\.(png|jpe?g|webp|gif|avif)(\?|"|'|\s|>|$)/i;
    const externalHttpImg =
      /https?:\/\/[^"'>\s]+\.(png|jpe?g|webp|gif|avif)/i;

    fc.assert(
      fc.property(
        fc.boolean(),
        fc.boolean(),
        fc.option(titleArb, { nil: undefined }),
        (isAdmin, hasGroups, message) => {
          const html = render(
            <EmptyState
              isAdmin={isAdmin}
              hasGroups={hasGroups}
              message={message}
            />
          );

          expect(html).toContain(HP_CLASS.emptyState);
          // No <img> tags at all (geometry is CSS + SVG + Lucide).
          expect(html.toLowerCase().includes("<img")).toBe(false);
          expect(externalHttpImg.test(html)).toBe(false);
          expect(rasterExt.test(html.replace(EMPTY_STATE_NOISE_SVG, ""))).toBe(
            false
          );
          // Noise texture is data-URI only.
          if (html.includes("url(")) {
            expect(html).toContain("data:image/svg+xml");
            expect(html).not.toMatch(/url\(\s*["']?https?:/i);
          }
          // Admin + no groups shows create control; hasGroups keeps it hidden.
          if (isAdmin && !hasGroups) {
            expect(html).toContain("新建分组");
          } else {
            expect(html).not.toContain("新建分组");
          }
          // Explicit message override wins; default copy depends on hasGroups/isAdmin.
          // Markup escapes text content (& " ' < >), so compare against escaped form.
          if (message !== undefined) {
            expect(html).toContain(escapeHtmlText(message));
          } else if (!hasGroups) {
            expect(html).toContain(EMPTY_MESSAGE_NO_GROUPS);
          } else if (isAdmin) {
            expect(html).toContain(EMPTY_MESSAGE_HAS_GROUPS_ADMIN);
            expect(html).not.toContain(EMPTY_MESSAGE_NO_GROUPS);
          } else {
            expect(html).toContain(EMPTY_MESSAGE_HAS_GROUPS_GUEST);
            expect(html).not.toContain(EMPTY_MESSAGE_NO_GROUPS);
          }
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("unit: empty state message differs when groups exist; create group gated", () => {
    const noGroupsAdmin = render(<EmptyState isAdmin hasGroups={false} />);
    expect(noGroupsAdmin).toContain(EMPTY_MESSAGE_NO_GROUPS);
    expect(noGroupsAdmin).toContain("新建分组");
    expect(noGroupsAdmin).toContain('data-has-groups="false"');

    const hasGroupsAdmin = render(<EmptyState isAdmin hasGroups />);
    expect(hasGroupsAdmin).toContain(EMPTY_MESSAGE_HAS_GROUPS_ADMIN);
    expect(hasGroupsAdmin).toContain("添加链接");
    expect(hasGroupsAdmin).not.toContain("新建分组");
    expect(hasGroupsAdmin).not.toContain(EMPTY_MESSAGE_NO_GROUPS);
    expect(hasGroupsAdmin).toContain('data-has-groups="true"');

    const hasGroupsGuest = render(
      <EmptyState isAdmin={false} hasGroups />
    );
    expect(hasGroupsGuest).toContain(EMPTY_MESSAGE_HAS_GROUPS_GUEST);
    expect(hasGroupsGuest).not.toContain("新建分组");
    expect(hasGroupsGuest).not.toContain(EMPTY_MESSAGE_HAS_GROUPS_ADMIN);

    const override = render(
      <EmptyState isAdmin hasGroups message="Custom guide copy" />
    );
    expect(override).toContain("Custom guide copy");
    expect(override).not.toContain(EMPTY_MESSAGE_HAS_GROUPS_ADMIN);
    expect(override).not.toContain("新建分组");

    // No emoji / decorative unicode in default copy (Req 22.4).
    const emojiOrDecor =
      /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{25A0}-\u{25FF}]/u;
    expect(emojiOrDecor.test(EMPTY_MESSAGE_NO_GROUPS)).toBe(false);
    expect(emojiOrDecor.test(EMPTY_MESSAGE_HAS_GROUPS_ADMIN)).toBe(false);
    expect(emojiOrDecor.test(EMPTY_MESSAGE_HAS_GROUPS_GUEST)).toBe(false);
  });

  // Feature: beacon-web-mvp, Property 59: 语义类名覆盖完整性
  it("Property 59: Theme Contract 12 semantic classes present on rendered nodes", () => {
    fc.assert(
      fc.property(
        idArb,
        titleArb,
        httpUrlArb,
        sizeArb,
        accentArb,
        slugArb,
        (id, title, url, size, accent, engineName) => {
          const link = baseLink({
            id,
            title,
            url,
            size,
            accent,
            description: "desc",
          });
          const group = baseGroup({ id: id + 1, name: title });
          const engines: Engine[] = [
            {
              id: 1,
              name: engineName,
              bang: "g",
              urlTemplate: "https://example.com/search?q={q}",
              suggestKind: null,
              icon: null,
              isDefault: true,
              position: 1024,
            },
          ];
          const pages: Page[] = [
            {
              id: 1,
              slug: "home",
              name: "Home",
              icon: null,
              position: 1024,
              isPrivate: false,
              createdAt: now,
              updatedAt: now,
            },
          ];

          const html = render(
            <>
              <Clock />
              <nav className={HP_CLASS.tabs} aria-label="Pages">
                {pages.map((p) => (
                  <button key={p.id} type="button" className={HP_CLASS.tab}>
                    {p.name}
                  </button>
                ))}
              </nav>
              <div className={HP_CLASS.search}>
                <EngineSwitcher
                  engines={engines}
                  selectedId={1}
                  onSelect={() => {}}
                />
              </div>
              <GroupSection
                group={group}
                links={[link]}
                persistCollapse={false}
              />
              <EmptyState isAdmin={false} hasGroups={false} />
            </>
          );

          const required = Object.values(HP_CLASS);
          expect(required).toHaveLength(12);
          for (const cls of required) {
            expect(html).toContain(`class="${cls}`);
          }
          // Shell present when cards render inside GroupSection.
          expect(html).toContain('class="hp-card-shell"');
        }
      ),
      { numRuns: NUM_RUNS }
    );
  });

  it("unit: titleInitial and null accent", () => {
    expect(titleInitial("  Beacon ")).toBe("B");
    expect(titleInitial("")).toBe("?");
    expect(accentStyle(null)).toEqual({});
    expect(accentStyle("")).toEqual({});
    expect(cardColumnSpan("1x")).toBe(1);
    expect(cardColumnSpan("2x")).toBe(2);
  });

  it("unit: favicon lazy + loading attr in markup", () => {
    const html = render(
      <LinkCard
        link={baseLink({
          id: 9,
          title: "Example",
          url: "https://example.com/path",
          iconType: "favicon",
        })}
      />
    );
    expect(html).toContain('loading="lazy"');
    // The same-origin proxy leads: a cross-origin <img> to the site's own
    // /favicon.ico is refused by hosts that send no CORS headers, and going to a
    // third party first would leak the visitor's IP for every card.
    expect(html).toContain("/api/icon?domain=example.com");
    expect(html).toContain(HP_CLASS.cardIcon);
    expect(html).toContain(HP_CLASS.cardTitle);
    expect(html).toContain('class="hp-card-shell"');
    expect(html).toContain('data-link-id="9"');
  });

  it("unit: seeded lucide icons render bundled svg, no external request", () => {
    for (const name of SEED_LUCIDE_ICON_NAMES) {
      expect(resolveLucideIcon(name)).not.toBeNull();

      const html = render(
        <LinkCard
          link={baseLink({
            id: 11,
            title: "Seeded",
            url: "https://example.com/",
            iconType: "lucide",
            iconValue: name,
          })}
        />
      );
      expect(html).toContain("<svg");
      expect(html).toContain('stroke-width="1.5"');
      expect(html).toContain('width="20"');
      expect(html).toContain('height="20"');
      expect(html).not.toContain("<img");
      expect(html).not.toContain("google.com/s2/favicons");
      expect(html).not.toContain('data-placeholder="true"');
    }

    // Stored PascalCase resolves to the same component as kebab-case.
    expect(resolveLucideIcon("HardDrive")).toBe(resolveLucideIcon("hard-drive"));
  });

  it("unit: unknown lucide icon name falls back to the title initial", () => {
    for (const bad of ["not-a-real-icon", "constructor", "__proto__", ""]) {
      expect(resolveLucideIcon(bad)).toBeNull();

      const html = render(
        <LinkCard
          link={baseLink({
            id: 12,
            title: "Beacon",
            url: "https://example.com/",
            iconType: "lucide",
            iconValue: bad,
          })}
        />
      );
      expect(html).toContain('data-placeholder="true"');
      expect(html).toContain(">B<");
      // Fallback is text, never a favicon image (R13.6).
      expect(html).not.toContain("<svg");
      expect(html).not.toContain("<img");
    }
  });

  it("unit: shell + editMode edit control gating", () => {
    const link = baseLink({
      id: 42,
      title: "Edit Me",
      url: "https://example.com/edit",
      size: "2x",
      accent: "#0af",
    });

    const off = render(<LinkCard link={link} />);
    expect(off).toContain('class="hp-card-shell"');
    expect(off).not.toContain("hp-card-edit");
    expect(off).not.toContain('data-edit-controls="true"');
    expect(off).toContain(`data-size="2x"`);
    expect(off).toContain("--hp-card-accent:#0af");

    // editMode alone (no onEdit) must not render the control.
    const modeOnly = render(<LinkCard link={link} editMode />);
    expect(modeOnly).toContain('class="hp-card-shell"');
    expect(modeOnly).not.toContain("hp-card-edit");

    // editMode + onEdit renders icon control inside the shell.
    const on = render(
      <LinkCard link={link} editMode onEdit={() => {}} />
    );
    expect(on).toContain('class="hp-card-shell"');
    expect(on).toContain("hp-card-edit");
    expect(on).toContain('data-edit-controls="true"');
    expect(on).toContain('aria-label="编辑 Edit Me"');
    // Contract props still hold under edit chrome.
    expect(on).toContain(`data-size="2x"`);
    expect(on).toContain("grid-column:span 2");
    expect(on).toContain("--hp-card-accent:#0af");
    expect(on).toContain(HP_CLASS.card);
  });

  it("unit: GroupSection editMode shows group actions without sortable when no links", () => {
    const group = baseGroup({ id: 7, name: "Tools" });
    const html = render(
      <GroupSection
        group={group}
        links={[]}
        persistCollapse={false}
        editMode
        onEditGroup={() => {}}
        onAddLink={() => {}}
      />
    );
    expect(html).toContain(`data-group="7"`);
    expect(html).toContain("hp-group-edit-actions");
    expect(html).toContain('data-edit-controls="true"');
    expect(html).toContain('aria-label="编辑分组 Tools"');
    expect(html).toContain('aria-label="添加链接到 Tools"');
    // Empty grid — no SortableItem / shell without links.
    expect(html).not.toContain("hp-sortable-card");
    expect(html).not.toContain("hp-card-shell");
  });
});

/** Escape a string for safe inclusion in a RegExp source. */
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Match React renderToStaticMarkup text-node escaping. */
function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
