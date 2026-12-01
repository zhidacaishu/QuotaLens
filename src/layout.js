/* Composer geometry and overlap protection; no requests or stored settings. */
(function (root) {
  "use strict";
  function create(provider, schedule) {
    var codexComposer = '[data-codex-composer-root], [data-composer-surface-variant], #composer-background, form[data-chatgpt-composer], form[data-type="unified-composer"]';
    var popupSelector = '[role="menu"], [role="listbox"], [data-composer-overlay-floating-ui]';
    var jumpSelector = provider === "codex" ? 'button[class~="group/scroll-to-bottom"]' : 'back-to-bottom-fab button';
    var controlSelector = popupSelector + ", " + jumpSelector;
    var observedControls = [];
    function isNonChatPage() {
      return provider === "codex" && (/^\/(?:codex\/)?settings(?:\/|$)/i.test(location.pathname) ||
        /^#settings(?:[\/=?]|$)/i.test(location.hash));
    }
    // Prefer the message composer over search, settings and source-code editors.
    function findEditable() {
      if (isNonChatPage()) return null;
      var candidates = document.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"], textarea');
      var best = null, bestScore = -Infinity;
      for (var i = 0; i < candidates.length; i++) {
        var editable = candidates[i];
        // Settings and GPT editors also contain textareas; geometry and generic
        // labels alone do not establish a ChatGPT message composer.
        if (provider === "codex" && !editable.matches('#prompt-textarea') && !editable.closest(codexComposer)) continue;
        if (editable.closest('[role="dialog"], [aria-modal="true"], [role="search"], .monaco-editor, .cm-editor, nav') ||
            editable.disabled || editable.readOnly || !editable.getClientRects().length) continue;
        var style = getComputedStyle(editable);
        if (style.visibility === "hidden" || style.display === "none") continue;
        var rect = visibleRect(editable);
        if (rect.width < 100 || rect.height < 20 || rect.bottom <= 0 || rect.top >= window.innerHeight ||
            rect.right <= 0 || rect.left >= window.innerWidth) continue;
        var hint = [editable.id, editable.getAttribute("data-testid"), editable.getAttribute("aria-label"), editable.getAttribute("placeholder")].join(" ");
        var score = rect.bottom / window.innerHeight;
        if (editable.matches('#prompt-textarea, [data-composer-markdown], .ql-editor[contenteditable="true"]') || editable.closest('rich-textarea')) score += 20;
        if (/prompt|composer|message|reply|消息|回复/i.test(hint)) score += 10;
        if (editable.closest("form, fieldset")) score += 2;
        if (score > bestScore) { best = editable; bestScore = score; }
      }
      return best;
    }

    // Clip drafts and menus to their scrolling containers. Out-of-flow
    // elements escape clips between themselves and their containing block.
    function visibleRect(node) {
      var box = node.getBoundingClientRect();
      var rect = { left: box.left, right: box.right, top: box.top, bottom: box.bottom };
      var style = getComputedStyle(node);
      while (node) {
        // Top-layer content still respects clips inside the popup itself.
        if (node.popover != null || (node.localName === "dialog" && node.matches(":modal"))) break;
        node = style.position === "absolute" || style.position === "fixed" ? node.offsetParent : node.parentElement;
        if (!node || node === document.body) break;
        style = getComputedStyle(node);
        var clip = node.getBoundingClientRect();
        if (/auto|scroll|hidden|clip/.test(style.overflowY || style.overflow)) {
          rect.top = Math.max(rect.top, clip.top); rect.bottom = Math.min(rect.bottom, clip.bottom);
        }
        if (/auto|scroll|hidden|clip/.test(style.overflowX || style.overflow)) {
          rect.left = Math.max(rect.left, clip.left); rect.right = Math.min(rect.right, clip.right);
        }
      }
      rect.width = Math.max(0, rect.right - rect.left); rect.height = Math.max(0, rect.bottom - rect.top);
      return rect;
    }

    // Anchor to the entire composer, including files and controls. Comparing
    // its height with the editable fails both for tall attachments and for
    // long drafts clipped by an inner scrolling wrapper.
    function composerBoundary(editable) {
      var selectors = provider === "codex"
        ? codexComposer
        : provider === "gemini" ? 'input-area-v2, .input-area-container, .input-area-fieldset'
        : '[data-testid="chat-input-container"], [data-testid="composer"]';
      // Dot's outer root spans the pane. Use the innermost painted card for
      // horizontal alignment, skipping wrappers with display: contents.
      var known = editable.closest(selectors);
      while (known && known !== editable) {
        var knownBox = known.getBoundingClientRect();
        if (knownBox.width && knownBox.height) return known;
        known = provider === "codex" && known.parentElement && known.parentElement.closest(selectors);
      }
      var rect = visibleRect(editable);
      var parent = editable.parentElement;
      for (var depth = 0; parent && parent !== document.body && depth < 16; depth++, parent = parent.parentElement) {
        if (parent.matches('main, article, [role="main"]') ||
            parent.querySelector('[data-message-author-role], [data-testid="user-message"], [data-testid="assistant-message"], user-query, model-response')) break;
        var box = parent.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        if (box.width > rect.width + 440) break;
        var style = getComputedStyle(parent);
        // Stop at the nearest input card; outer forms may include the thread.
        if (parent.matches("form, fieldset") || parseFloat(style.borderTopWidth) > 0 || parseFloat(style.borderRadius) > 0) return parent;
      }
      return editable;
    }

    var composerObserver = null, observedEditor = null, observedBoundary = null, observedAccessory = null;
    var footerSpacer = null;
    var greetingAdjustment = null;
    var greetingAnim = null;
    var lastPlaced = null;

    function motionAllowed() {
      try {
        return typeof window.matchMedia === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      } catch (_) { return false; }
    }

    function cancelGreetingAnim() {
      if (!greetingAnim) return;
      try { greetingAnim.cancel(); } catch (_) {}
      greetingAnim = null;
    }

    function animateGreeting(node, fromTranslate, toTranslate) {
      cancelGreetingAnim();
      if (!motionAllowed() || typeof node.animate !== "function" || fromTranslate === toTranslate) return;
      try {
        var anim = node.animate(
          [{ translate: fromTranslate || "0 0" }, { translate: toTranslate || "0 0" }],
          { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        greetingAnim = anim;
        var clear = function () { if (greetingAnim === anim) greetingAnim = null; };
        anim.onfinish = clear;
        anim.oncancel = clear;
      } catch (_) {}
    }

    function restoreGreeting(animate) {
      cancelGreetingAnim();
      if (!greetingAdjustment) return;
      var saved = greetingAdjustment;
      var currentVal = saved.node.style.getPropertyValue("translate");
      // Only restore if the host page has not overwritten our applied translate.
      if (currentVal === saved.applied) {
        if (saved.value) saved.node.style.setProperty("translate", saved.value, saved.priority);
        else saved.node.style.removeProperty("translate");
        if (animate && saved.node.isConnected) animateGreeting(saved.node, currentVal, saved.value || "0 0");
      }
      greetingAdjustment = null;
    }

    // The centered ChatGPT start screen has a heading immediately above its
    // composer. Move only that greeting enough to leave an 8px visual gap;
    // never move conversation headings or change the editor's layout.
    function makeRoomForGreeting(top, left, width, composerTop) {
      if (provider !== "codex" || !/^\/(?:$|new\/?$)/.test(location.pathname)) {
        restoreGreeting(true);
        return;
      }
      if (greetingAdjustment && greetingAdjustment.node.isConnected &&
          greetingAdjustment.top === top && greetingAdjustment.left === left &&
          greetingAdjustment.width === width && greetingAdjustment.composerTop === composerTop &&
          greetingAdjustment.path === location.pathname &&
          greetingAdjustment.node.getBoundingClientRect().height === greetingAdjustment.headingHeight) {
        return;
      }
      var prevNode = greetingAdjustment ? greetingAdjustment.node : null;
      var prevShift = greetingAdjustment ? greetingAdjustment.shift : 0;
      var prevOriginalValue = greetingAdjustment ? greetingAdjustment.value : "";
      restoreGreeting(false);
      // ChatGPT's current home shell has no <main>; use semantic headings
      // with route, region and proximity guards rather than a main ancestor.
      var headings = document.querySelectorAll('h1, h2, [role="heading"]');
      for (var i = 0; i < headings.length; i++) {
        var heading = headings[i];
        // The current home page wraps its inline h1 in an inline-block.
        // CSS translate has no effect on a non-replaced inline element.
        if (getComputedStyle(heading).display === "inline" && heading.parentElement.childElementCount === 1 &&
            getComputedStyle(heading.parentElement).display === "inline-block") heading = heading.parentElement;
        var box = heading.getBoundingClientRect();
        if (heading.closest('nav, aside, header, [role="navigation"], [role="dialog"], [aria-modal="true"], [data-message-author-role]') ||
            !heading.getClientRects().length || getComputedStyle(heading).visibility === "hidden" ||
            box.bottom > composerTop || box.bottom < composerTop - 180 ||
            box.right <= left || box.left >= left + width) continue;
        var shift = Math.max(0, box.bottom + 8 - top);
        if (!shift || box.top - shift < 16) continue;
        var nextValue = "0 -" + shift + "px";
        var originalValue = heading.style.getPropertyValue("translate");
        var originalPriority = heading.style.getPropertyPriority("translate");
        heading.style.setProperty("translate", nextValue);
        greetingAdjustment = {
          node: heading,
          value: originalValue,
          priority: originalPriority,
          applied: heading.style.getPropertyValue("translate"),
          shift: shift,
          headingHeight: box.height,
          top: top,
          left: left,
          width: width,
          composerTop: composerTop,
          path: location.pathname
        };
        if (prevNode === heading) {
          if (prevShift !== shift) animateGreeting(heading, prevShift ? "0 -" + prevShift + "px" : prevOriginalValue, nextValue);
        } else {
          animateGreeting(heading, greetingAdjustment.value, nextValue);
        }
        return;
      }
      if (prevNode && prevNode.isConnected && prevShift) {
        animateGreeting(prevNode, "0 -" + prevShift + "px", prevOriginalValue);
      }
    }
    function observeComposer(editable, boundary, accessory = null) {
      if (editable === observedEditor && boundary === observedBoundary && accessory === observedAccessory) return;
      if (composerObserver) composerObserver.disconnect();
      observedEditor = editable; observedBoundary = boundary; observedAccessory = accessory;
      if (!editable || typeof ResizeObserver === "undefined") return;
      if (!composerObserver) composerObserver = new ResizeObserver(schedule);
      composerObserver.observe(editable);
      if (boundary && boundary !== editable) composerObserver.observe(boundary);
      if (accessory && accessory !== boundary) composerObserver.observe(accessory);
    }

    function affectsPlacement(target) {
      if (!target || target === document || target === document.documentElement || target === document.body) return true;
      if (typeof target.contains !== "function") return false;
      return target.contains(observedBoundary) || target.contains(observedEditor) ||
        observedControls.some(function (control) { return target.contains(control); });
    }

    function setStyleProp(el, prop, value) {
      if (value == null || value === "") {
        if (el.style.getPropertyValue(prop)) el.style.removeProperty(prop);
      } else if (el.style.getPropertyValue(prop) !== value) {
        el.style.setProperty(prop, value);
      }
    }

    // Both overlay footers measure their own height to inset the thread.
    // A noninteractive sibling lets the host include the meter in that height.
    function reserveFooterSpace(before, height) {
      if (!before) {
        if (footerSpacer) footerSpacer.remove();
        footerSpacer = null;
        return;
      }
      if (!footerSpacer) {
        footerSpacer = document.createElement("div");
        footerSpacer.className = "cum-footer-spacer";
        footerSpacer.setAttribute("aria-hidden", "true");
      }
      setStyleProp(footerSpacer, "height", height + "px");
      if (before.previousElementSibling !== footerSpacer) before.before(footerSpacer);
    }

    function placeBar(barEl, editable, collapsed) {
      var boundary = editable ? composerBoundary(editable) : null;
      var area = provider === "gemini" && editable && editable.closest(".input-area-container");
      // Work can put an environment toolbar above the card. Gemini's Chat /
      // Task switch similarly changes sides on mobile. Both affect only y.
      var accessory = provider === "codex" && editable ? editable.closest("[data-codex-composer-root]")
        : area ? area.querySelector("chat-spark-toggle") : null;
      observeComposer(editable, boundary, accessory);
      var wasComposer = barEl.classList.contains("cum-composer");
      var hadPlacement = lastPlaced && lastPlaced.barEl === barEl;
      var isComposer = false;
      var targetBox = null;

      if (boundary) {
        var rect = boundary.getBoundingClientRect();
        var vpW = (window.visualViewport && window.visualViewport.width) || window.innerWidth;
        var vpH = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
        var width = Math.min(rect.width, vpW - 32);
        var anchorTop = rect.top;
        if (accessory && accessory !== boundary && getComputedStyle(accessory).visibility !== "hidden") {
          var accessoryBox = accessory.getBoundingClientRect();
          if (accessoryBox.height && accessoryBox.right > rect.left && accessoryBox.left < rect.right) anchorTop = Math.min(anchorTop, accessoryBox.top);
        }
        // Avoid adding then immediately stripping composer classes when clearly out of room.
        var clearlyNoRoom = rect.top >= vpH || rect.bottom <= 0 || anchorTop <= 16 + 6;
        if (!clearlyNoRoom) {
          var narrow = width < 520;
          var compact = width < 760;
          barEl.classList.add("cum-composer");
          barEl.classList.toggle("cum-narrow", narrow);
          barEl.classList.toggle("cum-compact", compact);
          setStyleProp(barEl, "width", collapsed ? "" : width + "px");
          var rawBox = barEl.offsetWidth && barEl.offsetHeight
            ? { width: barEl.offsetWidth, height: barEl.offsetHeight }
            : barEl.getBoundingClientRect();
          var size = { width: rawBox.width, height: rawBox.height };
          var top = anchorTop - size.height - 6;
          // Retain the corner dock if scrolling/expansion leaves no room above.
          if (top >= 16 && rect.top < vpH && rect.bottom > 0) {
            var left = Math.max(16, Math.min(rect.right - size.width, vpW - size.width - 16));
            setStyleProp(barEl, "top", top + "px");
            setStyleProp(barEl, "left", left + "px");
            setStyleProp(barEl, "right", "auto");
            makeRoomForGreeting(top, left, size.width, rect.top);
            isComposer = true;
            targetBox = { left: left, top: top, right: left + size.width, bottom: top + size.height };
          } else {
            barEl.classList.remove("cum-composer", "cum-narrow", "cum-compact");
            setStyleProp(barEl, "top", "");
            setStyleProp(barEl, "left", "");
            setStyleProp(barEl, "right", "");
            setStyleProp(barEl, "width", "");
            restoreGreeting(true);
          }
        } else {
          barEl.classList.remove("cum-composer", "cum-narrow", "cum-compact");
          setStyleProp(barEl, "top", "");
          setStyleProp(barEl, "left", "");
          setStyleProp(barEl, "right", "");
          setStyleProp(barEl, "width", "");
          restoreGreeting(true);
        }
      } else {
        barEl.classList.remove("cum-composer", "cum-narrow", "cum-compact");
        setStyleProp(barEl, "top", "");
        setStyleProp(barEl, "left", "");
        setStyleProp(barEl, "right", "");
        setStyleProp(barEl, "width", "");
        restoreGreeting(true);
      }

      if (hadPlacement && wasComposer !== isComposer && motionAllowed() && typeof barEl.animate === "function") {
        try {
          barEl.animate(
            [{ opacity: 0.72 }, { opacity: 1 }],
            { duration: 180, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        } catch (_) {}
      }
      lastPlaced = { barEl: barEl, isComposer: isComposer };
      var footerAnchor = null;
      if (isComposer && provider === "codex") footerAnchor = editable.closest('.conversation-footer [data-role="composer"]');
      // Gemini's desktop welcome card floats in the middle of the page.
      // Only in-flow cards enlarge the footer and make room for suggestions.
      if (isComposer && area && area.parentElement.matches("input-container") &&
          !["absolute", "fixed"].includes(getComputedStyle(area).position)) footerAnchor = area;
      reserveFooterSpace(footerAnchor, targetBox && targetBox.bottom - targetBox.top + 12);
      protectControls(barEl, boundary, accessory, targetBox);
    }

    // Yield to the editor, open menus and overlapping conversation controls.
    // Visibility preserves its dimensions so it can reappear when space returns.
    function protectControls(barEl, boundary, accessory, targetBox) {
      var overlaps = false;
      var bar = targetBox || barEl.getBoundingClientRect();
      var selectors = 'textarea, [contenteditable="true"], [contenteditable="plaintext-only"], [role="dialog"], [aria-modal="true"]';
      if (provider !== "claude") selectors += ", " + controlSelector;
      var controls = Array.from(document.querySelectorAll(selectors));
      if (provider !== "claude") {
        observedControls = controls.filter(function (control) { return control.matches(controlSelector); });
      }
      if (boundary) controls.push(boundary);
      if (accessory && accessory !== boundary) controls.push(accessory);
      for (var i = 0; i < controls.length; i++) {
        var control = controls[i];
        if (!control.getClientRects().length) continue;
        var style = getComputedStyle(control);
        var popup = control.matches(popupSelector);
        if (style.visibility === "hidden" || (control.matches(jumpSelector) &&
            (control.getAttribute("aria-hidden") === "true" || style.pointerEvents === "none"))) continue;
        if (popup && (style.pointerEvents === "none" || control.closest("[inert]")) && control.checkVisibility &&
            !control.checkVisibility({ checkOpacity: true })) continue;
        var rect = visibleRect(control);
        if (!rect.width || !rect.height) continue;
        var gap = popup ? 0 : 4;
        if (bar.left < rect.right + gap && bar.right > rect.left - gap && bar.top < rect.bottom + gap && bar.bottom > rect.top - gap) {
          overlaps = true; break;
        }
      }
      barEl.classList.toggle("cum-obscured", overlaps);
      if ("inert" in barEl) barEl.inert = overlaps;
      setStyleProp(barEl, "visibility", overlaps ? "hidden" : "");
    }

    function clearPlacement() {
      reserveFooterSpace(null);
      restoreGreeting(true);
      observeComposer(null, null);
      lastPlaced = null;
      observedControls = [];
    }

    return { findEditable: findEditable, composerBoundary: composerBoundary,
      placeBar: placeBar, clearPlacement: clearPlacement,
      affectsPlacement: affectsPlacement, controlSelector: controlSelector };
  }
  root.UsageLayout = { create: create };
})(globalThis);
