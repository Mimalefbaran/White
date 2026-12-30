import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { BackupCredentialType, SecurityPreferences } from "../../shared/ipc";

type SecurityLanguage = "en" | "fa";
type SecurityTheme = "dark" | "light";

const SETTINGS_SECTION_IDS = [
  { key: "appearance", elementId: "settings-appearance" },
  { key: "language", elementId: "settings-language-section" },
  { key: "password", elementId: "settings-password" },
  { key: "auto-lock", elementId: "settings-auto-lock-section" },
  { key: "backup", elementId: "settings-backup" },
  { key: "restore", elementId: "settings-restore" },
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
    passwordTitle: "Master passphrase",
    passwordCopy: "Change the passphrase that protects this workspace. Your encrypted database does not need to be rewritten.",
    current: "Current passphrase",
    next: "New passphrase",
    confirm: "Confirm new passphrase",
    updatePassword: "Change passphrase",
    changing: "Updating…",
    recoveryTitle: "Recovery key",
    recoveryCopy: "Replace the current Recovery Key. The new key is shown once; the previous key stops working for this workspace.",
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
    chooseRecovery: "Save the Recovery Key before continuing.",
    mismatch: "The new passphrases do not match.",
    error: "The operation could not be completed.",
    local: "All security operations are performed locally on this device.",
    working: "Working…",
    appearanceDetails: "Theme changes apply immediately and remain active for this device.",
    languageDetails: "English uses left-to-right layout; Persian automatically switches the interface direction.",
    passwordPolicy: "Use at least 12 characters. Choose a unique passphrase that you do not reuse elsewhere.",
    passwordLength: "Passphrase length", characters: "characters",
    showPassphrases: "Show passphrases", hidePassphrases: "Hide passphrases",
    recoveryAdvice: "Store the Recovery Key offline, separately from this device. Anyone with this key can recover the encrypted workspace.",
    lockDetails: "The timer resets after keyboard, pointer, touch or scrolling activity. Never disables inactivity locking.",
    backupChecklistTitle: "Before creating a backup",
    backupChecklist: ["Choose a location you can find later.", "Keep the .wbackup file private; it contains encrypted workspace data.", "Store the matching master passphrase or Recovery Key separately."],
    backupFormat: "Backup format", backupFormatValue: "Encrypted .wbackup archive",
    restoreSafetyTitle: "Restore safety",
    restoreSafety: "The selected backup replaces the active workspace after verification. The current workspace is archived separately.",
    restoreSteps: ["Select the credential belonging to this backup.", "Enter its matching passphrase or Recovery Key.", "Choose the .wbackup file in the system dialog."],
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
    passwordTitle: "گذرواژهٔ اصلی",
    passwordCopy: "گذرواژهٔ محافظ فضای کاری را تغییر دهید. دیتابیس رمزنگاری‌شده نیازی به رمزنگاری مجدد ندارد.",
    current: "گذرواژهٔ فعلی",
    next: "گذرواژهٔ جدید",
    confirm: "تکرار گذرواژهٔ جدید",
    updatePassword: "تغییر گذرواژه",
    changing: "در حال به‌روزرسانی…",
    recoveryTitle: "کلید بازیابی",
    recoveryCopy: "کلید فعلی را با یک Recovery Key جدید جایگزین کنید. کلید تازه فقط یک بار نمایش داده می‌شود و کلید قبلی دیگر معتبر نخواهد بود.",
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
    chooseRecovery: "پیش از ادامه، Recovery Key را ذخیره کنید.",
    mismatch: "گذرواژه‌های جدید یکسان نیستند.",
    error: "انجام عملیات ممکن نشد.",
    local: "تمام عملیات امنیتی روی همین دستگاه انجام می‌شوند.",
    working: "در حال انجام…",
    appearanceDetails: "تغییر پوسته بلافاصله اعمال می‌شود و برای همین دستگاه باقی می‌ماند.",
    languageDetails: "زبان انگلیسی چیدمان چپ‌به‌راست و فارسی چیدمان راست‌به‌چپ را فعال می‌کند.",
    passwordPolicy: "گذرواژه باید دست‌کم ۱۲ نویسه داشته باشد. از گذرواژه‌ای منحصربه‌فرد استفاده کنید.",
    passwordLength: "طول گذرواژه", characters: "نویسه",
    showPassphrases: "نمایش گذرواژه‌ها", hidePassphrases: "پنهان کردن گذرواژه‌ها",
    recoveryAdvice: "کلید بازیابی را به‌صورت آفلاین و جدا از این دستگاه نگهداری کنید. هر فردی که این کلید را داشته باشد می‌تواند فضای کاری را بازیابی کند.",
    lockDetails: "زمان‌سنج با فعالیت صفحه‌کلید، اشاره‌گر، لمس یا پیمایش از نو تنظیم می‌شود. گزینهٔ هرگز قفل خودکار را غیرفعال می‌کند.",
    backupChecklistTitle: "پیش از ساخت نسخهٔ پشتیبان",
    backupChecklist: ["مکانی را انتخاب کنید که بعداً بتوانید آن را پیدا کنید.", "فایل ‎.wbackup‎ را خصوصی نگه دارید؛ این فایل شامل داده‌های رمزنگاری‌شده است.", "گذرواژهٔ اصلی یا کلید بازیابی متناظر را جداگانه نگهداری کنید."],
    backupFormat: "قالب نسخهٔ پشتیبان", backupFormatValue: "بایگانی رمزنگاری‌شدهٔ ‎.wbackup‎",
    restoreSafetyTitle: "نکات ایمنی بازیابی",
    restoreSafety: "پس از تأیید اعتبارنامه، نسخهٔ انتخاب‌شده جایگزین فضای کاری فعال می‌شود. فضای کاری فعلی جداگانه بایگانی می‌شود.",
    restoreSteps: ["نوع اعتبارنامهٔ مربوط به همین نسخه را انتخاب کنید.", "گذرواژه یا کلید بازیابی متناظر را وارد کنید.", "فایل ‎.wbackup‎ را در پنجرهٔ سیستمی انتخاب کنید."],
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
  const [activeSection, setActiveSection] = useState<string>("appearance");
  const navigationSections = [
    { ...SETTINGS_SECTION_IDS[0], label: t.appearanceTitle },
    { ...SETTINGS_SECTION_IDS[1], label: t.languageTitle },
    { ...SETTINGS_SECTION_IDS[2], label: t.passwordTitle },
    { ...SETTINGS_SECTION_IDS[3], label: t.autoTitle },
    { ...SETTINGS_SECTION_IDS[4], label: t.backupTitle },
    { ...SETTINGS_SECTION_IDS[5], label: t.restoreTitle },
  ];
  const [preferences, setPreferences] = useState<SecurityPreferences>({
    autoLockMinutes,
  });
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
              <p className="security-settings__detail">{t.appearanceDetails}</p>
              <div className="security-settings__option-preview" aria-hidden="true"><span className="security-settings__preview-swatch security-settings__preview-swatch--dark" /><span className="security-settings__preview-swatch security-settings__preview-swatch--light" /><span>{theme === "dark" ? t.darkTheme : t.lightTheme}</span></div>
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
              <p className="security-settings__detail">{t.languageDetails}</p>
              <div className="security-settings__language-preview" lang={language} dir={isRTL ? "rtl" : "ltr"}><span>{language === "fa" ? "نمونهٔ متن فارسی" : "English interface preview"}</span><span className="security-settings__direction-tag">{isRTL ? "RTL" : "LTR"}</span></div>
            </div>
          </section>

)}

          {activeSection === "password" && (
<section id="settings-password" data-testid="settings-section-password" className="security-settings__section">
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
              <p className="security-settings__password-length">{t.passwordLength}: {newPassword.length} {t.characters}</p>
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

)}

          {activeSection === "auto-lock" && (
<section id="settings-auto-lock-section" data-testid="settings-section-auto-lock" className="security-settings__section">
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
            <p className="security-settings__detail">{t.lockDetails}</p>
            <div className="security-settings__setting-row"><span>{t.autoTitle}</span><strong>{preferences.autoLockMinutes === 0 ? t.never : String(preferences.autoLockMinutes) + " min"}</strong></div>
          </section>

)}

          {activeSection === "backup" && (
<section id="settings-backup" data-testid="settings-section-backup" className="security-settings__section">
            <div className="security-settings__section-heading">
              <div>
                <h3>{t.backupTitle}</h3>
                <p>{t.backupCopy}</p>
              </div>
              <button type="button" className="security-settings__secondary" onClick={() => void handleBackup()} disabled={busy}>
                {busyAction === "backup" ? t.backupCreating : t.createBackup}
              </button>
            </div>
            <div className="security-settings__info-panel"><h4>{t.backupChecklistTitle}</h4><ul>{t.backupChecklist.map((item) => <li key={item}>{item}</li>)}</ul><div className="security-settings__setting-row"><span>{t.backupFormat}</span><strong>{t.backupFormatValue}</strong></div></div>
          </section>

)}

          {activeSection === "restore" && (
<section id="settings-restore" data-testid="settings-section-restore" className="security-settings__section security-settings__restore">
              <div className="security-settings__section-heading">
                <div>
                  <h3>{t.restoreTitle}</h3>
                  <p>{t.restoreCopy}</p>
                </div>
              </div>
              <div className="security-settings__info-panel"><h4>{t.restoreSafetyTitle}</h4><p>{t.restoreSafety}</p><ol>{t.restoreSteps.map((item) => <li key={item}>{item}</li>)}</ol></div>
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

)}

          </div>
          {message && <p className="security-settings__message" role="status">{message}</p>}
          {error && <p className="security-settings__error" role="alert">{error}</p>}
        </div>

        <footer className="security-settings__footer">
          <span>{t.local}</span>
          <button type="button" className="security-settings__lock" onClick={() => void handleLock()} disabled={busy}>
            {busyAction === "lock" ? t.working : t.lock}
          </button>
        </footer>
    </section>
  );
}
