import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { BackupCredentialType, SecurityPreferences } from "../../shared/ipc";

type SecurityLanguage = "en" | "fa";
type SecurityTheme = "dark" | "light";
type AccessibilityFont = "inter" | "system" | "arial";

interface AccessibilityPreferences {
  interfaceFont: AccessibilityFont;
  fontSize: number;
  highContrast: boolean;
  underlineLinks: boolean;
  reduceMotion: boolean;
}

const DEFAULT_ACCESSIBILITY_PREFERENCES: AccessibilityPreferences = {
  interfaceFont: "inter",
  fontSize: 16,
  highContrast: false,
  underlineLinks: true,
  reduceMotion: false,
};

const ACCESSIBILITY_FONT_FAMILIES: Record<AccessibilityFont, string> = {
  inter: '"Inter Variable", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  system: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  arial: 'Arial, "Helvetica Neue", sans-serif',
};

function readAccessibilityPreferences(): AccessibilityPreferences {
  try {
    const stored = window.localStorage.getItem("kos-accessibility");
    if (!stored) return DEFAULT_ACCESSIBILITY_PREFERENCES;
    const value: unknown = JSON.parse(stored);
    if (!value || typeof value !== "object") return DEFAULT_ACCESSIBILITY_PREFERENCES;
    const candidate = value as Record<string, unknown>;
    const fontSize = typeof candidate.fontSize === "number" && Number.isFinite(candidate.fontSize)
      ? Math.min(22, Math.max(14, Math.round(candidate.fontSize)))
      : DEFAULT_ACCESSIBILITY_PREFERENCES.fontSize;
    const interfaceFont = candidate.interfaceFont === "system" || candidate.interfaceFont === "arial"
      ? candidate.interfaceFont
      : "inter";
    return {
      interfaceFont,
      fontSize,
      highContrast: candidate.highContrast === true,
      underlineLinks: candidate.underlineLinks !== false,
      reduceMotion: candidate.reduceMotion === true,
    };
  } catch {
    return DEFAULT_ACCESSIBILITY_PREFERENCES;
  }
}

function applyAccessibilityPreferences(preferences: AccessibilityPreferences): void {
  const root = document.documentElement;
  root.dataset.highContrast = String(preferences.highContrast);
  root.dataset.underlineLinks = String(preferences.underlineLinks);
  root.dataset.reducedMotion = String(preferences.reduceMotion);
  root.dataset.interfaceFont = preferences.interfaceFont;
  root.style.setProperty("--font", ACCESSIBILITY_FONT_FAMILIES[preferences.interfaceFont]);
  root.style.setProperty("--reading-font-size", `${preferences.fontSize}px`);
}

type HotkeyCategory = "editing" | "tables" | "images" | "image-tools";

interface HotkeyDefinition {
  id: string;
  category: HotkeyCategory;
  action: { en: string; fa: string };
  description: { en: string; fa: string };
  keys: string[][];
}

const HOTKEYS: HotkeyDefinition[] = [
  { id: "undo", category: "editing", action: { en: "Undo", fa: "واگردانی" }, description: { en: "Undo the last text edit in the note editor.", fa: "آخرین ویرایش متن را در ویرایشگر یادداشت برگردانید." }, keys: [["mod", "Z"]] },
  { id: "redo", category: "editing", action: { en: "Redo", fa: "انجام دوباره" }, description: { en: "Redo the last text edit in the note editor.", fa: "آخرین ویرایش متن را دوباره اعمال کنید." }, keys: [["mod", "shift", "Z"]] },
  { id: "bold", category: "editing", action: { en: "Bold", fa: "ضخیم" }, description: { en: "Toggle bold formatting for selected text.", fa: "قالب ضخیم را برای متن انتخاب‌شده روشن یا خاموش کنید." }, keys: [["mod", "B"]] },
  { id: "italic", category: "editing", action: { en: "Italic", fa: "مورب" }, description: { en: "Toggle italic formatting for selected text.", fa: "قالب مورب را برای متن انتخاب‌شده روشن یا خاموش کنید." }, keys: [["mod", "I"]] },
  { id: "underline", category: "editing", action: { en: "Underline", fa: "زیرخط" }, description: { en: "Toggle underline formatting for selected text.", fa: "زیرخط را برای متن انتخاب‌شده روشن یا خاموش کنید." }, keys: [["mod", "U"]] },
  { id: "exit-highlight", category: "editing", action: { en: "Exit highlight mode", fa: "خروج از حالت هایلایت" }, description: { en: "Stop applying highlight while highlight mode is active.", fa: "هنگامی که حالت هایلایت فعال است، آن را متوقف کنید." }, keys: [["escape"]] },
  { id: "next-cell", category: "tables", action: { en: "Next table cell", fa: "سلول بعدی جدول" }, description: { en: "Move to the next cell while editing a table.", fa: "هنگام ویرایش جدول به سلول بعدی بروید." }, keys: [["tab"]] },
  { id: "previous-cell", category: "tables", action: { en: "Previous table cell", fa: "سلول قبلی جدول" }, description: { en: "Move to the previous cell while editing a table.", fa: "هنگام ویرایش جدول به سلول قبلی بروید." }, keys: [["shift", "tab"]] },
  { id: "copy-image", category: "images", action: { en: "Copy focused image", fa: "کپی تصویر متمرکز" }, description: { en: "Copy the image that currently has keyboard focus.", fa: "تصویری را که اکنون تمرکز صفحه‌کلید را دارد کپی کنید." }, keys: [["mod", "C"]] },
  { id: "paste-image", category: "images", action: { en: "Paste image", fa: "چسباندن تصویر" }, description: { en: "Paste a copied image while the image or note page is focused.", fa: "هنگام تمرکز روی تصویر یا صفحهٔ یادداشت، تصویر کپی‌شده را بچسبانید." }, keys: [["mod", "V"]] },
  { id: "duplicate-image", category: "images", action: { en: "Duplicate focused image", fa: "تکثیر تصویر متمرکز" }, description: { en: "Create a copy of the focused image.", fa: "یک نسخهٔ کپی از تصویر متمرکز بسازید." }, keys: [["mod", "D"]] },
  { id: "image-menu", category: "images", action: { en: "Open image actions", fa: "باز کردن عملیات تصویر" }, description: { en: "Open the focused image's context menu.", fa: "منوی زمینهٔ تصویر متمرکز را باز کنید." }, keys: [["shift", "F10"], ["context-menu"]] },
  { id: "move-image", category: "images", action: { en: "Move focused image", fa: "جابه‌جایی تصویر متمرکز" }, description: { en: "Move a selected, unlocked floating image. Hold Shift to move in larger 32 px steps.", fa: "تصویر شناورِ انتخاب‌شده و باز را جابه‌جا کنید؛ با نگه‌داشتن Shift گام حرکت به ۳۲ پیکسل افزایش می‌یابد." }, keys: [["arrow-keys"]] },
  { id: "remove-image", category: "images", action: { en: "Remove focused image", fa: "حذف تصویر متمرکز" }, description: { en: "Remove the focused, unlocked image from the note.", fa: "تصویرِ باز و متمرکز را از یادداشت حذف کنید." }, keys: [["delete"], ["backspace"]] },
  { id: "resize-image", category: "image-tools", action: { en: "Resize image", fa: "تغییر اندازهٔ تصویر" }, description: { en: "Use the arrow keys on a focused resize handle of an unlocked image. Shift increases the step.", fa: "روی دستگیرهٔ تغییر اندازهٔ تصویرِ باز و متمرکز از کلیدهای جهت‌نما استفاده کنید؛ Shift گام تغییر را بزرگ‌تر می‌کند." }, keys: [["arrow-keys"]] },
  { id: "move-crop", category: "image-tools", action: { en: "Adjust crop position", fa: "تنظیم موقعیت برش" }, description: { en: "Move the crop while crop mode is active. Shift changes the step from 1% to 5%.", fa: "در حالت برش، کادر برش را جابه‌جا کنید؛ Shift گام حرکت را از ۱٪ به ۵٪ تغییر می‌دهد." }, keys: [["arrow-keys"]] },
  { id: "zoom-crop-in", category: "image-tools", action: { en: "Zoom crop in", fa: "بزرگ‌نمایی برش" }, description: { en: "Increase crop zoom while crop mode is active.", fa: "در حالت برش، بزرگ‌نمایی را افزایش دهید." }, keys: [["plus-equals"]] },
  { id: "zoom-crop-out", category: "image-tools", action: { en: "Zoom crop out", fa: "کاهش بزرگ‌نمایی برش" }, description: { en: "Decrease crop zoom while crop mode is active.", fa: "در حالت برش، بزرگ‌نمایی را کاهش دهید." }, keys: [["minus"]] },
  { id: "exit-crop", category: "image-tools", action: { en: "Exit crop mode", fa: "خروج از حالت برش" }, description: { en: "Leave crop mode and keep the image selected.", fa: "از حالت برش خارج شوید و تصویر را در حالت انتخاب‌شده نگه دارید." }, keys: [["escape"]] },
  { id: "resize-banner", category: "image-tools", action: { en: "Resize image banner", fa: "تغییر اندازهٔ بنر تصویر" }, description: { en: "Use arrow keys on a focused banner edge; Home and End set the minimum and maximum size.", fa: "روی لبهٔ بنر متمرکز از کلیدهای جهت‌نما استفاده کنید؛ Home و End کمترین و بیشترین اندازه را تنظیم می‌کنند." }, keys: [["arrow-keys"], ["home"], ["end"]] },
];

const SETTINGS_SECTION_IDS = [
  { key: "accessibility", elementId: "settings-accessibility" },
  { key: "hotkeys", elementId: "settings-hotkeys" },
  { key: "appearance", elementId: "settings-appearance" },
  { key: "language", elementId: "settings-language-section" },
  { key: "security", elementId: "settings-security" },
] as const;

interface SecuritySettingsProps {
  autoLockMinutes: number;
  onAutoLockChange: (minutes: number) => void;
  language: SecurityLanguage;
  onLanguageChange: (language: SecurityLanguage) => void;
  theme: SecurityTheme;
  onThemeChange: (theme: SecurityTheme) => void;
}

const COPY = {
  en: {
    title: "Settings",
    subtitle: "Workspace preferences",
    appearanceTitle: "Appearance",
    appearanceCopy: "Choose a high-contrast dark or light theme for the entire workspace.",
    darkTheme: "Dark",
    lightTheme: "Light",
    languageTitle: "Interface language",
    languageCopy: "Choose the language used by the Settings page and workspace controls.",
    securityTitle: "Security",
    securityCopy: "Protect your workspace, manage recovery, and control automatic locking.",
    accessibilityTitle: "Accessibility",
    accessibilityCopy: "Adjust the interface and reading experience to match your needs.",
    hotkeysTitle: "Hotkeys",
    hotkeysCopy: "Browse the keyboard shortcuts available across the workspace. Search by action or key.",
    hotkeysSearchLabel: "Search shortcuts",
    hotkeysSearchPlaceholder: "Search by action or key",
    hotkeysFilterLabel: "Shortcut categories",
    hotkeysAll: "All",
    hotkeysEditing: "Text editing",
    hotkeysTables: "Tables",
    hotkeysImages: "Images",
    hotkeysImageTools: "Image adjustments",
    hotkeysNoMatches: "No shortcuts match your search.",
    hotkeysScopeNote: "Some shortcuts depend on the focused editor, image or image control. Text fields keep their normal typing behavior.",
    hotkeysArrowKeys: "Arrow keys",
    hotkeysContextMenu: "Menu key",
    hotkeysOr: "or",
    interfaceFontTitle: "Interface font",
    interfaceFontCopy: "Choose a typeface for workspace controls and note text.",
    fontInter: "Inter (Default)",
    fontSystem: "System UI",
    fontArial: "Arial",
    fontSizeTitle: "Reading font size",
    fontSizeCopy: "Change the text size used in note reading and editing views.",
    highContrastTitle: "High contrast mode",
    highContrastCopy: "Strengthen text, borders, links and focus indicators throughout the workspace.",
    underlineLinksTitle: "Underline links",
    underlineLinksCopy: "Keep links distinguishable without relying on color alone.",
    reduceMotionTitle: "Reduce motion",
    reduceMotionCopy: "Minimize animations and transitions across the workspace.",
    passwordTitle: "Master passphrase",
    passwordCopy: "Change the passphrase that protects this workspace. Your encrypted database does not need to be rewritten.",
    current: "Current passphrase",
    next: "New passphrase",
    confirm: "Confirm new passphrase",
    updatePassword: "Change passphrase",
    changing: "Updating…",
    recoveryTitle: "Recovery key",
    rotate: "Generate new Recovery Key",
    rotating: "Generating…",
    saved: "I have saved this Recovery Key somewhere safe.",
    done: "Done",
    autoTitle: "Automatic lock",
    autoCopy: "Lock the workspace after a period without keyboard or pointer activity.",
    never: "Never",
    minute: "1 minute",
    five: "5 minutes",
    ten: "10 minutes",
    fifteen: "15 minutes",
    thirty: "30 minutes",
    backupTitle: "Encrypted backup",
    backupCopy: "Create a portable backup containing the encrypted database, key metadata and encrypted snapshots.",
    createBackup: "Create backup…",
    backupCreating: "Preparing backup…",
    restoreTitle: "Restore backup",
    restoreCopy: "Verify a backup with the passphrase or Recovery Key saved with that backup. The current workspace is kept in a separate recovery folder.",
    usePassword: "Master passphrase",
    useRecovery: "Recovery Key",
    backupCredential: "Backup credential",
    restore: "Choose backup and restore…",
    restoring: "Verifying and restoring…",
    lock: "Lock workspace now",
    savedPassword: "Master passphrase changed.",
    backupCreated: "Encrypted backup created: ",
    backupRestored: "Backup restored. Your previous workspace was archived.",
    mismatch: "The new passphrases do not match.",
    error: "The operation could not be completed.",
    local: "All security operations are performed locally on this device.",
    working: "Working…",
    passwordPolicy: "Use at least 12 characters. Choose a unique passphrase that you do not reuse elsewhere.",
    showPassphrases: "Show passphrases", hidePassphrases: "Hide passphrases",
    recoveryAdvice: "Store the Recovery Key offline, separately from this device. Anyone with this key can recover the encrypted workspace.",
  },
  fa: {
    title: "تنظیمات",
    subtitle: "تنظیمات فضای کاری",
    appearanceTitle: "رنگ‌بندی و ظاهر",
    appearanceCopy: "حالت تیره یا روشن با کنتراست بالا را برای تمام فضای کاری انتخاب کنید.",
    darkTheme: "تیره",
    lightTheme: "روشن",
    languageTitle: "زبان رابط تنظیمات",
    languageCopy: "زبان مورد استفاده در صفحهٔ تنظیمات و کنترل‌های فضای کاری را انتخاب کنید.",
    securityTitle: "امنیت",
    securityCopy: "از فضای کاری محافظت کنید، بازیابی را مدیریت کنید و قفل خودکار را تنظیم کنید.",
    accessibilityTitle: "دسترس‌پذیری",
    accessibilityCopy: "ظاهر رابط و تجربهٔ خواندن را متناسب با نیاز خود تنظیم کنید.",
    hotkeysTitle: "میان‌برها",
    hotkeysCopy: "میان‌برهای صفحه‌کلید در بخش‌های مختلف برنامه را مرور کنید و بر اساس عملکرد یا کلید جست‌وجو کنید.",
    hotkeysSearchLabel: "جست‌وجوی میان‌برها",
    hotkeysSearchPlaceholder: "جست‌وجو بر اساس عملکرد یا کلید",
    hotkeysFilterLabel: "دسته‌بندی میان‌برها",
    hotkeysAll: "همه",
    hotkeysEditing: "ویرایش متن",
    hotkeysTables: "جدول‌ها",
    hotkeysImages: "تصاویر",
    hotkeysImageTools: "تنظیم تصویر",
    hotkeysNoMatches: "میان‌بری با این عبارت پیدا نشد.",
    hotkeysScopeNote: "برخی میان‌برها فقط هنگام تمرکز ویرایشگر، تصویر یا کنترل تصویر فعال‌اند. فیلدهای متنی رفتار عادی تایپ را حفظ می‌کنند.",
    hotkeysArrowKeys: "کلیدهای جهت‌نما",
    hotkeysContextMenu: "کلید منو",
    hotkeysOr: "یا",
    interfaceFontTitle: "فونت رابط",
    interfaceFontCopy: "فونت مورد استفاده در کنترل‌های برنامه و متن یادداشت را انتخاب کنید.",
    fontInter: "Inter (پیش‌فرض)",
    fontSystem: "فونت سیستم",
    fontArial: "Arial",
    fontSizeTitle: "اندازهٔ متن",
    fontSizeCopy: "اندازهٔ نوشته را در بخش خواندن و ویرایش یادداشت تغییر دهید.",
    highContrastTitle: "حالت کنتراست بالا",
    highContrastCopy: "کنتراست متن، جداکننده‌ها، لینک‌ها و نشانگر تمرکز را در سراسر برنامه افزایش دهید.",
    underlineLinksTitle: "زیرخط‌دار کردن لینک‌ها",
    underlineLinksCopy: "لینک‌ها را علاوه بر رنگ، با زیرخط نیز از متن معمولی متمایز کنید.",
    reduceMotionTitle: "کاهش حرکت",
    reduceMotionCopy: "انیمیشن‌ها و تغییرات حرکتی رابط را به حداقل برسانید.",
    passwordTitle: "گذرواژهٔ اصلی",
    passwordCopy: "گذرواژهٔ محافظ فضای کاری را تغییر دهید. دیتابیس رمزنگاری‌شده نیازی به رمزنگاری مجدد ندارد.",
    current: "گذرواژهٔ فعلی",
    next: "گذرواژهٔ جدید",
    confirm: "تکرار گذرواژهٔ جدید",
    updatePassword: "تغییر گذرواژه",
    changing: "در حال به‌روزرسانی…",
    recoveryTitle: "کلید بازیابی",
    rotate: "ساخت Recovery Key جدید",
    rotating: "در حال ساخت…",
    saved: "کلید بازیابی را در محل امنی ذخیره کرده‌ام.",
    done: "تمام",
    autoTitle: "قفل خودکار",
    autoCopy: "پس از مدتی بی‌فعالیتی صفحه‌کلید یا اشاره‌گر، فضای کاری قفل شود.",
    never: "هرگز",
    minute: "۱ دقیقه",
    five: "۵ دقیقه",
    ten: "۱۰ دقیقه",
    fifteen: "۱۵ دقیقه",
    thirty: "۳۰ دقیقه",
    backupTitle: "پشتیبان رمزنگاری‌شده",
    backupCopy: "یک نسخهٔ قابل‌انتقال شامل دیتابیس رمزنگاری‌شده، اطلاعات کلیدها و snapshotهای رمزنگاری‌شده بسازید.",
    createBackup: "ساخت نسخهٔ پشتیبان…",
    backupCreating: "در حال آماده‌سازی…",
    restoreTitle: "بازیابی نسخهٔ پشتیبان",
    restoreCopy: "نسخهٔ پشتیبان را با گذرواژه یا Recovery Key همان نسخه بررسی کنید. فضای کاری فعلی در پوشه‌ای جداگانه نگهداری می‌شود.",
    usePassword: "گذرواژهٔ اصلی",
    useRecovery: "Recovery Key",
    backupCredential: "اعتبارنامهٔ نسخهٔ پشتیبان",
    restore: "انتخاب و بازیابی نسخهٔ پشتیبان…",
    restoring: "در حال بررسی و بازیابی…",
    lock: "قفل کردن فضای کاری",
    savedPassword: "گذرواژهٔ اصلی تغییر کرد.",
    backupCreated: "نسخهٔ پشتیبان رمزنگاری‌شده ساخته شد: ",
    backupRestored: "نسخهٔ پشتیبان بازیابی شد. فضای کاری قبلی بایگانی شده است.",
    mismatch: "گذرواژه‌های جدید یکسان نیستند.",
    error: "انجام عملیات ممکن نشد.",
    local: "تمام عملیات امنیتی روی همین دستگاه انجام می‌شوند.",
    working: "در حال انجام…",
    passwordPolicy: "گذرواژه باید دست‌کم ۱۲ نویسه داشته باشد. از گذرواژه‌ای منحصربه‌فرد استفاده کنید.",
    showPassphrases: "نمایش گذرواژه‌ها", hidePassphrases: "پنهان کردن گذرواژه‌ها",
    recoveryAdvice: "کلید بازیابی را به‌صورت آفلاین و جدا از این دستگاه نگهداری کنید. هر فردی که این کلید را داشته باشد می‌تواند فضای کاری را بازیابی کند.",
  },
} as const;

export function SecuritySettings({
  autoLockMinutes,
  onAutoLockChange,
  language,
  onLanguageChange,
  theme,
  onThemeChange,
}: SecuritySettingsProps) {
  const t = COPY[language];
  const isRTL = language === "fa";
  const [activeSection, setActiveSection] = useState<string>("accessibility");
  const [hotkeyQuery, setHotkeyQuery] = useState("");
  const [hotkeyCategory, setHotkeyCategory] = useState<HotkeyCategory | "all">("all");
  const isMacPlatform = /Mac|iPhone|iPad/.test(window.navigator.platform);
  const navigationSections = [
    { ...SETTINGS_SECTION_IDS[0], label: t.accessibilityTitle },
    { ...SETTINGS_SECTION_IDS[1], label: t.hotkeysTitle },
    { ...SETTINGS_SECTION_IDS[2], label: t.appearanceTitle },
    { ...SETTINGS_SECTION_IDS[3], label: t.languageTitle },
    { ...SETTINGS_SECTION_IDS[4], label: t.securityTitle },
  ];
  const hotkeyCategoryOptions: Array<{ key: HotkeyCategory | "all"; label: string }> = [
    { key: "all", label: t.hotkeysAll },
    { key: "editing", label: t.hotkeysEditing },
    { key: "tables", label: t.hotkeysTables },
    { key: "images", label: t.hotkeysImages },
    { key: "image-tools", label: t.hotkeysImageTools },
  ];
  const getHotkeyKeyLabel = (key: string): string => {
    if (key === "mod") return isMacPlatform ? "⌘" : "Ctrl";
    if (key === "shift") return "Shift";
    if (key === "arrow-keys") return t.hotkeysArrowKeys;
    if (key === "context-menu") return t.hotkeysContextMenu;
    if (key === "plus-equals") return "+ / =";
    if (key === "minus") return "-";
    if (key === "escape") return "Esc";
    if (key === "delete") return "Delete";
    if (key === "backspace") return "Backspace";
    if (key === "tab") return "Tab";
    if (key === "home") return "Home";
    if (key === "end") return "End";
    return key;
  };
  const normalizedHotkeyQuery = hotkeyQuery.trim().toLocaleLowerCase(language);
  const visibleHotkeys = HOTKEYS.filter((hotkey) => {
    if (hotkeyCategory !== "all" && hotkey.category !== hotkeyCategory) return false;
    if (!normalizedHotkeyQuery) return true;
    const searchableText = [
      hotkey.action[language],
      hotkey.description[language],
      ...hotkey.keys.flat().map(getHotkeyKeyLabel),
    ].join(" ").toLocaleLowerCase(language);
    return searchableText.includes(normalizedHotkeyQuery);
  });
  const [preferences, setPreferences] = useState<SecurityPreferences>({
    autoLockMinutes,
  });
  const [accessibility, setAccessibility] = useState<AccessibilityPreferences>(readAccessibilityPreferences);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassphrases, setShowPassphrases] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [restoreCredentialType, setRestoreCredentialType] = useState<BackupCredentialType>("password");
  const [restoreCredential, setRestoreCredential] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<"password" | "recovery" | "backup" | "restore" | "lock" | "preferences" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const navigateToSection = (section: typeof navigationSections[number]) => {
    setActiveSection(section.key);
  };

  const updateAccessibility = (patch: Partial<AccessibilityPreferences>) => {
    setAccessibility((current) => ({ ...current, ...patch }));
  };

  useEffect(() => {
    applyAccessibilityPreferences(accessibility);
    window.localStorage.setItem("kos-accessibility", JSON.stringify(accessibility));
  }, [accessibility]);

  useEffect(() => {
    let cancelled = false;
    window.kos.security.getPreferences().then((result) => {
      if (cancelled) return;
      setPreferences(result);
      onAutoLockChange(result.autoLockMinutes);
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : t.error);
    });
    return () => { cancelled = true; };
  }, [onAutoLockChange, t.error]);

  const run = async (
    action: NonNullable<typeof busyAction>,
    operation: () => Promise<void>,
  ) => {
    setBusy(true);
    setBusyAction(action);
    setError("");
    setMessage("");
    try {
      await operation();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t.error);
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  };

  const handlePasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError(t.mismatch);
      return;
    }
    await run("password", async () => {
      await window.kos.security.changeMasterPassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMessage(t.savedPassword);
    });
  };

  const handleRecoveryRotation = async () => {
    await run("recovery", async () => {
      const result = await window.kos.security.rotateRecoveryKey(currentPassword);
      setRecoveryKey(result.recoveryKey);
      setRecoverySaved(false);
      setCurrentPassword("");
    });
  };

  const handlePreferencesChange = async (value: number) => {
    await run("preferences", async () => {
      const next = await window.kos.security.updatePreferences({ autoLockMinutes: value });
      setPreferences(next);
      onAutoLockChange(next.autoLockMinutes);
      setMessage("");
    });
  };

  const handleBackup = async () => {
    await run("backup", async () => {
      const result = await window.kos.security.createBackup();
      if (!result.cancelled && result.fileName) setMessage(t.backupCreated + result.fileName);
    });
  };

  const handleRestore = async () => {
    await run("restore", async () => {
      await window.kos.security.restoreBackup(restoreCredentialType, restoreCredential);
      setRestoreCredential("");
      setMessage(t.backupRestored);
    });
  };

  const handleLock = async () => {
    await run("lock", () => window.kos.security.lock());
  };

  return (
    <section
      className="security-settings"
      data-testid="security-settings"
      aria-labelledby="security-settings-title"
      dir={isRTL ? "rtl" : "ltr"}
    >
        <header className="security-settings__header">
          <div>
            <p className="security-settings__eyebrow">{t.subtitle}</p>
            <h1 id="security-settings-title">{t.title}</h1>
          </div>
        </header>

        <div className="security-settings__layout">
          <aside className="security-settings__toc" dir={isRTL ? "rtl" : "ltr"}>
            <nav className="security-settings__toc-nav" aria-label={t.title}>
              <ol className="note-toc__list security-settings__toc-list">
                <span
                  className="note-toc__indicator"
                  aria-hidden="true"
                  style={{
                    height: "34px",
                    transform: `translateY(${navigationSections.findIndex((section) => section.key === activeSection) * 34}px)`,
                    transitionDuration: "260ms",
                  }}
                />
                {navigationSections.map((section) => (
                  <li className="note-toc__item" key={section.key}>
                    <button
                      type="button"
                      className="note-toc__link"
                      data-testid={`settings-nav-${section.key}`}
                      aria-current={activeSection === section.key ? "location" : undefined}
                      onClick={() => navigateToSection(section)}
                    >
                      {section.label}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>

          <div className="security-settings__body" dir={isRTL ? "rtl" : "ltr"}>
          {activeSection === "accessibility" && (
            <section id="settings-accessibility" data-testid="settings-section-accessibility" className="security-settings__section security-settings__accessibility">
              <div className="security-settings__section-heading">
                <div>
                  <h2>{t.accessibilityTitle}</h2>
                  <p>{t.accessibilityCopy}</p>
                </div>
              </div>

              <div className="security-settings__accessibility-options">
                <div className="security-settings__accessibility-option">
                  <div className="security-settings__accessibility-copy">
                    <label htmlFor="accessibility-font">{t.interfaceFontTitle}</label>
                    <p id="accessibility-font-description">{t.interfaceFontCopy}</p>
                  </div>
                  <select
                    id="accessibility-font"
                    data-testid="accessibility-font"
                    aria-describedby="accessibility-font-description"
                    value={accessibility.interfaceFont}
                    disabled={busy}
                    onChange={(event) => updateAccessibility({ interfaceFont: event.target.value as AccessibilityFont })}
                  >
                    <option value="inter">{t.fontInter}</option>
                    <option value="system">{t.fontSystem}</option>
                    <option value="arial">{t.fontArial}</option>
                  </select>
                </div>

                <div className="security-settings__accessibility-option">
                  <div className="security-settings__accessibility-copy">
                    <label htmlFor="accessibility-font-size">{t.fontSizeTitle}</label>
                    <p id="accessibility-font-size-description">{t.fontSizeCopy}</p>
                  </div>
                  <div className="security-settings__range-control">
                    <input
                      id="accessibility-font-size"
                      data-testid="accessibility-font-size"
                      type="range"
                      min={14}
                      max={22}
                      step={1}
                      value={accessibility.fontSize}
                      aria-describedby="accessibility-font-size-description"
                      onChange={(event) => updateAccessibility({ fontSize: Number(event.target.value) })}
                    />
                    <output htmlFor="accessibility-font-size" data-testid="accessibility-font-size-value">
                      {accessibility.fontSize}px
                    </output>
                  </div>
                </div>

                <label className="security-settings__accessibility-option security-settings__accessibility-toggle" htmlFor="accessibility-high-contrast">
                  <span className="security-settings__accessibility-copy">
                    <span className="security-settings__accessibility-label">{t.highContrastTitle}</span>
                    <span className="security-settings__accessibility-description">{t.highContrastCopy}</span>
                  </span>
                  <input
                    id="accessibility-high-contrast"
                    data-testid="accessibility-high-contrast"
                    type="checkbox"
                    checked={accessibility.highContrast}
                    onChange={(event) => updateAccessibility({ highContrast: event.target.checked })}
                  />
                </label>

                <label className="security-settings__accessibility-option security-settings__accessibility-toggle" htmlFor="accessibility-underline-links">
                  <span className="security-settings__accessibility-copy">
                    <span className="security-settings__accessibility-label">{t.underlineLinksTitle}</span>
                    <span className="security-settings__accessibility-description">{t.underlineLinksCopy}</span>
                  </span>
                  <input
                    id="accessibility-underline-links"
                    data-testid="accessibility-underline-links"
                    type="checkbox"
                    checked={accessibility.underlineLinks}
                    onChange={(event) => updateAccessibility({ underlineLinks: event.target.checked })}
                  />
                </label>

                <label className="security-settings__accessibility-option security-settings__accessibility-toggle" htmlFor="accessibility-reduce-motion">
                  <span className="security-settings__accessibility-copy">
                    <span className="security-settings__accessibility-label">{t.reduceMotionTitle}</span>
                    <span className="security-settings__accessibility-description">{t.reduceMotionCopy}</span>
                  </span>
                  <input
                    id="accessibility-reduce-motion"
                    data-testid="accessibility-reduce-motion"
                    type="checkbox"
                    checked={accessibility.reduceMotion}
                    onChange={(event) => updateAccessibility({ reduceMotion: event.target.checked })}
                  />
                </label>
              </div>
            </section>
          )}

          {activeSection === "hotkeys" && (
            <section id="settings-hotkeys" data-testid="settings-section-hotkeys" className="security-settings__section security-settings__hotkeys">
              <div className="security-settings__section-heading">
                <div>
                  <h2>{t.hotkeysTitle}</h2>
                  <p>{t.hotkeysCopy}</p>
                </div>
              </div>

              <div className="security-settings__hotkeys-controls">
                <label className="visually-hidden" htmlFor="settings-hotkeys-search">{t.hotkeysSearchLabel}</label>
                <input
                  id="settings-hotkeys-search"
                  data-testid="settings-hotkeys-search"
                  type="search"
                  value={hotkeyQuery}
                  onChange={(event) => setHotkeyQuery(event.target.value)}
                  placeholder={t.hotkeysSearchPlaceholder}
                  autoComplete="off"
                />
                <div className="security-settings__hotkeys-filters" role="group" aria-label={t.hotkeysFilterLabel}>
                  {hotkeyCategoryOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      data-testid={`settings-hotkeys-filter-${option.key}`}
                      className={hotkeyCategory === option.key ? "is-active" : ""}
                      aria-pressed={hotkeyCategory === option.key}
                      onClick={() => setHotkeyCategory(option.key)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <p className="security-settings__hotkeys-note">{t.hotkeysScopeNote}</p>

              <div className="security-settings__hotkeys-list" role="list" aria-label={t.hotkeysTitle}>
                {visibleHotkeys.map((hotkey) => (
                  <article
                    key={hotkey.id}
                    className="security-settings__hotkeys-item"
                    role="listitem"
                    data-testid={`settings-hotkey-${hotkey.id}`}
                    data-category={hotkey.category}
                  >
                    <div className="security-settings__hotkeys-copy">
                      <h3>{hotkey.action[language]}</h3>
                      <p>{hotkey.description[language]}</p>
                    </div>
                    <div className="security-settings__hotkeys-combinations" dir="ltr">
                      {hotkey.keys.map((sequence, sequenceIndex) => (
                        <span
                          className="security-settings__hotkeys-sequence"
                          key={`${hotkey.id}-sequence-${sequenceIndex}`}
                          aria-label={sequence.map(getHotkeyKeyLabel).join(" + ")}
                        >
                          {sequenceIndex > 0 && <span className="security-settings__hotkeys-or">{t.hotkeysOr}</span>}
                          {sequence.map((key, keyIndex) => (
                            <span className="security-settings__hotkeys-key" key={`${hotkey.id}-${sequenceIndex}-${keyIndex}`}>
                              {keyIndex > 0 && <span aria-hidden="true">+</span>}
                              <kbd>{getHotkeyKeyLabel(key)}</kbd>
                            </span>
                          ))}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
                {visibleHotkeys.length === 0 && (
                  <p className="security-settings__hotkeys-empty" role="status">{t.hotkeysNoMatches}</p>
                )}
              </div>
            </section>
          )}

          {activeSection === "appearance" && (
<section id="settings-appearance" data-testid="settings-section-appearance" className="security-settings__section">
            <div className="security-settings__section-heading">
              <div>
                <h3>{t.appearanceTitle}</h3>
                <p>{t.appearanceCopy}</p>
              </div>
            </div>
            <div className="security-settings__appearance">
              <label htmlFor="settings-theme" className="visually-hidden">{t.appearanceTitle}</label>
              <select
                id="settings-theme"
                data-testid="settings-theme"
                aria-label={t.appearanceTitle}
                value={theme}
                disabled={busy}
                onChange={(event) => onThemeChange(event.target.value as SecurityTheme)}
              >
                <option value="dark">{t.darkTheme}</option>
                <option value="light">{t.lightTheme}</option>
              </select>
            </div>
          </section>
)}

          {activeSection === "language" && (
<section id="settings-language-section" data-testid="settings-section-language" className="security-settings__section">
            <div className="security-settings__section-heading">
              <div>
                <h3>{t.languageTitle}</h3>
                <p>{t.languageCopy}</p>
              </div>
            </div>
            <div className="security-settings__language">
              <label htmlFor="settings-language" className="visually-hidden">{t.languageTitle}</label>
              <select
                id="settings-language"
                data-testid="settings-language"
                aria-label={t.languageTitle}
                value={language}
                disabled={busy}
                onChange={(event) => onLanguageChange(event.target.value as SecurityLanguage)}
              >
                <option value="en">English</option>
                <option value="fa">فارسی</option>
              </select>
            </div>
          </section>

)}

          {activeSection === "security" && (
            <section id="settings-security" data-testid="settings-section-security" className="security-settings__section security-settings__security">
              <div className="security-settings__security-intro">
                <h2>{t.securityTitle}</h2>
                <p>{t.securityCopy}</p>
              </div>
              <section id="settings-password" data-testid="settings-security-password" className="security-settings__security-group">
                <div className="security-settings__section-heading">
                  <div>
                    <h3>{t.passwordTitle}</h3>
                    <p>{t.passwordCopy}</p>
                  </div>
                </div>
                <form className="security-settings__form" onSubmit={(event) => void handlePasswordChange(event)}>
                  <label htmlFor="settings-current-password">{t.current}</label>
                  <input
                    id="settings-current-password"
                    data-testid="settings-current-password"
                    type={showPassphrases ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    maxLength={1024}
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                  />
                  <div className="security-settings__form-grid">
                    <div>
                      <label htmlFor="settings-new-password">{t.next}</label>
                      <input
                        id="settings-new-password"
                        data-testid="settings-new-password"
                        type={showPassphrases ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={12}
                        maxLength={1024}
                        required
                        value={newPassword}
                        onChange={(event) => setNewPassword(event.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="settings-confirm-password">{t.confirm}</label>
                      <input
                        id="settings-confirm-password"
                        data-testid="settings-confirm-password"
                        type={showPassphrases ? "text" : "password"}
                        autoComplete="new-password"
                        minLength={12}
                        maxLength={1024}
                        required
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                      />
                    </div>
                  </div>
                  <label className="security-settings__checkbox security-settings__show-password">
                    <input type="checkbox" checked={showPassphrases} onChange={(event) => setShowPassphrases(event.target.checked)} />
                    <span>{showPassphrases ? t.hidePassphrases : t.showPassphrases}</span>
                  </label>
                  <p className="security-settings__detail">{t.passwordPolicy}</p>
                  <button className="security-settings__primary" type="submit" disabled={busy || !currentPassword || !newPassword || !confirmPassword}>
                    {busyAction === "password" ? t.changing : t.updatePassword}
                  </button>
                </form>
                <div className="security-settings__inline-action">
                  <button type="button" className="security-settings__secondary" onClick={() => void handleRecoveryRotation()} disabled={busy || !currentPassword}>
                    {busyAction === "recovery" ? t.rotating : t.rotate}
                  </button>
                </div>
                {recoveryKey && (
                  <div className="security-settings__recovery">
                    <p>{t.recoveryTitle}</p>
                    <p className="security-settings__detail">{t.recoveryAdvice}</p>
                    <code data-testid="settings-recovery-key">{recoveryKey}</code>
                    <label className="security-settings__checkbox">
                      <input
                        type="checkbox"
                        checked={recoverySaved}
                        onChange={(event) => setRecoverySaved(event.target.checked)}
                      />
                      <span>{t.saved}</span>
                    </label>
                    <button
                      type="button"
                      className="security-settings__secondary"
                      disabled={!recoverySaved}
                      onClick={() => {
                        setRecoveryKey("");
                        setRecoverySaved(false);
                      }}
                    >
                      {t.done}
                    </button>
                  </div>
                )}
              </section>
              <section id="settings-auto-lock-section" data-testid="settings-security-auto-lock" className="security-settings__security-group">
                <div className="security-settings__section-heading">
                  <div>
                    <h3>{t.autoTitle}</h3>
                    <p>{t.autoCopy}</p>
                  </div>
                </div>
                <select
                  aria-label={t.autoTitle}
                  data-testid="settings-auto-lock"
                  value={preferences.autoLockMinutes}
                  disabled={busy}
                  onChange={(event) => void handlePreferencesChange(Number(event.target.value))}
                >
                  <option value={0}>{t.never}</option>
                  <option value={1}>{t.minute}</option>
                  <option value={5}>{t.five}</option>
                  <option value={10}>{t.ten}</option>
                  <option value={15}>{t.fifteen}</option>
                  <option value={30}>{t.thirty}</option>
                </select>
              </section>
              <section id="settings-backup" data-testid="settings-security-backup" className="security-settings__security-group">
                <div className="security-settings__section-heading">
                  <div>
                    <h3>{t.backupTitle}</h3>
                    <p>{t.backupCopy}</p>
                  </div>
                  <button type="button" className="security-settings__secondary" onClick={() => void handleBackup()} disabled={busy}>
                    {busyAction === "backup" ? t.backupCreating : t.createBackup}
                  </button>
                </div>
              </section>
              <section id="settings-restore" data-testid="settings-security-restore" className="security-settings__security-group">
                <div className="security-settings__section-heading">
                    <div>
                      <h3>{t.restoreTitle}</h3>
                      <p>{t.restoreCopy}</p>
                    </div>
                  </div>
                  <div className="security-settings__restore-fields">
                    <label htmlFor="settings-restore-credential-type">{t.backupCredential}</label>
                    <select
                      id="settings-restore-credential-type"
                      value={restoreCredentialType}
                      onChange={(event) => setRestoreCredentialType(event.target.value as BackupCredentialType)}
                      disabled={busy}
                    >
                      <option value="password">{t.usePassword}</option>
                      <option value="recovery">{t.useRecovery}</option>
                    </select>
                    <input
                      data-testid="settings-restore-credential"
                      type={restoreCredentialType === "password" ? "password" : "text"}
                      autoComplete="off"
                      spellCheck={false}
                      value={restoreCredential}
                      onChange={(event) => setRestoreCredential(event.target.value)}
                      placeholder={restoreCredentialType === "password" ? t.current : "XXXX-XXXX-XXXX-…"}
                      disabled={busy}
                    />
                    <button type="button" className="security-settings__secondary" onClick={() => void handleRestore()} disabled={busy || !restoreCredential}>
                      {busyAction === "restore" ? t.restoring : t.restore}
                    </button>
                  </div>
              </section>
              <footer className="security-settings__footer">
                <span>{t.local}</span>
                <button type="button" className="security-settings__lock" onClick={() => void handleLock()} disabled={busy}>
                  {busyAction === "lock" ? t.working : t.lock}
                </button>
              </footer>
            </section>
          )}


          </div>
          {message && <p className="security-settings__message" role="status">{message}</p>}
          {error && <p className="security-settings__error" role="alert">{error}</p>}
        </div>

    </section>
  );
}
