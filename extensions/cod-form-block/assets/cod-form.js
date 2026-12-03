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
      total: "Total",
    },
  };

  // Algerian mobile numbers: 05 / 06 / 07 + 8 digits (also +213 / 213)
  var PHONE_RE = /^(?:0|\+?213)?([567]\d{8})$/;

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

    var lang = MESSAGES[config.language] ? config.language : "en";
    var t = MESSAGES[lang];
    var currency = root.dataset.currency;
    var locations = window.COD_LOCATIONS || [];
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
    var state = { variantId: firstVariant.id, quantity: 1 };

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
      var communePlaceholder = "";
      var totalValue = el("strong");

      function updateTotal() {
        totalValue.textContent = formatMoney(
          currentVariant().price * state.quantity,
          currency,
        );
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
        (wilaya ? wilaya.communes : []).forEach(function (c) {
          communeSelect.appendChild(el("option", { value: c, text: c }));
        });
        communeSelect.selectedIndex = 0;
        communeSelect.disabled = !wilaya;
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
              autocomplete: item.id === "name" ? "name" : "street-address",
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
          } else if (item.type === "wilaya") {
            control = el("select", {}, [
              el("option", { value: "", text: placeholder }),
            ]);
            locations.forEach(function (w) {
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
          } else if (item.type === "variant") {
            wrap.appendChild(buildVariantPills());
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
      updateTotal();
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
        if (ty.mode === "shopify" && result.statusUrl) {
          window.location.href = result.statusUrl;
          return;
        }
        showThanks();
      }

      form.addEventListener("submit", function (event) {
        event.preventDefault();
        if (honeypot.value) return; // a bot filled the hidden field
        if (!validate()) return;

        var payload = {
          productId: root.dataset.productId,
          variantId: state.variantId,
          quantity: state.quantity,
          name: value("name"),
          phone: value("phone").replace(/[\s.-]/g, ""),
          wilayaCode: Number(value("wilaya")) || null,
          wilayaName: selectedText(fields.wilaya),
          commune: value("commune"),
          address: value("address"),
          note: value("note"),
          deliveryType: "home",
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
            var known = ["phone", "blocked", "duplicate", "unavailable"];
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