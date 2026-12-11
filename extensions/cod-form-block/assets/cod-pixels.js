(function () {
  "use strict";

  // Events sent for every pixel (nothing to configure):
  //   page load        PageView                (Meta, TikTok, Snapchat)
  //   form shown       ViewContent
  //   form started     AddToCart + InitiateCheckout
  //   order placed     Purchase                (with the same event id the
  //                                             server sends, so it counts once)
  var initialized = { meta: {}, tiktok: {}, snapchat: {} };
  var snapPageViewSent = false;
  var pixels = [];

  // Ads add ?fbclid=… to the landing URL. Meta wants it back as the _fbc
  // cookie (fb.1.<ms>.<fbclid>). Keep it now, before the theme rewrites the
  // URL (e.g. ?variant=…) and before the order is sent to the server.
  function rememberClickIds() {
    try {
      var params = new URLSearchParams(window.location.search || "");
      var fbclid = params.get("fbclid");
      if (!fbclid) return;
      var current = document.cookie.match(/(?:^|; )_fbc=([^;]*)/);
      var existing = current ? decodeURIComponent(current[1]) : "";
      // the same click is already stored: keep its original time
      if (existing && existing.split(".").slice(3).join(".") === fbclid) return;
      var value = "fb.1." + Date.now() + "." + fbclid;
      document.cookie =
        "_fbc=" +
        encodeURIComponent(value) +
        "; max-age=" +
        90 * 24 * 60 * 60 +
        "; path=/; SameSite=Lax";
    } catch (e) {
      // cookies disabled: nothing to keep
    }
  }

  function loadPixelsConfig() {
    var nodes = document.querySelectorAll('script[data-cod-pixels="1"]');
    var seen = {};
    var list = [];
    nodes.forEach(function (node) {
      try {
        var parsed = JSON.parse(node.textContent || "[]");
        if (!Array.isArray(parsed)) return;
        parsed.forEach(function (p) {
          if (!p || !p.pixelId) return;
          var key = p.platform + ":" + p.pixelId;
          if (seen[key]) return;
          seen[key] = true;
          list.push(p);
        });
      } catch (e) {
        // ignore invalid json
      }
    });
    pixels = list;
  }

  // Ads that use a catalogue only match when the id we send is the id the
  // feed uses. Keep this in step with catalogContentId in pixels.server.js.
  function numericShopifyId(value) {
    var text = String(value == null ? "" : value).trim();
    if (!text) return "";
    var last = text.split("/").pop();
    return /^\d+$/.test(last) ? last : "";
  }

  function contentIdFor(p, detail) {
    var product = numericShopifyId(detail.productId);
    var variant = numericShopifyId(detail.variantId);
    if (p.catalogIdFormat === "variant") return variant || product;
    if (p.catalogIdFormat === "shopify_catalog") {
      var country = String(p.catalogCountry || "").toUpperCase();
      if (country && product && variant) {
        return "shopify_" + country + "_" + product + "_" + variant;
      }
      return product;
    }
    return product;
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
      // PageView also creates the _fbp cookie the server event is matched with
      window.fbq("trackSingle", pixelId, "PageView");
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
    // snaptr("track") reaches every Snapchat pixel at once: one PAGE_VIEW
    if (!snapPageViewSent && window.snaptr && pixels.some(function (p) {
      return p.platform === "snapchat";
    })) {
      snapPageViewSent = true;
      try {
        window.snaptr("track", "PAGE_VIEW");
      } catch (e) {
        // ignore
      }
    }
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

  // Meta (trackSingle) and TikTok (instance) are told which pixel to use, but
  // snaptr("track") has no pixel argument: it reaches every Snapchat pixel
  // that was initialised. Sending it once per configured pixel would count the
  // same event twice, so each event is sent only once.
  function fireSnapchat(sent, eventName, data) {
    if (!window.snaptr || sent[eventName]) return;
    sent[eventName] = true;
    try {
      window.snaptr("track", eventName, data);
    } catch (e) {
      // ignore
    }
  }

  // one product event (ViewContent / AddToCart / InitiateCheckout / Purchase)
  // sent to every pixel in its platform's own vocabulary
  function fireProductEvent(names, detail, options) {
    var sent = {};
    var eventId = options.eventId || "";
    var quantity = Number(detail.quantity || 1);
    var value = Number(detail.value != null ? detail.value : detail.price || 0);
    var currency = detail.currency || "DZD";
    pixels.forEach(function (p) {
      if (options.skip && options.skip(p)) return;
      var cid = contentIdFor(p, detail);
      if (p.platform === "meta") {
        var metaData = {
          content_ids: cid ? [cid] : [],
          contents: cid ? [{ id: cid, quantity: quantity }] : [],
          content_type: "product",
          num_items: quantity,
          value: value,
          currency: currency,
        };
        if (detail.productTitle) metaData.content_name = detail.productTitle;
        fireMeta(p, names.meta, metaData, eventId);
      } else if (p.platform === "tiktok") {
        fireTikTok(
          p,
          names.tiktok,
          {
            contents: [
              {
                content_id: cid,
                content_type: "product",
                content_name: detail.productTitle || "",
                quantity: quantity,
              },
            ],
            content_type: "product",
            value: value,
            currency: currency,
          },
          eventId,
        );
      } else if (p.platform === "snapchat") {
        var snapData = {
          item_ids: cid ? [cid] : [],
          number_items: quantity,
          price: value,
          currency: currency,
        };
        if (options.transactionId) snapData.transaction_id = options.transactionId;
        if (eventId) snapData.client_dedup_id = eventId;
        fireSnapchat(sent, names.snapchat, snapData);
      }
    });
  }

  function handleFormView(detail) {
    fireProductEvent(
      { meta: "ViewContent", tiktok: "ViewContent", snapchat: "VIEW_CONTENT" },
      detail,
      {},
    );
  }

  function handleCheckoutStart(detail) {
    fireProductEvent(
      { meta: "AddToCart", tiktok: "AddToCart", snapchat: "ADD_CART" },
      detail,
      {},
    );
    fireProductEvent(
      { meta: "InitiateCheckout", tiktok: "InitiateCheckout", snapchat: "START_CHECKOUT" },
      detail,
      {},
    );
  }

  function handleOrderCreated(detail) {
    var eventId = detail.eventId || "";
    fireProductEvent(
      { meta: "Purchase", tiktok: "CompletePayment", snapchat: "PURCHASE" },
      detail,
      {
        eventId: eventId,
        transactionId: detail.orderName || eventId,
        // When the merchant sends Purchase on confirmation, only the server
        // sends it, once the order is confirmed (fake orders are not counted).
        skip: function (p) {
          return p.purchaseTrigger === "on_confirm";
        },
      },
    );
  }

  rememberClickIds();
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
