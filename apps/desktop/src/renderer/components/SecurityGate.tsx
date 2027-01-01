import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent as ReactKeyboardEvent } from "react";
import type { SecurityStatus } from "../../shared/ipc";

type GateMode = "loading" | "setup" | "unlock" | "recovery" | "show-recovery" | "damaged";

interface SecurityGateProps {
  onUnlocked: () => void;
}


type SecurityLanguage = "en" | "fa";

const COPY = {
  en: {
    language: "Language",
    languageMenuTitle: "DISPLAY LANGUAGE",
    loadingTitle: "Preparing your workspace",
    loadingDescription: "Checking the local security state…",
    setupTitle: "A private space, protected.",
    setupDescription: "Set a master passphrase to encrypt your workspace. Your notes remain on this device.",
    recoveryTitle: "Keep a key to get back in.",
    recoveryDescription: "Your Recovery Key is the independent way to restore access if your passphrase is forgotten. It is shown only once.",
    unlockTitle: "Welcome back.",
    unlockDescription: "Unlock your encrypted workspace to continue where you left off.",
    recoverTitle: "Recover your workspace.",
    recoverDescription: "Use the Recovery Key saved during setup, then choose a new master passphrase.",
    damagedTitle: "Your workspace needs attention.",
    damagedDescription: "White could not validate the security metadata or find the encrypted database. Restore both the workspace database and its security metadata from a matching backup. Do not delete either file.",
    existingWorkspace: "An existing workspace was found. Its notes and history will be preserved and encrypted in place.",
    masterPassphrase: "Master passphrase",
    createPlaceholder: "At least 12 characters",
    confirmPassphrase: "Confirm passphrase",
    enterAgain: "Enter it again",
    passphraseHint: "Your passphrase is never stored. It unlocks a random database key protected by authenticated encryption.",
    securing: "Securing workspace…",
    createWorkspace: "Create secure workspace",
    recoveryLabel: "YOUR RECOVERY KEY",
    recoveryAria: "Recovery Key",
    recoveryWarning: "Store this key outside your device, preferably in a trusted password manager. Anyone with it can recover your workspace.",
    savedRecovery: "I have safely saved my Recovery Key.",
    continueWorkspace: "Continue to workspace",
    unlocking: "Unlocking…",
    unlockWorkspace: "Unlock workspace",
    yourPassphrase: "Your master passphrase",
    forgotPassphrase: "Forgot your passphrase?",
    useRecoveryKey: "Use Recovery Key",
    recoveryKey: "Recovery Key",
    recoveryPlaceholder: "XXXX-XXXX-XXXX-…",
    newMasterPassphrase: "New master passphrase",
    confirmNewPassphrase: "Confirm new passphrase",
    recovering: "Recovering workspace…",
    recoverUnlock: "Recover and unlock",
    backToPassphrase: "Back to passphrase",
    createNewWorkspace: "Create a new workspace instead",
    createNewWorkspaceConfirmTitle: "Create a new workspace?",
    createNewWorkspaceConfirm: "The current workspace will be moved to a separate recovery folder and kept intact. A new, empty workspace will be created. Your existing data will not be deleted.",
    confirmCancel: "Cancel",
    confirmContinue: "Create new workspace",
    confirmEyebrow: "WORKSPACE / NEW SPACE",
    newWorkspaceFailed: "A new workspace could not be created.",
    securityStep: "Security",
    workspaceStep: "Workspace",
    localEncryption: "LOCAL ENCRYPTION",
    notesStay: "Your notes stay on this device.",
    visualAria: "A private workspace",
    visualEyebrow: "WHITE / PRIVATE WORKSPACE",
    visualTitle: "Your knowledge, in a space of your own.",
    visualDescription: "A focused place for your notes, protected on this device and always in your control.",
    workspaceIntegrity: "WORKSPACE INTEGRITY",
    privateDesign: "PRIVATE BY DESIGN",
    passphraseMismatch: "The passphrases do not match.",
    newPassphraseMismatch: "The new passphrases do not match.",
    showPassphrase: "Show",
    hidePassphrase: "Hide",
    capsLockOn: "Caps Lock is on",
    statusReadError: "Security status could not be read. Check the workspace files and restart the app.",
    setupFailed: "The workspace could not be secured.",
    unlockFailed: "The workspace could not be unlocked.",
    recoveryFailed: "The workspace could not be recovered.",
    genericError: "The security operation could not be completed. Try again."
  },
  fa: {
    language: "زبان",
    languageMenuTitle: "زبان رابط",
    loadingTitle: "در حال آماده‌سازی فضای کاری شما",
    loadingDescription: "در حال بررسی وضعیت امنیتی محلی…",
    setupTitle: "فضایی خصوصی، با حفاظت کامل.",
    setupDescription: "برای رمزنگاری فضای کاری، یک عبارت عبور اصلی تعیین کنید. یادداشت‌های شما روی همین دستگاه باقی می‌مانند.",
    recoveryTitle: "کلید بازگشت را نگه دارید.",
    recoveryDescription: "کلید بازیابی، راه مستقلی برای بازگرداندن دسترسی در صورت فراموشی عبارت عبور است. این کلید فقط یک‌بار نمایش داده می‌شود.",
    unlockTitle: "خوش آمدید.",
    unlockDescription: "برای ادامه از همان‌جایی که متوقف شدید، قفل فضای کاری رمزنگاری‌شده را باز کنید.",
    recoverTitle: "فضای کاری را بازیابی کنید.",
    recoverDescription: "از کلید بازیابی ذخیره‌شده هنگام راه‌اندازی استفاده کنید و سپس یک عبارت عبور اصلی جدید انتخاب کنید.",
    damagedTitle: "فضای کاری به بررسی نیاز دارد.",
    damagedDescription: "White نتوانست فراداده امنیتی را تأیید کند یا پایگاه داده رمزنگاری‌شده را بیابد. پایگاه داده و فراداده امنیتی را از یک نسخه پشتیبان هماهنگ بازیابی کنید. هیچ‌یک از فایل‌ها را حذف نکنید.",
    existingWorkspace: "یک فضای کاری موجود پیدا شد. یادداشت‌ها و تاریخچه آن حفظ می‌شوند و در همان محل رمزنگاری خواهند شد.",
    masterPassphrase: "عبارت عبور اصلی",
    createPlaceholder: "حداقل ۱۲ نویسه",
    confirmPassphrase: "تکرار عبارت عبور",
    enterAgain: "دوباره وارد کنید",
    passphraseHint: "عبارت عبور شما ذخیره نمی‌شود؛ از آن برای باز کردن کلید تصادفی پایگاه داده که با رمزنگاری احراز هویت‌شده محافظت شده است، استفاده می‌شود.",
    securing: "در حال ایمن‌سازی فضای کاری…",
    createWorkspace: "ایجاد فضای کاری امن",
    recoveryLabel: "کلید بازیابی شما",
    recoveryAria: "کلید بازیابی",
    recoveryWarning: "این کلید را خارج از دستگاه خود، ترجیحاً در یک مدیر گذرواژه معتبر، نگهداری کنید. هرکس آن را داشته باشد می‌تواند فضای کاری شما را بازیابی کند.",
    savedRecovery: "کلید بازیابی را در جای امنی ذخیره کرده‌ام.",
    continueWorkspace: "ورود به فضای کاری",
    unlocking: "در حال باز کردن قفل…",
    unlockWorkspace: "باز کردن قفل فضای کاری",
    yourPassphrase: "عبارت عبور اصلی شما",
    forgotPassphrase: "عبارت عبور را فراموش کرده‌اید؟",
    useRecoveryKey: "استفاده از کلید بازیابی",
    recoveryKey: "کلید بازیابی",
    recoveryPlaceholder: "XXXX-XXXX-XXXX-…",
    newMasterPassphrase: "عبارت عبور اصلی جدید",
    confirmNewPassphrase: "تکرار عبارت عبور جدید",
    recovering: "در حال بازیابی فضای کاری…",
    recoverUnlock: "بازیابی و ورود",
    backToPassphrase: "بازگشت به عبارت عبور",
    createNewWorkspace: "به‌جای آن، فضای کاری جدید بسازید",
    createNewWorkspaceConfirmTitle: "فضای کاری جدید ساخته شود؟",
    createNewWorkspaceConfirm: "فضای کاری فعلی بدون تغییر به پوشه‌ای جداگانه منتقل و نگهداری می‌شود. فضای کاری جدید و خالی ساخته خواهد شد و هیچ‌یک از اطلاعات فعلی حذف نمی‌شوند.",
    confirmCancel: "انصراف",
    confirmContinue: "ایجاد فضای کاری جدید",
    confirmEyebrow: "فضای کاری / فضای تازه",
    newWorkspaceFailed: "ساخت فضای کاری جدید انجام نشد.",
    securityStep: "امنیت",
    workspaceStep: "فضای کاری",
    localEncryption: "رمزنگاری محلی",
    notesStay: "یادداشت‌های شما روی همین دستگاه می‌مانند.",
    visualAria: "فضای کاری خصوصی",
    visualEyebrow: "WHITE / فضای کاری خصوصی",
    visualTitle: "دانش شما، در فضایی متعلق به خودتان.",
    visualDescription: "فضایی متمرکز برای یادداشت‌های شما؛ محافظت‌شده روی همین دستگاه و همیشه تحت کنترل شما.",
    workspaceIntegrity: "یکپارچگی فضای کاری",
    privateDesign: "حریم خصوصی از ابتدا",
    passphraseMismatch: "عبارت‌های عبور با یکدیگر مطابقت ندارند.",
    newPassphraseMismatch: "عبارت‌های عبور جدید با یکدیگر مطابقت ندارند.",
    showPassphrase: "نمایش",
    hidePassphrase: "مخفی‌کردن",
    capsLockOn: "کلید Caps Lock روشن است",
    statusReadError: "وضعیت امنیتی خوانده نشد. فایل‌های فضای کاری را بررسی و برنامه را دوباره راه‌اندازی کنید.",
    setupFailed: "ایمن‌سازی فضای کاری انجام نشد.",
    unlockFailed: "قفل فضای کاری باز نشد.",
    recoveryFailed: "بازیابی فضای کاری انجام نشد.",
    genericError: "عملیات امنیتی انجام نشد. دوباره تلاش کنید."
  }
} as const;

const ERROR_TRANSLATIONS: Record<string, string> = {
  "The passphrase is incorrect. Use your Recovery Key if you have forgotten it.": "عبارت عبور نادرست است. اگر آن را فراموش کرده‌اید از کلید بازیابی استفاده کنید.",
  "The Recovery Key is incorrect.": "کلید بازیابی نادرست است.",
  "Use a passphrase between 12 and 1024 characters.": "عبارت عبور باید بین ۱۲ تا ۱۰۲۴ نویسه باشد.",
  "Enter your Recovery Key.": "کلید بازیابی را وارد کنید.",
  "The Recovery Key format is not valid.": "قالب کلید بازیابی معتبر نیست.",
  "Security metadata is invalid.": "فراداده امنیتی معتبر نیست.",
  "The security metadata file cannot be read.": "فایل فراداده امنیتی قابل خواندن نیست.",
  "The security metadata file is invalid.": "فایل فراداده امنیتی معتبر نیست.",
  "The encrypted database failed its integrity check.": "بررسی یکپارچگی پایگاه داده رمزنگاری‌شده ناموفق بود.",
  "The existing workspace database failed its integrity check.": "بررسی یکپارچگی پایگاه داده فضای کاری موجود ناموفق بود.",
  "Could not checkpoint the existing database before encryption.": "پیش از رمزنگاری، ثبت وضعیت پایگاه داده موجود ممکن نشد.",
  "The workspace could not be verified after encryption.": "پس از رمزنگاری، تأیید فضای کاری ممکن نشد.",
  "The encrypted workspace database is missing. Restore it from a backup.": "پایگاه داده رمزنگاری‌شده فضای کاری پیدا نشد. آن را از نسخه پشتیبان بازیابی کنید.",
  "Workspace security is already configured. Unlock or recover it instead.": "امنیت فضای کاری از قبل تنظیم شده است. آن را باز کنید یا بازیابی را انجام دهید.",
  "Enter your master passphrase.": "عبارت عبور اصلی را وارد کنید."
};

function localizedError(reason: unknown, fallback: string, language: SecurityLanguage): string {
  if (!(reason instanceof Error)) return fallback;
  const message = reason.message
    .replace(/^Error invoking remote method '[^']+':\s*/, "")
    .replace(/^Error:\s*/, "")
    .trim();
  if (language === "en") return message || fallback;
  return ERROR_TRANSLATIONS[message] ?? COPY.fa.genericError;
}

type PasswordFieldProps = {
  id: string;
  testId?: string;
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
  showLabel: string;
  hideLabel: string;
  capsLockLabel: string;
  minLength?: number;
  maxLength?: number;
  autoFocus?: boolean;
};

function PasswordField({
  id,
  testId,
  name,
  label,
  value,
  onChange,
  placeholder,
  autoComplete,
  showLabel,
  hideLabel,
  capsLockLabel,
  minLength,
  maxLength,
  autoFocus = false,
}: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const [capsLockActive, setCapsLockActive] = useState(false);
  const updateCapsLock = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    setCapsLockActive(event.getModifierState("CapsLock"));
  };

  return (
    <>
      <label htmlFor={id}>{label}</label>
      <div className="security-password-field">
        <input
          id={id}
          data-testid={testId}
          name={name}
          type={visible ? "text" : "password"}
          dir="ltr"
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          required
          autoFocus={autoFocus}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={updateCapsLock}
          onKeyUp={updateCapsLock}
          onBlur={() => setCapsLockActive(false)}
          placeholder={placeholder}
        />
        <button
          className="security-password-toggle"
          type="button"
          data-testid={testId ? `${testId}-toggle` : undefined}
          aria-label={visible ? hideLabel : showLabel}
          aria-pressed={visible}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? hideLabel : showLabel}
        </button>
      </div>
      {capsLockActive && (
        <p className="security-caps-lock" role="status" aria-live="polite">
          <span aria-hidden="true">⇧</span>
          {capsLockLabel}
        </p>
      )}
    </>
  );
}

export function SecurityGate({ onUnlocked }: SecurityGateProps) {
  const [language, setLanguage] = useState<SecurityLanguage>(() =>
    window.localStorage.getItem("kos-language") === "fa" ? "fa" : "en"
  );
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [languageMenuIndex, setLanguageMenuIndex] = useState<0 | 1>(language === "en" ? 0 : 1);
  const languageMenuRef = useRef<HTMLDivElement>(null);
  const isRTL = language === "fa";
  const t = COPY[language];
  const changeLanguage = (nextLanguage: SecurityLanguage) => {
    window.localStorage.setItem("kos-language", nextLanguage);
    setLanguage(nextLanguage);
    setLanguageMenuOpen(false);
  };
  const openLanguageMenu = (index: 0 | 1 = language === "en" ? 0 : 1) => {
    setLanguageMenuIndex(index);
    setLanguageMenuOpen(true);
  };
  const chooseLanguage = (nextLanguage: SecurityLanguage) => {
    changeLanguage(nextLanguage);
  };
  const handleLanguageKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape" && languageMenuOpen) {
      event.preventDefault();
      setLanguageMenuOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      if (!languageMenuOpen) {
        openLanguageMenu(language === "en" ? 0 : 1);
      } else {
        setLanguageMenuIndex((current) => ((current + direction + 2) % 2) as 0 | 1);
      }
      return;
    }
    if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      openLanguageMenu(event.key === "Home" ? 0 : 1);
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && languageMenuOpen) {
      event.preventDefault();
      chooseLanguage(languageMenuIndex === 0 ? "en" : "fa");
      return;
    }
    if (event.key === "Tab" && languageMenuOpen) {
      setLanguageMenuOpen(false);
    }
  };
  const [mode, setMode] = useState<GateMode>("loading");
  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoveryKey, setRecoveryKey] = useState("");
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFreshWorkspaceConfirm, setShowFreshWorkspaceConfirm] = useState(false);
  const [visualStage, setVisualStage] = useState<"intro" | "revealed">("intro");
  const visualRevealed = visualStage === "revealed";

  useEffect(() => {
    if (!languageMenuOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!languageMenuRef.current?.contains(event.target as Node)) {
        setLanguageMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", closeOnOutsidePointer);
    return () => window.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [languageMenuOpen]);

  // Give the welcome composition its own quiet moment before the form is
  // uncovered. Narrow layouts and reduced-motion preferences skip the travel.
  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stackedLayout = window.matchMedia("(max-width: 960px)").matches;
    if (reducedMotion || stackedLayout) {
      setVisualStage("revealed");
      return;
    }
    const timer = window.setTimeout(() => setVisualStage("revealed"), 850);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!showFreshWorkspaceConfirm) return;
    const dialog = document.querySelector<HTMLElement>(".security-confirm-dialog");
    const focusable = () => Array.from(
      dialog?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ) ?? []
    ).filter((element) => element.getAttribute("aria-hidden") !== "true");
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setShowFreshWorkspaceConfirm(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusable();
      if (items.length === 0) {
        event.preventDefault();
        dialog?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog?.contains(document.activeElement))) {
        event.preventDefault();
        first?.focus();
      }
    };
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    window.addEventListener("keydown", handleKeyDown, true);
    focusable()[0]?.focus();
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      previousFocus?.focus();
    };
  }, [showFreshWorkspaceConfirm]);

  // The Recovery Key is intentionally shown only once. Warn before a normal
  // window close/navigation while it has not yet been acknowledged as saved.
  useEffect(() => {
    if (mode !== "show-recovery" || recoverySaved) return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [mode, recoverySaved]);

  useEffect(() => {
    let cancelled = false;
    window.kos.security.getStatus()
      .then((nextStatus) => {
        if (cancelled) return;
        setStatus(nextStatus);
        if (nextStatus.state === "unprotected") {
          void window.kos.security.continueWithoutPassphrase()
            .then(() => {
              if (!cancelled) onUnlocked();
            })
            .catch((reason: unknown) => {
              if (cancelled) return;
              setError(localizedError(reason, t.statusReadError, language));
              setMode("damaged");
            });
        } else if (nextStatus.state === "setup-required") setMode("setup");
        else if (nextStatus.state === "locked") setMode("unlock");
        else if (nextStatus.state === "unlocked") onUnlocked();
        else setMode("damaged");
      })
      .catch(() => {
        if (!cancelled) {
          setError(t.statusReadError);
          setMode("damaged");
        }
      });
    return () => { cancelled = true; };
  }, [onUnlocked]);

  const handleSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t.passphraseMismatch);
      return;
    }
    setBusy(true);
    try {
      const result = await window.kos.security.setup(password);
      setRecoveryKey(result.recoveryKey);
      setRecoverySaved(false);
      setPassword("");
      setConfirmPassword("");
      setMode("show-recovery");
    } catch (reason) {
      setError(localizedError(reason, t.setupFailed, language));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await window.kos.security.unlock(password);
      setPassword("");
      onUnlocked();
    } catch (reason) {
      setError(localizedError(reason, t.unlockFailed, language));
    } finally {
      setBusy(false);
    }
  };

  const handleFreshWorkspace = async () => {
    if (busy) return;
    setShowFreshWorkspaceConfirm(false);
    setError(null);
    setBusy(true);
    try {
      await window.kos.security.startFreshWorkspace();
      await window.kos.security.continueWithoutPassphrase();
      setStatus({ state: "unprotected", hasExistingWorkspace: false });
      setPassword("");
      setConfirmPassword("");
      setRecoveryInput("");
      setRecoveryKey("");
      setRecoverySaved(false);
      onUnlocked();
    } catch (reason) {
      setError(localizedError(reason, t.newWorkspaceFailed, language));
    } finally {
      setBusy(false);
    }
  };

  const handleRecovery = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError(t.newPassphraseMismatch);
      return;
    }
    setBusy(true);
    try {
      await window.kos.security.recover(recoveryInput, password);
      setPassword("");
      setConfirmPassword("");
      setRecoveryInput("");
      onUnlocked();
    } catch (reason) {
      setError(localizedError(reason, t.recoveryFailed, language));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main
      className={`security-screen security-screen--${visualStage}`}
      lang={language}
      dir={isRTL ? "rtl" : "ltr"}
      data-testid="security-screen"
      data-stage={visualStage}
    >
      <section
        className="security-panel"
        aria-labelledby="security-title"
        aria-hidden={!visualRevealed}
        inert={!visualRevealed}
      >
        <header className="security-brand" aria-label="White">
          <div className="security-brand__identity">
            <span className="security-mark" aria-hidden="true" />
            <span className="security-brand__name">WHITE</span>
          </div>
          <div className="security-language" ref={languageMenuRef}>
            <span className="security-language__label" id="security-language-label">{t.language}</span>
            <button
              className="security-language__trigger"
              id="security-language-select"
              type="button"
              role="combobox"
              aria-labelledby="security-language-label"
              aria-haspopup="listbox"
              aria-expanded={languageMenuOpen}
              aria-controls="security-language-listbox"
              aria-activedescendant={languageMenuOpen
                ? `security-language-option-${languageMenuIndex === 0 ? "en" : "fa"}`
                : undefined}
              data-testid="security-language"
              data-language={language}
              onClick={() => languageMenuOpen ? setLanguageMenuOpen(false) : openLanguageMenu()}
              onKeyDown={handleLanguageKeyDown}
            >
              <span className="security-language__trigger-code">{language.toUpperCase()}</span>
              <span className="security-language__chevron" aria-hidden="true" />
            </button>
            {languageMenuOpen && (
              <div
                className="security-language__menu"
                id="security-language-listbox"
                role="listbox"
                aria-labelledby="security-language-label"
                dir={isRTL ? "rtl" : "ltr"}
                data-testid="security-language-menu"
              >
                <div className="security-language__menu-heading">{t.languageMenuTitle}</div>
                <div
                  className={`security-language__option${languageMenuIndex === 0 ? " is-active" : ""}`}
                  id="security-language-option-en"
                  role="option"
                  aria-selected={language === "en"}
                  data-testid="security-language-option-en"
                  onMouseEnter={() => setLanguageMenuIndex(0)}
                  onClick={() => chooseLanguage("en")}
                >
                  <span className="security-language__option-code">EN</span>
                  <span className="security-language__option-name">English</span>
                  {language === "en" && <span className="security-language__option-check" aria-hidden="true">✓</span>}
                </div>
                <div
                  className={`security-language__option${languageMenuIndex === 1 ? " is-active" : ""}`}
                  id="security-language-option-fa"
                  role="option"
                  aria-selected={language === "fa"}
                  data-testid="security-language-option-fa"
                  onMouseEnter={() => setLanguageMenuIndex(1)}
                  onClick={() => chooseLanguage("fa")}
                >
                  <span className="security-language__option-code">FA</span>
                  <span className="security-language__option-name">فارسی</span>
                  {language === "fa" && <span className="security-language__option-check" aria-hidden="true">✓</span>}
                </div>
              </div>
            )}
          </div>
        </header>

        <section className="security-card">
          <nav className="security-breadcrumb" aria-label={t.securityStep}>
            <ol>
              <li>{t.securityStep}</li>
              <li>{t.workspaceStep}</li>
              <li aria-current="step">
                {mode === "unlock" ? t.unlockWorkspace
                  : mode === "recovery" ? t.recoverTitle
                  : mode === "damaged" ? t.damagedTitle
                  : mode === "setup" ? t.createWorkspace
                  : mode === "show-recovery" ? t.recoveryTitle
                  : t.loadingTitle}
              </li>
            </ol>
          </nav>
          <div className="security-card__heading">
            {mode === "loading" && (
              <>
                <h1 id="security-title">{t.loadingTitle}</h1>
                <p className="security-description">{t.loadingDescription}</p>
              </>
            )}

            {mode === "setup" && (
              <>
                <h1 id="security-title">{t.setupTitle}</h1>
                <p className="security-description">
                  {t.setupDescription}
                </p>
              </>
            )}

            {mode === "show-recovery" && (
              <>
                <h1 id="security-title">{t.recoveryTitle}</h1>
                <p className="security-description">
                  {t.recoveryDescription}
                </p>
              </>
            )}

            {mode === "unlock" && (
              <>
                <h1 id="security-title">{t.unlockTitle}</h1>
                <p className="security-description">{t.unlockDescription}</p>
              </>
            )}

            {mode === "recovery" && (
              <>
                <h1 id="security-title">{t.recoverTitle}</h1>
                <p className="security-description">
                  {t.recoverDescription}
                </p>
              </>
            )}

            {mode === "damaged" && (
              <>
                <h1 id="security-title">{t.damagedTitle}</h1>
                <p className="security-description">
                  {t.damagedDescription}
                </p>
              </>
            )}
            {mode === "damaged" && (
              <button className="security-link security-link--secondary" type="button" disabled={busy} onClick={() => setShowFreshWorkspaceConfirm(true)}>
                {t.createNewWorkspace}
              </button>
            )}
          </div>

          {mode === "setup" && (
            <>
              {status?.hasExistingWorkspace && (
                <div className="security-notice">
                  <span className="security-notice__marker" aria-hidden="true">i</span>
                  <p>{t.existingWorkspace}</p>
                </div>
              )}
              <form className="security-form" onSubmit={(event) => void handleSetup(event)}>
                <PasswordField
                  id="security-password"
                  testId="security-password"
                  name="password"
                  label={t.masterPassphrase}
                  value={password}
                  onChange={setPassword}
                  placeholder={t.createPlaceholder}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  showLabel={t.showPassphrase}
                  hideLabel={t.hidePassphrase}
                  capsLockLabel={t.capsLockOn}
                />
                <PasswordField
                  id="security-confirm-password"
                  name="confirmPassword"
                  label={t.confirmPassphrase}
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  placeholder={t.enterAgain}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  showLabel={t.showPassphrase}
                  hideLabel={t.hidePassphrase}
                  capsLockLabel={t.capsLockOn}
                />
                <p className="security-hint">{t.passphraseHint}</p>
                <button className="security-primary" data-testid="security-create" type="submit" disabled={busy}>
                  {busy ? t.securing : t.createWorkspace}
                </button>
              </form>
            </>
          )}

          {mode === "show-recovery" && (
            <>
              <div className="security-recovery-key__label">{t.recoveryLabel}</div>
              <div className="security-recovery-key" data-testid="security-recovery-key" aria-label={t.recoveryAria} dir="ltr">
                {recoveryKey}
              </div>
              <div className="security-notice security-notice--warning">
                <span className="security-notice__marker" aria-hidden="true">!</span>
                <p>{t.recoveryWarning}</p>
              </div>
              <label className="security-confirm-saved">
                <input
                  type="checkbox"
                  data-testid="security-recovery-saved"
                  checked={recoverySaved}
                  onChange={(event) => setRecoverySaved(event.target.checked)}
                />
                <span>{t.savedRecovery}</span>
              </label>
              <button
                className="security-primary"
                data-testid="security-continue"
                type="button"
                disabled={!recoverySaved}
                onClick={onUnlocked}
              >
                {t.continueWorkspace} <span aria-hidden="true">{isRTL ? "←" : "→"}</span>
              </button>
            </>
          )}

          {mode === "unlock" && (
            <>
              <form className="security-form" onSubmit={(event) => void handleUnlock(event)}>
                <PasswordField
                  id="security-password"
                  testId="security-password"
                  name="password"
                  label={t.masterPassphrase}
                  value={password}
                  onChange={setPassword}
                  placeholder={t.yourPassphrase}
                  autoComplete="current-password"
                  maxLength={1024}
                  autoFocus
                  showLabel={t.showPassphrase}
                  hideLabel={t.hidePassphrase}
                  capsLockLabel={t.capsLockOn}
                />
                <button className="security-primary" type="submit" disabled={busy}>
                  {busy ? t.unlocking : t.unlockWorkspace} <span aria-hidden="true">{isRTL ? "←" : "→"}</span>
                </button>
              </form>
              <button className="security-link" type="button" onClick={() => { setError(null); setPassword(""); setMode("recovery"); }}>
                {t.forgotPassphrase} <span>{t.useRecoveryKey}</span>
              </button>
              <button className="security-link security-link--secondary" type="button" disabled={busy} onClick={() => setShowFreshWorkspaceConfirm(true)}>
                {t.createNewWorkspace}
              </button>
            </>
          )}

          {mode === "recovery" && (
            <>
              <form className="security-form" onSubmit={(event) => void handleRecovery(event)}>
                <label htmlFor="security-recovery-input">{t.recoveryKey}</label>
                <textarea
                  id="security-recovery-input"
                  data-testid="security-recovery-input"
                  name="recoveryKey"
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  required
                  rows={3}
                  value={recoveryInput}
                  onChange={(event) => setRecoveryInput(event.target.value)}
                  placeholder={t.recoveryPlaceholder}
                />
                <PasswordField
                  id="security-password"
                  testId="security-new-password"
                  name="password"
                  label={t.newMasterPassphrase}
                  value={password}
                  onChange={setPassword}
                  placeholder={t.createPlaceholder}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  showLabel={t.showPassphrase}
                  hideLabel={t.hidePassphrase}
                  capsLockLabel={t.capsLockOn}
                />
                <PasswordField
                  id="security-confirm-password"
                  name="confirmPassword"
                  label={t.confirmNewPassphrase}
                  value={confirmPassword}
                  onChange={setConfirmPassword}
                  placeholder={t.enterAgain}
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={1024}
                  showLabel={t.showPassphrase}
                  hideLabel={t.hidePassphrase}
                  capsLockLabel={t.capsLockOn}
                />
                <button className="security-primary" type="submit" disabled={busy}>
                  {busy ? t.recovering : t.recoverUnlock} <span aria-hidden="true">{isRTL ? "←" : "→"}</span>
                </button>
              </form>
              <button className="security-link" type="button" onClick={() => { setError(null); setRecoveryInput(""); setPassword(""); setConfirmPassword(""); setMode("unlock"); }}>
                {t.backToPassphrase}
              </button>
              <button className="security-link security-link--secondary" type="button" disabled={busy} onClick={() => setShowFreshWorkspaceConfirm(true)}>
                {t.createNewWorkspace}
              </button>
            </>
          )}

          {error && <p className="security-error" role="alert">{error}</p>}

        </section>

        <footer className="security-panel__footer">
          <span>{t.localEncryption}</span>
          <span>{t.notesStay}</span>
        </footer>
      </section>

      <aside className="security-visual" aria-label={t.visualAria}>
        <div className="security-visual__bars" data-testid="security-visual-bars" aria-hidden="true">
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
          <span className="security-visual__bar" />
        </div>

        <div className="security-visual__copy">
          <p className="security-visual__eyebrow">{t.visualEyebrow}</p>
          <h2>{t.visualTitle}</h2>
          <p>{t.visualDescription}</p>
        </div>

        <div className="security-visual__footer">
          <span>{mode === "damaged" ? t.workspaceIntegrity : t.privateDesign}</span>
        </div>
      </aside>

      {showFreshWorkspaceConfirm && (
        <div className="security-confirm-overlay">
          <section
            className="security-confirm-dialog"
            role="dialog"
            aria-modal="true"
            tabIndex={-1}
            aria-labelledby="security-confirm-title"
            aria-describedby="security-confirm-description"
            dir={isRTL ? "rtl" : "ltr"}
          >
            <div className="security-confirm-dialog__eyebrow">
              <span className="security-confirm-dialog__mark" aria-hidden="true" />
              <span>{t.confirmEyebrow}</span>
            </div>
            <h2 id="security-confirm-title">{t.createNewWorkspaceConfirmTitle}</h2>
            <p id="security-confirm-description">{t.createNewWorkspaceConfirm}</p>
            <div className="security-confirm-dialog__actions">
              <button
                className="security-confirm-dialog__cancel"
                type="button"
                autoFocus
                onClick={() => setShowFreshWorkspaceConfirm(false)}
              >
                {t.confirmCancel}
              </button>
              <button
                className="security-confirm-dialog__continue"
                type="button"
                disabled={busy}
                onClick={() => void handleFreshWorkspace()}
              >
                {busy ? t.securing : t.confirmContinue}
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
