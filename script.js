// Links in login emails open the homepage, so pass them on to the dashboard.
if (/^#(recovery|invite|confirmation|email_change)_token=/.test(location.hash)) location.replace(`/admin/${location.hash}`);

const d = new Date();
document.getElementById("today").textContent = d.toLocaleDateString("en-NG",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
document.getElementById("year").textContent = d.getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
toggle.addEventListener("click",()=>{const open=nav.classList.toggle("open");toggle.setAttribute("aria-expanded",String(open));});
nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>{nav.classList.remove("open");toggle.setAttribute("aria-expanded","false");}));

// Header search: the icon links to /search/, and opens the search bar in place when scripts run.
const searchToggle = document.querySelector(".search-toggle");
const searchPanel = document.getElementById("search-panel");
const setSearch = (open) => {
  searchPanel.hidden = !open;
  searchToggle.setAttribute("aria-expanded", String(open));
  if (open) {
    nav.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    searchPanel.querySelector("input").focus();
  }
};
searchToggle.setAttribute("role", "button");
searchToggle.setAttribute("aria-controls", "search-panel");
searchToggle.setAttribute("aria-expanded", "false");
searchToggle.addEventListener("click", (event) => {
  const pageSearch = document.getElementById("page-search");
  event.preventDefault();
  if (pageSearch) pageSearch.focus();
  else setSearch(searchPanel.hidden);
});
searchToggle.addEventListener("keydown", (event) => {
  if (event.key === " ") { event.preventDefault(); searchToggle.click(); }
});
toggle.addEventListener("click", () => setSearch(false));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !searchPanel.hidden) { setSearch(false); searchToggle.focus(); }
});

document.querySelectorAll(".copy-link").forEach((button) => {
  const label = button.querySelector("span");
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.url);
      label.textContent = "Link copied";
    } catch {
      window.prompt("Copy this link:", button.dataset.url);
    }
    setTimeout(() => { label.textContent = "Copy link"; }, 2500);
  });
});
