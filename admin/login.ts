import { SITE } from "../site/config.js";
import { api } from "./api.js";
import { busy, h, messageOf, show } from "./dom.js";

interface Field {
  name: string;
  label: string;
  type: string;
  autocomplete: string;
  hint?: string;
  minLength?: number;
}
const EMAIL: Field = { name: "email", label: "Email", type: "email", autocomplete: "username" };
const AGAIN: Field = { name: "again", label: "Type the password again", type: "password", autocomplete: "new-password" };
const NEW_PASSWORD: Field = { name: "password", label: "New password", type: "password", autocomplete: "new-password", minLength: 12, hint: "At least 12 characters. A short sentence works well." };

interface Screen {
  title: string;
  text?: string;
  fields: Field[];
  submit: string;
  notice?: string;
  links?: { label: string; go: () => void }[];
  action: (values: Record<string, string>) => Promise<void>;
}

function screen({ title, text, fields, submit, notice, links = [], action }: Screen) {
  const error = h("p", { class: "form-error", role: "alert" });
  const button = h("button", { class: "button wide", type: "submit" }, submit);
  const inputs = fields.map(({ name, type, autocomplete, minLength }) => h("input", { id: name, name, type, autocomplete, minLength, required: true }));
  // One switch shows every password on the form, which makes typing mistakes easy to spot.
  const secrets = inputs.filter((input) => input.type === "password");
  const reveal = h("label", { class: "reveal" }, h("input", { type: "checkbox", onchange: (event: Event) => secrets.forEach((input) => (input.type = (event.target as HTMLInputElement).checked ? "text" : "password")) }), secrets.length > 1 ? "Show what I type" : "Show password");
  const form = h(
    "form",
    {
      class: "login-card",
      onsubmit: (event: Event) => {
        event.preventDefault();
        error.textContent = "";
        void busy(button, "Please wait…", async () => {
          try {
            if (inputs.some((input) => input.name === "again" && input.value !== form.querySelector<HTMLInputElement>("#password")!.value)) throw new Error("The two passwords are not the same.");
            await action(Object.fromEntries(inputs.map((input) => [input.name, input.type === "email" ? input.value.trim().toLowerCase() : input.value])));
          } catch (problem) {
            error.textContent = messageOf(problem);
          }
        });
      },
    },
    h("h1", {}, title),
    text ? h("p", { class: "login-text" }, text) : null,
    notice ? h("p", { class: "form-notice", role: "status" }, notice) : null,
    ...fields.map((field, i) => h("div", { class: "field" }, h("label", { htmlFor: field.name }, field.label), inputs[i], field.hint ? h("small", {}, field.hint) : null)),
    secrets.length ? reveal : null,
    error,
    button,
    h("div", { class: "login-links" }, ...links.map((link) => h("button", { type: "button", class: "link-button", onclick: link.go }, link.label))),
  );
  show(
    h(
      "main",
      { class: "login" },
      h("a", { class: "brand", href: "/", "aria-label": "BossmannMedia website" }, h("span", { class: "brand-mark" }, "BM"), h("span", {}, h("strong", {}, "Bossmann", h("span", {}, "Media")), h("small", {}, "NEWSROOM"))),
      form,
    ),
  );
  inputs[0]?.focus();
}

type Enter = (email: string) => Promise<void>;
type Account = { email: string };

export function showLogin(enter: Enter, notice?: string) {
  screen({
    title: "Log in",
    fields: [EMAIL, { name: "password", label: "Password", type: "password", autocomplete: "current-password" }],
    submit: "Log in",
    notice,
    links: [
      { label: "Forgot your password?", go: () => showForgot(enter) },
      { label: "Locked out? Use your setup code", go: () => showSetup(enter, true) },
    ],
    action: async ({ email, password }) => enter((await api<Account>("session", "POST", { email, password })).email),
  });
}

function showForgot(enter: Enter) {
  screen({
    title: "Reset your password",
    text: "Enter the administrator's email address to get a link for choosing a new password.",
    fields: [EMAIL],
    submit: "Send the link",
    links: [
      { label: "Locked out? Use your setup code", go: () => showSetup(enter, true) },
      { label: "Back to log in", go: () => showLogin(enter) },
    ],
    action: async ({ email }) => {
      await api("password", "POST", { email });
      showCheckEmail(enter, email!);
    },
  });
}

// Reset links always open the live site. In a preview, the link can be pasted here instead.
function showCheckEmail(enter: Enter, email: string) {
  const inPreview = location.origin !== SITE;
  const notice = `If ${email} is the administrator's address, a reset link is on its way from Netlify. It works once and for 24 hours. Only one email is sent every 15 minutes, so if you asked before, use the newest one you have.`;
  const links = [
    { label: "Nothing arrived? Use your setup code", go: () => showSetup(enter, true) },
    { label: "Back to log in", go: () => showLogin(enter) },
  ];
  if (!inPreview) {
    screen({ title: "Check your email", text: "Look in your spam folder too.", notice, fields: [], submit: "Back to log in", links: links.slice(0, 1), action: async () => showLogin(enter) });
    return;
  }
  screen({
    title: "Check your email",
    text: "You are in a preview. The link in the email opens the live site, so copy the link and paste it here.",
    notice,
    fields: [{ name: "link", label: "Link from the email", type: "text", autocomplete: "off" }],
    submit: "Continue",
    links,
    action: async ({ link }) => {
      const token = /recovery_token=([^&\s]+)/.exec(link!)?.[1];
      if (!token) throw new Error("That is not a reset link. Copy the whole link, including the part after #.");
      showNewPassword(enter, decodeURIComponent(token), "recovery");
    },
  });
}

// Creates the administrator, or sets a new password for the one that exists.
export function showSetup(enter: Enter, recovering = false) {
  screen({
    title: recovering ? "Recover your account" : "Create your admin account",
    text: recovering
      ? "Enter the administrator's email address and the setup code saved in this project's Netlify settings, then choose a new password."
      : "You need the setup code saved in this project's Netlify settings. If you created an account before, use the same email address to repair it.",
    fields: [{ name: "code", label: "Setup code", type: "password", autocomplete: "off" }, EMAIL, NEW_PASSWORD, AGAIN],
    submit: recovering ? "Save and log in" : "Create account",
    links: [{ label: recovering ? "Back to log in" : "Log in instead", go: () => showLogin(enter) }],
    action: async ({ code, email, password }) => enter((await api<Account>("setup", "POST", { code, email, password })).email),
  });
}

// For links in password reset and invitation emails.
export function showNewPassword(enter: Enter, token: string, kind: "recovery" | "invite") {
  screen({
    title: "Choose a new password",
    fields: [NEW_PASSWORD, AGAIN],
    submit: "Save password",
    links: [{ label: "Ask for a new link", go: () => showForgot(enter) }],
    action: async ({ password }) => {
      await api("password", "PUT", { token, password, kind });
      showLogin(enter, "Your new password is saved. Log in with it now.");
    },
  });
}
