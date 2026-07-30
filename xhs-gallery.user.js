// ==UserScript==
// @name         红书画廊 · 原图下载
// @namespace    https://github.com/Fucose/xhs-gallery
// @version      1.3.9
// @description  小红书图片画廊浏览 · 原图下载(WebP/JPEG) · 打包ZIP · 规范命名 · 状态记忆
// @author       fucose
// @homepageURL  https://github.com/Fucose/xhs-gallery
// @supportURL   https://github.com/Fucose/xhs-gallery/issues
// @updateURL    https://raw.githubusercontent.com/Fucose/xhs-gallery/main/xhs-gallery.user.js
// @downloadURL  https://raw.githubusercontent.com/Fucose/xhs-gallery/main/xhs-gallery.user.js
// @match        https://www.xiaohongshu.com/*
// @match        https://www.rednote.com/*
// @run-at       document-start
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @connect      sns-webpic-qc.xhscdn.com
// @connect      sns-web-i10.rednotecdn.com
// @connect      sns-img-bd.xhscdn.com
// @connect      sns-img-hw.xhscdn.com
// @connect      sns-img-qc.xhscdn.com
// @connect      ci.xiaohongshu.com
// @connect      *
// @license      MIT
// ==/UserScript==

(function () {
    'use strict';

    var P = 'xhs-img-dl';
    var RED = '#ff2442';
    var RED_DARK = '#e0203a';
    var GREEN = 'linear-gradient(135deg,#00b09b 0%,#96c93d 100%)';
    var DEFAULTS = { downloadMode: 'direct', imageFormat: 'webp', stateMemory: true, downloadInterval: 200, gallerySize: 'medium', autoSize: true, autoGallery: false };
    var W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;

    // Icons borrowed from RedNote 小红书浏览助手
    var SVG = {
        grid: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/></svg>',
        download: '<svg width="14" height="14" viewBox="0 0 14 14"><path fill="currentColor" fill-rule="evenodd" d="M7 14A7 7 0 1 0 7 0a7 7 0 0 0 0 14m3.146-5.69l-2.793 2.793a.5.5 0 0 1-.707 0L3.854 8.31a.5.5 0 0 1 .353-.853H6V3.75a1 1 0 0 1 2 0v3.707h1.793a.5.5 0 0 1 .353.853" clip-rule="evenodd"/></svg>',
        check: '<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
        close: '<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
        chevL: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>',
        chevR: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>',
        ellipsis: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>',
    };

    var _tt, _lastAutoUrl = null, _repositionRetryTimer = null, _repositionRetryCount = 0;
    var MAX_REPOSITION_RETRIES = 30;
    function tt() {
        if (_tt) return _tt;
        if (W.trustedTypes && W.trustedTypes.createPolicy) {
            try { _tt = W.trustedTypes.createPolicy(P, { createHTML: function(s){return s;} }); }
            catch (_) { _tt = { createHTML: function(s){return s;} }; }
        } else { _tt = { createHTML: function(s){return s;} }; }
        return _tt;
    }
    function setHTML(el, str) { el.innerHTML = tt().createHTML(str); }
    function sleep(ms) { return new Promise(function(r){setTimeout(r,ms);}); }
    function isDetailPage() { return /\/(?:explore|discovery\/item)\//.test(location.href); }
    // ===== API Interception =====
    var noteCache = new Map();
    var noteWaiters = new Map();

    function isTargetApi(url) {
        return url.indexOf('/api/sns/web/v1/feed') !== -1 || url.indexOf('/api/sns/web/v1/note/detail') !== -1
            || url.indexOf('/api/sns/web/v1/homefeed') !== -1 || url.indexOf('/api/sns/web/v1/search/notes') !== -1
            || url.indexOf('/api/sns/web/v1/user_posted') !== -1 || url.indexOf('/api/sns/web/v1/note/') !== -1;
    }

    function setupInterception() {
        var origFetch = W.fetch;
        if (origFetch) {
            W.fetch = async function () {
                var resp = await origFetch.apply(this, arguments);
                try {
                    var url = arguments[0] instanceof Request ? arguments[0].url : String(arguments[0]);
                    if (isTargetApi(url)) {
                        resp.clone().json().then(extractNotesFromApi).catch(function(){});
                    }
                } catch (_) {}
                return resp;
            };
        }
        var origOpen = W.XMLHttpRequest.prototype.open;
        W.XMLHttpRequest.prototype.open = function (method, url) {
            this.addEventListener('load', function () {
                if (typeof url === 'string' && isTargetApi(url)) {
                    try { extractNotesFromApi(JSON.parse(this.responseText)); } catch (_) {}
                }
            });
            return origOpen.apply(this, arguments);
        };
    }

    function extractNotesFromApi(data) {
        if (!data || !data.data) return;
        var items = data.data.items;
        if (!items) {
            if (data.data.note_id || data.data.noteId || data.data.id) {
                var n = normalizeNote(data.data);
                if (n) { noteCache.set(n.noteId, n); var w = noteWaiters.get(n.noteId); if (w) { clearTimeout(w.timer); w.resolve(n); noteWaiters.delete(n.noteId); } }
                return;
            }
            if (Array.isArray(data.data)) { items = data.data; }
            else return;
        }
        items.forEach(function (item) {
            var note = item.note_card || item.noteCard || item.note || item;
            var n = normalizeNote(note);
            if (n) {
                noteCache.set(n.noteId, n);
                var w = noteWaiters.get(n.noteId);
                if (w) { clearTimeout(w.timer); w.resolve(n); noteWaiters.delete(n.noteId); }
            }
        });
    }

    function normalizeNote(raw) {
        var note = raw.note_card || raw.noteCard || raw;
        var noteId = note.noteId || note.note_id || note.id || raw.noteId || raw.note_id || raw.id;
        if (!noteId) return null;
        var user = note.user || raw.user || {};
        return {
            noteId: noteId,
            nickname: user.nickName || user.nickname || user.name || '未知作者',
            userId: user.userId || user.user_id || '',
            images: (note.imageList || note.image_list || note.images_list || []).map(resolveImage).filter(Boolean)
        };
    }

    function resolveImage(item) {
        var url = item.url_default || item.urlDefault || item.url || '';
        if (url && !/webp/i.test(url)) {
            var info = item.info_list || item.infoList || [];
            var wb = info.find(function (i) { return i.imageScene === 'WB_DFT' || i.imageScene === 'CRD_WM_WEBP'; });
            if (wb && wb.url) url = wb.url;
        }
        if (!url) return null;
        try { url = new URL(url, 'https://sns-webpic-qc.xhscdn.com').href; } catch (_) {}
        return { url: url };
    }

    function getNoteIdFromUrl(url) {
        var m = (url || location.href).match(/\/(?:explore|discovery\/item)\/([a-zA-Z0-9_-]+)/);
        return m ? m[1] : null;
    }

    function getCurrentNote() {
        var noteId = getNoteIdFromUrl();
        if (!noteId) return null;
        if (noteCache.has(noteId)) return noteCache.get(noteId);
        try {
            var state = W.__INITIAL_STATE__;
            if (state) {
                if (state.noteData && state.noteData.data && state.noteData.data.noteData) {
                    return normalizeNote(state.noteData.data.noteData);
                }
                if (state.note && state.note.noteDetailMap) {
                    var entry = state.note.noteDetailMap[noteId];
                    if (entry) {
                        var n = entry.note || entry;
                        if (n && (n.imageList || n.image_list)) return normalizeNote(n);
                    }
                    if (state.note.firstNoteId) {
                        var fe = state.note.noteDetailMap[state.note.firstNoteId];
                        if (fe) {
                            var fn = fe.note || fe;
                            if (fn && (fn.imageList || fn.image_list)) return normalizeNote(fn);
                        }
                    }
                    var keys = Object.keys(state.note.noteDetailMap);
                    if (keys.length > 0) {
                        var first = state.note.noteDetailMap[keys[0]];
                        if (first) {
                            var fn2 = first.note || first;
                            if (fn2 && (fn2.imageList || fn2.image_list)) return normalizeNote(fn2);
                        }
                    }
                }
            }
            var html = document.documentElement.outerHTML;
            var isMatch = html.match(/__INITIAL_STATE__\s*=\s*({[\s\S]*?})\s*<\/script>/);
            if (!isMatch) {
                isMatch = html.match(/__INITIAL_STATE__\s*=\s*JSON\.parse\(decodeURIComponent\("([^"]+)"\)\)/);
                if (isMatch && isMatch[1]) {
                    try { isMatch = [null, decodeURIComponent(isMatch[1])]; } catch (_) { isMatch = null; }
                }
            }
            if (isMatch && isMatch[1]) {
                try {
                    var parsed = JSON.parse(isMatch[1].replace(/undefined/g, 'null'));
                    if (parsed.note && parsed.note.noteDetailMap) {
                        var e2 = parsed.note.noteDetailMap[parsed.note.firstNoteId] || parsed.note.noteDetailMap[noteId];
                        if (!e2) { var ks = Object.keys(parsed.note.noteDetailMap); if (ks.length) e2 = parsed.note.noteDetailMap[ks[0]]; }
                        if (e2) {
                            var pn = e2.note || e2;
                            if (pn && (pn.imageList || pn.image_list)) return normalizeNote(pn);
                        }
                    }
                } catch (_) {}
            }
        } catch (_) {}
        return null;
    }

    function waitForNoteData(noteId, timeout) {
        return new Promise(function (resolve, reject) {
            if (noteCache.has(noteId)) { resolve(noteCache.get(noteId)); return; }
            var timer = setTimeout(function () { noteWaiters.delete(noteId); reject(new Error('timeout')); }, timeout || 12000);
            noteWaiters.set(noteId, { resolve: resolve, timer: timer });
        });
    }

    function safeFileName(name) {
        return name.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, '')
            .replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim().substring(0, 20) || '未知作者';
    }
    function buildBaseName(n) { return safeFileName(n.nickname) + '_' + n.userId + '_' + n.noteId; }
    function buildFileName(n, i) { return buildBaseName(n) + '_' + String(i + 1).padStart(2, '0') + (getSetting('imageFormat') === 'jpeg' ? '.jpeg' : '.webp'); }

    function getSetting(key) { return GM_getValue(P + '_' + key, DEFAULTS[key]); }
    function setSetting(key, val) { GM_setValue(P + '_' + key, val); }
    function isDownloaded(id) { return getSetting('stateMemory') && GM_getValue(P + '_dl_' + id, false); }
    function markDownloaded(id) { if (getSetting('stateMemory')) GM_setValue(P + '_dl_' + id, true); }
    function clearAllMemory() { GM_listValues().forEach(function(k){ if (k.indexOf(P+'_dl_')===0) GM_deleteValue(k); }); }

    // ===== CSS =====
    function injectStyles() {
        GM_addStyle([
'.'+P+'-stack{position:fixed;right:20px;bottom:20px;display:flex;flex-direction:column;gap:16px;z-index:100}',
'.'+P+'-btn{position:relative;width:46px;height:46px;border-radius:50%;background:'+RED+';color:#fff;border:none;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px rgba(255,36,66,.35);transition:all .2s ease;flex-shrink:0}',
'.'+P+'-btn:hover{background:'+RED_DARK+';transform:scale(1.08);box-shadow:0 6px 16px rgba(255,36,66,.45)}',
'.'+P+'-btn:active{transform:scale(.95)}',
'.'+P+'-btn:disabled{opacity:.5;cursor:wait}',
'.'+P+'-btn.downloaded{background:'+GREEN+';box-shadow:0 4px 12px rgba(0,176,155,.35)}',
'.'+P+'-btn.downloaded:hover{box-shadow:0 6px 16px rgba(0,176,155,.45)}',
'.'+P+'-btn svg{width:20px;height:20px;pointer-events:none}',
'.'+P+'-badge{position:absolute;top:-5px;right:-5px;background:#fff;color:'+RED+';font-size:10px;font-weight:700;min-width:18px;height:18px;line-height:18px;border-radius:9px;text-align:center;padding:0 4px;box-shadow:0 1px 4px rgba(0,0,0,.2);pointer-events:none;font-family:sans-serif}',
'.'+P+'-btn.downloaded .'+P+'-badge{display:none}',
'.'+P+'-overlay{position:fixed;inset:0;background:rgba(0,0,0,.32);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);display:flex;justify-content:center;align-items:center;z-index:10000000;animation:'+P+'-fade .25s ease}',
'.'+P+'-modal{background:#fff;border-radius:16px;width:92vw;max-width:1400px;max-height:94vh;box-shadow:0 10px 40px rgba(0,0,0,.25);overflow:hidden;animation:'+P+'-scale .25s ease;display:flex;flex-direction:column}',
'.'+P+'-modal-sm{width:380px;max-width:95vw}',
'.'+P+'-m-header{padding:16px 20px;border-bottom:1px solid #f0f0f0;text-align:center;font-size:16px;font-weight:600;color:#212121}',
'.'+P+'-m-body{flex:1;padding:16px 20px;overflow-y:auto}',
'.'+P+'-m-footer{padding:12px 20px;border-top:1px solid #f0f0f0;display:flex;justify-content:flex-end;gap:10px;flex-wrap:wrap}',
'.'+P+'-grid{display:grid;gap:16px}',
'.'+P+'-grid-item{position:relative;border-radius:8px;overflow:hidden;cursor:pointer;border:2px solid transparent;aspect-ratio:3/4;background:conic-gradient(#eee 25%,transparent 0 50%,#eee 0 75%,transparent 0)0 0/16px 16px #fafafa;transition:border-color .15s}',
'.'+P+'-grid-item.selected{border-color:'+RED+'}',
'.'+P+'-grid-item img{width:100%;height:100%;object-fit:cover;display:block}',
'.'+P+'-grid-check{position:absolute;top:6px;right:6px;width:22px;height:22px;border-radius:50%;background:rgba(255,255,255,.85);border:1.5px solid #ccc;display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:2;transition:all .15s}',
'.'+P+'-grid-check.checked{background:'+RED+';border-color:'+RED+';color:#fff}',
'.'+P+'-grid-check svg{display:none}',
'.'+P+'-grid-check.checked svg{display:block}',
'.'+P+'-lightbox{position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;z-index:10000001;animation:'+P+'-fade .2s ease}',
'.'+P+'-lightbox img{max-width:95vw;max-height:95vh;object-fit:contain;border-radius:4px}',
'.'+P+'-lb-close,.'+P+'-lb-nav{position:absolute;border:none;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .2s;border-radius:50%;background:rgba(255,255,255,.12)}',
'.'+P+'-lb-close:hover,.'+P+'-lb-nav:hover{background:rgba(255,255,255,.25)}',
'.'+P+'-lb-close{top:20px;right:20px;width:40px;height:40px}',
'.'+P+'-lb-nav{top:50%;transform:translateY(-50%);width:48px;height:48px}',
'.'+P+'-lb-prev{left:24px}',
'.'+P+'-lb-next{right:24px}',
'.'+P+'-lb-counter{position:absolute;bottom:24px;right:24px;background:rgba(0,0,0,.5);color:#fff;padding:4px 12px;border-radius:12px;font-size:13px;font-family:sans-serif}',
'.'+P+'-s-row{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid #f5f5f5;gap:16px}',
'.'+P+'-s-row:last-child{border-bottom:none}',
'.'+P+'-s-label{font-size:14px;color:#333;font-weight:500}',
'.'+P+'-s-desc{font-size:12px;color:#999;margin-top:2px}',
'.'+P+'-input-num{width:70px;padding:4px 8px;border:1px solid #ddd;border-radius:6px;font-size:13px;text-align:center}',
'.'+P+'-seg{display:flex;background:#f0f0f0;border-radius:8px;padding:2px;gap:2px}',
'.'+P+'-seg button{border:none;background:transparent;padding:5px 12px;border-radius:6px;font-size:13px;cursor:pointer;color:#666;transition:all .15s;white-space:nowrap}',
'.'+P+'-seg button.active{background:#fff;color:'+RED+';box-shadow:0 1px 3px rgba(0,0,0,.1);font-weight:500}',
'.'+P+'-toggle{position:relative;display:inline-block;width:40px;height:22px;flex-shrink:0}',
'.'+P+'-toggle input{opacity:0;width:0;height:0}',
'.'+P+'-slider{position:absolute;cursor:pointer;inset:0;background:#ccc;transition:.3s;border-radius:22px}',
'.'+P+'-slider:before{content:"";position:absolute;height:16px;width:16px;left:3px;bottom:3px;background:#fff;transition:.3s;border-radius:50%}',
'.'+P+'-toggle input:checked+.'+P+'-slider{background:'+RED+'}',
'.'+P+'-toggle input:checked+.'+P+'-slider:before{transform:translateX(18px)}',
'.'+P+'-btn-p{background:'+RED+';color:#fff;border:none;padding:8px 20px;border-radius:20px;font-size:14px;font-weight:500;cursor:pointer;transition:background .2s}',
'.'+P+'-btn-p:hover{background:'+RED_DARK+'}',
'.'+P+'-btn-p:disabled{opacity:.5;cursor:wait}',
'.'+P+'-btn-s{background:#f0f0f0;color:#666;border:none;padding:8px 20px;border-radius:20px;font-size:14px;font-weight:500;cursor:pointer;transition:background .2s}',
'.'+P+'-btn-s:hover{background:#e0e0e0}',
'.'+P+'-toast{position:fixed;top:40px;left:50%;transform:translateX(-50%);background:'+RED+';color:#fff;padding:10px 20px;border-radius:13px;font-size:14px;font-weight:500;z-index:10000002;box-shadow:0 4px 16px rgba(0,0,0,.2);opacity:0;transition:opacity .25s ease;pointer-events:none;white-space:nowrap;font-family:sans-serif;max-width:90vw}',
'@'+'keyframes '+P+'-fade{from{opacity:0}to{opacity:1}}',
'@'+'keyframes '+P+'-scale{from{transform:scale(.95);opacity:0}to{transform:scale(1);opacity:1}}',
        ].join('\n'));
    }

    // ===== Toast =====
    var toastTimer = null;
    function showToast(msg) {
        var el = document.getElementById(P + '-toast');
        if (!el) { el = document.createElement('div'); el.id = P + '-toast'; el.className = P + '-toast'; document.body.appendChild(el); }
        el.textContent = msg;
        el.style.opacity = '1';
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.style.opacity = '0'; }, 2000);
    }

    // ===== Download =====
    function convertToJpegUrl(webpUrl) {
        // Extract image key from CDN URL; build ci.xiaohongshu.com imageView2 JPEG URL.
        // Patterns verified against XHS-Downloader 2.4.0 generateImageUrl.
        var patterns = [
            /https?:\/\/sns-webpic-qc\.xhscdn\.com\/\d+\/[0-9a-z]+\/(\S+)!/,
            /https?:\/\/sns-web-i10\.rednotecdn\.com\/\d+\/[0-9a-z]+\/(\S+)!/,
        ];
        for (var i = 0; i < patterns.length; i++) {
            var m = webpUrl.match(patterns[i]);
            if (m && m[1]) return 'https://ci.xiaohongshu.com/' + m[1] + '?imageView2/format/jpeg';
        }
        return webpUrl;
    }

    function fetchImage(url) {
        var TIMEOUT = 15000;
        var controller = new AbortController();
        var timer = setTimeout(function () { controller.abort(); }, TIMEOUT);
        return fetch(url, { signal: controller.signal, referrerPolicy: 'no-referrer',
            headers: { 'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8' }
        }).then(function (r) {
            clearTimeout(timer);
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.blob();
        }).catch(function (e) {
            clearTimeout(timer);
            if (e && e.name === 'AbortError') throw new Error('timeout');
            // GM_xmlhttpRequest fallback
            return new Promise(function (resolve, reject) {
                GM_xmlhttpRequest({ method: 'GET', url: url, responseType: 'blob', timeout: TIMEOUT,
                    headers: { 'Referer': 'https://www.xiaohongshu.com/', 'accept': 'image/avif,image/webp,image/apng,*/*;q=0.8' },
                    onload: function (r) { if (r.status >= 200 && r.status < 300) resolve(r.response); else reject(new Error('HTTP ' + r.status)); },
                    onerror: function () { reject(new Error('network')); },
                    ontimeout: function () { reject(new Error('timeout')); }
                });
            });
        });
    }

    function triggerDownload(filename, blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    }

    async function downloadImages(note, selectedIndices, onProgress) {
        var mode = getSetting('downloadMode');
        var interval = getSetting('downloadInterval');
        var format = getSetting('imageFormat');
        var indices = selectedIndices || note.images.map(function (_, i) { return i; });
        if (!indices.length) { showToast('没有可下载的图片'); return 0; }

        var urls = indices.map(function (idx) {
            var u = note.images[idx].url;
            return format === 'jpeg' ? convertToJpegUrl(u) : u;
        });

        var fetchDone = 0;
        var fetched = await Promise.all(urls.map(function (url, i) {
            return fetchImage(url).then(function (blob) {
                fetchDone++;
                if (onProgress) onProgress(fetchDone, urls.length);
                return { blob: blob, idx: indices[i] };
            }).catch(function (e) { console.error('[' + P + '] fetch failed:', url, e); fetchDone++; if (onProgress) onProgress(fetchDone, urls.length); return null; });
        }));
        var valid = fetched.filter(Boolean);
        if (!valid.length) { showToast('图片获取失败'); return 0; }

        if (mode === 'zip') {
            if (typeof JSZip !== 'undefined') {
                try {
                    var zip = new JSZip();
                    valid.forEach(function (f) { zip.file(buildFileName(note, f.idx), f.blob); });
                    if (onProgress) onProgress(valid.length, valid.length); // show "packaged, about to download"
                    var content = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
                    triggerDownload(buildBaseName(note) + '.zip', content);
                    return valid.length;
                } catch (e) {
                    console.error('[' + P + '] zip error, falling back to direct:', e);
                    showToast('打包失败，已切换为直接下载');
                }
            } else {
                showToast('JSZip 未加载，使用直接下载');
            }
        }

        for (var i = 0; i < valid.length; i++) {
            triggerDownload(buildFileName(note, valid[i].idx), valid[i].blob);
            if (onProgress) onProgress(i + 1, valid.length);
            if (i < valid.length - 1) await sleep(interval);
        }
        return valid.length;
    }

    // ===== Gallery =====
    function openGallery(note) {
        if (document.getElementById(P + '-gallery')) return;
        var urls = note.images.map(function (i) { return i.url; });
        var overlay = document.createElement('div');
        overlay.id = P + '-gallery'; overlay.className = P + '-overlay';
        var modal = document.createElement('div'); modal.className = P + '-modal';
        var header = document.createElement('div'); header.className = P + '-m-header'; header.textContent = '图片浏览 · ' + note.images.length + ' 张';
        var body = document.createElement('div'); body.className = P + '-m-body';
        var grid = document.createElement('div'); grid.className = P + '-grid';
        var sizes = { small: 150, medium: 200, large: 260 };
        var colSize;
        if (getSetting('autoSize')) {
            var n = note.images.length;
            if (n <= 8) colSize = sizes.large;
            else if (n <= 18) colSize = sizes.medium;
            else colSize = sizes.small;
        } else {
            colSize = sizes[getSetting('gallerySize')] || sizes.medium;
        }
        grid.style.gridTemplateColumns = 'repeat(auto-fill, minmax(' + colSize + 'px, 1fr))';
        var checked = new Set(note.images.map(function (_, i) { return i; }));
        note.images.forEach(function (img, idx) {
            var item = document.createElement('div'); item.className = P + '-grid-item selected';
            var im = document.createElement('img'); im.src = img.url; im.loading = 'lazy';
            var chk = document.createElement('div'); chk.className = P + '-grid-check checked'; setHTML(chk, SVG.check);
            chk.addEventListener('click', function (e) {
                e.stopPropagation();
                if (checked.has(idx)) { checked.delete(idx); chk.classList.remove('checked'); item.classList.remove('selected'); }
                else { checked.add(idx); chk.classList.add('checked'); item.classList.add('selected'); }
            });
            item.addEventListener('click', function () { openLightbox(urls, idx); });
            item.appendChild(im); item.appendChild(chk); grid.appendChild(item);
        });
        body.appendChild(grid);
        var footer = document.createElement('div'); footer.className = P + '-m-footer';
        var mkBtn = function (text, cls, fn) { var b = document.createElement('button'); b.className = cls; b.textContent = text; b.addEventListener('click', fn); return b; };
        footer.appendChild(mkBtn('全选', P + '-btn-s', function () {
            grid.querySelectorAll('.' + P + '-grid-item').forEach(function (it, i) { checked.add(i); it.classList.add('selected'); it.querySelector('.' + P + '-grid-check').classList.add('checked'); });
        }));
        footer.appendChild(mkBtn('全不选', P + '-btn-s', function () {
            grid.querySelectorAll('.' + P + '-grid-item').forEach(function (it, i) { checked.delete(i); it.classList.remove('selected'); it.querySelector('.' + P + '-grid-check').classList.remove('checked'); });
        }));
        var dlBtn = mkBtn('下载选中', P + '-btn-p', function () {
            var idxs = Array.from(checked).sort(function (a, b) { return a - b; });
            if (!idxs.length) { showToast('请至少选择一张图片'); return; }
            dlBtn.disabled = true; dlBtn.textContent = '正在下载..(0/' + idxs.length + ')';
            downloadImages(note, idxs, function (done, total) { dlBtn.textContent = '正在下载..(' + done + '/' + total + ')'; }).then(function (n) {
                showToast('已下载 ' + n + ' 张图片');
                if (n > 0) { markDownloaded(note.noteId); updateIconStack(); }
            }).catch(function () { showToast('下载失败'); }).then(function () { dlBtn.disabled = false; dlBtn.textContent = '下载选中'; });
        });
        footer.appendChild(dlBtn);
        footer.appendChild(mkBtn('关闭', P + '-btn-s', function () { closeGallery(false); }));
        modal.appendChild(header); modal.appendChild(body); modal.appendChild(footer);
        overlay.appendChild(modal);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) closeGallery(true); });
        document.body.appendChild(overlay);
    }
    function closeGallery(alsoCloseDetail) {
        var el = document.getElementById(P + '-gallery'); if (el) el.remove();
        if (alsoCloseDetail) {
            var closeBtn = document.querySelector('.close-circle .close-mask-dark');
            if (closeBtn) { closeBtn.click(); } else { history.back(); }
        }
    }

    // ===== Lightbox =====
    var _lbKey = null;
    function openLightbox(urls, start) {
        if (document.getElementById(P + '-lightbox')) return;
        var cur = start;
        var lb = document.createElement('div'); lb.id = P + '-lightbox'; lb.className = P + '-lightbox';
        var img = document.createElement('img'); img.src = urls[cur];
        var counter = document.createElement('div'); counter.className = P + '-lb-counter'; counter.textContent = (cur + 1) + ' / ' + urls.length;
        var closeBtn = document.createElement('button'); closeBtn.className = P + '-lb-close'; setHTML(closeBtn, SVG.close);
        closeBtn.addEventListener('click', closeLightbox);
        var nav = function (d) { cur = (cur + d + urls.length) % urls.length; img.src = urls[cur]; counter.textContent = (cur + 1) + ' / ' + urls.length; };
        if (urls.length > 1) {
            var prev = document.createElement('button'); prev.className = P + '-lb-nav ' + P + '-lb-prev'; setHTML(prev, SVG.chevL);
            prev.addEventListener('click', function (e) { e.stopPropagation(); nav(-1); });
            var next = document.createElement('button'); next.className = P + '-lb-nav ' + P + '-lb-next'; setHTML(next, SVG.chevR);
            next.addEventListener('click', function (e) { e.stopPropagation(); nav(1); });
            lb.appendChild(prev); lb.appendChild(next);
            var wheelLock = 0;
            lb.addEventListener('wheel', function (e) {
                e.preventDefault();
                if (Date.now() - wheelLock < 350) return;
                wheelLock = Date.now();
                nav(e.deltaY > 0 ? 1 : -1);
            }, { passive: false });
        }
        _lbKey = function (e) {
            if (e.key === 'ArrowLeft' && urls.length > 1) nav(-1);
            else if (e.key === 'ArrowRight' && urls.length > 1) nav(1);
        };
        document.addEventListener('keydown', _lbKey);
        lb.addEventListener('click', function (e) { if (e.target === lb) closeLightbox(); });
        lb.appendChild(img); lb.appendChild(closeBtn); lb.appendChild(counter);
        document.body.appendChild(lb);
    }
    function closeLightbox() {
        var el = document.getElementById(P + '-lightbox'); if (el) el.remove();
        if (_lbKey) { document.removeEventListener('keydown', _lbKey); _lbKey = null; }
    }

    // ===== Settings Panel =====
    function openSettings() {
        if (document.getElementById(P + '-settings')) return;
        var overlay = document.createElement('div'); overlay.id = P + '-settings'; overlay.className = P + '-overlay';
        var modal = document.createElement('div'); modal.className = P + '-modal ' + P + '-modal-sm';
        var header = document.createElement('div'); header.className = P + '-m-header'; header.textContent = '设置';
        var body = document.createElement('div'); body.className = P + '-m-body';
        var row = function (html, ctrl) { var r = document.createElement('div'); r.className = P + '-s-row'; var l = document.createElement('div'); setHTML(l, html); r.appendChild(l); r.appendChild(ctrl); return r; };
        var seg = document.createElement('div'); seg.className = P + '-seg';
        ['直接下载', '打包ZIP'].forEach(function (opt, i) {
            var b = document.createElement('button'); b.textContent = opt;
            if ((getSetting('downloadMode') === 'zip') === (i === 1)) b.classList.add('active');
            b.addEventListener('click', function () { seg.querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); }); b.classList.add('active'); setSetting('downloadMode', i === 1 ? 'zip' : 'direct'); });
            seg.appendChild(b);
        });
        body.appendChild(row('<div class="' + P + '-s-label">下载方式</div><div class="' + P + '-s-desc">直接下载即下即看，打包ZIP需解压</div>', seg));
        var fmtSeg = document.createElement('div'); fmtSeg.className = P + '-seg';
        [{ label: 'WebP', val: 'webp' }, { label: 'JPEG', val: 'jpeg' }].forEach(function (opt) {
            var b = document.createElement('button'); b.textContent = opt.label;
            if (getSetting('imageFormat') === opt.val) b.classList.add('active');
            b.addEventListener('click', function () { fmtSeg.querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); }); b.classList.add('active'); setSetting('imageFormat', opt.val); });
            fmtSeg.appendChild(b);
        });
        body.appendChild(row('<div class="' + P + '-s-label">图片格式</div><div class="' + P + '-s-desc">WebP 画质无损体积小；JPEG 兼容性更好</div>', fmtSeg));
        var tog = document.createElement('label'); tog.className = P + '-toggle';
        var tIn = document.createElement('input'); tIn.type = 'checkbox'; tIn.checked = getSetting('stateMemory');
        var tSl = document.createElement('span'); tSl.className = P + '-slider';
        tIn.addEventListener('change', function () { setSetting('stateMemory', tIn.checked); updateIconStack(); });
        tog.appendChild(tIn); tog.appendChild(tSl);
        var inp = document.createElement('input'); inp.type = 'number'; inp.className = P + '-input-num';
        inp.value = getSetting('downloadInterval'); inp.min = 0; inp.max = 2000; inp.step = 50;
        inp.addEventListener('change', function () { var v = parseInt(inp.value) || 200; v = Math.max(0, Math.min(2000, v)); inp.value = v; setSetting('downloadInterval', v); });
        body.appendChild(row('<div class="' + P + '-s-label">下载间隔</div><div class="' + P + '-s-desc">每张图保存的间隔(ms)</div>', inp));
        // Auto-open gallery
        var agTog = document.createElement('label'); agTog.className = P + '-toggle';
        var agIn = document.createElement('input'); agIn.type = 'checkbox'; agIn.checked = getSetting('autoGallery');
        var agSl = document.createElement('span'); agSl.className = P + '-slider';
        agIn.addEventListener('change', function () { setSetting('autoGallery', agIn.checked); });
        agTog.appendChild(agIn); agTog.appendChild(agSl);
        body.appendChild(row('<div class="' + P + '-s-label">自动展示画廊</div><div class="' + P + '-s-desc">进入详情页后自动弹出画廊，关闭画廊自动返回</div>', agTog));
        // Auto-size toggle
        var autoTog = document.createElement('label'); autoTog.className = P + '-toggle';
        var autoIn = document.createElement('input'); autoIn.type = 'checkbox'; autoIn.checked = getSetting('autoSize');
        var autoSl = document.createElement('span'); autoSl.className = P + '-slider';
        autoIn.addEventListener('change', function () { setSetting('autoSize', autoIn.checked); gsSeg.style.opacity = autoIn.checked ? '0.4' : '1'; gsSeg.style.pointerEvents = autoIn.checked ? 'none' : 'auto'; });
        autoTog.appendChild(autoIn); autoTog.appendChild(autoSl);
        body.appendChild(row('<div class="' + P + '-s-label">自动调整图片尺寸</div><div class="' + P + '-s-desc">根据图片数量自动选择：≤8张大图，≤18张中图，>18张小图</div>', autoTog));
        // Gallery image size (manual, only when auto is off)
        var gsSeg = document.createElement('div'); gsSeg.className = P + '-seg';
        if (!getSetting('autoSize')) { gsSeg.style.opacity = '1'; gsSeg.style.pointerEvents = 'auto'; }
        [{ label: '小', val: 'small' }, { label: '中', val: 'medium' }, { label: '大', val: 'large' }].forEach(function (opt) {
            var b = document.createElement('button'); b.textContent = opt.label;
            if (getSetting('gallerySize') === opt.val) b.classList.add('active');
            b.addEventListener('click', function () { gsSeg.querySelectorAll('button').forEach(function (x) { x.classList.remove('active'); }); b.classList.add('active'); setSetting('gallerySize', opt.val); });
            gsSeg.appendChild(b);
        });
        body.appendChild(row('<div class="' + P + '-s-label">预览图片尺寸</div><div class="' + P + '-s-desc">手动指定缩略图大小（自动调整关闭时生效）</div>', gsSeg));
        // Apply initial auto-size state
        if (getSetting('autoSize')) { gsSeg.style.opacity = '0.4'; gsSeg.style.pointerEvents = 'none'; }
        var clr = document.createElement('button'); clr.className = P + '-btn-s'; clr.style.cssText = 'font-size:12px;padding:4px 10px;'; clr.textContent = '清除';
        clr.addEventListener('click', function () {
            confirmDialog('清除下载记忆', '确定清除所有已下载记录吗？此操作不可撤销。', function () {
                clearAllMemory(); showToast('已清除所有下载记忆'); updateIconStack();
            });
        });
        var memCtrl = document.createElement('div'); memCtrl.style.cssText = 'display:flex;align-items:center;gap:12px;';
        memCtrl.appendChild(clr); memCtrl.appendChild(tog);
        body.appendChild(row('<div class="' + P + '-s-label">状态记忆</div><div class="' + P + '-s-desc">下载后标记，方便追踪</div>', memCtrl));
        var footer = document.createElement('div'); footer.className = P + '-m-footer';
        var closeBtn = document.createElement('button'); closeBtn.className = P + '-btn-p'; closeBtn.textContent = '保存';
        closeBtn.addEventListener('click', closeSettings); footer.appendChild(closeBtn);
        modal.appendChild(header); modal.appendChild(body); modal.appendChild(footer);
        overlay.appendChild(modal);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) closeSettings(); });
        document.body.appendChild(overlay);
    }
    function closeSettings() { var el = document.getElementById(P + '-settings'); if (el) el.remove(); }
    function confirmDialog(title, msg, onConfirm) {
        var overlay = document.createElement('div'); overlay.className = P + '-overlay';
        var modal = document.createElement('div'); modal.className = P + '-modal ' + P + '-modal-sm';
        modal.style.maxWidth = '360px';
        var header = document.createElement('div'); header.className = P + '-m-header'; header.textContent = title;
        var body = document.createElement('div'); body.className = P + '-m-body';
        var p = document.createElement('div'); p.style.cssText = 'text-align:center;font-size:14px;color:#555;'; p.textContent = msg;
        body.appendChild(p);
        var footer = document.createElement('div'); footer.className = P + '-m-footer'; footer.style.justifyContent = 'center';
        var cancelBtn = document.createElement('button'); cancelBtn.className = P + '-btn-s'; cancelBtn.textContent = '取消';
        cancelBtn.addEventListener('click', function () { overlay.remove(); });
        var okBtn = document.createElement('button'); okBtn.className = P + '-btn-p'; okBtn.textContent = '确定';
        okBtn.addEventListener('click', function () { overlay.remove(); if (onConfirm) onConfirm(); });
        footer.appendChild(cancelBtn); footer.appendChild(okBtn);
        modal.appendChild(header); modal.appendChild(body); modal.appendChild(footer);
        overlay.appendChild(modal);
        overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
        document.body.appendChild(overlay);
    }

    // ===== Icon Stack (detail page only: gallery + download) =====
    function createIconStack() {
        if (document.getElementById(P + '-stack')) return;
        var stack = document.createElement('div'); stack.id = P + '-stack'; stack.className = P + '-stack';
        var gridBtn = document.createElement('button'); gridBtn.id = P + '-btn-grid'; gridBtn.className = P + '-btn'; gridBtn.title = '画廊浏览'; gridBtn.style.display = 'none';
        setHTML(gridBtn, SVG.grid);
        gridBtn.addEventListener('click', function () {
            var note = getCurrentNote();
            if (!note || !note.images.length) { showToast('未找到图片，请刷新页面后重试'); return; }
            openGallery(note);
        });
        var dlBtn = document.createElement('button'); dlBtn.id = P + '-btn-dl'; dlBtn.className = P + '-btn'; dlBtn.title = '下载全部图片'; dlBtn.style.display = 'none';
        setHTML(dlBtn, SVG.download);
        dlBtn.addEventListener('click', function () { downloadCurrentNote(dlBtn); });
        var agBtn = document.createElement('button'); agBtn.id = P + '-btn-ag'; agBtn.className = P + '-btn'; agBtn.title = '自动展示画廊'; agBtn.style.display = 'none';
        setHTML(agBtn, SVG.grid);
        agBtn.addEventListener('click', function () {
            var cur = !getSetting('autoGallery');
            setSetting('autoGallery', cur);
            updateIconStack();
            showToast(cur ? '自动展示已开启' : '自动展示已关闭');
        });
        var setBtn = document.createElement('button'); setBtn.id = P + '-btn-set'; setBtn.className = P + '-btn'; setBtn.title = '设置';
        setHTML(setBtn, SVG.ellipsis);
        setBtn.addEventListener('click', openSettings);
        stack.appendChild(dlBtn); stack.appendChild(gridBtn); stack.appendChild(agBtn); stack.appendChild(setBtn);
        stack.style.opacity = '0';
        stack.style.transition = 'opacity .15s';
        document.body.appendChild(stack);
    }

    function setBadge(btn, text) {
        var badge = btn.querySelector('.' + P + '-badge');
        if (text == null || text === '') { if (badge) badge.remove(); return; }
        if (!badge) { badge = document.createElement('span'); badge.className = P + '-badge'; btn.appendChild(badge); }
        badge.textContent = text;
    }

    function updateIconStack() {
        var stack = document.getElementById(P + '-stack'); if (!stack) return;
        var detail = isDetailPage();
        var gridBtn = document.getElementById(P + '-btn-grid');
        var dlBtn = document.getElementById(P + '-btn-dl');
        var agBtn = document.getElementById(P + '-btn-ag');
        if (detail) {
            gridBtn.style.display = '';
            dlBtn.style.display = '';
            agBtn.style.display = 'none';
            var noteId = getNoteIdFromUrl();
            if (noteId && isDownloaded(noteId)) { dlBtn.classList.add('downloaded'); setHTML(dlBtn, SVG.check); }
            else { dlBtn.classList.remove('downloaded'); setHTML(dlBtn, SVG.download); }
        } else {
            gridBtn.style.display = 'none';
            dlBtn.style.display = 'none';
            agBtn.style.display = '';
            setBadge(agBtn, getSetting('autoGallery') ? 'AUTO' : null);
        }
    }

    function downloadCurrentNote(btn) {
        var note = getCurrentNote();
        if (!note || !note.images.length) { showToast('未找到图片，请刷新页面后重试'); return; }
        btn.disabled = true; setBadge(btn, '···');
        downloadImages(note, null, function (done, total) { setBadge(btn, done + '/' + total); }).then(function (count) {
            if (count > 0) { markDownloaded(note.noteId); btn.classList.add('downloaded'); setHTML(btn, SVG.check); setBadge(btn, ''); showToast('已下载 ' + count + ' 张图片'); }
        }).catch(function (e) { console.error('[' + P + '] download error:', e); showToast('下载失败'); setBadge(btn, ''); }).then(function () { btn.disabled = false; });
    }

    function repositionStack() {
        try {
            var stack = document.getElementById(P + '-stack');
            if (!stack) return;
            var controls = document.querySelector('#exploreFeeds > div') || document.querySelector('.floating-btn-sets');
            var rect = controls ? controls.getBoundingClientRect() : null;
            // Controls present and laid out → anchor the stack above them.
            if (rect && (rect.width > 0 || rect.height > 0)) {
                _repositionRetryCount = 0;
                stack.style.right = Math.max(0, window.innerWidth - rect.right) + 'px';
                stack.style.bottom = Math.max(0, window.innerHeight - rect.top + 12) + 'px';
                stack.style.top = 'auto';
                stack.style.transform = 'none';
                stack.style.opacity = '';
                stack.style.pointerEvents = '';
                return;
            }
            // Controls not measurable yet → stay hidden briefly and retry.
            if (_repositionRetryCount < MAX_REPOSITION_RETRIES) {
                stack.style.opacity = '0';
                stack.style.pointerEvents = 'none';
                if (!_repositionRetryTimer) {
                    _repositionRetryCount++;
                    _repositionRetryTimer = setTimeout(function () {
                        _repositionRetryTimer = null;
                        repositionStack();
                    }, 100);
                }
                return;
            }
            // Gave up waiting → fall back to the CSS default bottom-right corner.
            _repositionRetryCount = 0;
            stack.style.right = '';
            stack.style.bottom = '';
            stack.style.top = '';
            stack.style.transform = '';
            stack.style.opacity = '';
            stack.style.pointerEvents = '';
        } catch (_) { /* ignore transient DOM inconsistencies */ }
    }

    // ===== URL Monitor & Init =====
    function handleUrlChange() {
        if (!document.getElementById(P + '-stack')) createIconStack();
        // New page — cancel any stale retry and re-evaluate from scratch.
        if (_repositionRetryTimer) { clearTimeout(_repositionRetryTimer); _repositionRetryTimer = null; }
        _repositionRetryCount = 0;
        repositionStack();
        updateIconStack();
        // Auto-open gallery
        if (isDetailPage()) {
            var noteId = getNoteIdFromUrl();
            // From card preview button (sessionStorage flag)
            var autoNoteId = sessionStorage.getItem(P + '-auto-gallery');
            if (autoNoteId && noteId === autoNoteId) {
                sessionStorage.removeItem(P + '-auto-gallery');
                waitForNoteData(autoNoteId, 10000).then(function (note) {
                    if (note && note.images.length && !document.getElementById(P + '-gallery')) openGallery(note);
                }).catch(function () {});
            }
            // From auto-gallery setting
            if (getSetting('autoGallery') && noteId && !document.getElementById(P + '-gallery')) {
                if (_lastAutoUrl !== location.href) {
                    _lastAutoUrl = location.href;
                    waitForNoteData(noteId, 10000).then(function (note) {
                        if (note && note.images.length && !document.getElementById(P + '-gallery')) {
                            openGallery(note);
                        }
                    }).catch(function () {});
                }
            }
        } else {
            _lastAutoUrl = null;
        }
    }

    function setupUrlMonitor() {
        var lastUrl = location.href;
        var check = function () { if (location.href !== lastUrl) { lastUrl = location.href; handleUrlChange(); } };
        ['pushState', 'replaceState'].forEach(function (method) {
            var orig = W.history[method];
            W.history[method] = function () { var r = orig.apply(this, arguments); setTimeout(check, 50); return r; };
        });
        W.addEventListener('popstate', check);
        setInterval(check, 500);
    }

    // Capture-phase ESC dispatcher, registered at document-start so it fires before
    // XHS's own handlers. XHS closes the note detail on ESC via keyup, which leaks
    // through when only the lightbox should close, or doubles up with our own close
    // on the gallery. So we intercept BOTH keydown (act) and keyup (block XHS), and
    // keep suppressing for a short window after we act — so XHS's keyup can't fire
    // once our keydown already removed the overlay (preventing a double history.back).
    function setupKeyboard() {
        var lastAct = 0;
        var onKey = function (e) {
            if (e.key !== 'Escape') return;
            var lb = document.getElementById(P + '-lightbox');
            var gal = lb ? null : document.getElementById(P + '-gallery');
            if (lb || gal || Date.now() - lastAct < 600) {
                e.stopImmediatePropagation();
                e.preventDefault();
                if (e.type === 'keydown') {
                    lastAct = Date.now();
                    if (lb) closeLightbox();
                    else if (gal) closeGallery(true);
                }
            }
        };
        W.addEventListener('keydown', onKey, true);
        W.addEventListener('keyup', onKey, true);
    }

    setupInterception();
    setupKeyboard();

    function start() {
        // Load JSZip via <script> tag (not @require) so it runs in page context,
        // avoiding cross-context Blob issues with Tampermonkey sandbox.
        var _jszipScript = document.createElement('script');
        _jszipScript.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
        document.head.appendChild(_jszipScript);

        injectStyles();
        setupUrlMonitor();
        sessionStorage.removeItem(P + '-auto-gallery');

        // Defer icon stack creation until controls are in the DOM when possible.
        // If the timeout wins on a detail page, repositionStack keeps it hidden
        // until the controls exist and have a measurable layout.
        // On explore/feed pages: #exploreFeeds > div; on profile pages: .floating-btn-sets.
        // Vue renders .floating-btn-sets asynchronously after DOMContentLoaded on profile pages,
        // so the init observer waits up to 5s before falling back.
        var INIT_TIMEOUT = 5000;
        function _initCreateAndHandle() {
            if (!document.getElementById(P + '-stack')) createIconStack();
            handleUrlChange();
        }
        if (document.querySelector('#exploreFeeds > div') || document.querySelector('.floating-btn-sets')) {
            _initCreateAndHandle();
        } else {
            var initTimer = setTimeout(function () {
                _initCreateAndHandle();
            }, INIT_TIMEOUT);
            var initObserver = new MutationObserver(function () {
                if (document.querySelector('#exploreFeeds > div') || document.querySelector('.floating-btn-sets')) {
                    clearTimeout(initTimer);
                    initObserver.disconnect();
                    _initCreateAndHandle();
                }
            });
            initObserver.observe(document.body, { childList: true, subtree: true });
        }

        // Reposition during SPA navigation (controls may be removed/re-added)
        var _repositionPending = false;
        function scheduleReposition() {
            if (_repositionPending) return;
            _repositionPending = true;
            requestAnimationFrame(function () {
                requestAnimationFrame(function () {
                    repositionStack();
                    _repositionPending = false;
                });
            });
        }
        var controlsObserver = new MutationObserver(function () {
            scheduleReposition();
        });
        controlsObserver.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('resize', function () {
            scheduleReposition();
        });
        // On profile pages, back-top appears/disappears on scroll via class toggles,
        // which the childList observer won't catch. Re-evaluate on scroll.
        window.addEventListener('scroll', function () {
            scheduleReposition();
        }, { passive: true });
        // Keep-alive: ensure icon stack exists on detail page
        setInterval(function () {
            if (!document.getElementById(P + '-stack') && isDetailPage()) { createIconStack(); handleUrlChange(); }
        }, 2000);
        GM_registerMenuCommand('设置', openSettings);
        GM_registerMenuCommand('清除下载记忆', function () { clearAllMemory(); showToast('已清除所有下载记忆'); updateIconStack(); });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
