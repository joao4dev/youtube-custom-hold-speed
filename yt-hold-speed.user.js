// ==UserScript==
// @name         YouTube Custom Hold-to-Speed
// @namespace    https://github.com/joao4dev/youtube-custom-hold-speed
// @version      1.6.8
// @description  Replaces YouTube's hold-for-2x with a custom speed. Seamlessly mimics native UI with capture-phase event trapping.
// @author       <joao4dev>
// @license      MIT
// @match        https://www.youtube.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-start
// ==/UserScript==

(function () {
    'use strict';

    // Set to true to log button insertion / popup events to the console.
    const DEBUG = false;
    const log = (...a) => { if (DEBUG) console.log('[Custom hold speed]', ...a); };

    const PRESETS = [1, 1.25, 1.35, 1.5, 1.75, 2.5];
    const POST_RELEASE_GUARD_MS = 250;
    const BTN_LABEL = 'Hold speed settings';

    // ---------- Config (persisted, validated) ----------
    const loadSpeed = () => {
        const n = Number(GM_getValue('holdSpeed', 1.35));
        return n >= 0.1 && n <= 16 ? n : 1.35;
    };
    const loadHotkey = () => {
        const s = GM_getValue('toggleHotkey', 'Alt+S');
        return typeof s === 'string' && s.trim() ? s : 'Alt+S';
    };
    const config = {
        enabled: !!GM_getValue('enabled', true),
        holdSpeed: loadSpeed(),
        toggleHotkey: loadHotkey(),
        enableMouse: !!GM_getValue('enableMouse', true),
        enableSpacebar: !!GM_getValue('enableSpacebar', true),
    };
    // Save one key, or every key when none is given.
    const save = (k) => {
        if (k) GM_setValue(k, config[k]);
        else Object.keys(config).forEach(key => GM_setValue(key, config[key]));
    };

    // ---------- State ----------
    let press = null;
    let engaged = false;
    let heldVideo = null;
    let rafId = 0;
    let guard = null;
    let pill = null;
    let swallowPress = false;   // true while a click-away press is being swallowed
    let swallowTimer = 0;

    // Everything this script adds to the page (used to ignore our own DOM changes).
    const OURS = '.csh-btn, .csh-popup, #csh-toast, #csh-fallback-pill';

    const CONTROLS = [
        '.ytp-chrome-bottom', '.ytp-chrome-top', '.ytp-popup', '.ytp-contextmenu',
        '.ytp-ce-element', '.ytp-endscreen-content', '.ytp-ad-module',
        '.ytp-ad-overlay-slot', '.ytp-paid-content-overlay', '.ytp-cards-teaser',
        '.ytp-suggested-action', 'ytd-shorts-player-controls', '.csh-popup',
        'button', 'a', 'input'
    ].join(',');

    // ---------- Styles ----------
    const style = document.createElement('style');
    style.textContent = `
        /* Control Bar Button - Inherits native .ytp-button hover, forces pill shape and perfect centering */
        .csh-btn {
            width: auto !important;
            min-width: 48px !important;
            padding: 0 10px !important;
            border-radius: 18px !important; /* Molds YouTube's native hover background into a pill */
            font: 500 13px "YouTube Noto", Roboto, Arial, sans-serif !important;
            color: #fff !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            opacity: 0.9;
        }
        .csh-btn:hover { opacity: 1; }
        .csh-btn.csh-off { opacity: 0.55; }

        /* Settings Panel - styled on its own so YouTube's popup logic never hides or resizes it */
        .csh-popup {
            position: absolute; right: 12px; bottom: 62px; width: 260px;
            z-index: 80; display: none; opacity: 0;
            transition: opacity 0.15s cubic-bezier(0.4, 0.0, 1, 1);
            border-radius: 12px;
            box-sizing: border-box;
            cursor: default;
            /* Copied from YouTube's own settings menu when the panel opens (see applyNativeLook); these are only fallbacks */
            background: var(--csh-bg, rgba(28, 28, 28, 0.9));
            -webkit-backdrop-filter: var(--csh-blur, blur(10px));
            backdrop-filter: var(--csh-blur, blur(10px));
            color: #fff;
            overflow: hidden;
        }
        .ytp-big-mode .csh-popup { right: 24px; bottom: 80px; width: 300px; font-size: 15px; }
        .csh-popup.csh-open {
            opacity: 1;
            transition: opacity 0.15s cubic-bezier(0.0, 0.0, 0.2, 1);
        }

        .csh-panel-menu { padding: 12px; color: #fff; font: 400 13px/1.4 "YouTube Noto", Roboto, Arial, sans-serif; user-select: none; }
        .csh-panel-menu button { font: inherit; color: inherit; border: 0; cursor: pointer; outline: 0; }
        .csh-title { font-weight: 500; font-size: 1.08em; margin: 2px 2px 10px; }
        .csh-seg { display: flex; background: rgba(255,255,255,.1); border-radius: 8px; padding: 3px; margin-bottom: 12px; }
        .csh-seg button { flex: 1; padding: 7px 0; border-radius: 6px; background: transparent; }
        .csh-seg button:hover:not(.on) { background: rgba(255,255,255,.1); }
        .csh-seg button.on { background: rgba(255,255,255,.9); color: #0f0f0f; font-weight: 500; }
        .csh-sec { transition: opacity .15s; }
        .csh-sec.dis { opacity: .35; pointer-events: none; }
        .csh-val { font-size: 1.7em; font-weight: 500; text-align: center; margin-bottom: 4px; }
        .csh-popup input[type=range] { width: 100%; margin: 4px 0 10px; accent-color: #fff; }
        .csh-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        .csh-chips button { padding: 5px 11px; border-radius: 14px; background: rgba(255,255,255,.1); }
        .csh-chips button:hover:not(.on) { background: rgba(255,255,255,.2); }
        .csh-chips button.on { background: rgba(255,255,255,.9); color: #0f0f0f; }
        .csh-popup label { display: flex; align-items: center; gap: 8px; margin: 5px 2px; cursor: pointer; }
        .csh-hint { margin: 10px 2px 0; font-size: .85em; color: rgba(255,255,255,.6); }

        #csh-fallback-pill .ytp-speedmaster-icon { width: 24px; height: 24px; }

        /* Used to hide YouTube's shared tooltip after clicking our button, without touching its inline style */
        .ytp-tooltip.csh-hide-tip { display: none !important; }

        /* While our panel is open, don't let the seek preview (thumbnail + time) draw over it.
           Pure CSS, so there is no state that could get stuck: it applies exactly while the panel is open. */
        .html5-video-player:has(.csh-popup.csh-open) .ytp-tooltip { display: none !important; }
    `;

    function mountStyle() {
        const root = document.head || document.documentElement;
        if (!root) return false;
        root.appendChild(style);
        return true;
    }
    if (!mountStyle()) {
        const mo = new MutationObserver(() => { if (mountStyle()) mo.disconnect(); });
        mo.observe(document, { childList: true, subtree: true });
    }

    // ---------- Helpers ----------
    const isWatchLike = () => /^\/(watch|shorts|live|embed)\b/.test(location.pathname);
    const fmt = n => Number(n.toFixed(2)) + 'x';
    const NS = 'http://www.w3.org/2000/svg';
    const playerOf = el => (el && el.closest ? el.closest('.html5-video-player') : null);

    function h(tag, props, children) {
        const el = document.createElement(tag);
        if (props) {
            for (const k in props) {
                if (k === 'dataset') Object.assign(el.dataset, props[k]);
                else if (k === 'text') el.textContent = props[k];
                else if (k === 'className') el.className = props[k];
                else el.setAttribute(k, props[k]);
            }
        }
        if (children) children.forEach(c => c && el.appendChild(c));
        return el;
    }

    function getVideo() {
        const vs = [...document.querySelectorAll('video.html5-main-video')];
        return vs.find(v => !v.paused && v.readyState > 0) || vs[0] || document.querySelector('video');
    }

    function matchesHotkey(e) {
        const parts = config.toggleHotkey.toLowerCase().split('+').map(s => s.trim());
        const key = parts.pop();
        return e.altKey === parts.includes('alt') &&
            e.ctrlKey === parts.includes('ctrl') &&
            e.shiftKey === parts.includes('shift') &&
            e.metaKey === parts.includes('meta') &&
            (e.code === 'Key' + key.toUpperCase() || e.key.toLowerCase() === key);
    }

    // True when the keystroke is going into a text field (not our slider/checkboxes).
    function isTyping(e) {
        const t = e.composedPath()[0];
        if (!t || !t.tagName) return false;
        if (t.isContentEditable) return true;
        if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
        if (t.tagName === 'INPUT') return !/^(range|checkbox|radio|button|submit)$/i.test(t.type);
        return false;
    }

    function spaceBelongsToPlayer(e) {
        const t = e.composedPath()[0];
        if (!t || t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return false;
        const ae = document.activeElement;
        if (!ae || ae === document.body || ae === document.documentElement) return true;
        if (ae.id === 'movie_player' || ae.tagName === 'VIDEO' || ae.classList.contains('ytp-play-button')) return true;
        return false;
    }

    function isShown(el) {
        if (!el || !el.isConnected) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    }

    // ---------- Toast ----------
    function showToast(text) {
        let toast = document.getElementById('csh-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'csh-toast';
            toast.style.cssText = 'position:fixed;bottom:24px;left:24px;background:rgba(28,28,28,.9);color:#fff;' +
                'padding:12px 20px;border-radius:12px;z-index:2147483647;font:14px Roboto,Arial,sans-serif;' +
                'transition:opacity .3s;opacity:0;pointer-events:none;';
        }
        // In fullscreen only the fullscreen element's subtree is visible, so host the toast there.
        const host = document.fullscreenElement || document.body;
        if (host && toast.parentNode !== host) host.appendChild(toast);
        toast.textContent = text;
        toast.style.opacity = '1';
        clearTimeout(toast._t);
        toast._t = setTimeout(() => (toast.style.opacity = '0'), 2000);
    }

    // ---------- Pill ----------
    function nativeOverlay(video) {
        const player = playerOf(video);
        return player ? player.querySelector('.ytp-speedmaster-overlay:not(#csh-fallback-pill)') : null;
    }

    function unifiedOverlay(video) {
        const player = playerOf(video);
        return player ? player.querySelector('.ytp-unified-seek-wrapper') : null;
    }

    function isNativeHoldActive(video) {
        const player = playerOf(video);
        if (player && player.classList.contains('ytp-unified-seek-active')) {
            // The unified overlay is also used for +/-10s seeks; only a speed label ("2x") means a hold.
            const unified = unifiedOverlay(video);
            const txt = unified && unified.querySelector('.ytp-unified-seek-text');
            if (txt && /\d(?:\.\d+)?\s*[x\u00d7]/i.test(txt.textContent)) return true;
        }
        return isShown(nativeOverlay(video));
    }

    function chevrons() {
        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 36 36');
        svg.setAttribute('width', '100%');
        svg.setAttribute('height', '100%');
        const p = document.createElementNS(NS, 'path');
        p.setAttribute('d', 'M11 11v14l7-7zM18 11v14l7-7z');
        p.setAttribute('fill', '#fff');
        svg.appendChild(p);
        return svg;
    }

    function syncUnifiedPill() {
        if (!engaged || !pill || !pill.unified) return;
        const { overlay, label } = pill;
        const target = fmt(config.holdSpeed);
        if (label && label.textContent !== target) {
            const w0 = label.getBoundingClientRect().width;
            pill.text = label.textContent;
            label.textContent = target;
            const w1 = label.getBoundingClientRect().width;
            const dest = overlay.style.getPropertyValue('--seek-scrubber-width-destination');
            if (dest) {
                if (pill.destWidth === null) pill.destWidth = dest;
                if (w0 > 0 && w1 > w0) {
                    overlay.style.setProperty('--seek-scrubber-width-destination', (parseFloat(pill.destWidth) + Math.ceil(w1 - w0)) + 'px');
                }
            }
        }
    }

    function applyPill(video) {
        try {
            const overlay = nativeOverlay(video);
            const unified = unifiedOverlay(video);
            if (unified && !isShown(overlay)) {
                const label = unified.querySelector('.ytp-unified-seek-text');
                pill = { overlay: unified, label, text: label ? label.textContent : null, destWidth: null, unified: true, fallback: false };
                syncUnifiedPill();
                // Re-check on next frame in case YouTube writes "2x" right after ratechange.
                requestAnimationFrame(syncUnifiedPill);
                return;
            }
            if (overlay) {
                const label = overlay.querySelector('.ytp-speedmaster-label');
                pill = { overlay, label, text: label ? label.textContent : null, display: overlay.style.display, forced: false, unified: false, fallback: false };
                if (label) label.textContent = fmt(config.holdSpeed);
                if (!isShown(overlay)) { overlay.style.display = 'block'; pill.forced = true; }
                return;
            }
            const player = playerOf(video) || document.body;
            const el = h('div', { id: 'csh-fallback-pill', className: 'ytp-overlay ytp-speedmaster-overlay' }, [
                h('div', { className: 'ytp-speedmaster-user-edu ytp-speedmaster-has-icon' }, [
                    h('div', { className: 'ytp-speedmaster-label', text: fmt(config.holdSpeed) }),
                    h('div', { className: 'ytp-speedmaster-icon' }, [chevrons()]),
                ]),
            ]);
            player.appendChild(el);
            pill = { overlay: el, fallback: true };
        } catch (err) {
            console.warn('[Custom hold speed] pill error:', err);
        }
    }

    function clearPill() {
        try {
            if (!pill) return;
            if (pill.fallback) pill.overlay.remove();
            else if (pill.unified) {
                if (pill.label && pill.text !== null) pill.label.textContent = pill.text;
                if (pill.destWidth !== null) pill.overlay.style.setProperty('--seek-scrubber-width-destination', pill.destWidth);
            } else {
                if (pill.label && pill.text !== null) pill.label.textContent = pill.text;
                if (pill.forced) pill.overlay.style.display = pill.display;
            }
        } catch (err) {
            console.warn('[Custom hold speed] pill error:', err);
        }
        pill = null;
    }

    // ---------- Hold logic ----------
    function beginPress(type, video) {
        if (press) release();
        press = { type, video, rate: video.playbackRate, t0: performance.now() };
        rafId = requestAnimationFrame(tick);
    }

    function tick() {
        rafId = 0;
        if (!press) return;
        if (!engaged && !press.abandoned && isNativeHoldActive(press.video)) engage();
        // Once engaged (or given up) there is nothing left to poll for, so stop the loop.
        if (!engaged && !press.abandoned) rafId = requestAnimationFrame(tick);
    }

    function engage() {
        if (engaged || !press || press.abandoned) return;
        engaged = true;
        heldVideo = press.video;
        heldVideo.playbackRate = config.holdSpeed;
        applyPill(heldVideo);
    }

    function release() {
        if (!press) return;
        const p = press;
        press = null;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        if (engaged) {
            engaged = false;
            const v = heldVideo;
            heldVideo = null;
            v.playbackRate = p.rate;
            guard = { video: v, rate: p.rate, stale: config.holdSpeed, until: performance.now() + POST_RELEASE_GUARD_MS };
            clearPill();
        }
    }

    // If YouTube keeps re-applying its own rate, we must not fight it forever: two scripts
    // overwriting each other on every ratechange freezes and flickers the page. After a burst of
    // corrections we hand the rate back to YouTube for the rest of this hold.
    let fightTimes = [];
    function tooManyFights() {
        const now = performance.now();
        fightTimes = fightTimes.filter(t => now - t < 1000);
        fightTimes.push(now);
        return fightTimes.length > 12;
    }

    function abandonHold() {
        console.warn('[Custom hold speed] YouTube keeps overriding the speed; leaving the native speed for this hold.');
        engaged = false;
        heldVideo = null;
        if (press) press.abandoned = true;
        fightTimes = [];
        clearPill();
    }

    document.addEventListener('ratechange', (e) => {
        const v = e.target;
        if (!(v instanceof HTMLVideoElement)) return;
        if (engaged && v === heldVideo) {
            if (v.playbackRate !== config.holdSpeed) {
                if (tooManyFights()) abandonHold();
                else v.playbackRate = config.holdSpeed;
            }
        } else if (guard && v === guard.video && performance.now() < guard.until) {
            if (v.playbackRate === guard.stale && guard.stale !== guard.rate) v.playbackRate = guard.rate;
        } else if (press && !engaged && !press.abandoned && v === press.video &&
            Math.abs(v.playbackRate - press.rate) > 1e-6 && performance.now() - press.t0 > 150) {
            engage();
        }
    }, true);

    // ---------- Press tracking ----------
    // Click-away behaviour for our panel, like the native settings menu:
    // a press outside closes it, and if that press was on the video itself it must NOT pause it.
    function consumeClickAway(e) {
        // A press that already dismissed the panel stays swallowed until its click is done.
        if (swallowPress) { e.stopImmediatePropagation(); return true; }
        if (!popup || !popup.classList.contains('csh-open') || e.button !== 0) return false;
        const t = e.target;
        if (!(t instanceof Element) || popup.contains(t) || t.closest('.csh-btn')) return false;
        closePopup();
        // On the video surface, only close the panel. On controls (e.g. the native
        // Settings button), let the press through so that control still works.
        if (t.closest('.html5-video-player') && !t.closest(CONTROLS)) {
            swallowPress = true;
            e.stopImmediatePropagation();
            return true;
        }
        return false;
    }

    window.addEventListener('pointerdown', (e) => { consumeClickAway(e); }, true);

    ['pointerup', 'mouseup', 'click'].forEach(ev => window.addEventListener(ev, (e) => {
        if (!swallowPress) return;
        e.stopImmediatePropagation();
        if (ev === 'click') swallowPress = false;
        else if (ev === 'mouseup') {
            // the click fires right after mouseup; clear the flag if it never does
            clearTimeout(swallowTimer);
            swallowTimer = setTimeout(() => { swallowPress = false; }, 400);
        }
    }, true));

    window.addEventListener('mousedown', (e) => {
        if (consumeClickAway(e)) return;
        if (!config.enabled || !config.enableMouse || e.button !== 0 || !isWatchLike()) return;
        const t = e.target;
        if (!(t instanceof Element)) return;
        const player = t.closest('.html5-video-player');
        if (!player || t.closest(CONTROLS)) return;
        const video = player.querySelector('video.html5-main-video');
        if (video) beginPress('mouse', video);
    }, { capture: true, passive: true });

    window.addEventListener('mouseup', (e) => {
        if (e.button === 0 && press && press.type === 'mouse') release();
    }, { capture: true, passive: true });

    // If the button was released somewhere we can't see (outside the window, over another frame),
    // mouseup never arrives and the hold would stay stuck: notice it on the next movement.
    window.addEventListener('mousemove', (e) => {
        if (press && press.type === 'mouse' && e.buttons === 0) release();
    }, { capture: true, passive: true });

    window.addEventListener('keydown', (e) => {
        if (!isTyping(e) && matchesHotkey(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            setEnabled(!config.enabled, true);
            return;
        }
        if (e.key === 'Escape') closePopup();
        if (!config.enabled || !config.enableSpacebar || e.code !== 'Space' || e.repeat) return;
        if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
        if (!isWatchLike() || !spaceBelongsToPlayer(e)) return;
        const video = getVideo();
        if (video) beginPress('space', video);
    }, true);

    window.addEventListener('keyup', (e) => {
        if (e.code === 'Space' && press && press.type === 'space') release();
    }, { capture: true, passive: true });

    // ---------- Safety nets ----------
    window.addEventListener('blur', (e) => { if (e.target === window) release(); }, true);
    document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
    document.addEventListener('yt-navigate-start', () => { release(); closePopup(); setTooltipHidden(false); });
    document.addEventListener('yt-navigate-finish', () => { release(); ensureButtons(); });
    document.addEventListener('yt-page-data-updated', () => ensureButtons());

    // ---------- Settings UI ----------
    let popup = null;
    let popupTimer = 0;

    // Hide / un-hide YouTube's shared tooltip with a class of our own. We never edit its inline
    // style: YouTube hides the seek-preview thumbnail with inline display:none, and clearing that
    // would make a stale thumbnail reappear (behind the settings menu).
    let tipHidden = false;
    function setTooltipHidden(hidden) {
        tipHidden = hidden;
        document.querySelectorAll('.ytp-tooltip').forEach(tt => tt.classList.toggle('csh-hide-tip', hidden));
    }

    // Safety net: the hide must only last while the pointer is still on our button.
    // Any pointer movement elsewhere lifts it, even if the button was re-rendered or
    // never got a mouseleave, so the seek thumbnail can never stay hidden.
    window.addEventListener('pointermove', (e) => {
        if (!tipHidden) return;
        if (e.target instanceof Element && e.target.closest('.csh-btn')) return;
        setTooltipHidden(false);
    }, { capture: true, passive: true });

    function createButton() {
        const b = document.createElement('button');
        b.className = 'ytp-button csh-btn';
        b.type = 'button';
        b.setAttribute('aria-haspopup', 'true');
        b.setAttribute('aria-expanded', 'false');

        // Capture Phase Trapping:
        // We intercept all mouse/pointer events *before* YouTube's player logic sees them.
        // This guarantees YouTube doesn't swallow our clicks.
        ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'].forEach(ev => {
            b.addEventListener(ev, e => {
                e.stopImmediatePropagation(); // Beat YouTube to the punch
                if (ev === 'click') {
                    togglePopup(playerOf(b));
                    // Hide the native tooltip since we stopped propagation (mouse clicks only:
                    // a keyboard activation never shows one, and has no mouseleave to undo it)
                    if (e.detail > 0) setTooltipHidden(true);
                    // Give focus back so Space still pauses / holds the video after a mouse click.
                    if (e.detail > 0) b.blur();
                }
            }, true); // Important: Capture phase
        });

        // Undo the tooltip hide so other buttons' tooltips keep working.
        b.addEventListener('mouseleave', () => setTooltipHidden(false));
        return b;
    }

    // Make sure every real player has exactly one button, in the right place.
    // Idempotent: it only touches the DOM when something is actually missing or wrong,
    // otherwise our own edits would re-trigger the MutationObserver forever.
    // Safety valve: never re-insert our button more than a few times per second, however
    // YouTube re-renders its controls, so the two can't get into a flicker loop.
    let insertWindowStart = 0;
    let insertCount = 0;
    function takeInsertBudget() {
        const now = performance.now();
        if (now - insertWindowStart > 2000) { insertWindowStart = now; insertCount = 0; }
        return ++insertCount <= 10;
    }

    function ensureButtons() {
        document.querySelectorAll('.html5-video-player').forEach(ensureButtonIn);
        updateButtons();
    }

    function ensureButtonIn(player) {
        if (player.closest('ytd-video-preview')) return; // hover previews don't need controls

        const settings = player.querySelector('.ytp-settings-button');
        watchNativeMenu(settings);
        const rc = player.querySelector('.ytp-right-controls');
        const host = settings && settings.parentNode ? settings.parentNode : rc;
        if (!host) return;

        let b = player.querySelector('.csh-btn');
        if (!b) {
            b = createButton();
            log('created button for', player.id || player.className);
        }

        if (settings && settings.parentNode) {
            // Only insert when the button is missing from this container. We don't insist on exact
            // adjacency: if YouTube squeezes something in next to Settings, fighting it over the
            // position would make the controls flicker.
            if (b.parentNode !== settings.parentNode && takeInsertBudget()) {
                settings.parentNode.insertBefore(b, settings);
                log('inserted before settings button');
            }
        } else if (b.parentNode !== rc && takeInsertBudget()) {
            rc.prepend(b);
            log('inserted at start of .ytp-right-controls');
        }
    }

    function updateButtons() {
        const text = config.enabled ? fmt(config.holdSpeed) : '2x';
        document.querySelectorAll('.csh-btn').forEach(b => {
            if (b.textContent !== text) b.textContent = text; // only write when it changed
            b.classList.toggle('csh-off', !config.enabled);
            if (b.hasAttribute('title')) b.removeAttribute('title');
            if (b.getAttribute('aria-label') !== BTN_LABEL) b.setAttribute('aria-label', BTN_LABEL);
        });
    }

    function setExpanded(open) {
        document.querySelectorAll('.csh-btn').forEach(b => b.setAttribute('aria-expanded', open ? 'true' : 'false'));
    }

    function checkbox(key, label) {
        return h('label', null, [
            h('input', { type: 'checkbox', dataset: { k: key } }),
            document.createTextNode(label)
        ]);
    }

    function buildPopup() {
        popup = h('div', { className: 'csh-popup' }, [
            h('div', { className: 'csh-panel-menu' }, [
                h('div', { className: 'csh-title', text: 'Hold speed' }),
                h('div', { className: 'csh-seg' }, [
                    h('button', { dataset: { act: 'mode', v: 'custom' }, text: 'Custom' }),
                    h('button', { dataset: { act: 'mode', v: 'native' }, text: 'Native (2x)' }),
                ]),
                h('div', { className: 'csh-sec' }, [
                    h('div', { className: 'csh-val' }),
                    h('input', { type: 'range', min: '0.25', max: '4', step: '0.05' }),
                    h('div', { className: 'csh-chips' },
                        PRESETS.map(p => h('button', { dataset: { act: 'preset', v: String(p) }, text: p + 'x' }))),
                    checkbox('enableMouse', 'Hold with mouse'),
                    checkbox('enableSpacebar', 'Hold with spacebar'),
                ]),
                h('div', { className: 'csh-hint', text: `${config.toggleHotkey} switches Custom / Native instantly` }),
            ])
        ]);

        // Keep presses, scrolls, keys and double-clicks inside the popup from reaching the player
        // (otherwise a double-click on a chip toggles fullscreen, a long press triggers the hold, etc.).
        ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu', 'wheel', 'keydown', 'keyup']
            .forEach(ev => popup.addEventListener(ev, e => e.stopPropagation(), true));
        // Clicks: our handler below runs first (capture), then this stops them bubbling to the player.
        popup.addEventListener('click', e => e.stopPropagation());

        popup.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-act]');
            if (!btn) return;
            if (btn.dataset.act === 'mode') setEnabled(btn.dataset.v === 'custom', false);
            if (btn.dataset.act === 'preset') setSpeed(parseFloat(btn.dataset.v));
            btn.blur(); // otherwise a later Space press would "click" this button again
        }, true);

        const range = popup.querySelector('input[type=range]');
        range.addEventListener('input', e => setSpeed(parseFloat(e.target.value)));
        range.addEventListener('change', e => e.target.blur());

        popup.querySelectorAll('input[type=checkbox]').forEach(cb => cb.addEventListener('change', (e) => {
            const k = e.target.dataset.k;
            config[k] = e.target.checked;
            save(k);
            e.target.blur();
        }));
    }

    function syncPopup() {
        if (!popup) return;
        popup.querySelectorAll('[data-act=mode]').forEach(b =>
            b.classList.toggle('on', (b.dataset.v === 'custom') === config.enabled));
        popup.querySelector('.csh-sec').classList.toggle('dis', !config.enabled);
        popup.querySelector('.csh-val').textContent = fmt(config.holdSpeed);
        popup.querySelector('input[type=range]').value = config.holdSpeed;
        popup.querySelectorAll('[data-act=preset]').forEach(b =>
            b.classList.toggle('on', Math.abs(parseFloat(b.dataset.v) - config.holdSpeed) < 0.001));
        popup.querySelectorAll('input[type=checkbox]').forEach(cb => (cb.checked = !!config[cb.dataset.k]));
    }

    function closeNativeMenu(player) {
        const open = player.querySelector('.ytp-settings-button[aria-expanded="true"], .ytp-subtitles-button[aria-expanded="true"]');
        if (open) open.click();
    }

    // When the native settings menu opens by any route, close ours.
    const watchedSettings = new WeakSet();
    function watchNativeMenu(settings) {
        if (!settings || watchedSettings.has(settings)) return;
        watchedSettings.add(settings);
        new MutationObserver(() => {
            if (settings.getAttribute('aria-expanded') === 'true') closePopup();
        }).observe(settings, { attributes: true, attributeFilter: ['aria-expanded'] });
    }

    // Copy the look of YouTube's own settings menu (background colour + blur) so the panel
    // always matches it, even if YouTube changes the colour. A hidden menu still has computed styles.
    function applyNativeLook(player) {
        if (!popup) return;
        const src = player.querySelector('.ytp-settings-menu:not(.csh-popup)') ||
            player.querySelector('.ytp-popup:not(.csh-popup)');
        if (!src) return; // not created yet: keep the fallback look
        const cs = getComputedStyle(src);
        const bg = cs.backgroundColor;
        const transparent = !bg || bg === 'transparent' || /^rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)$/.test(bg);
        if (!transparent) popup.style.setProperty('--csh-bg', bg);
        const blur = cs.backdropFilter || cs.webkitBackdropFilter;
        if (blur && blur !== 'none') popup.style.setProperty('--csh-blur', blur);
    }

    function togglePopup(player) {
        if (!player) return;
        if (!popup) buildPopup();

        // Clicking our button while our popup is open in this same player closes it.
        if (popup.classList.contains('csh-open') && popup.parentNode === player) {
            closePopup();
            return;
        }

        // Ensures mutual exclusivity with the native menus before opening.
        closeNativeMenu(player);

        clearTimeout(popupTimer);
        if (popup.parentNode !== player) player.appendChild(popup);
        applyNativeLook(player);
        syncPopup();
        popup.style.display = 'block';
        void popup.offsetWidth; // force reflow so the opacity transition runs
        popup.classList.add('csh-open');
        setExpanded(true);
        log('popup opened');
    }

    function closePopup() {
        if (popup && popup.classList.contains('csh-open')) {
            popup.classList.remove('csh-open');
            setExpanded(false);
            clearTimeout(popupTimer);
            popupTimer = setTimeout(() => {
                if (popup && !popup.classList.contains('csh-open')) {
                    popup.style.display = 'none';
                }
            }, 150);
        }
    }

    window.addEventListener('click', (e) => {
        const isOpen = popup && popup.classList.contains('csh-open');
        if (!isOpen) return;

        const t = e.target;
        if (!(t instanceof Element)) return;

        if (popup.contains(t) || t.closest('.csh-btn')) return;

        closePopup();
    }, { capture: true });

    // ---------- State changes (single source of truth) ----------
    function refreshAll(key) {
        save(key);
        updateButtons();
        syncPopup();
    }

    function setEnabled(value, toast) {
        release();
        config.enabled = value;
        refreshAll('enabled');
        if (toast) showToast(`Custom hold speed: ${config.enabled ? 'ON (' + fmt(config.holdSpeed) + ')' : 'OFF (native)'}`);
    }

    function setSpeed(n) {
        if (!(n >= 0.1 && n <= 16)) return;
        config.holdSpeed = Number(n.toFixed(2));
        refreshAll('holdSpeed');
    }

    // ---------- SPA observer ----------
    function startObserver() {
        let queued = false;
        new MutationObserver((muts) => {
            if (queued) return;
            // Ignore changes that happened entirely inside our own elements.
            if (muts.every(m => m.target.nodeType === 1 && m.target.closest(OURS))) return;
            queued = true;
            requestAnimationFrame(() => { queued = false; ensureButtons(); });
        }).observe(document.documentElement, { childList: true, subtree: true });
        ensureButtons();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
    else startObserver();
})();