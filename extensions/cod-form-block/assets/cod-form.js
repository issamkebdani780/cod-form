(function () {
  "use strict";

  var MESSAGES = {
    ar: {
      required: "هذا الحقل مطلوب",
      phone: "رقم الهاتف غير صحيح",
      sending: "جاري الإرسال...",
      error: "حدث خطأ، يرجى المحاولة مرة أخرى",
      blocked: "تعذر إتمام الطلب",
      duplicate: "لقد أرسلت طلباً مؤخراً، سنتصل بك قريباً",
      unavailable: "هذا المنتج غير متوفر حالياً",
      number: "أدخل رقماً صحيحاً",
      image: "تعذر استخدام هذه الصورة، اختر صورة JPG أو PNG أو WEBP",
      yes: "نعم",
      area: "التوصيل غير متوفر في ولايتك حالياً",
      desk: "التوصيل إلى المكتب غير متوفر في هذه البلدية",
      shipping: "التوصيل",
      free: "مجاني",
      homeLabel: "التوصيل إلى المنزل",
      deskLabel: "التوصيل إلى مكتب شركة التوصيل (Stop desk)",
      deskUnavailable: "غير متوفر",
      total: "المجموع",
    },
    fr: {
      required: "Ce champ est obligatoire",
      phone: "Numéro de téléphone invalide",
      sending: "Envoi en cours...",
      error: "Une erreur est survenue, veuillez réessayer",
      blocked: "Impossible de passer la commande",
      duplicate: "Vous avez déjà passé une commande récemment, nous vous contacterons bientôt",
      unavailable: "Ce produit n'est plus disponible",
      number: "Entrez un nombre valide",
      image: "Cette image ne peut pas être utilisée (JPG, PNG ou WEBP)",
      yes: "Oui",
      area: "Livraison indisponible dans votre wilaya",
      desk: "Le stop desk n'est pas disponible dans cette commune",
      shipping: "Livraison",
      free: "Gratuit",
      homeLabel: "Livraison à domicile",
      deskLabel: "Retrait en point relais (Stop desk)",
      deskUnavailable: "Indisponible",
      total: "Total",
    },
    en: {
      required: "This field is required",
      phone: "Invalid phone number",
      sending: "Sending...",
      error: "Something went wrong, please try again",
      blocked: "Your order could not be placed",
      duplicate: "You already placed an order recently, we will contact you soon",
      unavailable: "This product is currently unavailable",
      number: "Enter a valid number",
      image: "This image cannot be used (use JPG, PNG or WEBP)",
      yes: "Yes",
      area: "We do not deliver to your wilaya",
      desk: "Stop desk is not available in this commune",
      shipping: "Shipping",
      free: "Free",
      homeLabel: "Home delivery",
      deskLabel: "Pick up at a stop desk",
      deskUnavailable: "Not available",
      total: "Total",
    },
  };

  // Algerian mobile numbers: 05 / 06 / 07 + 8 digits (also +213 / 213)
  var PHONE_RE = /^(?:0|\+?213)?([567]\d{8})$/;
  var NUMBER_RE = /^-?\d+([.,]\d+)?$/;
  var formCounter = 0;

  // reads a photo chosen by the customer and shrinks it (max 1280 px, JPEG)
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
          ctx.fillStyle = "#ffffff"; // transparent PNGs become white
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          done(null, canvas.toDataURL("image/jpeg", 0.82));
        } catch (e) {
          // it could not be shrunk: only a small original is accepted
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
    return (
      "rgba(" +
      ((n >> 16) & 255) +
      ", " +
      ((n >> 8) & 255) +
      ", " +
      (n & 255) +
      ", " +
      opacity / 100 +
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

    // product options (Color, Size...): one row of buttons per option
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
    var currency = root.dataset.currency;
    function readJson(id, fallback) {
      try {
        var node = id ? document.getElementById(id) : null;
        var parsed = node ? JSON.parse(node.textContent) : null;
        return parsed === null || parsed === undefined ? fallback : parsed;
      } catch (e) {
        return fallback;
      }
    }

    // the wilayas and communes of the merchant's delivery company (published by
    // the app); the built-in list is only used when no company is connected
    var locations = readJson(root.dataset.locationsId, null);
    if (!Array.isArray(locations) || !locations.length) {
      locations = window.COD_LOCATIONS || [];
    }
    // delivery settings: { mode, labels: { home, desk }, rates: { "16": { home, desk } } }
    // a price of null means "not offered"
    var shipping = readJson(root.dataset.shippingId, null);
    var rates = shipping && shipping.rates ? shipping.rates : {};
    var hasRates = Object.keys(rates).length > 0;
    var globalHome = false; // home delivery offered somewhere
    var globalDesk = false; // stop desk offered somewhere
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
    var d = config.design;

    // design tokens, inherited by the trigger button and the form
    var rs = root.style;
    rs.setProperty("--cod-bg", hexToRgba(d.bg, d.bgOpacity));
    rs.setProperty("--cod-border-color", d.borderColor);
    rs.setProperty("--cod-border-width", d.borderWidth + "px");
    rs.setProperty("--cod-radius", d.radius + "px");
    rs.setProperty("--cod-shadow", d.shadow + "px");
    rs.setProperty("--cod-field-radius", d.fieldRadius + "px");
    rs.setProperty("--cod-field-border", d.fieldBorder + "px");
    rs.setProperty("--cod-field-height", d.fieldHeight + "px");
    rs.setProperty("--cod-button-bg", d.buttonColor);
    rs.setProperty("--cod-button-color", d.buttonTextColor);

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
    var state = {
      variantId: firstVariant.id,
      quantity: 1,
      deliveryType: "home",
      options: [],
    };
    state.options = optionsUsable ? variantOptions(firstVariant).slice() : [];
    if (globalDesk && !globalHome) state.deliveryType = "desk";

    function currentVariant() {
      return (
        variants.find(function (v) {
          return v.id === state.variantId;
        }) || variants[0]
      );
    }

    function buildForm() {
      var form = el("form", {
        class: "cod-form",
        novalidate: "novalidate",
        dir: config.language === "ar" ? "rtl" : "ltr",
      });

      var fields = {}; // element id -> input / select / textarea
      var errors = {}; // element id -> error element
      var getters = {}; // element id -> function giving its answer as text
      var pickedImages = {}; // element id -> function giving the photo (data URL)
      var formUid = ++formCounter;
      var communePlaceholder = "";
      var totalValue = el("strong");
      var shippingValue = el("span");
      var deliveryBox = null;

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

      // a stop desk needs: a price for the wilaya AND a commune that has a desk
      function deskAvailable() {
        var wilaya = selectedWilaya();
        var rate = currentRate();
        var commune = fields.commune ? fields.commune.value : "";
        return !!(
          wilaya &&
          rate &&
          rate.desk !== null &&
          rate.desk !== undefined &&
          commune &&
          (wilaya.desk || []).indexOf(commune) !== -1
        );
      }

      function homeOffered() {
        var rate = currentRate();
        return !!(rate && rate.home !== null && rate.home !== undefined);
      }

      // the customer's choice when it is possible, otherwise the first possible method
      function selectedMethod() {
        var homeOk = homeOffered();
        var deskOk = deskAvailable();
        if (state.deliveryType === "desk" && deskOk) return "desk";
        if (state.deliveryType === "home" && homeOk) return "home";
        if (homeOk) return "home";
        if (deskOk) return "desk";
        return null;
      }

      // null = not known yet (no wilaya chosen, or no commune with a stop desk yet)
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
        var cost = shippingCost();
        shippingValue.textContent = cost === null ? "—" : money(cost);
        totalValue.textContent = formatMoney(
          currentVariant().price * state.quantity + (cost || 0) * 100,
          currency,
        );
      }

      function renderDelivery() {
        if (deliveryBox) {
          var rate = currentRate();
          var method = selectedMethod();
          if (method) state.deliveryType = method;
          deliveryBox.innerHTML = "";

          // what is offered in this wilaya (before a wilaya is chosen: what is offered anywhere)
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
            options.push({
              type: "desk",
              label: deskText,
              price: rate ? rate.desk : null,
              enabled: deskAvailable(),
            });
          }

          options.forEach(function (option) {
            var input = el("input", {
              type: "radio",
              name: "cod-delivery",
              value: option.type,
              checked: method === option.type ? "checked" : false,
              disabled: option.enabled ? false : "disabled",
              onchange: function () {
                state.deliveryType = option.type;
                updateTotal();
              },
            });
            var children = [
              input,
              el("span", { class: "cod-option-label", text: option.label }),
            ];
            if (!option.enabled) {
              children.push(
                el("span", { class: "cod-option-price", text: t.deskUnavailable }),
              );
            } else if (option.price !== null && option.price !== undefined) {
              children.push(
                el("span", { class: "cod-option-price", text: money(option.price) }),
              );
            }
            deliveryBox.appendChild(
              el(
                "label",
                { class: "cod-option" + (option.enabled ? "" : " is-disabled") },
                children,
              ),
            );
          });
        }
        updateTotal();
      }

      function fillCommunes() {
        var communeSelect = fields.commune;
        if (!communeSelect) return;
        var code = fields.wilaya ? fields.wilaya.value : "";
        var wilaya = locations.find(function (w) {
          return String(w.code) === code;
        });
        communeSelect.innerHTML = "";
        communeSelect.appendChild(
          el("option", { value: "", text: communePlaceholder }),
        );
        var list = wilaya ? wilaya.communes : [];
        if (wilaya && hasRates && rates[wilaya.code]) {
          var wilayaRate = rates[wilaya.code];
          if (wilayaRate.home === null || wilayaRate.home === undefined) {
            list = wilaya.desk || []; // only the stop desk is offered here
          }
        }
        list.forEach(function (c) {
          communeSelect.appendChild(el("option", { value: c, text: c }));
        });
        communeSelect.selectedIndex = 0;
        communeSelect.disabled = !wilaya;
        renderDelivery();
      }

      // one row per product option: Color: [Brown] [Black]  /  Size: [43] [42] ...
      function buildOptionRows(showNames) {
        var box = el("div", { class: "cod-options" });
        var rows = []; // per option: [{ value, button }]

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

        // picking a value keeps the other choices when that combination exists,
        // otherwise it moves to the closest variant that is in stock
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
            "aria-label": "-",
            onclick: function () {
              change(-1);
            },
          }),
          count,
          el("button", {
            type: "button",
            text: "+",
            "aria-label": "+",
            onclick: function () {
              change(1);
            },
          }),
        ]);
      }

      form.appendChild(el("h3", { class: "cod-title", text: config.title }));
      if (config.subtitle) {
        form.appendChild(
          el("p", { class: "cod-subtitle", text: config.subtitle }),
        );
      }

      // honeypot: real people never see or fill this field
      var honeypot = el("input", {
        type: "text",
        name: "website",
        class: "cod-hp",
        tabindex: "-1",
        autocomplete: "off",
        "aria-hidden": "true",
      });
      form.appendChild(honeypot);

      // radio buttons ("choose one") or checkboxes ("choose several")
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

      // one box to tick (yes / no); its label sits next to the box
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

      // a photo upload: the picture is shrunk in the browser and sent with the order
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

      config.elements
        .filter(function (item) {
          return item.visible;
        })
        .forEach(function (item) {
          if (item.type === "variant" && variants.length < 2) return;

          var wrap = el("div", { class: "cod-field" });
          var label = el("label", { class: "cod-label", text: item.label });
          if (item.required) {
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
              control.appendChild(el("option", { value: option, text: option }));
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
                  (w.desk || []).length > 0
                );
              })
              .forEach(function (w) {
                control.appendChild(
                  el("option", { value: String(w.code), text: w.name }),
                );
              });
            control.selectedIndex = 0;
            control.addEventListener("change", fillCommunes);
          } else if (item.type === "commune") {
            communePlaceholder = placeholder;
            control = el("select", { disabled: "disabled" }, [
              el("option", { value: "", text: placeholder }),
            ]);
            control.addEventListener("change", renderDelivery);
          } else if (item.type === "delivery") {
            if (!hasRates || !(globalHome && globalDesk)) return;
            deliveryBox = el("div", { class: "cod-delivery" });
            wrap.appendChild(deliveryBox);
            form.appendChild(wrap);
            return;
          } else if (item.type === "variant") {
            if (optionsUsable) {
              var multiple = optionNames.length > 1;
              // several options: each row carries its own name (Color, Size...)
              if (multiple) wrap.removeChild(label);
              wrap.appendChild(buildOptionRows(multiple));
            } else {
              wrap.appendChild(buildVariantPills());
            }
            form.appendChild(wrap);
            return;
          } else if (item.type === "quantity") {
            wrap.appendChild(buildQuantity());
            form.appendChild(wrap);
            return;
          } else {
            return;
          }

          fields[item.id] = control;
          errors[item.id] = el("div", { class: "cod-error" });
          wrap.appendChild(control);
          wrap.appendChild(errors[item.id]);
          form.appendChild(wrap);
        });

      fillCommunes();
      renderDelivery();
      if (hasRates) {
        form.appendChild(
          el("div", { class: "cod-row" }, [
            el("span", { text: t.shipping }),
            shippingValue,
          ]),
        );
      }
      form.appendChild(
        el("div", { class: "cod-total" }, [
          el("span", { text: t.total }),
          totalValue,
        ]),
      );

      var message = el("div", { class: "cod-message", role: "alert" });
      var submit = el("button", {
        type: "submit",
        class: "cod-submit",
        text: config.button.text,
      });
      form.appendChild(message);
      form.appendChild(submit);

      function value(id) {
        if (getters[id]) return getters[id]();
        return fields[id] ? fields[id].value.trim() : "";
      }

      function selectedText(select) {
        return select && select.selectedIndex > 0
          ? select.options[select.selectedIndex].text
          : "";
      }

      function validate() {
        var ok = true;
        config.elements
          .filter(function (item) {
            return item.visible && fields[item.id];
          })
          .forEach(function (item) {
            var v = value(item.id);
            var problem = "";
            if (item.required && !v) {
              problem = t.required;
            } else if (
              item.type === "phone" &&
              v &&
              !PHONE_RE.test(v.replace(/[\s.-]/g, ""))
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

      function showThanks() {
        form.innerHTML = "";
        form.appendChild(
          el("div", { class: "cod-thanks", text: config.thankYou.text }),
        );
      }

      function onSuccess(result) {
        var ty = config.thankYou;
        if (ty.mode === "page" && ty.pageUrl) {
          window.location.href = ty.pageUrl;
          return;
        }
        if (ty.mode === "whatsapp" && ty.whatsappNumber) {
          var digits = String(ty.whatsappNumber).replace(/\D/g, "");
          window.location.href =
            "https://wa.me/" +
            digits +
            "?text=" +
            encodeURIComponent(result.orderName || "");
          return;
        }
        showThanks();
      }

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (honeypot.value) return; // a bot filled the hidden field
        if (!validate()) return;

        var customItem = config.elements.find(function (e) {
          return e.id === "custom";
        });
        var payload = {
          productId: root.dataset.productId,
          variantId: state.variantId,
          quantity: state.quantity,
          name: value("name"),
          phone: value("phone").replace(/[\s.-]/g, ""),
          wilayaCode: Number(value("wilaya")) || null,
          wilayaName: selectedText(fields.wilaya),
          commune: value("commune"),
          custom:
            customItem && customItem.type === "image" ? "" : value("custom"),
          customLabel: (customItem && customItem.label) || "",
          customImage: pickedImages.custom ? pickedImages.custom() : undefined,
          deliveryType: selectedMethod() || state.deliveryType,
        };

        submit.disabled = true;
        submit.textContent = t.sending;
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
          .then(onSuccess)
          .catch(function (err) {
            var known = [
              "phone",
              "blocked",
              "duplicate",
              "unavailable",
              "area",
              "desk",
              "image",
            ];
            message.textContent =
              known.indexOf(err.message) !== -1 ? t[err.message] : t.error;
            submit.disabled = false;
            submit.textContent = config.button.text;
          });
      });

      return form;
    }

    if (config.appearance === "popup") {
      var overlay = el("div", { class: "cod-overlay", hidden: "hidden" });
      var dialog = el("div", { class: "cod-dialog" });
      var formBuilt = false;

      var close = function () {
        overlay.hidden = true;
        document.body.classList.remove("cod-lock");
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
          class: "cod-trigger",
          text: config.button.text,
          onclick: function () {
            if (!formBuilt) {
              dialog.appendChild(buildForm());
              formBuilt = true;
            }
            overlay.hidden = false;
            document.body.classList.add("cod-lock");
          },
        }),
      );
      root.appendChild(overlay);
    } else {
      root.appendChild(buildForm());
    }
  }

  function init() {
    document.querySelectorAll(".cod-form-root").forEach(mount);
  }

  init();
  // the theme editor re-renders sections without reloading the page
  document.addEventListener("shopify:section:load", init);
})();
