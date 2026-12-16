(function () {
  "use strict";

  var MESSAGES = {
    ar: {
      required: "هذا الحقل مطلوب",
      phone: "رقم الهاتف غير صحيح (05 / 06 / 07)",
      sending: "جاري تأكيد الطلب...",
      error: "حدث خطأ، يرجى المحاولة مرة أخرى",
      blocked: "تعذر إتمام الطلب",
      duplicate: "لقد أرسلت طلباً مؤخراً، سنتصل بك قريباً",
      rate_limited: "طلبات كثيرة في وقت قصير، حاول بعد دقيقة",
      unavailable: "هذا المنتج غير متوفر حالياً",
      number: "أدخل رقماً صحيحاً",
      image: "تعذر استخدام هذه الصورة، اختر صورة JPG أو PNG أو WEBP",
      yes: "نعم",
      area: "التوصيل غير متوفر في ولايتك حالياً",
      desk: "التوصيل إلى المكتب غير متوفر في هذه البلدية",
      subtotal: "سعر المنتج",
      discount: "التخفيض",
      upsellLine: "إضافة العرض الخاص",
      upsellAdd: "+ أضف للطلب",
      upsellAdded: "✓ تمت الإضافة",
      upsellGone:
        "العرض الإضافي لم يعد متوفراً وتمت إزالته. راجع المجموع ثم أكد الطلب مرة أخرى",
      upsellOptionGone:
        "هذا الخيار من العرض الإضافي نفد. اختر خياراً آخر أو أكد الطلب بدونه",
      applyPromo: "تطبيق",
      promoApplied: "تم تطبيق كود التخفيض بنجاح",
      promoInvalid: "كود التخفيض غير صالح",
      promoMin: "الحد الأدنى للطلب غير مكتمل",
      shipping: "التوصيل",
      free: "مجاني",
      homeLabel: "التوصيل إلى المنزل",
      deskLabel: "التوصيل إلى مكتب شركة التوصيل (Stop desk)",
      onlyDesk: "التوصيل متوفر فقط إلى مكتب شركة التوصيل (Stop desk)",
      onlyHome: "التوصيل متوفر فقط إلى المنزل",
      deskPick: "مكتب التوصيل (Stop desk)",
      deskPickPlaceholder: "اختر مكتب التوصيل",
      deskUnavailable: "غير متوفر",
      search: "بحث",
      noResults: "لا توجد نتائج",
      total: "المجموع الكلي",
      orderRef: "رقم الطلب",
    },
    fr: {
      required: "Ce champ est obligatoire",
      phone: "Numéro invalide (05 / 06 / 07)",
      sending: "Confirmation en cours...",
      error: "Une erreur est survenue, veuillez réessayer",
      blocked: "Impossible de passer la commande",
      duplicate:
        "Vous avez déjà passé une commande récemment, nous vous contacterons bientôt",
      rate_limited: "Trop de tentatives. Veuillez réessayer dans une minute",
      unavailable: "Ce produit n'est plus disponible",
      number: "Entrez un nombre valide",
      image: "Cette image ne peut pas être utilisée (JPG, PNG ou WEBP)",
      yes: "Oui",
      area: "Livraison indisponible dans votre wilaya",
      desk: "Le stop desk n'est pas disponible dans cette commune",
      subtotal: "Sous-total",
      discount: "Réduction",
      upsellLine: "Offre spéciale ajoutée",
      upsellAdd: "+ Ajouter",
      upsellAdded: "✓ Ajouté",
      upsellGone:
        "L'offre ajoutée n'est plus disponible et a été retirée. Vérifiez le total puis confirmez à nouveau.",
      upsellOptionGone:
        "Cette option de l'offre n'est plus disponible. Choisissez-en une autre ou confirmez sans elle.",
      applyPromo: "Appliquer",
      promoApplied: "Code promo appliqué",
      promoInvalid: "Code promo invalide",
      promoMin: "Montant minimum non atteint",
      shipping: "Livraison",
      free: "Gratuit",
      homeLabel: "Livraison à domicile",
      deskLabel: "Retrait en point relais (Stop desk)",
      onlyDesk: "Livraison disponible uniquement en point relais (Stop desk)",
      onlyHome: "Livraison disponible uniquement à domicile",
      deskPick: "Point relais (Stop desk)",
      deskPickPlaceholder: "Choisissez le point relais",
      deskUnavailable: "Indisponible",
      search: "Rechercher",
      noResults: "Aucun résultat",
      total: "Total à payer",
      orderRef: "Commande",
    },
    en: {
      required: "This field is required",
      phone: "Invalid phone number (05 / 06 / 07)",
      sending: "Confirming order...",
      error: "Something went wrong, please try again",
      blocked: "Your order could not be placed",
      duplicate:
        "You already placed an order recently, we will contact you soon",
      rate_limited: "Too many requests. Please wait a minute and try again",
      unavailable: "This product is currently unavailable",
      number: "Enter a valid number",
      image: "This image cannot be used (use JPG, PNG or WEBP)",
      yes: "Yes",
      area: "We do not deliver to your wilaya",
      desk: "Stop desk is not available in this commune",
      subtotal: "Subtotal",
      discount: "Discount",
      upsellLine: "Special offer add-on",
      upsellAdd: "+ Add to order",
      upsellAdded: "✓ Added",
      upsellGone:
        "The added offer is no longer available and was removed. Check the total and confirm again.",
      upsellOptionGone:
        "This option of the special offer is sold out. Choose another one, or confirm without it.",
      applyPromo: "Apply",
      promoApplied: "Promo code applied",
      promoInvalid: "Invalid promo code",
      promoMin: "Minimum order amount not met",
      shipping: "Shipping",
      free: "Free",
      homeLabel: "Home delivery",
      deskLabel: "Pick up at a stop desk",
      onlyDesk: "Delivery is only available to a stop desk",
      onlyHome: "Delivery is only available to your home",
      deskPick: "Stop desk",
      deskPickPlaceholder: "Choose the stop desk",
      deskUnavailable: "Not available",
      search: "Search",
      noResults: "No results",
      total: "Total",
      orderRef: "Order",
    },
  };

  // Algerian mobile numbers: 05 / 06 / 07 + 8 digits (also +213 / 213)
  var PHONE_RE = /^(?:0|\+?213)?([567]\d{8})$/;
  var NUMBER_RE = /^-?\d+([.,]\d+)?$/;
  var formCounter = 0;

  function isSafeRedirectUrl(raw) {
    var val = String(raw || "").trim();
    if (!val) return false;
    if (/^https?:\/\/\S+$/i.test(val)) return true;
    if (/^\/(?!\/)\S*$/.test(val)) return true;
    return false;
  }

  function toAsciiDigits(raw) {
    return String(raw || "")
      .replace(/[\u0660-\u0669]/g, function (d) {
        return String(d.charCodeAt(0) - 0x0660);
      })
      .replace(/[\u06F0-\u06F9]/g, function (d) {
        return String(d.charCodeAt(0) - 0x06f0);
      });
  }

  function cleanPhone(raw) {
    return toAsciiDigits(raw).replace(/[\s.()-]/g, "");
  }

  // Phase-2 extension bus for Meta / TikTok / Snapchat Pixels & CAPI scripts
  function emitCodEvent(name, detail) {
    try {
      window.dispatchEvent(new CustomEvent(name, { detail: detail || {} }));
    } catch (e) {
      // ignore older browsers
    }
  }

  function readCookie(name) {
    var match = document.cookie.match(
      new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"),
    );
    return match ? decodeURIComponent(match[1]) : "";
  }

  // Meta's click id: the _fbc cookie, or built from ?fbclid= when the cookie
  // could not be written (format fb.1.<ms>.<fbclid>)
  function readFbc() {
    var cookie = readCookie("_fbc");
    if (cookie) return cookie;
    try {
      var fbclid = new URLSearchParams(window.location.search || "").get("fbclid");
      return fbclid ? "fb.1." + Date.now() + "." + fbclid : "";
    } catch (e) {
      return "";
    }
  }

  function collectAttribution() {
    return {
      fbp: readCookie("_fbp"),
      fbc: readFbc(),
      ttp: readCookie("_ttp"),
      scid: readCookie("_scid"),
      sourceUrl: window.location.href,
    };
  }

  function makeEventId() {
    return (
      "cod_" +
      Date.now().toString(36) +
      "_" +
      Math.random().toString(36).slice(2, 10)
    );
  }

  function readImage(file, done) {
    if (
      !/^image\/(jpeg|png|webp)$/.test(file.type) ||
      file.size > 12 * 1024 * 1024
    ) {
      done("invalid");
      return;
    }
    var reader = new FileReader();
    reader.onerror = function () {
      done("read");
    };
    reader.onload = function () {
      var original = reader.result;
      var img = new Image();
      img.onerror = function () {
        done("read");
      };
      img.onload = function () {
        try {
          var scale = Math.min(1, 1280 / Math.max(img.width, img.height));
          var canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          var ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          done(null, canvas.toDataURL("image/jpeg", 0.82));
        } catch (e) {
          if (original.length <= 900000) done(null, original);
          else done("invalid");
        }
      };
      img.src = original;
    };
    reader.readAsDataURL(file);
  }

  function el(tag, props, children) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (key) {
      var value = props[key];
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.indexOf("on") === 0) {
        node.addEventListener(key.slice(2), value);
      } else if (value !== false && value != null) {
        node.setAttribute(key, value);
      }
    });
    (children || []).forEach(function (child) {
      if (child) node.appendChild(child);
    });
    return node;
  }

  // ---------------------------------------------------------- dropdown
  // A <select> drawn as a field that opens a list under it, with a search box
  // for long lists (wilayas, communes). The real <select> stays in the page,
  // hidden: it keeps the value, fires the change events and receives the
  // options the form writes into it (the communes of the chosen wilaya), so
  // nothing else in the form changes.
  var SEARCH_FROM = 8;
  var dropdownUid = 0;
  var openDropdown = null; // the one open list: opening another closes it

  function foldText(s) {
    return String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ًͯ-ٰٟ]/g, "")
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي");
  }

  function svgIcon(className, markup) {
    var span = document.createElement("span");
    span.className = className;
    span.setAttribute("aria-hidden", "true");
    span.innerHTML =
      '<svg viewBox="0 0 20 20" focusable="false">' + markup + "</svg>";
    return span;
  }

  function enhanceSelect(select, label, texts) {
    var uid = "cod-dd-" + ++dropdownUid;
    var box = el("div", { class: "cod-dd" });
    var valueText = el("span", { class: "cod-dd-value", id: uid + "-value" });
    var trigger = el(
      "button",
      {
        type: "button",
        id: uid + "-trigger",
        class: "cod-dd-trigger",
        "aria-haspopup": "listbox",
        "aria-expanded": "false",
      },
      [
        valueText,
        svgIcon(
          "cod-dd-chevron",
          '<path d="M6 8l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
        ),
      ],
    );
    if (label) {
      if (!label.id) label.id = uid + "-label";
      label.setAttribute("for", uid + "-trigger");
      trigger.setAttribute("aria-labelledby", label.id + " " + uid + "-value");
    }

    var panel = el("div", { class: "cod-dd-panel", hidden: "hidden" });
    var search = el("input", {
      type: "search",
      class: "cod-dd-search-input",
      placeholder: texts.search,
      "aria-label": texts.search,
      autocomplete: "off",
      "aria-controls": uid + "-list",
    });
    var searchBox = el("div", { class: "cod-dd-search" }, [
      svgIcon(
        "cod-dd-search-icon",
        '<circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M13.2 13.2 17 17" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
      ),
      search,
    ]);
    var list = el("ul", {
      class: "cod-dd-list",
      id: uid + "-list",
      role: "listbox",
      tabindex: "-1",
    });
    if (label) list.setAttribute("aria-labelledby", label.id);
    var empty = el("div", { class: "cod-dd-empty", text: texts.noResults });
    panel.appendChild(searchBox);
    panel.appendChild(list);
    panel.appendChild(empty);

    // the real select: hidden, out of the tab order, still in the form
    select.classList.add("cod-dd-native");
    select.setAttribute("tabindex", "-1");
    select.setAttribute("aria-hidden", "true");

    box.appendChild(select);
    box.appendChild(trigger);
    box.appendChild(panel);

    var items = []; // { option, node } of the shown choices
    var active = -1;

    function choices() {
      return Array.prototype.filter.call(select.options, function (o) {
        return o.value !== ""; // the placeholder is not a choice
      });
    }

    function sync() {
      var current = select.options[select.selectedIndex];
      var picked = current && current.value !== "";
      valueText.textContent = current ? current.text : "";
      valueText.classList.toggle("is-placeholder", !picked);
      trigger.disabled = select.disabled;
      box.classList.toggle("is-disabled", select.disabled);
      if (select.disabled && isOpen()) close(false);
    }

    function isOpen() {
      return !panel.hasAttribute("hidden");
    }

    function setActive(i) {
      if (active >= 0 && items[active]) items[active].node.classList.remove("is-active");
      active = i;
      var item = items[active];
      if (!item) {
        search.removeAttribute("aria-activedescendant");
        list.removeAttribute("aria-activedescendant");
        return;
      }
      item.node.classList.add("is-active");
      search.setAttribute("aria-activedescendant", item.node.id);
      list.setAttribute("aria-activedescendant", item.node.id);
      var top = item.node.offsetTop;
      var bottom = top + item.node.offsetHeight;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (bottom > list.scrollTop + list.clientHeight) {
        list.scrollTop = bottom - list.clientHeight;
      }
    }

    function render() {
      var q = foldText(search.value.trim());
      list.innerHTML = "";
      items = [];
      active = -1;
      choices().forEach(function (option) {
        if (q && foldText(option.text).indexOf(q) === -1) return;
        var selected = option.value === select.value;
        var node = el(
          "li",
          {
            id: uid + "-opt-" + items.length,
            role: "option",
            class:
              "cod-dd-option" +
              (selected ? " is-selected" : "") +
              (option.disabled ? " is-disabled" : ""),
            "aria-selected": selected ? "true" : "false",
            "aria-disabled": option.disabled ? "true" : null,
          },
          [el("span", { class: "cod-dd-option-text", text: option.text })],
        );
        if (selected) {
          node.appendChild(
            svgIcon(
              "cod-dd-check",
              '<path d="m5 10.5 3.2 3L15 6.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
            ),
          );
        }
        var index = items.length;
        node.addEventListener("mousemove", function () {
          if (active !== index) setActive(index);
        });
        node.addEventListener("click", function () {
          choose(index);
        });
        items.push({ option: option, node: node });
        list.appendChild(node);
      });
      empty.hidden = items.length > 0;
    }

    function choose(index) {
      var item = items[index];
      if (!item || item.option.disabled) return;
      if (select.value !== item.option.value) {
        select.value = item.option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      sync();
      close(true);
    }

    function onOutside(event) {
      if (!box.contains(event.target)) close(false);
    }

    function open() {
      if (select.disabled) return;
      if (openDropdown && openDropdown !== close) openDropdown(false);
      openDropdown = close;
      search.value = "";
      searchBox.hidden = choices().length < SEARCH_FROM;
      render();
      // room under the field? otherwise the list opens above it
      var rect = trigger.getBoundingClientRect();
      var below = window.innerHeight - rect.bottom;
      box.classList.toggle("is-up", below < 260 && rect.top > below);
      panel.removeAttribute("hidden");
      trigger.setAttribute("aria-expanded", "true");
      box.classList.add("is-open");
      var current = -1;
      items.forEach(function (item, i) {
        if (item.option.value === select.value) current = i;
      });
      setActive(current >= 0 ? current : 0);
      document.addEventListener("pointerdown", onOutside, true);
      // on a touch screen the search waits for a tap, so the keyboard does
      // not cover the list
      var fine = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
      if (!searchBox.hidden && fine) search.focus();
      else list.focus({ preventScroll: true });
    }

    function close(refocus) {
      if (!isOpen()) return;
      panel.setAttribute("hidden", "hidden");
      trigger.setAttribute("aria-expanded", "false");
      box.classList.remove("is-open");
      document.removeEventListener("pointerdown", onOutside, true);
      if (openDropdown === close) openDropdown = null;
      if (refocus) trigger.focus();
    }

    function move(delta) {
      if (!items.length) return;
      var i = active;
      for (var n = 0; n < items.length; n++) {
        i = (i + delta + items.length) % items.length;
        if (!items[i].option.disabled) break;
      }
      setActive(i);
    }

    function onKeys(event) {
      var key = event.key;
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        move(key === "ArrowDown" ? 1 : -1);
      } else if (key === "Home" || key === "End") {
        event.preventDefault();
        setActive(key === "Home" ? 0 : items.length - 1);
      } else if (key === "Enter") {
        event.preventDefault();
        choose(active);
      } else if (key === "Escape") {
        event.preventDefault();
        close(true);
      } else if (key === "Tab") {
        close(false);
      }
    }

    trigger.addEventListener("click", function () {
      if (isOpen()) close(false);
      else open();
    });
    trigger.addEventListener("keydown", function (event) {
      if (!isOpen() && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        open();
      }
    });
    search.addEventListener("input", function () {
      render();
      setActive(0);
    });
    search.addEventListener("keydown", onKeys);
    list.addEventListener("keydown", onKeys);

    // the form changes the select by itself too (new communes, a reset)
    select.addEventListener("change", sync);
    if (window.MutationObserver) {
      new MutationObserver(function () {
        sync();
        if (isOpen()) render();
      }).observe(select, {
        childList: true,
        attributes: true,
        attributeFilter: ["disabled"],
      });
    }
    sync();

    return { box: box, trigger: trigger, sync: sync };
  }

  function hexToRgba(hex, opacity) {
    var h = String(hex || "#ffffff").replace("#", "");
    if (h.length === 3) {
      h = h
        .split("")
        .map(function (c) {
          return c + c;
        })
        .join("");
    }
    var n = parseInt(h, 16);
    if (isNaN(n)) return "#ffffff";
    return (
      "rgba(" +
      ((n >> 16) & 255) +
      ", " +
      ((n >> 8) & 255) +
      ", " +
      (n & 255) +
      ", " +
      (opacity == null ? 100 : opacity) / 100 +
      ")"
    );
  }

  function formatMoney(cents, currency) {
    var amount = cents / 100;
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency,
        maximumFractionDigits: 0,
      }).format(amount);
    } catch (e) {
      return amount + " " + currency;
    }
  }

  function mount(root) {
    if (root.dataset.ready) return;
    root.dataset.ready = "1";

    var config;
    try {
      config = JSON.parse(root.dataset.config);
    } catch (e) {
      return;
    }

    var variants = [];
    try {
      var tag = document.getElementById(root.dataset.variantsId);
      variants = JSON.parse(tag.textContent);
    } catch (e) {
      return;
    }
    if (!variants.length) return;

    var optionNames = [];
    try {
      var optionsTag = document.getElementById(root.dataset.optionsId);
      optionNames = JSON.parse(optionsTag.textContent) || [];
    } catch (e) {
      optionNames = [];
    }

    function variantOptions(v) {
      if (Array.isArray(v.options) && v.options.length) return v.options;
      return [v.option1, v.option2, v.option3].filter(function (x) {
        return x !== null && x !== undefined;
      });
    }

    var optionsUsable =
      optionNames.length > 0 &&
      variants.every(function (v) {
        return variantOptions(v).length === optionNames.length;
      });

    var lang = MESSAGES[config.language] ? config.language : "en";
    var t = MESSAGES[lang];
    var currency = root.dataset.currency || "DZD";
    var productTitle = root.dataset.productTitle || "";
    var productImage = root.dataset.productImage || "";

    function readJson(id, fallback) {
      try {
        var node = id ? document.getElementById(id) : null;
        var parsed = node ? JSON.parse(node.textContent) : null;
        return parsed === null || parsed === undefined ? fallback : parsed;
      } catch (e) {
        return fallback;
      }
    }

    var locations = readJson(root.dataset.locationsId, null);
    if (!Array.isArray(locations) || !locations.length) {
      locations = window.COD_LOCATIONS || [];
    }
    var shipping = readJson(root.dataset.shippingId, null);
    var offers = readJson(root.dataset.offersId, null) || {};
    var qtyOffers = offers.quantityOffers && offers.quantityOffers.enabled && Array.isArray(offers.quantityOffers.tiers) && offers.quantityOffers.tiers.length
      ? offers.quantityOffers
      : null;
    var upsellCfg = offers.upsell && offers.upsell.enabled && offers.upsell.variantId
      ? offers.upsell
      : null;
    // the upsell variants the customer chooses among (sizes, colors…); offers
    // published before variants were a list have only variantId
    var upsellChoices = !upsellCfg
      ? []
      : (Array.isArray(upsellCfg.variants) && upsellCfg.variants.length
          ? upsellCfg.variants
          : [
              {
                id: upsellCfg.variantId,
                title: upsellCfg.variantTitle || "",
                price: upsellCfg.originalPrice,
                imageUrl: "",
              },
            ]
        ).map(function (v) {
          return {
            id: String(v.id),
            digits: String(v.id).replace(/\D/g, ""),
            title: v.title || "",
            price: Number(v.price) || 0,
            imageUrl: v.imageUrl || "",
            soldOut: false,
          };
        });
    // codes are checked by the app (/apps/cod/promo), never listed in the page
    var promosCfg = offers.promos && offers.promos.enabled ? offers.promos : null;
    var rates = shipping && shipping.rates ? shipping.rates : {};
    // the stop desks the merchant kept in each wilaya (older published data
    // has none: then every stop desk of the wilaya)
    var deskLists =
      shipping && shipping.desks && typeof shipping.desks === "object"
        ? shipping.desks
        : null;
    function wilayaDesks(w) {
      if (!w) return [];
      if (deskLists) return deskLists[w.code] || [];
      return w.desk || [];
    }
    var hasRates = Object.keys(rates).length > 0;
    var globalHome = false;
    var globalDesk = false;
    Object.keys(rates).forEach(function (code) {
      if (rates[code].home !== null && rates[code].home !== undefined) {
        globalHome = true;
      }
      if (rates[code].desk !== null && rates[code].desk !== undefined) {
        globalDesk = true;
      }
    });
    var homeText =
      (shipping && shipping.labels && shipping.labels.home) || t.homeLabel;
    var deskText =
      (shipping && shipping.labels && shipping.labels.desk) || t.deskLabel;

    var d = config.design || {};
    var rs = root.style;
    rs.setProperty("--cod-bg", hexToRgba(d.bg || "#ffffff", d.bgOpacity));
    rs.setProperty("--cod-text", d.textColor || "#111827");
    rs.setProperty("--cod-muted", d.mutedColor || "#6b7280");
    rs.setProperty("--cod-accent", d.accentColor || d.buttonColor || "#059669");
    rs.setProperty("--cod-field-bg", d.fieldBg || "#ffffff");
    rs.setProperty("--cod-border-color", d.borderColor || "#e5e7eb");
    rs.setProperty("--cod-border-width", (d.borderWidth != null ? d.borderWidth : 1) + "px");
    rs.setProperty("--cod-radius", (d.radius != null ? d.radius : 14) + "px");
    rs.setProperty("--cod-shadow", (d.shadow != null ? d.shadow : 2) + "px");
    rs.setProperty("--cod-field-radius", (d.fieldRadius != null ? d.fieldRadius : 10) + "px");
    rs.setProperty("--cod-field-border", (d.fieldBorder != null ? d.fieldBorder : 1) + "px");
    rs.setProperty("--cod-field-height", (d.fieldHeight != null ? d.fieldHeight : 48) + "px");
    rs.setProperty("--cod-button-bg", d.buttonColor || "#059669");
    rs.setProperty("--cod-button-color", d.buttonTextColor || "#ffffff");

    var animClass =
      d.buttonAnimation === "pulse"
        ? " cod-anim-pulse"
        : d.buttonAnimation === "shake"
          ? " cod-anim-shake"
          : "";
    var summaryCfg = config.summary || {
      enabled: true,
      showProduct: true,
      showShipping: true,
    };
    var stickyCfg = config.stickyBar || { enabled: false, text: "" };
    var trustCfg = config.trustBadges || { enabled: false, items: [] };

    var urlVariant = Number(
      new URLSearchParams(window.location.search).get("variant"),
    );
    var firstVariant =
      variants.find(function (v) {
        return v.id === urlVariant;
      }) ||
      variants.find(function (v) {
        return v.available;
      }) ||
      variants[0];

    var defaultTier = qtyOffers
      ? qtyOffers.tiers.find(function (tier) {
          return tier.isDefault;
        }) || qtyOffers.tiers[0]
      : null;

    var state = {
      variantId: firstVariant.id,
      quantity: defaultTier ? Math.max(1, Number(defaultTier.quantity) || 1) : 1,
      deliveryType: globalDesk && !globalHome ? "desk" : "home",
      options: optionsUsable ? variantOptions(firstVariant).slice() : [],
      upsellAccepted: Boolean(upsellCfg && upsellCfg.preselected),
      upsellVariantId: upsellChoices.length ? upsellChoices[0].id : "",
      promoCode: "",
      promoApplied: null,
    };

    var stickyTotalNode = null;
    var stickyBarNode = null;
    var lastFormattedTotal = null;
    var orderCompleted = false;

    // A sold-out or removed upsell must not stay in the form (and in the
    // total): check its stock with the storefront's product data. A sold-out
    // variant can't be chosen; with none left the upsell is removed. The server
    // refuses an order with an upsell it can't add ("upsell"), which ends here too.
    var upsellGone = false;
    var upsellGoneHandlers = [];
    var upsellChoiceHandlers = [];
    function markUpsellGone() {
      upsellGone = true;
      state.upsellAccepted = false;
      upsellGoneHandlers.forEach(function (fn) {
        fn();
      });
    }
    function chosenUpsell() {
      return (
        upsellChoices.find(function (c) {
          return c.id === state.upsellVariantId;
        }) || upsellChoices[0]
      );
    }
    // after a stock change: keeps a variant that can still be bought chosen.
    // Returns false when none is left (the upsell is then removed).
    function refreshUpsellChoices() {
      var available = upsellChoices.filter(function (c) {
        return !c.soldOut;
      });
      if (!available.length) {
        markUpsellGone();
        return false;
      }
      if (chosenUpsell().soldOut) state.upsellVariantId = available[0].id;
      upsellChoiceHandlers.forEach(function (fn) {
        fn();
      });
      return true;
    }
    if (upsellCfg && upsellCfg.productHandle && window.fetch) {
      var routesRoot =
        (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) ||
        "/";
      fetch(
        routesRoot +
          "products/" +
          encodeURIComponent(upsellCfg.productHandle) +
          ".js",
        { headers: { Accept: "application/json" } },
      )
        .then(function (response) {
          // 404: the product was deleted or is not on the online store
          if (response.status === 404) return { variants: [] };
          return response.ok ? response.json() : null;
        })
        .then(function (product) {
          if (!product || upsellGone) return;
          upsellChoices.forEach(function (choice) {
            var match = (product.variants || []).find(function (v) {
              return String(v.id) === choice.digits;
            });
            if (!match || !match.available) choice.soldOut = true;
          });
          refreshUpsellChoices();
        })
        .catch(function () {
          // offline or blocked: the server still checks when ordering
        });
    }

    function calcTierPricing(unitCents, qty) {
      var grossCents = unitCents * qty;
      if (!qtyOffers) {
        return { gross: grossCents, discount: 0, net: grossCents, freeShipping: false };
      }
      var matched = null;
      qtyOffers.tiers.forEach(function (tier) {
        if (Number(tier.quantity) === qty) matched = tier;
      });
      if (!matched) {
        qtyOffers.tiers.forEach(function (tier) {
          if (Number(tier.quantity) <= qty) matched = tier;
        });
      }
      if (!matched) {
        return { gross: grossCents, discount: 0, net: grossCents, freeShipping: false };
      }
      var val = Math.max(0, Number(matched.discountValue) || 0);
      var discCents =
        matched.discountType === "fixed"
          ? Math.min(grossCents, Math.round(val * 100))
          : Math.round((grossCents * Math.min(90, val)) / 100);
      return {
        gross: grossCents,
        discount: discCents,
        net: Math.max(0, grossCents - discCents),
        freeShipping: Boolean(matched.freeShipping),
      };
    }

    function calcUpsellCents() {
      if (!upsellCfg) return { original: 0, discount: 0, final: 0 };
      var origCents = Math.round((Number(chosenUpsell().price) || 0) * 100);
      var val = Math.max(0, Number(upsellCfg.discountValue) || 0);
      var discCents =
        upsellCfg.discountType === "fixed"
          ? Math.min(origCents, Math.round(val * 100))
          : Math.round((origCents * Math.min(95, val)) / 100);
      return {
        original: origCents,
        discount: discCents,
        final: Math.max(0, origCents - discCents),
      };
    }

    function currentVariant() {
      return (
        variants.find(function (v) {
          return v.id === state.variantId;
        }) || variants[0]
      );
    }

    emitCodEvent("cod:form_view", {
      productId: root.dataset.productId,
      // the catalogue id of a Shopify feed needs the variant too
      variantId: firstVariant.id,
      productTitle: productTitle,
      currency: currency,
      price: firstVariant.price / 100,
    });

    function buildForm() {
      var form = el("form", {
        class: "cod-form",
        novalidate: "novalidate",
        dir: config.language === "ar" ? "rtl" : "ltr",
      });

      var fields = {};
      var errors = {};
      var getters = {};
      var pickedImages = {};
      var formUid = ++formCounter;
      var communePlaceholder = "";
      var communeLabel = null;
      var communeLabelText = "";
      var subtotalValue = el("span");
      var upsellRow = null;
      var upsellValue = el("span");
      var upsellLabel = el("span", { text: t.upsellLine });
      var discountRow = null;
      var discountValue = el("span");
      var shippingValue = el("span");
      var totalValue = el("strong");
      var productMetaNode = null;
      var productPriceNode = null;
      var submitBtn = null;
      var deliveryBox = null;
      var offersBox = null;
      var promoFeedbackNode = null;
      var upsellNode = null;
      var startedCheckout = false;

      function calcPromo(netCents) {
        var p = state.promoApplied;
        if (!p) return { discount: 0, freeShipping: false };
        var minCents = Math.round((Number(p.minSubtotal) || 0) * 100);
        if (netCents < minCents) return { discount: 0, freeShipping: false };
        if (p.type === "free_shipping") return { discount: 0, freeShipping: true };
        var val = Math.max(0, Number(p.value) || 0);
        var discCents =
          p.type === "fixed"
            ? Math.min(netCents, Math.round(val * 100))
            : Math.round((netCents * Math.min(90, val)) / 100);
        return { discount: discCents, freeShipping: false };
      }

      function markCheckoutStart() {
        if (startedCheckout) return;
        startedCheckout = true;
        emitCodEvent("cod:checkout_start", {
          productId: root.dataset.productId,
          variantId: state.variantId,
          quantity: state.quantity,
          currency: currency,
          value: (currentVariant().price * state.quantity) / 100,
        });
      }

      function selectedWilaya() {
        var code = fields.wilaya ? fields.wilaya.value : "";
        return (
          locations.find(function (w) {
            return String(w.code) === code;
          }) || null
        );
      }

      function currentRate() {
        var wilaya = selectedWilaya();
        return wilaya && rates[wilaya.code] ? rates[wilaya.code] : null;
      }

      // stop desk is offered in the wilaya: the customer then picks one of
      // its stop desks (the commune list becomes the list of stop desks)
      function deskAvailable() {
        var wilaya = selectedWilaya();
        var rate = currentRate();
        if (!wilaya || !rate || rate.desk === null || rate.desk === undefined) {
          return false;
        }
        return wilayaDesks(wilaya).length > 0;
      }

      function homeOffered() {
        var rate = currentRate();
        return !!(rate && rate.home !== null && rate.home !== undefined);
      }

      function selectedMethod() {
        var homeOk = homeOffered();
        var deskOk = deskAvailable();
        if (state.deliveryType === "desk" && deskOk) return "desk";
        if (state.deliveryType === "home" && homeOk) return "home";
        if (homeOk) return "home";
        if (deskOk) return "desk";
        return null;
      }

      function shippingCost() {
        if (!hasRates) return 0;
        var rate = currentRate();
        if (!rate) return null;
        var method = selectedMethod();
        if (method === null) return null;
        return method === "desk" ? rate.desk : rate.home;
      }

      function money(amount) {
        return amount === 0 ? t.free : formatMoney(amount * 100, currency);
      }

      function updateTotal() {
        var v = currentVariant();
        var tier = calcTierPricing(v.price, state.quantity);
        var up = state.upsellAccepted ? calcUpsellCents() : { original: 0, discount: 0, final: 0 };
        var promoSubtotal = tier.net + up.final;
        if (state.promoApplied && promoFeedbackNode) {
          var minCents = Math.round((Number(state.promoApplied.minSubtotal) || 0) * 100);
          if (promoSubtotal < minCents) {
            promoFeedbackNode.textContent = t.promoMin;
            promoFeedbackNode.className = "cod-promo-feedback is-err";
          } else {
            promoFeedbackNode.textContent =
              "✓ " + t.promoApplied + " (" + state.promoApplied.code + ")";
            promoFeedbackNode.className = "cod-promo-feedback is-ok";
          }
        }
        var promo = calcPromo(promoSubtotal);
        var totalDiscountCents = tier.discount + promo.discount;
        var baseCost = shippingCost();
        var freeByOffer = tier.freeShipping || promo.freeShipping;
        var effectiveCost = freeByOffer ? 0 : baseCost;
        var totalCents = Math.max(0, tier.net + up.final - promo.discount) + (effectiveCost || 0) * 100;
        var formattedTotal = formatMoney(totalCents, currency);
        lastFormattedTotal = formattedTotal;

        subtotalValue.textContent = formatMoney(tier.gross, currency);
        if (upsellRow) {
          upsellRow.style.display = state.upsellAccepted && up.final > 0 ? "flex" : "none";
          upsellValue.textContent = "+" + formatMoney(up.final, currency);
          upsellLabel.textContent =
            chosenUpsell() && chosenUpsell().title
              ? t.upsellLine + " · " + chosenUpsell().title
              : t.upsellLine;
        }
        if (discountRow) {
          discountRow.style.display = totalDiscountCents > 0 ? "flex" : "none";
          discountValue.textContent = "-" + formatMoney(totalDiscountCents, currency);
        }

        shippingValue.innerHTML = "";
        if (effectiveCost === null) {
          shippingValue.textContent = "—";
        } else if (effectiveCost === 0) {
          shippingValue.appendChild(
            el("span", { class: "cod-free-pill", text: t.free }),
          );
        } else {
          shippingValue.textContent = formatMoney(effectiveCost * 100, currency);
        }

        totalValue.textContent = formattedTotal;

        if (productMetaNode) {
          var vTitle = v.title && v.title !== "Default Title" ? v.title : "";
          productMetaNode.textContent = vTitle
            ? vTitle + " × " + state.quantity
            : "× " + state.quantity;
        }
        if (productPriceNode) {
          productPriceNode.textContent = formatMoney(tier.net, currency);
        }
        if (submitBtn && !submitBtn.disabled) {
          submitBtn.textContent =
            (config.button && config.button.text ? config.button.text : "Order") +
            " — " +
            formattedTotal;
        }
        if (stickyTotalNode) {
          stickyTotalNode.textContent = formattedTotal;
        }
      }

      function renderQuantityOffers() {
        if (!offersBox || !qtyOffers) return;
        offersBox.innerHTML = "";
        if (qtyOffers.heading) {
          offersBox.appendChild(
            el("div", { class: "cod-offers-heading", text: qtyOffers.heading }),
          );
        }
        var list = el("div", { class: "cod-offers-list" });
        var vPrice = currentVariant().price;
        qtyOffers.tiers.forEach(function (tier) {
          var q = Math.max(1, Number(tier.quantity) || 1);
          var calc = calcTierPricing(vPrice, q);
          var active = state.quantity === q;
          var radio = el("input", {
            type: "radio",
            class: "cod-offer-radio",
            name: "cod-tier-" + formUid,
            checked: active ? "checked" : false,
            onchange: function () {
              state.quantity = q;
              renderQuantityOffers();
              updateTotal();
            },
          });
          var textChildren = [el("div", { class: "cod-offer-title", text: tier.title })];
          if (tier.subtitle) {
            textChildren.push(el("div", { class: "cod-offer-sub", text: tier.subtitle }));
          }
          if (tier.freeShipping) {
            textChildren.push(
              el("span", { class: "cod-free-pill", text: t.free + " ✓" }),
            );
          }
          var priceChildren = [
            el("div", { class: "cod-offer-price", text: formatMoney(calc.net, currency) }),
          ];
          if (calc.discount > 0) {
            priceChildren.push(
              el("div", { class: "cod-strike", text: formatMoney(calc.gross, currency) }),
            );
          }
          var cardChildren = [
            el("div", { class: "cod-offer-left" }, [radio, el("div", {}, textChildren)]),
            el("div", { class: "cod-offer-prices" }, priceChildren),
          ];
          if (tier.badge) {
            cardChildren.unshift(
              el("span", { class: "cod-offer-badge", text: tier.badge }),
            );
          }
          list.appendChild(
            el(
              "label",
              { class: "cod-offer-card" + (active ? " is-selected" : "") },
              cardChildren,
            ),
          );
        });
        offersBox.appendChild(list);
      }

      function renderDelivery() {
        if (deliveryBox) {
          var rate = currentRate();
          var method = selectedMethod();
          if (method) state.deliveryType = method;
          deliveryBox.innerHTML = "";

          var options = [];
          var showHome = rate
            ? rate.home !== null && rate.home !== undefined
            : globalHome;
          var showDesk = rate
            ? rate.desk !== null && rate.desk !== undefined
            : globalDesk;

          if (showHome) {
            options.push({
              type: "home",
              label: homeText,
              price: rate ? rate.home : null,
              enabled: true,
            });
          }
          if (showDesk) {
            // stop desk is the only method and the wilaya is not chosen yet:
            // shown as the method (with its price), not "unavailable"
            var deskPending = !showHome && !selectedWilaya();
            options.push({
              type: "desk",
              label: deskText,
              price: rate ? rate.desk : null,
              enabled: deskAvailable() || deskPending,
            });
          }

          // a single method (the merchant offers only one, or only one in
          // this wilaya): say so, the customer has nothing to choose
          if (options.length === 1) {
            deliveryBox.appendChild(
              el("div", {
                class: "cod-delivery-note",
                text: options[0].type === "desk" ? t.onlyDesk : t.onlyHome,
              }),
            );
          }

          options.forEach(function (option) {
            // the only method is the one used
            var isSelected =
              option.enabled &&
              (method === option.type || options.length === 1);
            var input = el("input", {
              type: "radio",
              name: "cod-delivery-" + formUid,
              value: option.type,
              checked: isSelected ? "checked" : false,
              disabled: option.enabled ? false : "disabled",
              onchange: function () {
                state.deliveryType = option.type;
                // home: the communes; stop desk: the wilaya's stop desks
                refreshCommuneList();
              },
            });
            var children = [
              input,
              el("span", { class: "cod-option-label", text: option.label }),
            ];
            if (!option.enabled) {
              children.push(
                el("span", {
                  class: "cod-option-price",
                  text: t.deskUnavailable,
                }),
              );
            } else if (option.price !== null && option.price !== undefined) {
              children.push(
                el("span", {
                  class: "cod-option-price",
                  text: money(option.price),
                }),
              );
            }
            deliveryBox.appendChild(
              el(
                "label",
                {
                  class:
                    "cod-option" +
                    (isSelected ? " is-selected" : "") +
                    (option.enabled ? "" : " is-disabled"),
                },
                children,
              ),
            );
          });
        }
        updateTotal();
      }

      // The commune list follows the wilaya and the delivery method: with
      // stop desk it lists the wilaya's stop desks (the customer picks the
      // desk), otherwise all its communes. A choice still in the new list stays.
      var communeListKey = "";
      function refreshCommuneList() {
        var communeSelect = fields.commune;
        if (!communeSelect) {
          renderDelivery();
          return;
        }
        var wilaya = selectedWilaya();
        var deskMode = Boolean(wilaya) && selectedMethod() === "desk";
        var key = (wilaya ? wilaya.code : "") + ":" + (deskMode ? "desk" : "commune");
        if (key !== communeListKey) {
          communeListKey = key;
          var kept = communeSelect.value;
          var list = !wilaya ? [] : deskMode ? wilayaDesks(wilaya) : wilaya.communes;
          communeSelect.innerHTML = "";
          communeSelect.appendChild(
            el("option", {
              value: "",
              text: deskMode ? t.deskPickPlaceholder : communePlaceholder,
            }),
          );
          list.forEach(function (c) {
            communeSelect.appendChild(el("option", { value: c, text: c }));
          });
          if (kept && list.indexOf(kept) !== -1) communeSelect.value = kept;
          else communeSelect.selectedIndex = 0;
          communeSelect.disabled = !wilaya;
          if (communeLabel && communeLabel.firstChild) {
            communeLabel.firstChild.nodeValue = deskMode
              ? t.deskPick
              : communeLabelText;
          }
        }
        renderDelivery();
      }
      function fillCommunes() {
        refreshCommuneList();
      }

      function buildOptionRows(showNames) {
        var box = el("div", { class: "cod-options" });
        var rows = [];

        function matching(index, value) {
          return variants.filter(function (v) {
            return v.available && variantOptions(v)[index] === value;
          });
        }

        function refresh() {
          rows.forEach(function (row, index) {
            row.forEach(function (item) {
              item.button.classList.toggle(
                "is-active",
                state.options[index] === item.value,
              );
              item.button.disabled = matching(index, item.value).length === 0;
            });
          });
        }

        function choose(index, value) {
          var candidates = matching(index, value);
          if (!candidates.length) return;
          var best = candidates[0];
          var bestScore = -1;
          candidates.forEach(function (v) {
            var opts = variantOptions(v);
            var score = 0;
            state.options.forEach(function (selected, i) {
              if (i !== index && opts[i] === selected) score++;
            });
            if (score > bestScore) {
              best = v;
              bestScore = score;
            }
          });
          state.variantId = best.id;
          state.options = variantOptions(best).slice();
          refresh();
          renderQuantityOffers();
          updateTotal();
        }

        optionNames.forEach(function (name, index) {
          var values = [];
          variants.forEach(function (v) {
            var val = variantOptions(v)[index];
            if (values.indexOf(val) === -1) values.push(val);
          });

          var group = el("div", { class: "cod-variants" });
          var row = [];
          values.forEach(function (value) {
            var button = el("button", {
              type: "button",
              class: "cod-pill",
              text: value,
              onclick: function () {
                choose(index, value);
              },
            });
            group.appendChild(button);
            row.push({ value: value, button: button });
          });
          rows.push(row);

          var line = el("div", { class: "cod-option-row" });
          if (showNames) {
            line.appendChild(el("div", { class: "cod-label", text: name }));
          }
          line.appendChild(group);
          box.appendChild(line);
        });

        refresh();
        return box;
      }

      function buildVariantPills() {
        var box = el("div", { class: "cod-variants" });
        variants.forEach(function (v) {
          var pill = el("button", {
            type: "button",
            class: "cod-pill" + (v.id === state.variantId ? " is-active" : ""),
            text: v.title,
            disabled: v.available ? false : "disabled",
            onclick: function () {
              state.variantId = v.id;
              box.querySelectorAll(".cod-pill").forEach(function (p) {
                p.classList.remove("is-active");
              });
              pill.classList.add("is-active");
              renderQuantityOffers();
              updateTotal();
            },
          });
          box.appendChild(pill);
        });
        return box;
      }

      function buildQuantity() {
        var count = el("span", { class: "cod-qty-count", text: "1" });
        function change(delta) {
          state.quantity = Math.max(1, Math.min(99, state.quantity + delta));
          count.textContent = String(state.quantity);
          updateTotal();
        }
        return el("div", { class: "cod-qty" }, [
          el("button", {
            type: "button",
            text: "−",
            "aria-label": "Decrease quantity",
            onclick: function () {
              change(-1);
            },
          }),
          count,
          el("button", {
            type: "button",
            text: "+",
            "aria-label": "Increase quantity",
            onclick: function () {
              change(1);
            },
          }),
        ]);
      }

      function buildChoices(item) {
        var several = item.type === "checkboxes";
        var group = el("div", { class: "cod-choices" });
        (item.options || []).forEach(function (option) {
          var input = el("input", {
            type: several ? "checkbox" : "radio",
            name: "cod-" + formUid + "-" + item.id,
            value: option,
          });
          group.appendChild(
            el("label", { class: "cod-choice" }, [
              input,
              el("span", { text: option }),
            ]),
          );
        });
        getters[item.id] = function () {
          return [].slice
            .call(group.querySelectorAll("input"))
            .filter(function (input) {
              return input.checked;
            })
            .map(function (input) {
              return input.value;
            })
            .join(", ");
        };
        return group;
      }

      function buildSingleCheckbox(item) {
        var box = el("input", { type: "checkbox" });
        var line = el("label", { class: "cod-choice" }, [
          box,
          el("span", { text: item.label }),
        ]);
        if (item.required) {
          line.appendChild(el("span", { class: "cod-star", text: " *" }));
        }
        getters[item.id] = function () {
          return box.checked ? t.yes : "";
        };
        return line;
      }

      function buildImagePicker(item) {
        var holder = el("div", { class: "cod-image" });
        var input = el("input", {
          type: "file",
          accept: "image/jpeg,image/png,image/webp",
          class: "cod-file",
        });
        var preview = el("div", { class: "cod-image-preview" });
        var status = el("div", { class: "cod-error" });
        var picked = null;

        function clear() {
          picked = null;
          input.value = "";
          preview.innerHTML = "";
        }

        input.addEventListener("change", function () {
          status.textContent = "";
          var file = input.files && input.files[0];
          if (!file) {
            clear();
            return;
          }
          readImage(file, function (error, dataUrl) {
            if (error) {
              clear();
              status.textContent = t.image;
              return;
            }
            picked = dataUrl;
            preview.innerHTML = "";
            preview.appendChild(el("img", { src: dataUrl, alt: "" }));
            preview.appendChild(
              el("button", {
                type: "button",
                class: "cod-image-remove",
                text: "×",
                "aria-label": "Remove",
                onclick: clear,
              }),
            );
          });
        });

        holder.appendChild(input);
        holder.appendChild(preview);
        holder.appendChild(status);
        getters[item.id] = function () {
          return picked ? "image" : "";
        };
        pickedImages[item.id] = function () {
          return picked;
        };
        return holder;
      }

      // Header
      var header = el("div", { class: "cod-header" }, [
        el("h3", { class: "cod-title", text: config.title }),
      ]);
      if (config.subtitle) {
        header.appendChild(
          el("p", { class: "cod-subtitle", text: config.subtitle }),
        );
      }
      form.appendChild(header);

      // Product summary strip
      if (
        summaryCfg.enabled !== false &&
        summaryCfg.showProduct !== false &&
        productTitle
      ) {
        productMetaNode = el("div", { class: "cod-product-meta" });
        productPriceNode = el("div", { class: "cod-product-price" });
        var cardChildren = [];
        if (productImage) {
          cardChildren.push(
            el("img", {
              class: "cod-product-thumb",
              src: productImage,
              alt: productTitle,
              loading: "lazy",
            }),
          );
        }
        cardChildren.push(
          el("div", { class: "cod-product-info" }, [
            el("div", { class: "cod-product-title", text: productTitle }),
            productMetaNode,
          ]),
        );
        cardChildren.push(productPriceNode);
        form.appendChild(
          el("div", { class: "cod-product-card" }, cardChildren),
        );
      }

      // Honeypot
      var honeypot = el("input", {
        type: "text",
        name: "website",
        class: "cod-hp",
        tabindex: "-1",
        autocomplete: "off",
        "aria-hidden": "true",
      });
      form.appendChild(honeypot);

      function buildQuantityOffersBlock() {
        if (!qtyOffers) return null;
        offersBox = el("div", { class: "cod-offers-box" });
        renderQuantityOffers();
        return offersBox;
      }

      function buildUpsellBlock() {
        if (!upsellCfg || upsellGone) return null;
        var upBox = el("label", {
          class:
            "cod-upsell-card" + (state.upsellAccepted ? " is-selected" : ""),
        });
        var upPill = el("span", { class: "cod-upsell-pill" });
        var upCheck = el("input", {
          type: "checkbox",
          checked: state.upsellAccepted ? "checked" : false,
          onchange: function () {
            setAccepted(upCheck.checked);
          },
        });
        function setAccepted(accepted) {
          state.upsellAccepted = accepted;
          upCheck.checked = accepted;
          upBox.classList.toggle("is-selected", accepted);
          upPill.textContent = accepted ? t.upsellAdded : t.upsellAdd;
          updateTotal();
        }
        upPill.textContent = state.upsellAccepted ? t.upsellAdded : t.upsellAdd;
        var upHeadChildren = [
          el("span", { class: "cod-upsell-check" }, [
            upCheck,
            el("span", { text: upsellCfg.heading || t.upsellLine }),
          ]),
        ];
        if (upsellCfg.badge) {
          upHeadChildren.push(
            el("span", { class: "cod-upsell-badge", text: upsellCfg.badge }),
          );
        }
        var upBodyChildren = [];
        var upThumb = null;
        if (upsellCfg.imageUrl || chosenUpsell().imageUrl) {
          upThumb = el("img", {
            class: "cod-upsell-thumb",
            src: chosenUpsell().imageUrl || upsellCfg.imageUrl,
            alt: upsellCfg.productTitle || "",
            loading: "lazy",
          });
          upBodyChildren.push(upThumb);
        }
        // the variants to choose from (sizes, colors…): choosing one adds
        // the upsell to the order. A single named variant is shown too, so
        // the customer knows which size or color it is.
        var variantBox = null;
        var variantPills = [];
        if (upsellChoices.length > 1 || (upsellChoices[0] && upsellChoices[0].title)) {
          variantBox = el("div", { class: "cod-variants cod-upsell-variants" });
          upsellChoices.forEach(function (choice) {
            var pill = el("button", {
              type: "button",
              class: "cod-pill",
              text: choice.title || "—",
              onclick: function (event) {
                event.preventDefault();
                if (choice.soldOut) return;
                state.upsellVariantId = choice.id;
                refreshChoice();
                setAccepted(true);
              },
            });
            variantPills.push({ choice: choice, pill: pill });
            variantBox.appendChild(pill);
          });
        }
        upBodyChildren.push(
          el("div", { class: "cod-upsell-info" }, [
            el("div", {
              class: "cod-upsell-title",
              text: upsellCfg.productTitle || "",
            }),
            upsellCfg.description
              ? el("div", {
                  class: "cod-upsell-desc",
                  text: upsellCfg.description,
                })
              : null,
            variantBox,
          ]),
        );
        var upPrice = el("div", { class: "cod-upsell-price", dir: "ltr" });
        var upStrike = el("div", { class: "cod-strike", dir: "ltr" });
        upBodyChildren.push(
          el("div", { class: "cod-upsell-side" }, [upPrice, upStrike, upPill]),
        );
        // price, image and pills of the chosen variant
        function refreshChoice() {
          var upCalc = calcUpsellCents();
          upPrice.textContent = "+ " + formatMoney(upCalc.final, currency);
          upStrike.textContent =
            upCalc.discount > 0 ? formatMoney(upCalc.original, currency) : "";
          upStrike.style.display = upCalc.discount > 0 ? "" : "none";
          var chosen = chosenUpsell();
          if (upThumb) upThumb.src = chosen.imageUrl || upsellCfg.imageUrl || upThumb.src;
          variantPills.forEach(function (item) {
            item.pill.classList.toggle("is-active", item.choice.id === chosen.id);
            item.pill.disabled = item.choice.soldOut;
          });
        }
        refreshChoice();
        upsellChoiceHandlers.push(function () {
          refreshChoice();
          upCheck.checked = state.upsellAccepted;
          upBox.classList.toggle("is-selected", state.upsellAccepted);
          upPill.textContent = state.upsellAccepted ? t.upsellAdded : t.upsellAdd;
          updateTotal();
        });
        upBox.appendChild(
          el("div", { class: "cod-upsell-head" }, upHeadChildren),
        );
        upBox.appendChild(
          el("div", { class: "cod-upsell-body" }, upBodyChildren),
        );
        upsellNode = upBox;
        return upBox;
      }

      function buildPromoBlock() {
        if (!promosCfg) return null;
        var promoInput = el("input", {
          type: "text",
          placeholder: promosCfg.placeholder || "PROMO",
          autocomplete: "off",
        });
        var promoFeedback = el("div", { class: "cod-promo-feedback" });
        promoFeedbackNode = promoFeedback;
        var promoBtn = el("button", {
          type: "button",
          class: "cod-promo-btn",
          text: t.applyPromo,
          onclick: function () {
            var entered = promoInput.value
              .trim()
              .toUpperCase()
              .replace(/\s+/g, "");
            if (!entered) {
              state.promoCode = "";
              state.promoApplied = null;
              promoFeedback.textContent = "";
              promoFeedback.className = "cod-promo-feedback";
              updateTotal();
              return;
            }
            function reject(text) {
              state.promoCode = "";
              state.promoApplied = null;
              promoFeedback.textContent = text;
              promoFeedback.className = "cod-promo-feedback is-err";
              updateTotal();
            }

            promoBtn.disabled = true;
            fetch(root.dataset.proxy + "/promo", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: entered }),
            })
              .then(function (response) {
                return response.json().catch(function () {
                  return { ok: false };
                });
              })
              .then(function (result) {
                var found = result && result.ok ? result.promo : null;
                if (!found) {
                  reject(t.promoInvalid);
                  return;
                }
                var v = currentVariant();
                var currentNet =
                  calcTierPricing(v.price, state.quantity).net +
                  (state.upsellAccepted ? calcUpsellCents().final : 0);
                if (currentNet < Math.round((Number(found.minSubtotal) || 0) * 100)) {
                  reject(t.promoMin);
                  return;
                }
                state.promoCode = found.code;
                state.promoApplied = found;
                promoFeedback.textContent =
                  "✓ " + t.promoApplied + " (" + found.code + ")";
                promoFeedback.className = "cod-promo-feedback is-ok";
                updateTotal();
              })
              .catch(function () {
                reject(t.promoInvalid);
              })
              .then(function () {
                promoBtn.disabled = false;
              });
          },
        });
        return el("div", { class: "cod-promo-wrap" }, [
          el("div", { class: "cod-promo-row" }, [promoInput, promoBtn]),
          promoFeedback,
        ]);
      }

      // Bucket Smart Offer blocks by merchant-configured form position
      var visibleElements = (config.elements || []).filter(function (item) {
        return item && item.visible;
      });
      var knownElementIds = {};
      visibleElements.forEach(function (item) {
        knownElementIds[item.id] = true;
      });

      var offerSlots = { top: [], before_summary: [], after_summary: [] };
      var offerAfterField = {};
      var offerSpecs = [];
      if (qtyOffers) {
        offerSpecs.push({
          position: qtyOffers.position || "top",
          order: qtyOffers.order != null ? Number(qtyOffers.order) : 10,
          defaultIdx: 0,
          build: buildQuantityOffersBlock,
        });
      }
      if (upsellCfg) {
        offerSpecs.push({
          position: upsellCfg.position || "before_summary",
          order: upsellCfg.order != null ? Number(upsellCfg.order) : 20,
          defaultIdx: 1,
          build: buildUpsellBlock,
        });
      }
      if (promosCfg) {
        offerSpecs.push({
          position: promosCfg.position || "before_summary",
          order: promosCfg.order != null ? Number(promosCfg.order) : 30,
          defaultIdx: 2,
          build: buildPromoBlock,
        });
      }
      offerSpecs.sort(function (a, b) {
        return a.order - b.order || a.defaultIdx - b.defaultIdx;
      });
      offerSpecs.forEach(function (spec) {
        var pos = String(spec.position || "");
        if (pos === "top") {
          offerSlots.top.push(spec);
        } else if (pos === "after_summary") {
          offerSlots.after_summary.push(spec);
        } else if (pos.indexOf("after:") === 0) {
          var targetId = pos.slice(6);
          if (knownElementIds[targetId]) {
            if (!offerAfterField[targetId]) offerAfterField[targetId] = [];
            offerAfterField[targetId].push(spec);
          } else {
            offerSlots.before_summary.push(spec);
          }
        } else {
          offerSlots.before_summary.push(spec);
        }
      });

      function appendOfferSlot(list) {
        (list || []).forEach(function (spec) {
          var node = spec.build();
          if (node) form.appendChild(node);
        });
      }

      // Top-positioned offers (default: Quantity Breaks)
      appendOfferSlot(offerSlots.top);

      function appendField(item) {
        if (item.type === "variant" && variants.length < 2) return;
        // a choice field without choices can't be answered: leave it out so a
        // "required" flag on it never blocks the order
        if (
          (item.type === "select" ||
            item.type === "radio" ||
            item.type === "checkboxes") &&
          !(item.options || []).some(function (o) {
            return String(o == null ? "" : o).trim() !== "";
          })
        ) {
          return;
        }

        var wrap = el("div", {
          class:
            "cod-field" + (item.type === "quantity" ? " cod-qty-field" : ""),
        });
        var label = el("label", { class: "cod-label", text: item.label });
        if (
          item.required &&
          item.type !== "variant" &&
          item.type !== "quantity" &&
          item.type !== "delivery"
        ) {
          label.appendChild(el("span", { class: "cod-star", text: " *" }));
        }
        wrap.appendChild(label);

        var control;
        var placeholder = item.placeholder || "";

        if (item.type === "text") {
          control = el("input", {
            type: "text",
            placeholder: placeholder,
            autocomplete: item.id === "name" ? "name" : "off",
          });
        } else if (item.type === "phone") {
          control = el("input", {
            type: "tel",
            inputmode: "numeric",
            placeholder: placeholder,
            autocomplete: "tel",
            dir: "ltr",
          });
        } else if (item.type === "textarea") {
          control = el("textarea", { rows: "3", placeholder: placeholder });
        } else if (item.type === "number") {
          control = el("input", {
            type: "text",
            inputmode: "decimal",
            placeholder: placeholder,
            autocomplete: "off",
            dir: "ltr",
          });
        } else if (item.type === "select") {
          control = el("select", {}, [
            el("option", { value: "", text: placeholder }),
          ]);
          (item.options || []).forEach(function (option) {
            control.appendChild(
              el("option", { value: option, text: option }),
            );
          });
          control.selectedIndex = 0;
        } else if (item.type === "radio" || item.type === "checkboxes") {
          control = buildChoices(item);
        } else if (item.type === "checkbox") {
          wrap.removeChild(label);
          control = buildSingleCheckbox(item);
        } else if (item.type === "image") {
          control = buildImagePicker(item);
        } else if (item.type === "wilaya") {
          control = el("select", {}, [
            el("option", { value: "", text: placeholder }),
          ]);
          locations
            .filter(function (w) {
              if (!hasRates) return true;
              var r = rates[w.code];
              if (!r) return false;
              if (r.home !== null && r.home !== undefined) return true;
              return (
                r.desk !== null &&
                r.desk !== undefined &&
                wilayaDesks(w).length > 0
              );
            })
            .forEach(function (w) {
              control.appendChild(
                el("option", {
                  value: String(w.code),
                  text: String(w.code).padStart(2, "0") + " — " + w.name,
                }),
              );
            });
          control.selectedIndex = 0;
          control.addEventListener("change", fillCommunes);
        } else if (item.type === "commune") {
          if (!knownElementIds.wilaya) return;
          communePlaceholder = placeholder;
          communeLabel = label;
          communeLabelText = item.label;
          control = el("select", { disabled: "disabled" }, [
            el("option", { value: "", text: placeholder }),
          ]);
          control.addEventListener("change", renderDelivery);
        } else if (item.type === "delivery") {
          // shown with one method too, so the customer knows which one it is
          if (!hasRates || !(globalHome || globalDesk)) return;
          deliveryBox = el("div", { class: "cod-delivery" });
          wrap.appendChild(deliveryBox);
          form.appendChild(wrap);
          return;
        } else if (item.type === "variant") {
          if (optionsUsable) {
            var multiple = optionNames.length > 1;
            if (multiple) wrap.removeChild(label);
            wrap.appendChild(buildOptionRows(multiple));
          } else {
            wrap.appendChild(buildVariantPills());
          }
          form.appendChild(wrap);
          return;
        } else if (item.type === "quantity") {
          if (qtyOffers) return;
          wrap.appendChild(buildQuantity());
          form.appendChild(wrap);
          return;
        } else {
          return;
        }

        control.addEventListener("focus", markCheckoutStart);
        fields[item.id] = control;
        errors[item.id] = el("div", { class: "cod-error" });
        // a select is shown as the form's own dropdown (it stays the field)
        var shown = control;
        if (control.tagName === "SELECT") {
          var dropdown = enhanceSelect(control, label, t);
          dropdown.trigger.addEventListener("focus", markCheckoutStart);
          shown = dropdown.box;
        }
        wrap.appendChild(shown);
        wrap.appendChild(errors[item.id]);
        form.appendChild(wrap);
      }

      // Fields + any offer blocks placed directly after specific fields
      visibleElements.forEach(function (item) {
        appendField(item);
        appendOfferSlot(offerAfterField[item.id]);
      });

      // Offers placed before Order Summary (default: 1-Click Upsell, Promo Code)
      appendOfferSlot(offerSlots.before_summary);

      // Order summary box
      if (summaryCfg.enabled !== false) {
        var summaryBox = el("div", { class: "cod-summary-box" });
        summaryBox.appendChild(
          el("div", { class: "cod-row" }, [
            el("span", { text: t.subtotal }),
            subtotalValue,
          ]),
        );
        upsellRow = el("div", { class: "cod-row", style: "display:none" }, [
          upsellLabel,
          upsellValue,
        ]);
        summaryBox.appendChild(upsellRow);
        discountRow = el(
          "div",
          { class: "cod-row cod-discount-row", style: "display:none" },
          [el("span", { text: t.discount }), discountValue],
        );
        summaryBox.appendChild(discountRow);
        if (hasRates && summaryCfg.showShipping !== false) {
          summaryBox.appendChild(
            el("div", { class: "cod-row" }, [
              el("span", { text: t.shipping }),
              shippingValue,
            ]),
          );
        }
        summaryBox.appendChild(
          el("div", { class: "cod-total" }, [
            el("span", { text: t.total }),
            totalValue,
          ]),
        );
        form.appendChild(summaryBox);
      }

      // Offers placed after Order Summary (right above Submit button)
      appendOfferSlot(offerSlots.after_summary);

      var message = el("div", { class: "cod-message", role: "alert" });
      submitBtn = el("button", {
        type: "submit",
        class: "cod-submit" + animClass,
        text: config.button.text,
      });
      form.appendChild(message);
      form.appendChild(submitBtn);

      // Trust badges
      var trustItems = Array.isArray(trustCfg.items)
        ? trustCfg.items.filter(Boolean)
        : [];
      if (trustCfg.enabled && trustItems.length) {
        var strip = el("div", { class: "cod-trust-strip" });
        trustItems.forEach(function (badgeText) {
          strip.appendChild(
            el("span", { class: "cod-trust-item" }, [
              el("span", { class: "cod-trust-check", text: "✓" }),
              el("span", { text: badgeText }),
            ]),
          );
        });
        form.appendChild(strip);
      }

      fillCommunes();
      renderDelivery();

      upsellGoneHandlers.push(function () {
        if (upsellNode && upsellNode.parentNode) {
          upsellNode.parentNode.removeChild(upsellNode);
        }
        upsellNode = null;
        updateTotal();
      });

      function value(id) {
        if (getters[id]) return getters[id]();
        return fields[id] ? fields[id].value.trim() : "";
      }

      function selectedText(select) {
        return select && select.selectedIndex > 0
          ? select.options[select.selectedIndex].text.replace(/^\d{2}\s+—\s+/, "")
          : "";
      }

      function validate() {
        var ok = true;
        config.elements
          .filter(function (item) {
            if (item.id === "commune" && !fields.wilaya) return false;
            return item.visible && fields[item.id];
          })
          .forEach(function (item) {
            var v = value(item.id);
            var problem = "";
            // with stop desk the customer must pick the stop desk
            var deskToPick =
              item.id === "commune" && selectedMethod() === "desk";
            if ((item.required || deskToPick) && !v) {
              problem = t.required;
            } else if (
              item.type === "phone" &&
              v &&
              !PHONE_RE.test(cleanPhone(v))
            ) {
              problem = t.phone;
            } else if (item.type === "number" && v && !NUMBER_RE.test(v)) {
              problem = t.number;
            }
            errors[item.id].textContent = problem;
            if (problem) ok = false;
          });
        return ok;
      }

      function showThanks(result) {
        orderCompleted = true;
        if (stickyBarNode) stickyBarNode.classList.remove("is-visible");
        form.innerHTML = "";
        var box = el("div", { class: "cod-thanks" }, [
          el("div", { class: "cod-thanks-icon", text: "✓" }),
        ]);
        if (result && result.orderName) {
          box.appendChild(
            el("div", {
              class: "cod-thanks-ref",
              text: t.orderRef + ": " + result.orderName,
            }),
          );
        }
        box.appendChild(
          el("p", { class: "cod-thanks-text", text: config.thankYou.text }),
        );
        form.appendChild(box);
      }

      function onSuccess(result, submittedPayload) {
        var v = currentVariant();
        var tier = calcTierPricing(v.price, submittedPayload.quantity);
        var up = submittedPayload.upsellAccepted
          ? calcUpsellCents()
          : { final: 0 };
        var promo = calcPromo(tier.net + up.final);
        var effectiveCost =
          tier.freeShipping || promo.freeShipping ? 0 : shippingCost() || 0;
        var computedValue =
          Math.max(0, tier.net + up.final - promo.discount) / 100 +
          effectiveCost;
        var finalValue =
          result && typeof result.total === "number"
            ? result.total
            : computedValue;

        emitCodEvent("cod:order_created", {
          eventId: result.eventId || submittedPayload.eventId || "",
          orderName: result.orderName || "",
          productId: submittedPayload.productId,
          variantId: submittedPayload.variantId,
          quantity: submittedPayload.quantity,
          currency: currency,
          value: finalValue,
          wilayaCode: submittedPayload.wilayaCode,
        });

        // leaving the page at once can cancel the pixels' Purchase requests:
        // give them a moment to go out first
        function leaveTo(url) {
          setTimeout(function () {
            window.location.href = url;
          }, 600);
        }

        var ty = config.thankYou || {};
        if (ty.mode === "page" && isSafeRedirectUrl(ty.pageUrl)) {
          leaveTo(String(ty.pageUrl).trim());
          return;
        }
        if (ty.mode === "whatsapp" && ty.whatsappNumber) {
          var digits = String(ty.whatsappNumber).replace(/\D/g, "");
          if (digits) {
            leaveTo(
              "https://wa.me/" +
                digits +
                "?text=" +
                encodeURIComponent(result.orderName || ""),
            );
            return;
          }
        }
        showThanks(result);
      }

      // What the customer chose and typed. withPhotos: false for the
      // abandoned order (photos are only sent with the order itself).
      function orderPayload(withPhotos) {
        var customItems = (config.elements || []).filter(function (e) {
          return (
            e.visible &&
            (e.id === "custom" || String(e.id || "").indexOf("custom_") === 0)
          );
        });
        var customFields = customItems
          .map(function (item) {
            var isImg = item.type === "image";
            var imgData =
              withPhotos && isImg && pickedImages[item.id]
                ? pickedImages[item.id]()
                : undefined;
            var textVal = isImg ? "" : value(item.id);
            if (!textVal && !imgData) return null;
            return {
              id: item.id,
              label: item.label || "Custom field",
              type: item.type || "text",
              value: textVal,
              image: imgData,
            };
          })
          .filter(Boolean);
        // the server reads customFields; the legacy text fields stay for older
        // app versions, but the photo is sent only once (inside customFields)
        var legacyCustom = customFields[0] || null;
        return {
          attribution: collectAttribution(),
          productId: root.dataset.productId,
          variantId: state.variantId,
          quantity: state.quantity,
          upsellAccepted: state.upsellAccepted,
          upsellVariantId: state.upsellAccepted ? state.upsellVariantId : "",
          promoCode: state.promoCode || "",
          name: value("name"),
          phone: cleanPhone(value("phone")),
          wilayaCode: Number(value("wilaya")) || null,
          wilayaName: selectedText(fields.wilaya),
          commune: value("commune"),
          customFields: customFields,
          custom: legacyCustom && !legacyCustom.image ? legacyCustom.value : "",
          customLabel: legacyCustom ? legacyCustom.label : "",
          deliveryType: selectedMethod() || state.deliveryType,
        };
      }

      // Abandoned orders: once the phone number is complete, what the customer
      // typed is saved for the merchant (and saved again when it changes), so
      // they can call back a customer who leaves without ordering. Ordering
      // removes it. Same id for the whole visit, so a reload updates it.
      var draftKey = "codDraft:" + root.dataset.productId;
      var draftIdValue = "";
      var draftTimer = null;
      var draftSent = "";
      var draftPaused = false;

      function currentDraftId() {
        if (draftIdValue) return draftIdValue;
        try {
          draftIdValue = window.sessionStorage.getItem(draftKey) || "";
        } catch (e) {
          draftIdValue = "";
        }
        if (!/^[A-Za-z0-9_-]{10,64}$/.test(draftIdValue)) {
          draftIdValue = makeEventId();
          try {
            window.sessionStorage.setItem(draftKey, draftIdValue);
          } catch (e) {
            // private mode: one id for this page
          }
        }
        return draftIdValue;
      }

      function sendDraft() {
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = null;
        if (draftPaused || orderCompleted || honeypot.value) return;
        // the merchant trying the form in the theme editor
        if (window.Shopify && window.Shopify.designMode) return;
        if (!PHONE_RE.test(cleanPhone(value("phone")))) return;
        var data = orderPayload(false);
        var attribution = data.attribution;
        delete data.attribution;
        var snapshot = JSON.stringify(data);
        if (snapshot === draftSent) return;
        draftSent = snapshot;
        data.attribution = attribution;
        data.draftId = currentDraftId();
        try {
          fetch(root.dataset.proxy + "/abandoned", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
            // still sent if the customer is leaving the page
            keepalive: true,
          })
            .then(function (response) {
              if (!response.ok) draftSent = "";
            })
            .catch(function () {
              draftSent = "";
            });
        } catch (e) {
          draftSent = "";
        }
      }

      function scheduleDraft() {
        if (draftPaused || orderCompleted) return;
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = setTimeout(sendDraft, 1500);
      }

      // typing, choices, quantity / variant / upsell buttons
      form.addEventListener("input", scheduleDraft);
      form.addEventListener("change", scheduleDraft);
      form.addEventListener("click", scheduleDraft);
      // leaving the page: send what is waiting now
      function flushDraft() {
        if (draftTimer) sendDraft();
      }
      window.addEventListener("pagehide", flushDraft);
      document.addEventListener("visibilitychange", function () {
        if (document.visibilityState === "hidden") flushDraft();
      });

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (honeypot.value) return;
        if (!validate()) return;

        var payload = orderPayload(true);
        payload.eventId = makeEventId();
        // the order replaces the abandoned one (and no draft is sent meanwhile)
        payload.draftId = currentDraftId();
        draftPaused = true;
        if (draftTimer) clearTimeout(draftTimer);
        draftTimer = null;

        submitBtn.disabled = true;
        submitBtn.textContent = t.sending;
        message.textContent = "";

        fetch(root.dataset.proxy + "/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
          .then(function (response) {
            return response.json().then(function (result) {
              if (!response.ok || !result.ok) {
                throw new Error(result.error || "error");
              }
              return result;
            });
          })
          .then(function (result) {
            try {
              window.sessionStorage.removeItem(draftKey);
            } catch (e) {
              // nothing to clean
            }
            onSuccess(result, payload);
          })
          .catch(function (err) {
            // not ordered: the abandoned order follows the customer's changes again
            draftPaused = false;
            draftSent = "";
            if (err.message === "upsell") {
              // the chosen variant sold out: the customer can choose another
              // one, or the upsell is removed when none is left
              chosenUpsell().soldOut = true;
              state.upsellAccepted = false;
              message.textContent = refreshUpsellChoices()
                ? t.upsellOptionGone
                : t.upsellGone;
              submitBtn.disabled = false;
              updateTotal();
              return;
            }
            var known = [
              "phone",
              "blocked",
              "duplicate",
              "rate_limited",
              "unavailable",
              "area",
              "desk",
              "image",
            ];
            message.textContent =
              known.indexOf(err.message) !== -1 ? t[err.message] : t.error;
            submitBtn.disabled = false;
            updateTotal();
          });
      });

      return form;
    }

    function mountStickyBar(onAction) {
      if (!stickyCfg.enabled) return;
      var initialTotal = lastFormattedTotal;
      if (!initialTotal) {
        var initTier = calcTierPricing(firstVariant.price, state.quantity);
        var initUp = state.upsellAccepted ? calcUpsellCents().final : 0;
        initialTotal = formatMoney(initTier.net + initUp, currency);
      }
      stickyTotalNode = el("strong", {
        text: initialTotal,
      });
      stickyBarNode = el(
        "div",
        {
          class: "cod-sticky-bar is-visible",
          dir: config.language === "ar" ? "rtl" : "ltr",
        },
        [
          el("div", { class: "cod-sticky-price" }, [
            el("small", { text: t.total }),
            stickyTotalNode,
          ]),
          el("button", {
            type: "button",
            class: "cod-sticky-btn",
            text: stickyCfg.text || (config.button && config.button.text) || "Order",
            onclick: onAction,
          }),
        ],
      );
      root.appendChild(stickyBarNode);
    }

    if (config.appearance === "popup") {
      var overlay = el("div", { class: "cod-overlay", hidden: "hidden" });
      var dialog = el("div", { class: "cod-dialog" });
      var formBuilt = false;

      var close = function () {
        overlay.hidden = true;
        document.body.classList.remove("cod-lock");
        if (stickyBarNode && !orderCompleted) {
          stickyBarNode.classList.add("is-visible");
        }
      };

      var openPopup = function () {
        if (!formBuilt) {
          dialog.appendChild(buildForm());
          formBuilt = true;
        }
        overlay.hidden = false;
        document.body.classList.add("cod-lock");
        if (stickyBarNode) stickyBarNode.classList.remove("is-visible");
      };

      dialog.appendChild(
        el("button", {
          type: "button",
          class: "cod-close",
          text: "×",
          "aria-label": "Close",
          onclick: close,
        }),
      );
      overlay.appendChild(dialog);
      overlay.addEventListener("click", function (event) {
        if (event.target === overlay) close();
      });
      document.addEventListener("keydown", function (event) {
        if (event.key === "Escape" && !overlay.hidden) close();
      });

      root.appendChild(
        el("button", {
          type: "button",
          class: "cod-trigger" + animClass,
          text: (config.button && config.button.text) || "Order",
          onclick: openPopup,
        }),
      );
      root.appendChild(overlay);
      mountStickyBar(openPopup);
    } else {
      var inlineForm = buildForm();
      root.appendChild(inlineForm);
      mountStickyBar(function () {
        inlineForm.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }

  function init() {
    document.querySelectorAll(".cod-form-root").forEach(mount);
  }

  init();
  document.addEventListener("shopify:section:load", init);
})();
