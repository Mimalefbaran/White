import { useState } from "react";
import type { ReactNode } from "react";
import {
  UserCircle, CreditCard, LockKeyhole, Bell, Mail, Contrast, Workflow,
  Code2, ChevronDown, ExternalLink, MoreVertical, CheckCircle2, Upload,
  Trash2, BriefcaseBusiness, FolderKanban, Globe2, FileText,
  Users, X
} from "lucide-react";

const sections = [
  { label: "Profile", icon: UserCircle },
  { label: "Billing", icon: CreditCard },
  { label: "Security", icon: LockKeyhole },
  { label: "Notifications", icon: Bell },
  { label: "Email alerts", icon: Mail },
  { label: "Appearance", icon: Contrast },
  { label: "Integrations", icon: Workflow },
  { label: "API", icon: Code2, external: true },
];
const tabs = [
  { label: "Details", icon: UserCircle },
  { label: "Socials", icon: Globe2 },
  { label: "Projects", icon: FolderKanban },
  { label: "Portfolio", icon: BriefcaseBusiness },
  { label: "Work history", icon: BriefcaseBusiness },
  { label: "Documents", icon: FileText },
  { label: "Collaborators", icon: Users },
];

function Field({ label, hint, children, action = "Edit" }: {
  label: string; hint?: string; children: ReactNode; action?: string;
}) {
  return <div className="settings-field">
    <div className="field-label"><span>{label} <b>*</b></span>{hint && <small>{hint}</small>}</div>
    <div className="field-value">{children}</div>
    <button className="field-action">{action}</button>
  </div>;
}

export function Settings({ onClose }: { onClose: () => void }) {
  const [section, setSection] = useState("Profile");
  const [tab, setTab] = useState("Details");
  const [published, setPublished] = useState(false);
  return <div className="settings-shell">
    <aside className="settings-sidebar">
      <div className="settings-side-title">Settings <button aria-label="Close settings" onClick={onClose}><X size={15}/></button></div>
      <nav className="settings-nav">
        {sections.map(({label, icon: Icon, external}) => <button key={label}
          className={section === label ? "settings-nav-item active" : "settings-nav-item"}
          onClick={() => setSection(label)}>
          <Icon size={16} strokeWidth={1.7}/><span>{label}</span>{external && <ExternalLink size={11}/>}
        </button>)}
      </nav>
      <div className="settings-account">
        <div className="account-avatar">EB</div>
        <div><strong>Emilia Brooks</strong><span>emilia@untitledui.com</span></div>
        <MoreVertical size={16}/>
      </div>
    </aside>
    <main className="settings-main">
      <header className="profile-header">
        <div className="profile-identity">
          <div className="profile-avatar">E</div>
          <div><h1>{section}</h1><p>Manage your details and public profile.</p></div>
        </div>
        <div className="profile-actions">
          <button className="view-profile">View profile</button>
          <button className="publish-button" onClick={() => setPublished(!published)}>{published ? "Published" : "Publish"} <ChevronDown size={13}/></button>
        </div>
      </header>
      <nav className="profile-tabs">
        {tabs.map(({label}) => <button key={label} onClick={() => setTab(label)} className={tab === label ? "profile-tab selected" : "profile-tab"}>{label}</button>)}
      </nav>
      <section className="settings-content">
        <h2>{tab}</h2>
        <Field label="Profile"><span>ui.com/emilia</span></Field>
        <div className="settings-field photo-field">
          <div className="field-label"><span>Photo</span><small>This will be displayed on your profile.</small></div>
          <div className="field-value"><div className="profile-photo">E</div></div>
          <div className="photo-actions"><button><Trash2 size={13}/>Delete</button><button><Upload size={13}/>Upload</button></div>
        </div>
        <Field label="Full name" hint="This will be displayed on your profile."><span>Emilia Brooks</span></Field>
        <div className="settings-field email-field">
          <div className="field-label"><span>Contact email <b>*</b></span><small>Add at least one contact email.</small></div>
          <div className="field-value email-values">
            <span>emilia@untitledui.com</span><span>hi@emiliabrooks.com</span>
            <div className="verify-card">
              <Mail size={17}/>
              <div className="verify-copy"><strong>Please verify your email</strong><small>We sent a 4-digit verification code.</small><a>Didn’t get the email?</a></div>
              <div className="otp"><i>0</i><i>0</i><i>0</i><i>0</i></div>
              <button className="verify-button">Verify email</button>
            </div>
          </div>
          <button className="field-action">Edit</button>
        </div>
        <Field label="Business tax ID"><span>65 655 466 729 <CheckCircle2 className="verified" size={13}/></span></Field>
        <Field label="Business address"><span>54 Clarendon Street<br/>Thornbury VIC 3071<br/>AUSTRALIA</span></Field>
        <div className="settings-field integration-field">
          <div className="field-label"><span>Xero integration</span><small>Connect your account to Xero.</small></div>
          <div className="field-value"><span>hello@untitledui.com <CheckCircle2 className="verified" size={13}/></span></div>
          <button className="field-action">Manage</button>
        </div>
      </section>
    </main>
  </div>;
}
