/**
 * Beacon UI copy map — zh-CN (design doc §B.1).
 * Single source of truth for user-visible strings: components look up
 * copy via `t()` from `../copy`. Not a full i18n framework — a second
 * locale later only needs another dictionary with the same keys.
 */

export const zhCN = {
  "weather.title": "天气与地点",
  "weather.short": "天气",
  "weather.feels": "体感",
  "weather.failed": "暂时无法获取天气",
  "weather.retry": "重试",
  "weather.find": "区、镇、道路或纬度,经度",
  "weather.locate": "使用当前位置",
  "weather.noGps": "定位失败，请检查定位权限或手动搜索。",
  "weather.noMatch": "没有找到地点，试试加上市名或输入坐标。",
  "weather.searchFailed": "地点服务暂时不可用，请稍后再试。",
  "weather.source": "天气来源",
  "weather.effects": "天气特效",
  "weather.auto": "跟随实况",
  "weather.off": "关闭",
  "weather.clear": "晴朗",
  "weather.cloudy": "多云",
  "weather.rain": "雨",
  "weather.snow": "雪",
  "weather.fog": "雾",
  "weather.storm": "雷雨",
  "weather.precision": "定位可到街道，天气按附近网格显示。地点仅保存在此浏览器。",
  "weather.needsKey": "（需配置密钥）",
  "home.focus": "沉浸模式",
  "home.exitFocus": "退出沉浸模式",
  "home.next": "下一张壁纸",
  "home.prev": "上一张壁纸",
  "home.ridge": "星环山脊",
  "home.fjord": "极光海湾",
  "home.sky": "云上之城",
  "home.site": "站点壁纸",
  "home.empty": "暂无公开页面，请登录查看。",
  "home.failed": "页面加载失败",
  "home.command": "快速访问",
  "home.search": "搜索互联网…",
  "home.engines": "切换搜索引擎",
  "home.select": "输入关键词",
  "wallpaper.mode.beacon": "内置风景",
  "wallpaper.apiHelp": "支持 4K 图片直链、重定向，或返回 imageUrl、url、image 的 HTTPS 接口。实际分辨率由来源决定。",
  // Edit mode
  "edit.toggle.edit": "编辑",
  "edit.toggle.done": "完成",
  "edit.toolbar.newPage": "新建页面",
  "edit.toolbar.editPage": "编辑页面",
  "edit.toolbar.newGroup": "新建分组",
  "edit.toolbar.sortLinks": "排序链接",
  "edit.toolbar.sortGroups": "排序分组",
  "edit.toolbar.sortPages": "排序页面",
  "edit.toolbar.reorderTarget": "排序对象",
  "edit.drag.loading": "加载排序…",
  "edit.panel.formAria": "编辑表单",

  // Drag / sort affordances
  "drag.handle": "拖动排序",
  "drag.link": "拖动 {name}",
  "drag.group": "拖动分组 {name}",
  "drag.page": "拖动页面 {name}",
  "drag.dropZone": "拖动链接到此处",

  // Page form
  "form.name": "名称",
  "form.slug": "Slug (可选)",
  "form.slugPlaceholder": "自动从名称生成",
  "form.privatePage": "私有页面",
  "form.cancel": "取消",
  "form.savePage": "保存页面",
  "form.addPage": "添加页面",
  "form.delete": "删除",

  // Group form
  "form.saveGroup": "保存分组",
  "form.addGroup": "添加分组",

  // Link form
  "form.title": "标题",
  "form.description": "描述",
  "form.size": "尺寸",
  "form.rarity": "边框特效",
  "form.rarityAuto": "随机",
  "form.rarity.N": "银霜",
  "form.rarity.R": "冰蓝",
  "form.rarity.SR": "紫晶",
  "form.rarity.SSR": "鎏金",
  "form.rarity.UR": "幻彩",
  "form.saveLink": "保存链接",
  "form.addLink": "添加链接",

  // Confirm dialog
  "confirm.title": "确认删除",
  "confirm.delete": "删除",
  "confirm.cancel": "取消",
  "confirm.message": "确定删除「{name}」？此操作无法撤销。",

  // Move buttons
  "move.up": "上移",
  "move.down": "下移",
  "move.upShort": "上",
  "move.downShort": "下",

  // Settings
  "settings.title": "设置",
  "settings.open": "打开设置",
  "settings.close": "关闭设置",
  "settings.themePreset": "主题预设",
  "settings.colorScheme": "配色方案",
  "settings.cardSize": "标签卡牌尺寸",
  "settings.language": "语言",
  "settings.scheme.auto": "自动",
  "settings.scheme.dark": "深色",
  "settings.scheme.light": "浅色",
  "settings.visitorMode": "访客模式",
  "settings.visitorAllow": "允许访客只读浏览",
  "settings.searchEngines": "搜索引擎",
  "settings.setDefault": "设为默认",
  "settings.delete": "删除",
  "settings.addEngine": "添加引擎",
  "settings.engineName": "名称",
  "settings.engineUrl": "URL 模板",
  "settings.engineUrlHint": "用 {q} 代表搜索词，例如 https://github.com/search?q={q}",
  "settings.engineBang": "Bang 快捷符 (可选)",
  "settings.engineBangHint": "不含「!」，例如填 gh 后可用 !gh 关键词 搜索",
  "settings.engineIcon": "图标 (可选)",
  "settings.engineIconHint": "留空则自动获取该站点图标；也可填 Lucide 图标名，如 Search",
  "settings.noBang": "无 bang",
  "settings.isDefault": "(默认)",
  "settings.failed": "设置加载失败",
  "settings.enginesFailed": "搜索引擎加载失败",
  "settings.invalidEngine": "引擎配置无效",

  // Empty state
  "empty.noGroups": "此页面暂无链接。新建一个分组，添加你的第一个书签。",
  "empty.hasGroupsAdmin": "暂无链接。使用分组上的 + 按钮添加链接。",
  "empty.hasGroupsGuest": "这些分组中暂无链接。",
  "empty.createGroup": "新建分组",

  // Cards
  "card.edit": "编辑 {title}",
  "card.openLink": "点击访问",
  "cardSize.label": "卡牌尺寸",
  "cardSize.compact": "紧凑",
  "cardSize.standard": "标准",
  "cardSize.large": "宽大",
  "cardSize.xl": "巨幅",
  "cardSize.reset": "重置",

  // Tabs
  "tabs.ariaLabel": "页面",
  "tabs.addPage": "新建页面",
  "tabs.editPage": "编辑页面 {name}",

  // Groups
  "group.edit": "编辑分组 {name}",
  "group.addLink": "添加链接到 {name}",
  "group.expand": "展开分组 {name}",
  "group.collapse": "折叠分组 {name}",

  // Page route
  "page.slugMissing": "未找到页面「{slug}」，已显示「{fallback}」。",

  // Search
  "search.placeholder": "搜索",
  "search.engines": "搜索引擎",

  // Theme toggle (v3 §D)
  "theme.toLight": "切换到浅色主题",
  "theme.toDark": "切换到深色主题",

  // Greeting buckets (values must stay in sync with lib/format-time GREETINGS)
  "greeting.morning": "早上好",
  "greeting.afternoon": "下午好",
  "greeting.evening": "晚上好",
  "greeting.night": "夜深了",

  // Login
  "login.title": "管理员登录",
  "login.password": "密码",
  "login.submit": "登录",
  "login.pending": "登录中...",
  "login.entry": "登录",
  "login.failed": "登录失败",
  "login.wrongPassword": "密码错误",
  "login.rateLimited": "登录尝试过于频繁，请稍后再试",
  "login.rateLimitedSeconds": "登录尝试过于频繁，请 {sec} 秒后再试",

  // Setup wizard
  "setup.title": "初始化 Beacon",
  "setup.lead": "设置管理员密码、选择主题预设，并决定访客是否可只读浏览。",
  "setup.password": "管理员密码",
  "setup.confirm": "确认密码",
  "setup.confirmMismatch": "两次输入的密码不一致",
  "setup.visitorMode": "访客模式（默认开启）",
  "setup.submit": "完成初始化",
  "setup.pending": "提交中...",
  "setup.failed": "初始化失败",
  "setup.loading": "加载中...",
  "setup.loadingWizard": "加载向导...",
  "setup.passwordMin": "密码长度至少 {n} 个字符",
  "setup.passwordMax": "密码长度最多 {n} 个字符",

  // Wallpaper section
  "wallpaper.title": "背景壁纸",
  "wallpaper.mode.none": "无",
  "wallpaper.mode.solid": "纯色",
  "wallpaper.mode.gradient": "渐变",
  "wallpaper.mode.image": "图片",
  "wallpaper.mode.bing": "必应每日",
  "wallpaper.mode.api": "自定义 API",
  "wallpaper.color": "颜色",
  "wallpaper.colorStart": "起始色",
  "wallpaper.colorEnd": "结束色",
  "wallpaper.angle": "角度 ({angle})",
  "wallpaper.imageUrl": "图片 URL",
  "wallpaper.dim": "遮罩透明度 ({dim})",
  "wallpaper.bingIndex": "往期",
  "wallpaper.bingToday": "今天",
  "wallpaper.bingDaysAgo": "{n} 天前",
  "wallpaper.apiUrl": "API URL",
  "wallpaper.refreshHours": "刷新间隔 (小时)",
  "wallpaper.ambient": "主题光效 (ambient)",
  "wallpaper.privacyImage":
    "提示: 图片由浏览器直接加载，图床服务可看到访客 IP。仅支持 HTTPS 链接。",
  "wallpaper.privacyBing":
    "提示: 服务端仅向必应请求图片元数据，图片仍由浏览器直连加载（必应可看到访客 IP）。",
  "wallpaper.privacyApi":
    "提示: 服务端解析该 API 返回的图片地址（仅 HTTPS、拒绝内网地址），图片由浏览器直连加载。",
  "wallpaper.save": "保存壁纸",
  "wallpaper.saving": "保存中…",
  "wallpaper.saveFailed": "保存失败，请重试",
  "wallpaper.saved": "壁纸已保存",

  // Data management section
  "data.title": "数据管理",
  "data.hint": "导入前建议先导出备份。",
  "data.export": "导出 JSON",
  "data.exporting": "导出中…",
  "data.import": "导入 JSON",
  "data.importing": "导入中…",
  "data.exportFailed": "导出失败",
  "data.importFailed": "导入失败",
  "data.fileTooLarge": "文件过大（上限 10 MB），请精简后重试",
  "data.parseFailed": "JSON 解析失败，请检查文件格式",
  "data.strategyMerge": "合并 (保留现有数据)",
  "data.strategyReplace": "替换 (覆盖现有数据)",
  "data.includeSettings":
    "同时导入外观设置 (会覆盖自定义 CSS、壁纸与主题预设)",
  "data.visitorModeHint":
    "合并导入不会修改访客模式；替换导入才会应用备份中的访客模式。",
  "data.importSuccess": "导入成功: {pages} 页面, {groups} 分组, {links} 链接",
  "data.confirmReplaceTitle": "确认替换",
  "data.confirmReplaceBody": "替换策略将覆盖现有页面、分组和链接。确定继续？",
  "data.confirmReplace": "确认替换",
  "data.scopeLabel": "导出范围",
  "data.scopeFull": "全部",
  "data.scopePage": "仅当前标签页",

  // Command palette (v3 §F)
  "palette.aria": "命令面板",  "palette.placeholder": "输入命令或搜索链接…",
  "palette.empty": "无匹配结果",
  "palette.goPage": "切换到页面 {name}",
  "palette.setPreset": "主题预设: {name}",
  "palette.setLocale": "语言: {name}",
  "palette.setEngine": "搜索引擎: {name}",
  "palette.wallpaperBing": "壁纸: 必应每日",
  "palette.wallpaperNone": "壁纸: 无",
  "palette.openLink": "打开 {title}",

  // Custom theme CSS
  "css.title": "自定义 CSS",
  "css.hint":
    "自定义 CSS 优先级最高，可覆盖任何主题样式。若改坏导致界面无法操作，在网址后加 ?safecss 可临时停用。",
  "css.openEditor": "打开 CSS 编辑器",
  "css.loadingEditor": "加载编辑器…",
  "css.editorAria": "自定义 CSS 编辑器",
  "css.storedLength": "已存 {n} 字符",
  "css.save": "保存",
  "css.saving": "保存中…",
  "css.saved": "已保存",
  "css.discard": "放弃修改",
  "css.export": "导出 .css",
  "css.import": "导入 .css",
  "css.imported": "已载入文件，请检查后保存",
  "css.clear": "清空自定义 CSS",
  "css.cleared": "已清空",
  "css.close": "收起",
  "css.statusPreview": "预览中（尚未保存）",
  "css.statusSaved": "与已保存内容一致",
  "css.history": "历史版本",
  "css.restore": "回滚",
  "css.restored": "已回滚",
  "css.emptyRevision": "(空)",
  "css.safeModeActive":
    "安全模式：当前页面已停用自定义 CSS。修好后去掉网址里的 ?safecss 即可恢复。",
  "css.errorTooLong": "CSS 过长（{detail}）",
  "css.errorBraces": "花括号不匹配，请检查 { 与 } 是否成对",
  "css.errorFileTooLarge": "文件过大（上限 512 KB）",
  "css.errorFileRead": "文件读取失败",
} as const;

export type CopyKey = keyof typeof zhCN;
