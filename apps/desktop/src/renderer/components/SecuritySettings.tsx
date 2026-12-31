import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type {
  BackupCredentialType,
  ReplicationDiagnosticsDto,
  ReplicationRetryResultDto,
  SecurityPreferences,
} from "../../shared/ipc";
import { DEFAULT_ACCENT_COLOR } from "../accent-color";
import { TrashPage } from "./TrashPage";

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
  keys: string[][];
}

const HOTKEYS: HotkeyDefinition[] = [
  { id: "undo", category: "editing", action: { en: "Undo", fa: "واگردانی" }, keys: [["mod", "Z"]] },
  { id: "redo", category: "editing", action: { en: "Redo", fa: "انجام دوباره" }, keys: [["mod", "shift", "Z"]] },
  { id: "bold", category: "editing", action: { en: "Bold", fa: "ضخیم" }, keys: [["mod", "B"]] },
  { id: "italic", category: "editing", action: { en: "Italic", fa: "مورب" }, keys: [["mod", "I"]] },
  { id: "underline", category: "editing", action: { en: "Underline", fa: "زیرخط" }, keys: [["mod", "U"]] },
  { id: "exit-highlight", category: "editing", action: { en: "Exit highlight mode", fa: "خروج از حالت هایلایت" }, keys: [["escape"]] },
  { id: "next-cell", category: "tables", action: { en: "Next table cell", fa: "سلول بعدی جدول" }, keys: [["tab"]] },
  { id: "previous-cell", category: "tables", action: { en: "Previous table cell", fa: "سلول قبلی جدول" }, keys: [["shift", "tab"]] },
  { id: "copy-image", category: "images", action: { en: "Copy focused image", fa: "کپی تصویر متمرکز" }, keys: [["mod", "C"]] },
  { id: "paste-image", category: "images", action: { en: "Paste image", fa: "چسباندن تصویر" }, keys: [["mod", "V"]] },
  { id: "duplicate-image", category: "images", action: { en: "Duplicate focused image", fa: "تکثیر تصویر متمرکز" }, keys: [["mod", "D"]] },
  { id: "image-menu", category: "images", action: { en: "Open image actions", fa: "باز کردن عملیات تصویر" }, keys: [["shift", "F10"], ["context-menu"]] },
  { id: "move-image", category: "images", action: { en: "Move focused image", fa: "جابه‌جایی تصویر متمرکز" }, keys: [["arrow-keys"]] },
  { id: "remove-image", category: "images", action: { en: "Remove focused image", fa: "حذف تصویر متمرکز" }, keys: [["delete"], ["backspace"]] },
  { id: "resize-image", category: "image-tools", action: { en: "Resize image", fa: "تغییر اندازهٔ تصویر" }, keys: [["arrow-keys"]] },
  { id: "move-crop", category: "image-tools", action: { en: "Adjust crop position", fa: "تنظیم موقعیت برش" }, keys: [["arrow-keys"]] },
  { id: "zoom-crop-in", category: "image-tools", action: { en: "Zoom crop in", fa: "بزرگ‌نمایی برش" }, keys: [["plus-equals"]] },
  { id: "zoom-crop-out", category: "image-tools", action: { en: "Zoom crop out", fa: "کاهش بزرگ‌نمایی برش" }, keys: [["minus"]] },
  { id: "exit-crop", category: "image-tools", action: { en: "Exit crop mode", fa: "خروج از حالت برش" }, keys: [["escape"]] },
  { id: "resize-banner", category: "image-tools", action: { en: "Resize image banner", fa: "تغییر اندازهٔ بنر تصویر" }, keys: [["arrow-keys"], ["home"], ["end"]] },
];

const SETTINGS_SECTION_IDS = [
  { key: "general", elementId: "settings-general" },
  { key: "accessibility", elementId: "settings-accessibility" },
  { key: "hotkeys", elementId: "settings-hotkeys" },
  { key: "appearance", elementId: "settings-appearance" },
  { key: "security", elementId: "settings-security" },
  { key: "recycle-bin", elementId: "settings-recycle-bin" },
  { key: "replication", elementId: "settings-replication" },
] as const;

interface SecuritySettingsProps {
  initialSection: "general" | "recycle-bin" | "replication";
  onOpenRestored: (noteId: string) => Promise<void>;
  autoLockMinutes: number;
  onAutoLockChange: (minutes: number) => void;
  language: SecurityLanguage;
  onLanguageChange: (language: SecurityLanguage) => void;
  theme: SecurityTheme;
  onThemeChange: (theme: SecurityTheme) => void;
  accentColor: string;
  onAccentColorChange: (color: string) => void;
}

const COPY = {
  en: {
    title: "Settings",
    subtitle: "Workspace preferences",
    restoreDefaults: "Restore defaults",
    restoreDefaultsConfirm: "Restore the default appearance, accent color, accessibility and language settings? Security credentials will not change.",
    defaultsRestored: "Default settings restored.",
    generalTitle: "General",
    generalCopy: "Basic workspace preferences.",
    appearanceTitle: "Appearance",
    appearanceCopy: "Personalize the workspace colors and overall theme.",
    themeTitle: "Color theme",
    themeCopy: "Choose a dark or light workspace.",
    accentColorTitle: "Accent color",
    accentColorCopy: "Choose the primary color for actions, links and interface highlights.",
    darkTheme: "Dark",
    lightTheme: "Light",
    languageTitle: "Interface language",
    languageCopy: "Choose the language used by the Settings page and workspace controls.",
    securityTitle: "Security",
    securityCopy: "Protect your workspace, manage recovery, and control automatic locking.",
    recycleBinTitle: "Recycle Bin",
    recycleBinCopy: "Restore notes that you have deleted from the workspace.",
    replicationTitle: "Replication diagnostics",
    replicationCopy: "Inspect delayed and rejected remote events. Recovered branches show bounded word-level changes against the quarantined source; raw event payloads are not exposed.",
    replicationPending: "Waiting for dependencies",
    replicationRejected: "Quarantined events",
    replicationRefresh: "Refresh diagnostics",
    replicationRetry: "Retry waiting events",
    replicationNoRejected: "No rejected remote events.",
    replicationLoading: "Loading diagnostics…",
    replicationRetrySummary: "Added {appended} events; {pending} still waiting; {rejected} newly quarantined.",
    replicationEventId: "Event ID",
    replicationHlc: "HLC",
    replicationReason: "Reason",
    replicationReviewNote: "Review note (optional)",
    replicationMarkReviewed: "Mark reviewed",
    replicationReviewed: "Reviewed",
    replicationReviewedBy: "Reviewed by device",
    replicationReviewRecorded: "Review receipt recorded. The event remains quarantined.",
    replicationRecoveryTitle: "Recover as a new version",
    replicationRecoveryParent: "Attach recovered content to this existing version",
    replicationRecoveryAction: "Create corrected version",
    replicationRecoveryRecorded: "A new corrective version was appended. The quarantined source event remains unchanged.",
    replicationRecoveryReceipt: "Recovered branch",
    replicationReconciliationReceipt: "Reconciliation version",
    replicationRecoverySource: "Source version",
    replicationRecoveryVersion: "New version",
    replicationRecoverySafety: "Recovery copies the preserved content into a new version linked to the selected valid parent. It does not edit or replay the quarantined event; the new event can replicate normally.",
    replicationCompareTitle: "Compare recovered branches",
    replicationBranchPreview: "Content preview",
    replicationNoPreview: "No text preview is available for this version.",
    replicationSourceVersion: "Quarantined source version",
    replicationChangesFromSource: "Changes from source",
    replicationNoTextChanges: "No title or text changes",
    replicationNoChangesInSample: "No differences found in the inspected portion",
    replicationAddedWords: "Added words",
    replicationRemovedWords: "Removed words",
    replicationAdded: "Added",
    replicationRemoved: "Removed",
    replicationTitleChanged: "Title differs from source",
    replicationDiffTruncated: "Comparison is bounded to the first 400 words and short excerpts.",
    replicationBranchHash: "Content hash",
    replicationCurrentHead: "Current head",
    replicationResolutionOf: "Reconciles branch",
    replicationResolveTitle: "Choose the preferred branch",
    replicationResolveAction: "Append selected branch as current",
    replicationResolutionNote: "Operator note",
    replicationResolutionNoteField: "Operator note (optional; shared with replicas)",
    replicationResolvedMessage: "A new reconciliation version was appended. Every compared branch remains in history.",
    replicationResolveSafety: "This creates a fresh child version containing the selected branch's content. It records your choice without deleting or rewriting any branch.",
    replicationSafetyNote: "Quarantined events remain preserved and are not rewritten or replayed automatically. Retry only rechecks events that are still waiting for dependencies.",
    accessibilityTitle: "Accessibility",
    accessibilityCopy: "Adjust the interface and reading experience to match your needs.",
    hotkeysTitle: "Hotkeys",
    hotkeysSearchLabel: "Search shortcuts",
    hotkeysSearchPlaceholder: "Search shortcuts",
    hotkeysEditing: "Text editing",
    hotkeysTables: "Tables",
    hotkeysImages: "Images",
    hotkeysImageTools: "Image adjustments",
    hotkeysNoMatches: "No shortcuts found.",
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
    passphraseEnabledTitle: "Passphrase protection",
    passphraseEnabledCopy: "Encrypt this workspace and ask for your master passphrase when the app opens.",
    enablePassphrase: "Enable passphrase protection",
    passphraseEnabledMessage: "Passphrase protection is enabled. Save your Recovery Key before dismissing it.",
    disablePassphrase: "Turn off passphrase protection",
    passphraseDisabledMessage: "Passphrase protection is turned off. Your notes remain on this device.",
    disablePassphraseWarning: "The workspace database and encrypted snapshots will be decrypted. Anyone with access to this device may be able to read your notes. Continue?",
    passphraseRequiredForBackup: "Encrypted backups and Recovery Key management are available when passphrase protection is enabled.",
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
    restoreDefaults: "بازگردانی تنظیمات پیش‌فرض",
    restoreDefaultsConfirm: "تنظیمات پیش‌فرض ظاهر، رنگ اصلی، دسترس‌پذیری و زبان بازگردانی شود؟ اطلاعات امنیتی تغییر نمی‌کند.",
    defaultsRestored: "تنظیمات پیش‌فرض بازگردانی شد.",
    generalTitle: "عمومی",
    generalCopy: "تنظیمات اصلی فضای کاری.",
    appearanceTitle: "رنگ‌بندی و ظاهر",
    appearanceCopy: "رنگ‌ها و نمای کلی فضای کاری را شخصی‌سازی کنید.",
    themeTitle: "پوستهٔ رنگی",
    themeCopy: "حالت روشن یا تیرهٔ فضای کاری را انتخاب کنید.",
    accentColorTitle: "رنگ اصلی",
    accentColorCopy: "رنگ اصلی دکمه‌ها، لینک‌ها و نشانگرهای رابط را انتخاب کنید.",
    darkTheme: "تیره",
    lightTheme: "روشن",
    languageTitle: "زبان رابط تنظیمات",
    languageCopy: "زبان مورد استفاده در صفحهٔ تنظیمات و کنترل‌های فضای کاری را انتخاب کنید.",
    securityTitle: "امنیت",
    securityCopy: "از فضای کاری محافظت کنید، بازیابی را مدیریت کنید و قفل خودکار را تنظیم کنید.",
    recycleBinTitle: "سطل بازیافت",
    recycleBinCopy: "یادداشت‌هایی را که از فضای کاری حذف کرده‌اید بازگردانید.",
    replicationTitle: "گزارش همگام‌سازی",
    replicationCopy: "رویدادهای دریافتیِ منتظر یا ردشده را بررسی کنید. شاخه‌های بازیابی‌شده اختلاف واژه‌ای محدودی با نسخهٔ اصلیِ قرنطینه‌شده نشان می‌دهند؛ متن کامل یادداشت نمایش داده نمی‌شود.",
    replicationPending: "در انتظار پیش‌نیاز",
    replicationRejected: "رویدادهای قرنطینه‌شده",
    replicationRefresh: "به‌روزرسانی گزارش",
    replicationRetry: "تلاش دوباره برای رویدادهای منتظر",
    replicationNoRejected: "رویداد ردشده‌ای وجود ندارد.",
    replicationLoading: "در حال بارگذاری گزارش…",
    replicationRetrySummary: "{appended} رویداد ثبت شد؛ {pending} رویداد همچنان منتظر است؛ {rejected} رویداد تازه قرنطینه شد.",
    replicationEventId: "شناسهٔ رویداد",
    replicationHlc: "زمان HLC",
    replicationReason: "علت",
    replicationReviewNote: "یادداشت بررسی (اختیاری)",
    replicationMarkReviewed: "ثبت بررسی",
    replicationReviewed: "بررسی‌شده",
    replicationReviewedBy: "دستگاه بررسی‌کننده",
    replicationReviewRecorded: "رسید بررسی ثبت شد؛ رویداد همچنان در قرنطینه باقی می‌ماند.",
    replicationRecoveryTitle: "بازیابی به‌صورت نسخهٔ جدید",
    replicationRecoveryParent: "اتصال محتوای بازیابی‌شده به این نسخهٔ موجود",
    replicationRecoveryAction: "ساخت نسخهٔ اصلاح‌شده",
    replicationRecoveryRecorded: "نسخهٔ اصلاحی جدید به تاریخچه افزوده شد؛ رویداد قرنطینه‌شده بدون تغییر باقی ماند.",
    replicationRecoveryReceipt: "شاخهٔ بازیابی‌شده",
    replicationReconciliationReceipt: "نسخهٔ آشتی‌دهنده",
    replicationRecoverySource: "نسخهٔ مبدأ",
    replicationRecoveryVersion: "نسخهٔ جدید",
    replicationRecoverySafety: "محتوای نگه‌داری‌شده در قالب نسخه‌ای تازه و متصل به والد معتبر انتخابی ثبت می‌شود. رویداد قرنطینه‌شده ویرایش یا دوباره اجرا نمی‌شود؛ رویداد جدید قابلیت همگام‌سازی دارد.",
    replicationCompareTitle: "مقایسهٔ شاخه‌های بازیابی‌شده",
    replicationBranchPreview: "پیش‌نمایش محتوا",
    replicationNoPreview: "برای این نسخه پیش‌نمایش متنی موجود نیست.",
    replicationSourceVersion: "نسخهٔ اصلیِ قرنطینه‌شده",
    replicationChangesFromSource: "تغییرات نسبت به نسخهٔ اصلی",
    replicationNoTextChanges: "عنوان و متن تغییری نکرده‌اند",
    replicationNoChangesInSample: "در بخش بررسی‌شده تفاوتی پیدا نشد",
    replicationAddedWords: "واژه‌های افزوده‌شده",
    replicationRemovedWords: "واژه‌های حذف‌شده",
    replicationAdded: "افزوده",
    replicationRemoved: "حذف‌شده",
    replicationTitleChanged: "عنوان با نسخهٔ اصلی متفاوت است",
    replicationDiffTruncated: "مقایسه به ۴۰۰ واژهٔ نخست و گزیده‌های کوتاه محدود است.",
    replicationBranchHash: "هش محتوا",
    replicationCurrentHead: "سرنسخهٔ فعلی",
    replicationResolutionOf: "آشتی‌سازی شاخه",
    replicationResolveTitle: "انتخاب شاخهٔ ترجیحی",
    replicationResolveAction: "ثبت شاخه به‌عنوان نسخهٔ فعلی",
    replicationResolutionNote: "یادداشت اپراتور",
    replicationResolutionNoteField: "یادداشت اپراتور (اختیاری و همگام‌شونده با دستگاه‌ها)",
    replicationResolvedMessage: "نسخهٔ آشتی‌دهندهٔ جدید ثبت شد؛ همهٔ شاخه‌های مقایسه‌شده در تاریخچه باقی می‌مانند.",
    replicationResolveSafety: "یک نسخهٔ فرزند تازه با محتوای شاخهٔ انتخابی ساخته می‌شود. انتخاب شما ثبت می‌شود، بدون آنکه شاخه‌ای حذف یا بازنویسی شود.",
    replicationSafetyNote: "رویدادهای قرنطینه‌شده نگه‌داری می‌شوند و به‌صورت خودکار بازنویسی یا اجرا نمی‌شوند. تلاش دوباره فقط رویدادهای منتظر پیش‌نیاز را بررسی می‌کند.",
    accessibilityTitle: "دسترس‌پذیری",
    accessibilityCopy: "ظاهر رابط و تجربهٔ خواندن را متناسب با نیاز خود تنظیم کنید.",
    hotkeysTitle: "میان‌برها",
    hotkeysSearchLabel: "جست‌وجوی میان‌برها",
    hotkeysSearchPlaceholder: "جست‌وجوی میان‌برها",
    hotkeysEditing: "ویرایش متن",
    hotkeysTables: "جدول‌ها",
    hotkeysImages: "تصاویر",
    hotkeysImageTools: "تنظیم تصویر",
    hotkeysNoMatches: "میان‌بری پیدا نشد.",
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
    passphraseEnabledTitle: "محافظت با عبارت عبور",
    passphraseEnabledCopy: "فضای کاری را رمزنگاری کنید تا برنامه هنگام اجرا عبارت عبور اصلی را درخواست کند.",
    enablePassphrase: "فعال‌کردن محافظت با عبارت عبور",
    passphraseEnabledMessage: "محافظت با عبارت عبور فعال شد. پیش از بستن این پیام، کلید بازیابی را ذخیره کنید.",
    disablePassphrase: "غیرفعال‌کردن محافظت با عبارت عبور",
    passphraseDisabledMessage: "محافظت با عبارت عبور غیرفعال شد. یادداشت‌های شما روی همین دستگاه باقی می‌مانند.",
    disablePassphraseWarning: "پایگاه دادهٔ فضای کاری و snapshotهای رمزنگاری‌شده رمزگشایی می‌شوند. هر فردی که به این دستگاه دسترسی داشته باشد ممکن است بتواند یادداشت‌ها را بخواند. ادامه می‌دهید؟",
    passphraseRequiredForBackup: "پشتیبان رمزنگاری‌شده و مدیریت کلید بازیابی، پس از فعال‌کردن محافظت با عبارت عبور در دسترس هستند.",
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
  initialSection,
  onOpenRestored,
  autoLockMinutes,
  onAutoLockChange,
  language,
  onLanguageChange,
  theme,
  onThemeChange,
  accentColor,
  onAccentColorChange,
}: SecuritySettingsProps) {
  const t = COPY[language];
  const isRTL = language === "fa";
  const [activeSection, setActiveSection] = useState<string>(initialSection);
  const [hotkeyQuery, setHotkeyQuery] = useState("");
  const isMacPlatform = /Mac|iPhone|iPad/.test(window.navigator.platform);
  const navigationSections = [
    { ...SETTINGS_SECTION_IDS[0], label: t.generalTitle },
    { ...SETTINGS_SECTION_IDS[1], label: t.accessibilityTitle },
    { ...SETTINGS_SECTION_IDS[2], label: t.hotkeysTitle },
    { ...SETTINGS_SECTION_IDS[3], label: t.appearanceTitle },
    { ...SETTINGS_SECTION_IDS[4], label: t.securityTitle },
    { ...SETTINGS_SECTION_IDS[5], label: t.recycleBinTitle },
    { ...SETTINGS_SECTION_IDS[6], label: t.replicationTitle },
  ];
  const hotkeyCategories: Array<{ key: HotkeyCategory; label: string }> = [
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
    if (!normalizedHotkeyQuery) return true;
    const searchableText = [
      hotkey.action[language],
      ...hotkey.keys.flat().map(getHotkeyKeyLabel),
    ].join(" ").toLocaleLowerCase(language);
    return searchableText.includes(normalizedHotkeyQuery);
  });
  const visibleHotkeyGroups = hotkeyCategories
    .map((category) => ({
      ...category,
      items: visibleHotkeys.filter((hotkey) => hotkey.category === category.key),
    }))
    .filter((category) => category.items.length > 0);
  const [preferences, setPreferences] = useState<SecurityPreferences>({
    passphraseEnabled: false,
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
  const [busyAction, setBusyAction] = useState<"password" | "enable" | "remove" | "recovery" | "backup" | "restore" | "lock" | "preferences" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [replicationDiagnostics, setReplicationDiagnostics] = useState<ReplicationDiagnosticsDto | null>(null);
  const [replicationBusy, setReplicationBusy] = useState(false);
  const [replicationError, setReplicationError] = useState("");
  const [replicationMessage, setReplicationMessage] = useState("");
  const [replicationReviewNotes, setReplicationReviewNotes] = useState<Record<string, string>>({});
  const [replicationRecoveryParents, setReplicationRecoveryParents] = useState<Record<string, string>>({});
  const [replicationResolutionBranches, setReplicationResolutionBranches] = useState<Record<string, string>>({});
  const [replicationResolutionNotes, setReplicationResolutionNotes] = useState<Record<string, string>>({});

  const refreshReplicationDiagnostics = async (): Promise<void> => {
    setReplicationBusy(true);
    setReplicationError("");
    setReplicationMessage("");
    try {
      setReplicationDiagnostics(await window.kos.replication.getDiagnostics());
    } catch (cause) {
      setReplicationError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setReplicationBusy(false);
    }
  };

  const markRejectedReviewed = async (eventId: string): Promise<void> => {
    setReplicationBusy(true);
    setReplicationError("");
    setReplicationMessage("");
    try {
      const note = replicationReviewNotes[eventId]?.trim();
      await window.kos.replication.markRejectedReviewed(eventId, note || undefined);
      setReplicationDiagnostics(await window.kos.replication.getDiagnostics());
      setReplicationReviewNotes((current) => ({ ...current, [eventId]: "" }));
      setReplicationMessage(t.replicationReviewRecorded);
    } catch (cause) {
      setReplicationError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setReplicationBusy(false);
    }
  };

  const recoverRejectedVersion = async (
    sourceRejectedEventId: string,
    availableParentVersionId: string,
  ): Promise<void> => {
    setReplicationBusy(true);
    setReplicationError("");
    setReplicationMessage("");
    try {
      const result = await window.kos.replication.recoverRejectedVersion(
        sourceRejectedEventId,
        availableParentVersionId,
      );
      setReplicationDiagnostics(await window.kos.replication.getDiagnostics());
      setReplicationMessage(`${t.replicationRecoveryRecorded} (${result.versionId})`);
      setReplicationRecoveryParents((current) => {
        const next = { ...current };
        delete next[sourceRejectedEventId];
        return next;
      });
    } catch (cause) {
      setReplicationError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setReplicationBusy(false);
    }
  };

  const resolveRecoveryBranch = async (
    sourceRejectedEventId: string,
    chosenRecoveryEventId: string,
  ): Promise<void> => {
    setReplicationBusy(true);
    setReplicationError("");
    setReplicationMessage("");
    try {
      const result = await window.kos.replication.resolveRecoveryBranch(
        sourceRejectedEventId,
        chosenRecoveryEventId,
        replicationResolutionNotes[sourceRejectedEventId] ?? "",
      );
      setReplicationDiagnostics(await window.kos.replication.getDiagnostics());
      setReplicationResolutionBranches((current) => {
        const next = { ...current };
        delete next[sourceRejectedEventId];
        return next;
      });
      setReplicationResolutionNotes((current) => {
        const next = { ...current };
        delete next[sourceRejectedEventId];
        return next;
      });
      setReplicationMessage(`${t.replicationResolvedMessage} (${result.versionId})`);
    } catch (cause) {
      setReplicationError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setReplicationBusy(false);
    }
  };

  const retryWaitingEvents = async (): Promise<void> => {
    setReplicationBusy(true);
    setReplicationError("");
    setReplicationMessage("");
    try {
      const result: ReplicationRetryResultDto = await window.kos.replication.retryPending();
      setReplicationDiagnostics(await window.kos.replication.getDiagnostics());
      setReplicationMessage(t.replicationRetrySummary
        .replace("{appended}", String(result.appended))
        .replace("{pending}", String(result.pending))
        .replace("{rejected}", String(result.rejected)));
    } catch (cause) {
      setReplicationError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setReplicationBusy(false);
    }
  };

  useEffect(() => {
    if (activeSection !== "replication") return;
    let cancelled = false;
    setReplicationBusy(true);
    setReplicationError("");
    window.kos.replication.getDiagnostics().then((result) => {
      if (!cancelled) setReplicationDiagnostics(result);
    }).catch((cause: unknown) => {
      if (!cancelled) setReplicationError(cause instanceof Error ? cause.message : t.error);
    }).finally(() => {
      if (!cancelled) setReplicationBusy(false);
    });
    return () => { cancelled = true; };
  }, [activeSection, t.error]);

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

  const handleEnablePassphrase = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError(t.mismatch);
      return;
    }
    await run("enable", async () => {
      const result = await window.kos.security.setup(newPassword);
      setRecoveryKey(result.recoveryKey);
      setRecoverySaved(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      const next = await window.kos.security.getPreferences();
      setPreferences(next);
      onAutoLockChange(next.autoLockMinutes);
      setMessage(t.passphraseEnabledMessage);
    });
  };

  const handleDisablePassphrase = async () => {
    if (!currentPassword || !window.confirm(t.disablePassphraseWarning)) return;
    await run("remove", async () => {
      await window.kos.security.removePassphrase(currentPassword);
      setCurrentPassword("");
      setPreferences({ passphraseEnabled: false, autoLockMinutes: 0 });
      onAutoLockChange(0);
      setMessage(t.passphraseDisabledMessage);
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

  const handleRestoreDefaults = () => {
    if (!window.confirm(t.restoreDefaultsConfirm)) return;
    updateAccessibility(DEFAULT_ACCESSIBILITY_PREFERENCES);
    onThemeChange("dark");
    onAccentColorChange(DEFAULT_ACCENT_COLOR);
    onLanguageChange("en");
    setError("");
    setMessage(COPY.en.defaultsRestored);
  };

  return (
    <section
      className="security-settings"
      data-testid="security-settings"
      aria-labelledby="security-settings-title"
      dir={isRTL ? "rtl" : "ltr"}
    >
        <div className="security-settings__layout">
          <aside className="security-settings__toc" dir={isRTL ? "rtl" : "ltr"}>
            <header className="security-settings__header">
              <h1 id="security-settings-title">{t.title}</h1>
            </header>
            <nav className="security-settings__toc-nav" aria-label={t.title}>
              <ol className="note-toc__list security-settings__toc-list">
                <span
                  className="note-toc__indicator"
                  aria-hidden="true"
                  style={{
                    height: "22px",
                    transform: `translateY(${navigationSections.findIndex((section) => section.key === activeSection) * 42}px)`,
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
              <h2>{t.hotkeysTitle}</h2>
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
              </div>
              <div className="security-settings__hotkeys-groups">
                {visibleHotkeyGroups.map((group) => (
                  <section key={group.key} className="security-settings__hotkeys-group" aria-labelledby={`settings-hotkeys-group-${group.key}`}>
                    <h3 id={`settings-hotkeys-group-${group.key}`}>{group.label}</h3>
                    <ul className="security-settings__hotkeys-list">
                      {group.items.map((hotkey) => (
                        <li key={hotkey.id} className="security-settings__hotkeys-item" data-testid={`settings-hotkey-${hotkey.id}`} data-category={hotkey.category}>
                          <span className="security-settings__hotkeys-name">{hotkey.action[language]}</span>
                          <span className="security-settings__hotkeys-combinations" dir="ltr">
                            {hotkey.keys.map((sequence, sequenceIndex) => (
                              <span className="security-settings__hotkeys-sequence" key={`${hotkey.id}-sequence-${sequenceIndex}`} aria-label={sequence.map(getHotkeyKeyLabel).join(" + ")}>
                                {sequenceIndex > 0 && <span className="security-settings__hotkeys-or">{t.hotkeysOr}</span>}
                                {sequence.map((key, keyIndex) => (
                                  <span className="security-settings__hotkeys-key" key={`${hotkey.id}-${sequenceIndex}-${keyIndex}`}>
                                    {keyIndex > 0 && <span aria-hidden="true">+</span>}
                                    <kbd>{getHotkeyKeyLabel(key)}</kbd>
                                  </span>
                                ))}
                              </span>
                            ))}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              {visibleHotkeys.length === 0 && <p className="security-settings__hotkeys-empty" role="status">{t.hotkeysNoMatches}</p>}
            </section>
          )}

          {activeSection === "appearance" && (
            <section id="settings-appearance" data-testid="settings-section-appearance" className="security-settings__section">
              <div className="security-settings__section-heading">
                <div>
                  <h2>{t.appearanceTitle}</h2>
                  <p>{t.appearanceCopy}</p>
                </div>
              </div>
              <div className="security-settings__appearance">
                <div className="security-settings__appearance-row">
                  <div className="security-settings__appearance-copy">
                    <h3>{t.themeTitle}</h3>
                    <p>{t.themeCopy}</p>
                  </div>
                  <div className="security-settings__appearance-control">
                    <label htmlFor="settings-theme" className="visually-hidden">{t.themeTitle}</label>
                    <select
                      id="settings-theme"
                      data-testid="settings-theme"
                      aria-label={t.themeTitle}
                      value={theme}
                      disabled={busy}
                      onChange={(event) => onThemeChange(event.target.value as SecurityTheme)}
                    >
                      <option value="dark">{t.darkTheme}</option>
                      <option value="light">{t.lightTheme}</option>
                    </select>
                  </div>
                </div>
                <div className="security-settings__appearance-row">
                  <div className="security-settings__appearance-copy">
                    <h3>{t.accentColorTitle}</h3>
                    <p>{t.accentColorCopy}</p>
                  </div>
                  <div className="security-settings__accent-control">
                    <label htmlFor="settings-accent-color" className="visually-hidden">{t.accentColorTitle}</label>
                    <input
                      id="settings-accent-color"
                      data-testid="settings-accent-color"
                      type="color"
                      aria-label={t.accentColorTitle}
                      aria-describedby="settings-accent-color-value"
                      value={accentColor.toLowerCase()}
                      disabled={busy}
                      onChange={(event) => onAccentColorChange(event.target.value)}
                    />
                    <output id="settings-accent-color-value" data-testid="settings-accent-color-value">
                      {accentColor}
                    </output>
                  </div>
                </div>
              </div>
            </section>
          )}

          {activeSection === "general" && (
            <section id="settings-general" data-testid="settings-section-general" className="security-settings__section security-settings__general">
              <div className="security-settings__section-heading">
                <div>
                  <h2>{t.generalTitle}</h2>
                  <p>{t.generalCopy}</p>
                </div>
              </div>
              <div className="security-settings__general-option">
                <div className="security-settings__general-copy">
                  <h3>{t.languageTitle}</h3>
                  <p>{t.languageCopy}</p>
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
              </div>
            </section>
          )}

          {activeSection === "recycle-bin" && (
            <section
              id="settings-recycle-bin"
              data-testid="settings-section-recycle-bin"
              className="security-settings__section security-settings__recycle-bin"
            >
              <TrashPage onOpenRestored={onOpenRestored} language={language} />
            </section>
          )}

          {activeSection === "replication" && (
            <section
              id="settings-replication"
              data-testid="settings-section-replication"
              className="security-settings__section security-settings__replication"
            >
              <div className="security-settings__section-heading">
                <div>
                  <h2>{t.replicationTitle}</h2>
                  <p>{t.replicationCopy}</p>
                </div>
              </div>

              <div className="security-settings__replication-actions">
                <button
                  type="button"
                  className="security-settings__secondary"
                  data-testid="replication-refresh"
                  disabled={replicationBusy}
                  onClick={() => void refreshReplicationDiagnostics()}
                >
                  {t.replicationRefresh}
                </button>
                <button
                  type="button"
                  className="security-settings__primary"
                  data-testid="replication-retry-pending"
                  disabled={replicationBusy || !replicationDiagnostics || replicationDiagnostics.pendingCount === 0}
                  onClick={() => void retryWaitingEvents()}
                >
                  {t.replicationRetry}
                </button>
              </div>

              {replicationBusy && <p className="security-settings__message" role="status">{t.replicationLoading}</p>}
              {replicationError && <p className="security-settings__error" role="alert">{replicationError}</p>}
              {replicationMessage && <p className="security-settings__message" role="status">{replicationMessage}</p>}

              {replicationDiagnostics && (
                <>
                  <div className="security-settings__replication-counts">
                    <div>
                      <span>{t.replicationPending}</span>
                      <strong data-testid="replication-pending-count">{replicationDiagnostics.pendingCount}</strong>
                    </div>
                    <div>
                      <span>{t.replicationRejected}</span>
                      <strong data-testid="replication-rejected-count">{replicationDiagnostics.rejected.length}</strong>
                    </div>
                  </div>

                  <p className="security-settings__replication-note">{t.replicationSafetyNote}</p>

                  {replicationDiagnostics.rejected.length === 0 ? (
                    <p className="security-settings__replication-empty" data-testid="replication-empty">
                      {t.replicationNoRejected}
                    </p>
                  ) : (
                    <ol className="security-settings__replication-list" data-testid="replication-rejected-list">
                      {replicationDiagnostics.rejected.map((item) => (
                        <li className="security-settings__replication-item" key={item.eventId}>
                          <div className="security-settings__replication-item-heading">
                            <strong>{item.eventType}</strong>
                            <time dateTime={item.rejectedAt}>{item.rejectedAt}</time>
                          </div>
                          <dl>
                            <div>
                              <dt>{t.replicationEventId}</dt>
                              <dd><code>{item.eventId}</code></dd>
                            </div>
                            <div>
                              <dt>{t.replicationHlc}</dt>
                              <dd><code>{item.hlc}</code></dd>
                            </div>
                            <div>
                              <dt>{t.replicationReason}</dt>
                              <dd>{item.reason}</dd>
                            </div>
                          </dl>
                          {item.recoveries.length > 0 ? (
                            <section className="security-settings__replication-branch-compare" data-testid={`replication-recovery-receipts-${item.eventId}`}>
                              <h4>{t.replicationCompareTitle}</h4>
                              {item.sourceVersion && (
                                <div className="security-settings__replication-source-version" data-testid={`replication-source-version-${item.eventId}`}>
                                  <strong>{t.replicationSourceVersion}</strong>
                                  <span>{item.sourceVersion.title}</span>
                                  <p>{item.sourceVersion.preview || t.replicationNoPreview}</p>
                                  <code>{item.sourceVersion.versionId}</code>
                                  <code>{item.sourceVersion.contentHash}</code>
                                </div>
                              )}
                              <div className="security-settings__replication-recoveries">
                                {item.recoveries.map((recovery) => (
                                  <article className="security-settings__replication-recovery" key={recovery.recoveryEventId}>
                                    <div className="security-settings__replication-branch-heading">
                                      <strong>{recovery.title || t.replicationRecoveryReceipt}</strong>
                                      <span>{recovery.resolvesRecoveryEventId ? t.replicationReconciliationReceipt : t.replicationRecoveryReceipt}</span>
                                      {recovery.isCurrentHead && <span>{t.replicationCurrentHead}</span>}
                                    </div>
                                    <p>{recovery.preview || t.replicationNoPreview}</p>
                                    {recovery.contentDiff && (
                                      <div className="security-settings__replication-content-diff" data-testid={`replication-content-diff-${recovery.recoveryEventId}`}>
                                        <div className="security-settings__replication-content-diff-heading">
                                          <strong>{t.replicationChangesFromSource}</strong>
                                          <span>{recovery.contentDiff.isIdentical
                                            ? t.replicationNoTextChanges
                                            : recovery.contentDiff.addedWordCount + recovery.contentDiff.removedWordCount > 0
                                              ? `${recovery.contentDiff.addedWordCount} ${t.replicationAddedWords.toLocaleLowerCase(language)} · ${recovery.contentDiff.removedWordCount} ${t.replicationRemovedWords.toLocaleLowerCase(language)}`
                                              : t.replicationNoChangesInSample}</span>
                                        </div>
                                        {recovery.contentDiff.titleChanged && (
                                          <p className="security-settings__replication-diff-title">{t.replicationTitleChanged}</p>
                                        )}
                                        {recovery.contentDiff.addedPreview && (
                                          <p><strong>{t.replicationAdded}:</strong> <ins>{recovery.contentDiff.addedPreview}</ins></p>
                                        )}
                                        {recovery.contentDiff.removedPreview && (
                                          <p><strong>{t.replicationRemoved}:</strong> <del>{recovery.contentDiff.removedPreview}</del></p>
                                        )}
                                        {recovery.contentDiff.truncated && (
                                          <small>{t.replicationDiffTruncated}</small>
                                        )}
                                      </div>
                                    )}
                                    {recovery.resolutionNote && (
                                      <p className="security-settings__replication-resolution-note">
                                        <strong>{t.replicationResolutionNote}:</strong> {recovery.resolutionNote}
                                      </p>
                                    )}
                                    <dl>
                                      <div>
                                        <dt>{t.replicationRecoveryVersion}</dt>
                                        <dd><code>{recovery.versionId}</code></dd>
                                      </div>
                                      <div>
                                        <dt>{t.replicationRecoveryParent}</dt>
                                        <dd><code>{recovery.parentVersionId}</code></dd>
                                      </div>
                                      <div>
                                        <dt>{t.replicationBranchHash}</dt>
                                        <dd><code>{recovery.contentHash}</code></dd>
                                      </div>
                                      {recovery.resolvesRecoveryEventId && (
                                        <div>
                                          <dt>{t.replicationResolutionOf}</dt>
                                          <dd><code>{recovery.resolvesRecoveryEventId}</code></dd>
                                        </div>
                                      )}
                                    </dl>
                                    <time dateTime={recovery.hlc}>{recovery.hlc}</time>
                                  </article>
                                ))}
                              </div>
                              {item.recoveries
                                .filter((recovery) => recovery.resolvesRecoveryEventId === null)
                                .filter((recovery) => !item.recoveries.some(
                                  (entry) => entry.resolvesRecoveryEventId === recovery.recoveryEventId,
                                )).length > 0 && (
                                <div className="security-settings__replication-resolution-form">
                                  <strong>{t.replicationResolveTitle}</strong>
                                  <label>
                                    <span>{t.replicationResolveTitle}</span>
                                    <select
                                      data-testid={`replication-resolution-choice-${item.eventId}`}
                                      value={replicationResolutionBranches[item.eventId] ??
                                        item.recoveries.filter((recovery) => recovery.resolvesRecoveryEventId === null)
                                          .filter((recovery) => !item.recoveries.some(
                                            (entry) => entry.resolvesRecoveryEventId === recovery.recoveryEventId,
                                          ))[0]!.recoveryEventId}
                                      disabled={replicationBusy}
                                      onChange={(event) => setReplicationResolutionBranches((current) => ({
                                        ...current,
                                        [item.eventId]: event.target.value,
                                      }))}
                                    >
                                      {item.recoveries
                                        .filter((recovery) => recovery.resolvesRecoveryEventId === null)
                                        .filter((recovery) => !item.recoveries.some(
                                          (entry) => entry.resolvesRecoveryEventId === recovery.recoveryEventId,
                                        ))
                                        .map((recovery) => (
                                          <option key={recovery.recoveryEventId} value={recovery.recoveryEventId}>
                                            {recovery.title} — {recovery.hlc} — {recovery.versionId}
                                          </option>
                                        ))}
                                    </select>
                                  </label>
                                  <label className="security-settings__replication-resolution-note-field">
                                    <span>{t.replicationResolutionNoteField}</span>
                                    <textarea
                                      data-testid={`replication-resolution-note-${item.eventId}`}
                                      value={replicationResolutionNotes[item.eventId] ?? ""}
                                      maxLength={512}
                                      rows={3}
                                      disabled={replicationBusy}
                                      onChange={(event) => setReplicationResolutionNotes((current) => ({
                                        ...current,
                                        [item.eventId]: event.target.value,
                                      }))}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    className="security-settings__secondary"
                                    data-testid={`replication-resolve-${item.eventId}`}
                                    disabled={replicationBusy}
                                    onClick={() => void resolveRecoveryBranch(
                                      item.eventId,
                                      replicationResolutionBranches[item.eventId] ??
                                        item.recoveries.filter((recovery) => recovery.resolvesRecoveryEventId === null)
                                          .filter((recovery) => !item.recoveries.some(
                                            (entry) => entry.resolvesRecoveryEventId === recovery.recoveryEventId,
                                          ))[0]!.recoveryEventId,
                                    )}
                                  >
                                    {t.replicationResolveAction}
                                  </button>
                                  <p>{t.replicationResolveSafety}</p>
                                </div>
                              )}
                            </section>
                          ) : item.recoveryCandidates.length > 0 ? (
                            <div className="security-settings__replication-recovery-form">
                              <strong>{t.replicationRecoveryTitle}</strong>
                              <label>
                                <span>{t.replicationRecoveryParent}</span>
                                <select
                                  data-testid={`replication-recovery-parent-${item.eventId}`}
                                  value={replicationRecoveryParents[item.eventId] ?? item.recoveryCandidates[0]!.versionId}
                                  disabled={replicationBusy}
                                  onChange={(event) => setReplicationRecoveryParents((current) => ({
                                    ...current,
                                    [item.eventId]: event.target.value,
                                  }))}
                                >
                                  {item.recoveryCandidates.map((candidate) => (
                                    <option key={candidate.versionId} value={candidate.versionId}>
                                      {candidate.hlc} — {candidate.versionId}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <button
                                type="button"
                                className="security-settings__secondary"
                                data-testid={`replication-recover-${item.eventId}`}
                                disabled={replicationBusy}
                                onClick={() => void recoverRejectedVersion(
                                  item.eventId,
                                  replicationRecoveryParents[item.eventId] ?? item.recoveryCandidates[0]!.versionId,
                                )}
                              >
                                {t.replicationRecoveryAction}
                              </button>
                              <p>{t.replicationRecoverySafety}</p>
                            </div>
                          ) : null}
                          {item.review ? (
                            <div className="security-settings__replication-review" data-testid={`replication-review-receipt-${item.eventId}`}>
                              <strong>{t.replicationReviewed}</strong>
                              <span>{t.replicationReviewedBy}: <code>{item.review.reviewedByDeviceId}</code></span>
                              <time dateTime={item.review.reviewedAt}>{item.review.reviewedAt}</time>
                              {item.review.note && <p>{item.review.note}</p>}
                            </div>
                          ) : (
                            <div className="security-settings__replication-review-form">
                              <label>
                                <span>{t.replicationReviewNote}</span>
                                <input
                                  type="text"
                                  maxLength={512}
                                  data-testid={`replication-review-note-${item.eventId}`}
                                  value={replicationReviewNotes[item.eventId] ?? ""}
                                  disabled={replicationBusy}
                                  onChange={(event) => setReplicationReviewNotes((current) => ({
                                    ...current,
                                    [item.eventId]: event.target.value,
                                  }))}
                                />
                              </label>
                              <button
                                type="button"
                                className="security-settings__secondary"
                                data-testid={`replication-mark-reviewed-${item.eventId}`}
                                disabled={replicationBusy}
                                onClick={() => void markRejectedReviewed(item.eventId)}
                              >
                                {t.replicationMarkReviewed}
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}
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
                    <h3>{preferences.passphraseEnabled ? t.passwordTitle : t.passphraseEnabledTitle}</h3>
                    <p>{preferences.passphraseEnabled ? t.passwordCopy : t.passphraseEnabledCopy}</p>
                  </div>
                </div>
                {preferences.passphraseEnabled ? (
                  <>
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
                      <button type="button" className="security-settings__secondary" onClick={() => void handleDisablePassphrase()} disabled={busy || !currentPassword}>
                        {busyAction === "remove" ? t.working : t.disablePassphrase}
                      </button>
                    </div>
                  </>
                ) : (
                  <form className="security-settings__form" onSubmit={(event) => void handleEnablePassphrase(event)}>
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
                    <button className="security-settings__primary" type="submit" disabled={busy || !newPassword || !confirmPassword}>
                      {busyAction === "enable" ? t.changing : t.enablePassphrase}
                    </button>
                  </form>
                )}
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
                  disabled={busy || !preferences.passphraseEnabled}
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
              {preferences.passphraseEnabled ? (
                <>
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
                </>
              ) : (
                <p className="security-settings__detail">{t.passphraseRequiredForBackup}</p>
              )}
            </section>
          )}


            {message && <p className="security-settings__message" role="status">{message}</p>}
            {error && <p className="security-settings__error" role="alert">{error}</p>}
            <footer className="security-settings__restore-defaults">
              <button type="button" data-testid="settings-restore-defaults" onClick={handleRestoreDefaults}>
                {t.restoreDefaults}
              </button>
            </footer>
          </div>
        </div>

    </section>
  );
}
