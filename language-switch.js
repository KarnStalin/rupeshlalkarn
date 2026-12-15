/* Shared language links. Translation is served by Google; English stays the original. */
((factory) => {
  const language = factory();
  if (typeof module === "object" && module.exports) module.exports = language;
  else language.mount(document, location.href);
})(() => {
  const origin = "https://rlk.com.np";
  const translatedHost = "rlk-com-np.translate.goog";
  const languages = [
    { code: "en", label: "English", name: "English" },
    { code: "ne", label: "नेपाली", name: "Nepali" },
    { code: "es", label: "Español", name: "Spanish" }
  ];

  function currentLanguage(href) {
    const url = new URL(href);
    const selected = url.hostname === translatedHost ? url.searchParams.get("_x_tr_tl") : "en";
    return languages.some((language) => language.code === selected) ? selected : "en";
  }

  function sourceURL(href) {
    const current = new URL(href);
    const url = new URL(origin);
    url.pathname = current.pathname;
    url.search = current.search;
    url.hash = current.hash;
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith("_x_tr_") || key === "_rlk_translation") url.searchParams.delete(key);
    }
    return url;
  }

  function translationURL(href, code) {
    if (!languages.some((language) => language.code === code)) throw new RangeError("Unsupported language");
    const url = sourceURL(href);
    if (code === "en" || isLibraryPage(href)) return url.href;
    url.hostname = translatedHost;
    // Request the protected English source rather than an older translated copy.
    url.searchParams.set("_rlk_translation", "technical-english");
    url.searchParams.set("_x_tr_sl", "en");
    url.searchParams.set("_x_tr_tl", code);
    url.searchParams.set("_x_tr_hl", code);
    return url.href;
  }

  // Authentication and private requests stay on the original website.
  function isLibraryPage(href) {
    try { return /\/(?:documents|document-admin|document-reader|personal)\.html$/i.test(decodeURIComponent(new URL(href).pathname)); }
    catch (_) { return false; }
  }

  function mount(doc, href) {
    const header = doc.querySelector("[data-rlk-header]");
    if (!header || header.querySelector(".rlk-language-switch")) return;
    if (isLibraryPage(href)) {
      if (new URL(href).hostname === translatedHost) { doc.defaultView.location.replace(sourceURL(href).href); return; }
      // Private forms remain canonical English; use the shared utility-row layout.
      const bar = doc.createElement("div"); bar.className = "rlk-language-bar notranslate"; bar.setAttribute("translate", "no");
      const nav = doc.createElement("nav"); nav.className = "rlk-language-switch"; nav.setAttribute("aria-label", "Website language");
      const label = doc.createElement("span"); label.className = "rlk-language-label"; label.textContent = "Language";
      const current = doc.createElement("span"); current.className = "rlk-language-current"; current.lang = "en"; current.textContent = "English";
      nav.append(label, current); bar.append(nav); header.prepend(bar);
      return;
    }
    const selected = currentLanguage(href);
    const bar = doc.createElement("div");
    bar.className = "rlk-language-bar notranslate";
    bar.setAttribute("translate", "no");
    const nav = doc.createElement("nav");
    nav.className = "rlk-language-switch";
    nav.setAttribute("aria-label", "Website language");
    const label = doc.createElement("span");
    label.className = "rlk-language-label";
    label.textContent = "Language";
    nav.appendChild(label);
    const links = languages.map((language) => {
      const link = doc.createElement("a");
      link.textContent = language.label;
      link.lang = language.code;
      link.hreflang = language.code;
      link.dataset.language = language.code;
      link.title = language.code === "en" ? "Original English page" : `Read in ${language.name} using Google Translate`;
      if (language.code === selected) link.setAttribute("aria-current", "true");
      if (language.code !== "en") link.rel = "nofollow";
      nav.appendChild(link);
      return link;
    });
    const refreshLinks = () => links.forEach((link) => {
      link.href = translationURL(doc.defaultView.location.href, link.dataset.language);
    });
    refreshLinks();
    bar.appendChild(nav);
    header.prepend(bar);
    doc.defaultView.addEventListener("hashchange", refreshLinks);
    doc.defaultView.addEventListener("pageshow", refreshLinks);

    // Keep browsing in the chosen language, including links created by site search.
    if (selected !== "en") {
      const translateLink = (link) => {
        if (!link || link.closest(".rlk-language-switch") || link.hasAttribute("download")) return;
        const raw = link.getAttribute("href");
        if (!raw) return;
        let target;
        try { target = new URL(raw, sourceURL(doc.defaultView.location.href)); } catch (_) { return; }
        if (!["rlk.com.np", "www.rlk.com.np", translatedHost].includes(target.hostname)) return;
        if (isLibraryPage(target.href)) { link.href = sourceURL(target.href).href; return; }
        if (!/^https?:$/.test(target.protocol) || !/(?:\/|\.html)$/i.test(target.pathname)) return;
        link.href = translationURL(target.href, selected);
      };
      doc.querySelectorAll("a[href]").forEach(translateLink);
      for (const event of ["click", "auxclick", "focusin", "pointerover"]) {
        doc.addEventListener(event, (e) => translateLink(e.target.closest?.("a[href]")), true);
      }
    }
  }

  return { currentLanguage, sourceURL, translationURL, mount };
});
