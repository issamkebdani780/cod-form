(function () {
  "use strict";

  var initialized = { meta: {}, tiktok: {}, snapchat: {} };
  var pixels = [];

  function loadPixelsConfig() {
    var nodes = document.querySelectorAll('script[data-cod-pixels="1"]');
    var seen = {};
    var list = [];
    nodes.forEach(function (node) {
      try {
        var parsed = JSON.parse(node.textContent || "[]");
        if (!Array.isArray(parsed)) return;
        parsed.forEach(function (p) {
          var key = p.platform + ":" + p.pixelId;
          if (!p.pixelId || seen[key]) return;
          seen[key] = true;
          list.push(p);
        });
      } catch (e) {
        // ignore invalid json
      }
    });
    pixels = list;
  }

  function ensureMeta(pixelId) {
    if (initialized.meta[pixelId]) return;
    initialized.meta[pixelId] = true;
    if (!window.fbq) {
      !(function (f, b, e, v, n, t, s) {
        if (f.fbq) return;
        n = f.fbq = function () {
          n.callMethod
            ? n.callMethod.apply(n, arguments)
            : n.queue.push(arguments);
        };
        if (!f._fbq) f._fbq = n;
        n.push = n;
        n.loaded = true;
        n.version = "2.0";
        n.queue = [];
        t = b.createElement(e);
        t.async = true;
        t.src = v;
        s = b.getElementsByTagName(e)[0];
        if (s && s.parentNode) s.parentNode.insertBefore(t, s);
        else b.head.appendChild(t);
      })(
        window,
        document,
        "script",
        "https://connect.facebook.net/en_US/fbevents.js",
      );
    }
    try {
      window.fbq("init", pixelId);
    } catch (e) {
      // ignore
    }
  }

  function ensureTikTok(pixelId) {
    if (initialized.tiktok[pixelId]) return;
    initialized.tiktok[pixelId] = true;
    if (!window.ttq) {
      !(function (w, d, t) {
        w.TiktokAnalyticsObject = t;
        var ttq = (w[t] = w[t] || []);
        ttq.methods = [
          "page",
          "track",
          "identify",
          "instances",
          "debug",
          "on",
          "off",
          "once",
          "ready",
          "alias",
          "group",
          "enableCookie",
          "disableCookie",
        ];
        ttq.setAndDefer = function (target, method) {
          target[method] = function () {
            target.push(
              [method].concat(Array.prototype.slice.call(arguments, 0)),
            );
          };
        };
        for (var i = 0; i < ttq.methods.length; i++) {
          ttq.setAndDefer(ttq, ttq.methods[i]);
        }
        ttq.instance = function (id) {
          var inst = ttq._i[id] || [];
          for (var n = 0; n < ttq.methods.length; n++) {
            ttq.setAndDefer(inst, ttq.methods[n]);
          }
          return inst;
        };
        ttq.load = function (id, opts) {
          var src = "https://analytics.tiktok.com/i18n/pixel/events.js";
          ttq._i = ttq._i || {};
          ttq._i[id] = [];
          ttq._i[id]._u = src;
          ttq._t = ttq._t || {};
          ttq._t[id] = +new Date();
          ttq._o = ttq._o || {};
          ttq._o[id] = opts || {};
          var script = d.createElement("script");
          script.type = "text/javascript";
          script.async = true;
          script.src = src + "?sdkid=" + id + "&lib=" + t;
          var first = d.getElementsByTagName("script")[0];
          if (first && first.parentNode) first.parentNode.insertBefore(script, first);
          else d.head.appendChild(script);
        };
      })(window, document, "ttq");
    }
    try {
      window.ttq.load(pixelId);
      window.ttq.page();
    } catch (e) {
      // ignore
    }
  }

  function ensureSnapchat(pixelId) {
    if (initialized.snapchat[pixelId]) return;
    initialized.snapchat[pixelId] = true;
    if (!window.snaptr) {
      (function (e, t, n) {
        if (e.snaptr) return;
        var a = (e.snaptr = function () {
          a.handleRequest
            ? a.handleRequest.apply(a, arguments)
            : a.queue.push(arguments);
        });
        a.queue = [];
        var s = "script";
        var r = t.createElement(s);
        r.async = true;
        r.src = n;
        var u = t.getElementsByTagName(s)[0];
        if (u && u.parentNode) u.parentNode.insertBefore(r, u);
        else t.head.appendChild(r);
      })(window, document, "https://sc-static.net/scevent.min.js");
    }
    try {
      window.snaptr("init", pixelId);
    } catch (e) {
      // ignore
    }
  }

  function initAllPixels() {
    loadPixelsConfig();
    pixels.forEach(function (p) {
      if (p.platform === "meta") ensureMeta(p.pixelId);
      else if (p.platform === "tiktok") ensureTikTok(p.pixelId);
      else if (p.platform === "snapchat") ensureSnapchat(p.pixelId);
    });
  }

  function fireMeta(p, eventName, data, eventId) {
    if (!window.fbq) return;
    try {
      if (eventId) {
        window.fbq("trackSingle", p.pixelId, eventName, data, {
          eventID: eventId,
        });
      } else {
        window.fbq("trackSingle", p.pixelId, eventName, data);
      }
    } catch (e) {
      // ignore
    }
  }

  function fireTikTok(p, eventName, data, eventId) {
    if (!window.ttq) return;
    try {
      var inst = window.ttq.instance ? window.ttq.instance(p.pixelId) : window.ttq;
      if (eventId) {
        inst.track(eventName, data, { event_id: eventId });
      } else {
        inst.track(eventName, data);
      }
    } catch (e) {
      // ignore
    }
  }

  function fireSnapchat(eventName, data) {
    if (!window.snaptr) return;
    try {
      window.snaptr("track", eventName, data);
    } catch (e) {
      // ignore
    }
  }

  function handleFormView(detail) {
    pixels.forEach(function (p) {
      if (!p.trackViewContent) return;
      if (p.platform === "meta") {
        fireMeta(p, "ViewContent", {
          content_ids: detail.productId ? [String(detail.productId)] : [],
          content_type: "product",
          content_name: detail.productTitle || "",
          value: Number(detail.price || 0),
          currency: detail.currency || "DZD",
        });
      } else if (p.platform === "tiktok") {
        fireTikTok(p, "ViewContent", {
          content_id: String(detail.productId || ""),
          content_type: "product",
          content_name: detail.productTitle || "",
          value: Number(detail.price || 0),
          currency: detail.currency || "DZD",
        });
      } else if (p.platform === "snapchat") {
        fireSnapchat("VIEW_CONTENT", {
          item_ids: detail.productId ? [String(detail.productId)] : [],
          price: Number(detail.price || 0),
          currency: detail.currency || "DZD",
        });
      }
    });
  }

  function handleCheckoutStart(detail) {
    pixels.forEach(function (p) {
      if (p.trackInitiateCheckout) {
        if (p.platform === "meta") {
          fireMeta(p, "InitiateCheckout", {
            content_ids: detail.productId ? [String(detail.productId)] : [],
            content_type: "product",
            num_items: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        } else if (p.platform === "tiktok") {
          fireTikTok(p, "InitiateCheckout", {
            content_id: String(detail.productId || ""),
            content_type: "product",
            quantity: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        } else if (p.platform === "snapchat") {
          fireSnapchat("START_CHECKOUT", {
            item_ids: detail.productId ? [String(detail.productId)] : [],
            number_items: Number(detail.quantity || 1),
            price: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        }
      }

      if (p.trackAddToCart) {
        if (p.platform === "meta") {
          fireMeta(p, "AddToCart", {
            content_ids: detail.productId ? [String(detail.productId)] : [],
            content_type: "product",
            num_items: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        } else if (p.platform === "tiktok") {
          fireTikTok(p, "AddToCart", {
            content_id: String(detail.productId || ""),
            content_type: "product",
            quantity: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        } else if (p.platform === "snapchat") {
          fireSnapchat("ADD_CART", {
            item_ids: detail.productId ? [String(detail.productId)] : [],
            number_items: Number(detail.quantity || 1),
            price: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          });
        }
      }
    });
  }

  function handleOrderCreated(detail) {
    var eventId = detail.eventId || "";
    pixels.forEach(function (p) {
      if (!p.trackPurchase) return;
      // When merchant chose "on_confirm", Purchase is sent strictly server-side
      // via CAPI once the confirmation team marks the order Confirmed.
      if (p.purchaseTrigger === "on_confirm") return;

      if (p.platform === "meta") {
        fireMeta(
          p,
          "Purchase",
          {
            content_ids: detail.productId ? [String(detail.productId)] : [],
            content_type: "product",
            num_items: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          },
          eventId,
        );
      } else if (p.platform === "tiktok") {
        fireTikTok(
          p,
          "CompletePayment",
          {
            content_id: String(detail.productId || ""),
            content_type: "product",
            quantity: Number(detail.quantity || 1),
            value: Number(detail.value || 0),
            currency: detail.currency || "DZD",
          },
          eventId,
        );
      } else if (p.platform === "snapchat") {
        fireSnapchat("PURCHASE", {
          item_ids: detail.productId ? [String(detail.productId)] : [],
          number_items: Number(detail.quantity || 1),
          price: Number(detail.value || 0),
          currency: detail.currency || "DZD",
          transaction_id: detail.orderName || eventId,
          client_dedup_id: eventId || undefined,
        });
      }
    });
  }

  initAllPixels();

  window.addEventListener("cod:form_view", function (ev) {
    handleFormView(ev.detail || {});
  });
  window.addEventListener("cod:checkout_start", function (ev) {
    handleCheckoutStart(ev.detail || {});
  });
  window.addEventListener("cod:order_created", function (ev) {
    handleOrderCreated(ev.detail || {});
  });
  document.addEventListener("shopify:section:load", initAllPixels);
})();
