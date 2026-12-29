const d = new Date();
document.getElementById("today").textContent = d.toLocaleDateString("en-NG",{weekday:"long",day:"numeric",month:"long",year:"numeric"});
document.getElementById("year").textContent = d.getFullYear();
const toggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".nav");
toggle.addEventListener("click",()=>{const open=nav.classList.toggle("open");toggle.setAttribute("aria-expanded",String(open));});
nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>{nav.classList.remove("open");toggle.setAttribute("aria-expanded","false");}));
