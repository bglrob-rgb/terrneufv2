// =========================================================
// Terreneuf: the behaviour of the site.
// For now it does one job: show the section named in the
// address bar (#today, #food...) and hide the others.
// =========================================================

// Find every section and every nav link on the page.
const sections = document.querySelectorAll("main section");
const links = document.querySelectorAll("nav a");

function showSection() {
  // location.hash is the part of the address after "#", e.g. "#food".
  // If there isn't one, start on "today".
  const wanted = location.hash.slice(1) || "today";

  sections.forEach(section => {
    section.hidden = section.id !== wanted;          // hide all but the wanted one
  });

  links.forEach(link => {
    const isCurrent = link.getAttribute("href") === "#" + wanted;
    if (isCurrent) link.setAttribute("aria-current", "page");   // underlines it in red (see style.css)
    else link.removeAttribute("aria-current");
  });

  window.scrollTo(0, 0);
}

// Run it when the page loads, and again whenever a nav link changes the "#".
showSection();
window.addEventListener("hashchange", showSection);
