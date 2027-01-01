type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

// h("button", { class: "button", onclick: save }, "Save") makes that element.
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value as EventListener);
    else if (key in node && key !== "list" && key !== "class") (node as unknown as Props)[key] = value;
    else node.setAttribute(key, value === true ? "" : String(value));
  }
  node.append(...children.filter((child): child is Node | string => child !== null && child !== undefined && child !== false));
  return node;
}

const app = document.getElementById("app")!;
export const show = (...nodes: Node[]) => {
  app.replaceChildren(...nodes);
  scrollTo(0, 0);
};

let toastTimer: number;
export function toast(message: string, kind: "good" | "bad" = "good") {
  const node = document.getElementById("toast")!;
  node.textContent = message;
  node.className = `toast open ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (node.className = "toast"), kind === "bad" ? 9000 : 4000);
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

// Runs an action with its button switched off, so a double click cannot save twice.
export async function busy(button: HTMLButtonElement, label: string, action: () => Promise<void>) {
  const before = button.textContent;
  button.disabled = true;
  button.textContent = label;
  try {
    await action();
  } finally {
    button.disabled = false;
    button.textContent = before;
  }
}

interface DialogField {
  name: string;
  label: string;
  value?: string;
  hint?: string;
  required?: boolean;
}
interface Dialog {
  title: string;
  text?: string;
  fields?: DialogField[];
  confirm: string;
  danger?: boolean;
}

// Resolves to the typed values, or null when the dialog is dismissed.
export function ask({ title, text, fields = [], confirm, danger }: Dialog): Promise<Record<string, string> | null> {
  return new Promise((resolve) => {
    const inputs = fields.map((field) => h("input", { name: field.name, value: field.value ?? "", required: field.required, id: `dialog-${field.name}`, autocomplete: "off" }));
    let answer: Record<string, string> | null = null;
    const dialog = h(
      "dialog",
      { class: "dialog", "aria-labelledby": "dialog-title", onclose: () => { dialog.remove(); resolve(answer); } },
      h(
        "form",
        {
          onsubmit: (event: Event) => {
            event.preventDefault();
            answer = Object.fromEntries(inputs.map((input) => [input.name, input.value.trim()]));
            dialog.close();
          },
        },
        h("h2", { id: "dialog-title" }, title),
        text ? h("p", {}, text) : null,
        ...fields.map((field, i) => h("div", { class: "field" }, h("label", { htmlFor: `dialog-${field.name}` }, field.label), inputs[i], field.hint ? h("small", {}, field.hint) : null)),
        h("div", { class: "dialog-actions" }, h("button", { type: "button", class: "button plain", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: `button ${danger ? "danger" : ""}` }, confirm)),
      ),
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}
