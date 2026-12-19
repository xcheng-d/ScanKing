/* 扫描王 ScanKing — 前端主逻辑（vanilla JS，无框架无构建） */
"use strict";

const { invoke, convertFileSrc } = window.__TAURI__.core;
const openerApi = (window.__TAURI__ && window.__TAURI__.opener) || null;

// ---------------- 小工具 ----------------
const $ = (id) => document.getElementById(id);
let toastTimer = null;
function toast(msg, ms = 2400) {
  const t = $("toast");
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.style.display = "none"), ms);
}
function loading(show, text = "处理中…") {
  $("loading").style.display = show ? "flex" : "none";
  $("loading-text").textContent = text;
}
async function call(cmd, args) {
  try {
    return await invoke(cmd, args);
  } catch (e) {
    toast(String(e));
    throw e;
  }
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function src(path, bust) {
  return convertFileSrc(path) + (bust ? "?v=" + bust : "");
}
function fmtTime(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
async function blobToB64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(",")[1]);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(bin);
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制");
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
    toast("已复制");
  }
}

// ---------------- 弹层 ----------------
function openSheet(html) {
  if (!$("mask").classList.contains("active")) {
    const state = history.state || { appView: "view-library", appIndex: viewHistoryIndex };
    history.pushState({ ...state, appOverlay: true }, "");
  }
  $("sheet").innerHTML = html;
  $("mask").classList.add("active");
}
function closeSheet() {
  $("mask").classList.remove("active");
  if (history.state?.appOverlay) {
    const { appView, appIndex } = history.state;
    history.replaceState({ appView, appIndex }, "");
  }
}
$("mask").addEventListener("click", (e) => {
  if (e.target === $("mask")) closeSheet();
});
function menuSheet(title, items) {
  openSheet(
    `<h3>${esc(title)}</h3>` +
      items
        .map(
          (it, i) =>
            `<button class="sheet-item ${it.danger ? "danger" : ""}" data-i="${i}">${it.icon || ""}${esc(it.label)}</button>`
        )
        .join("")
  );
  $("sheet").querySelectorAll(".sheet-item").forEach((b) => {
    b.onclick = () => {
      closeSheet();
      items[+b.dataset.i].fn();
    };
  });
}
function promptSheet(title, value, placeholder, onOk) {
  openSheet(
    `<h3>${esc(title)}</h3>
     <input type="text" id="sheet-input" value="${esc(value)}" placeholder="${esc(placeholder)}" />
     <div class="row">
       <button class="btn" id="sheet-cancel">取消</button>
       <button class="btn primary" id="sheet-ok">确定</button>
     </div>`
  );
  const inp = $("sheet-input");
  inp.focus();
  $("sheet-cancel").onclick = closeSheet;
  $("sheet-ok").onclick = () => {
    closeSheet();
    onOk(inp.value);
  };
}
function confirmSheet(title, okLabel, onOk) {
  openSheet(
    `<h3>${esc(title)}</h3>
     <div class="row">
       <button class="btn" id="sheet-cancel">取消</button>
       <button class="btn danger" id="sheet-ok">${esc(okLabel)}</button>
     </div>`
  );
  $("sheet-cancel").onclick = closeSheet;
  $("sheet-ok").onclick = () => {
    closeSheet();
    onOk();
  };
}
function textSheet(title, text) {
  openSheet(
    `<h3>${esc(title)}</h3>
     <textarea readonly id="sheet-text">${esc(text)}</textarea>
     <div class="row">
       <button class="btn" id="sheet-close2">关闭</button>
       <button class="btn primary" id="sheet-copy">复制全部</button>
     </div>`
  );
  $("sheet-close2").onclick = closeSheet;
  $("sheet-copy").onclick = () => copyText($("sheet-text").value);
}

// ---------------- 视图切换 ----------------
const viewHistory = ["view-library"];
let viewHistoryIndex = 0;
let pendingBackTarget = null;
let captureReturnView = null;
history.replaceState({ appView: "view-library", appIndex: 0 }, "");

function activateView(viewId) {
  const activeView = document.querySelector(".view.active");
  if (activeView && activeView.id !== viewId && activeView.id === "view-capture") stopCam();
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  $(viewId).classList.add("active");
}

function show(viewId) {
  if (document.querySelector(".view.active")?.id === viewId) return;
  viewHistory.splice(viewHistoryIndex + 1);
  viewHistoryIndex++;
  viewHistory[viewHistoryIndex] = viewId;
  history.pushState({ appView: viewId, appIndex: viewHistoryIndex }, "");
  activateView(viewId);
}

function backTo(viewId) {
  const targetIndex = viewHistory.lastIndexOf(viewId, viewHistoryIndex - 1);
  if (targetIndex < 0) {
    show(viewId);
    return;
  }
  pendingBackTarget = viewId;
  history.back();
}

function replaceCurrentView(viewId) {
  if (viewHistory[viewHistoryIndex] !== viewId) viewHistory[viewHistoryIndex] = viewId;
  history.replaceState({ appView: viewId, appIndex: viewHistoryIndex }, "");
  activateView(viewId);
}

async function refreshReturnedView(viewId) {
  if (viewId === "view-library") {
    await loadLibrary($("search-input").value);
  } else if (viewId === "view-doc" && currentDocId) {
    await refreshDoc();
  } else if (viewId === "view-page" && currentDocId) {
    await refreshDoc();
    if (currentPageIdx < 0 || currentPageIdx >= currentDoc.pages.length) {
      backTo(pageReturnView);
      return;
    }
    const page = currentDoc.pages[currentPageIdx];
    pageRotationDelta = 0;
    updatePreviewPageNavigation();
    const image = $("page-img");
    image.onload = updatePageZoom;
    image.src = src(page.work, bust);
  }
}

window.addEventListener("popstate", async (event) => {
  if ($("mask").classList.contains("active") && !event.state?.appOverlay) closeSheet();
  const { appView, appIndex } = event.state || {};
  const activeView = document.querySelector(".view.active")?.id;

  if (!pendingBackTarget && activeView === "view-page" && appView === "view-capture" &&
      pageReturnView !== "view-capture") {
    pendingBackTarget = pageReturnView;
    history.back();
    return;
  }

  if (activeView === "view-capture" && appView !== "view-capture" && captureImportInProgress) {
    toast("照片仍在保存，请稍候");
    history.forward();
    return;
  }

  if (!pendingBackTarget && activeView === "view-capture" && appView !== "view-capture" &&
      captureReturnView && appView !== captureReturnView) {
    pendingBackTarget = captureReturnView;
    history.back();
    return;
  }

  if (activeView === "view-capture" && appView !== "view-capture") {
    try {
      await discardEmptyNewCapture();
    } catch (error) {
      console.error("清理空扫描文档失败：", error);
    }
  }

  if (pendingBackTarget) {
    if (appView === pendingBackTarget) {
      pendingBackTarget = null;
      viewHistoryIndex = Number.isInteger(appIndex) ? appIndex : viewHistory.lastIndexOf(appView);
      viewHistory.splice(viewHistoryIndex + 1);
      activateView(appView);
      if (appView === "view-capture") await startCam();
      if (activeView === "view-capture" || appView === captureReturnView) captureReturnView = null;
      try {
        await refreshReturnedView(appView);
      } catch (error) {
        console.error("返回页面刷新失败：", error);
        toast("返回后刷新页面失败：" + error);
      }
    } else {
      history.back();
    }
    return;
  }
  if (typeof appView !== "string" || !$(appView)?.classList.contains("view")) {
    activateView("view-library");
    viewHistoryIndex = 0;
    return;
  }
  viewHistoryIndex = Number.isInteger(appIndex) ? appIndex : 0;
  activateView(appView);
  if (activeView === "view-capture" && appView !== "view-capture") captureReturnView = null;
  if (appView === "view-capture") startCam();
  if (activeView !== appView) {
    try {
      await refreshReturnedView(appView);
    } catch (error) {
      console.error("返回页面刷新失败：", error);
      toast("返回后刷新页面失败：" + error);
    }
  }
});

// ---------------- 主题 ----------------
function applyTheme(mode) {
  document.documentElement.dataset.theme = mode;
  try { localStorage.setItem("theme", mode); } catch {}
}
$("btn-theme").onclick = () => {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
};
(function initTheme() {
  let saved = null;
  try { saved = localStorage.getItem("theme"); } catch {}
  if (saved) applyTheme(saved);
  else if (matchMedia("(prefers-color-scheme: dark)").matches) applyTheme("dark");
})();

// ---------------- 全局状态 ----------------
let currentDocId = null;
let currentDoc = null; // DocDetail {meta, pages}
let currentPageIdx = -1;
let selectMode = null;
let selected = [];
let pageSelectionDrag = null;
let pageSelectionScrollFrame = 0;
let pageReorder = null;
let pageReorderArmed = false;
let pageReorderSaving = false;
let pageReorderScrollFrame = 0;
let bust = Date.now();

// ---------------- 文档库 ----------------
async function loadLibrary(query = "") {
  const docs = await call(query ? "lib_search" : "lib_list", query ? { query } : undefined);
  const grid = $("doc-grid");
  grid.innerHTML = "";
  $("lib-empty").style.display = docs.length ? "none" : "block";
  for (const d of docs) {
    const card = document.createElement("div");
    card.className = "doc-card";
    const cover = d.cover
      ? `<img class="doc-cover" src="${src(d.cover, bust)}" loading="lazy" />`
      : `<div class="doc-cover empty">无页面</div>`;
    card.innerHTML = `
      ${cover}
      <div class="doc-info">
        <div class="doc-title">${esc(d.title)}</div>
        <div class="doc-sub">${d.page_count} 页 · ${fmtTime(d.updated_ms)}</div>
        ${d.tags.length ? `<div class="doc-tags">${d.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join("")}</div>` : ""}
      </div>`;
    attachPress(
      card,
      () => openDoc(d.id),
      () => docCardMenu(d)
    );
    grid.appendChild(card);
  }
}
function docCardMenu(d) {
  menuSheet(d.title, [
    { label: "重命名", fn: () => promptSheet("重命名", d.title, "文档名", async (v) => { await call("doc_rename", { docId: d.id, title: v }); loadLibrary($("search-input").value); }) },
    { label: "编辑标签（逗号分隔）", fn: () => promptSheet("标签", d.tags.join(","), "如: 发票,报销", async (v) => {
        const tags = v.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        await call("doc_set_tags", { docId: d.id, tags });
        loadLibrary($("search-input").value);
      }) },
    { label: "删除文档", danger: true, fn: () => confirmSheet(`删除「${d.title}」？所有页面将一并删除`, "删除", async () => { await call("doc_delete", { docId: d.id }); await loadLibrary($("search-input").value); }) },
  ]);
}
let searchTimer = null;
$("search-input").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadLibrary(e.target.value), 250);
});

// 长按支持
function attachPress(el, onTap, onLong) {
  let timer = null, longed = false;
  el.addEventListener("pointerdown", () => {
    longed = false;
    timer = setTimeout(() => { longed = true; onLong && onLong(); }, 520);
  });
  const cancel = () => clearTimeout(timer);
  el.addEventListener("pointermove", cancel);
  el.addEventListener("pointerleave", cancel);
  el.addEventListener("pointerup", () => { cancel(); if (!longed) onTap && onTap(); });
  el.addEventListener("contextmenu", (e) => e.preventDefault());
}

// ---------------- 页面长按拖动排序 ----------------
const LONG_PRESS_MS = 420;
const PRESS_MOVE_TOLERANCE = 10;

function showReorderHint(text) {
  const hint = $("reorder-hint");
  if (!hint) return;
  hint.textContent = text;
  hint.hidden = false;
}
function clearReorderFeedback() {
  const grid = $("page-grid");
  grid.querySelectorAll(".drag-ready, .dragging, .drop-before, .drop-after")
    .forEach((c) => c.classList.remove("drag-ready", "dragging", "drop-before", "drop-after"));
  grid.classList.remove("reordering");
  const hint = $("reorder-hint");
  if (hint) hint.hidden = true;
}
function stopReorderAutoScroll() {
  if (pageReorderScrollFrame) cancelAnimationFrame(pageReorderScrollFrame);
  pageReorderScrollFrame = 0;
}
function autoScrollPageReorder() {
  pageReorderScrollFrame = 0;
  if (!pageReorder) return;
  const scroll = $("page-grid").closest(".scroll");
  const bounds = scroll.getBoundingClientRect();
  const edge = 56;
  let speed = 0;
  if (pageReorder.y < bounds.top + edge && scroll.scrollTop > 0) {
    speed = -Math.ceil((bounds.top + edge - pageReorder.y) / 5);
  } else if (pageReorder.y > bounds.bottom - edge &&
             scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight) {
    speed = Math.ceil((pageReorder.y - (bounds.bottom - edge)) / 5);
  }
  if (speed) {
    scroll.scrollTop += speed;
    updateReorderTarget(pageReorder.x, pageReorder.y);
    pageReorderScrollFrame = requestAnimationFrame(autoScrollPageReorder);
  }
}
function updateReorderTarget(x, y) {
  if (!pageReorder || !currentDoc) return;
  const grid = $("page-grid");
  const cells = [...grid.querySelectorAll(".page-cell")];
  cells.forEach((c) => c.classList.remove("drop-before", "drop-after"));
  const sourceIdx = cells.findIndex((c) => c.dataset.pageId === pageReorder.pageId);
  if (sourceIdx < 0) return;
  let insertAt = sourceIdx;
  const hit = document.elementFromPoint(x, y)?.closest(".page-cell");
  if (hit && grid.contains(hit) && hit.dataset.pageId !== pageReorder.pageId) {
    const targetIdx = cells.indexOf(hit);
    const rect = hit.getBoundingClientRect();
    const after = x >= rect.left + rect.width / 2;
    hit.classList.add(after ? "drop-after" : "drop-before");
    insertAt = targetIdx + (after ? 1 : 0);
  }
  // insertAt 是原数组中的插入位置；移除来源页后，位于其后的目标索引需减一
  const finalIdx = insertAt > sourceIdx ? insertAt - 1 : insertAt;
  pageReorder.insertAt = insertAt;
  pageReorder.finalIdx = finalIdx;
  showReorderHint(finalIdx === sourceIdx
    ? `第 ${sourceIdx + 1} 页 · 松手取消`
    : `第 ${sourceIdx + 1} 页 → 第 ${finalIdx + 1} 页 · 松手保存`);
}
async function finishPageReorder() {
  const state = pageReorder;
  stopReorderAutoScroll();
  pageReorder = null;
  pageReorderArmed = false;
  clearReorderFeedback();
  if (!state || state.finalIdx == null || !currentDoc) return;
  const sourceIdx = currentDoc.pages.findIndex((p) => p.meta.id === state.pageId);
  if (sourceIdx < 0 || state.finalIdx === sourceIdx) return;
  const ids = currentDoc.pages.map((p) => p.meta.id);
  ids.splice(sourceIdx, 1);
  ids.splice(state.finalIdx, 0, state.pageId);
  pageReorderSaving = true;
  try {
    await call("pages_reorder", { docId: currentDocId, pageIds: ids });
    await refreshDoc();
    toast(`已将第 ${sourceIdx + 1} 页移到第 ${state.finalIdx + 1} 页`);
  } finally {
    pageReorderSaving = false;
  }
}
function attachPageCellInteraction(cell, pageId, onTap) {
  let timer = null, longed = false, dragged = false, pointerId = null, startX = 0, startY = 0;
  const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
  cell.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".page-more") || !e.isPrimary || e.button !== 0) return;
    if (isMultiPageSelectionMode() || pageReorderArmed || pageReorderSaving) return;
    if (currentDoc?.pages.find((p) => p.meta.id === pageId)?.meta.processing) return;
    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    longed = false;
    dragged = false;
    timer = setTimeout(() => {
      timer = null;
      longed = true;
      pageReorderArmed = true;
      cell.classList.add("drag-ready");
      showReorderHint("拖动页面调整顺序 · 松手取消");
      try { navigator.vibrate?.(15); } catch {}
    }, LONG_PRESS_MS);
  });
  cell.addEventListener("pointermove", (e) => {
    if (e.pointerId !== pointerId) return;
    const distance = Math.hypot(e.clientX - startX, e.clientY - startY);
    if (!longed) {
      // 轻微移动不再取消长按，只有明确滚动意图才取消，避免长按菜单/拖拽失效
      if (distance > PRESS_MOVE_TOLERANCE) {
        clearTimer();
        pointerId = null;
      }
      return;
    }
    if (!dragged) {
      if (distance < 4) return;
      dragged = true;
      cell.classList.remove("drag-ready");
      cell.classList.add("dragging");
      $("page-grid").classList.add("reordering");
      pageReorder = { pageId, x: e.clientX, y: e.clientY, finalIdx: null };
      try { cell.setPointerCapture(e.pointerId); } catch {}
      updateReorderTarget(e.clientX, e.clientY);
      return;
    }
    if (e.cancelable) e.preventDefault();
    pageReorder.x = e.clientX;
    pageReorder.y = e.clientY;
    updateReorderTarget(e.clientX, e.clientY);
    if (!pageReorderScrollFrame) pageReorderScrollFrame = requestAnimationFrame(autoScrollPageReorder);
  });
  const end = (e) => {
    if (e.pointerId !== pointerId) return;
    clearTimer();
    pointerId = null;
    if (longed && dragged) {
      if (e.cancelable) e.preventDefault();
      void finishPageReorder();
    } else if (longed) {
      pageReorderArmed = false;
      clearReorderFeedback();
    } else {
      onTap();
    }
  };
  cell.addEventListener("pointerup", end);
  cell.addEventListener("pointercancel", end);
  cell.addEventListener("lostpointercapture", end);
}
$("page-grid").addEventListener("touchmove", (e) => {
  if (pageReorderArmed && e.cancelable) e.preventDefault();
}, { passive: false });

// ---------------- 文档详情 ----------------
async function openDoc(docId) {
  currentDocId = docId;
  selectMode = null;
  selected = [];
  await refreshDoc();
  show("view-doc");
}
async function refreshDoc() {
  currentDoc = await call("doc_get", { docId: currentDocId });
  $("doc-title").value = currentDoc.meta.title;
  const grid = $("page-grid");
  grid.innerHTML = "";
  updatePageSelectionActions();
  $("doc-empty").style.display = currentDoc.pages.length ? "none" : "block";
  currentDoc.pages.forEach((p, i) => {
    const cell = document.createElement("div");
    cell.className = "page-cell";
    cell.dataset.pageId = p.meta.id;
    const selIdx = selected.indexOf(p.meta.id);
    if (selIdx >= 0) cell.classList.add("selected");
    cell.innerHTML = `
      <img src="${src(p.thumb, bust)}" loading="lazy" draggable="false" />
      <button class="page-more" type="button" aria-label="页面操作" title="页面操作">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.7" fill="currentColor" stroke="none"/></svg>
      </button>
      <span class="pnum">${i + 1}</span>
      ${p.meta.processing ? `<span class="processing-mark">处理中</span>` : ""}
      ${selIdx >= 0 ? `<span class="sel-badge">${selIdx + 1}</span>` : p.meta.ocr_done ? `<span class="ocr-mark">已识别</span>` : ""}`;
    // 后台处理完成事件会把 currentDoc.pages 里的对象整个替换，
    // 闭包捕获的 p 是渲染时的旧对象，必须点击时按 id 取实时状态
    const pageId = p.meta.id;
    const currentPage = () => currentDoc.pages.find((item) => item.meta.id === pageId) || p;
    const pageIndex = () => currentDoc.pages.indexOf(currentPage());
    const tapPage = () => currentPage().meta.processing
      ? toast("页面仍在处理中，请稍候")
      : (selectMode ? toggleSelect(pageId) : openPage(pageIndex()));
    // 显式按钮替代长按菜单：点击即弹，稳定且符合用户预期
    const moreBtn = cell.querySelector(".page-more");
    moreBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (currentPage().meta.processing) return toast("页面仍在处理中，请稍候");
      pageMenu(pageIndex());
    });
    attachPageCellInteraction(cell, pageId, tapPage);
    grid.appendChild(cell);
  });
}

function updateProcessedPage(payload) {
  const { doc_id: docId, page_id: pageId, page, error } = payload;
  const pageKey = `${docId}:${pageId}`;
  if (currentDocId === docId && currentDoc && page) {
    const index = currentDoc.pages.findIndex((item) => item.meta.id === pageId);
    if (index >= 0) currentDoc.pages[index] = page;
    else processedPageUpdates.set(pageKey, payload);
    const image = document.querySelector(`#page-grid [data-page-id="${pageId}"] img`);
    if (image) image.src = src(page.thumb, Date.now());
    const cell = document.querySelector(`#page-grid [data-page-id="${pageId}"]`);
    if (cell) {
      cell.querySelector(".processing-mark")?.remove();
      if (page.meta.processing) {
        const status = document.createElement("span");
        status.className = "processing-mark";
        status.textContent = "处理中";
        cell.appendChild(status);
      }
    }
    if (document.querySelector(".view.active")?.id === "view-page" &&
        currentDoc.pages[currentPageIdx]?.meta.id === pageId && !page.meta.processing) {
      $("page-img").src = src(page.work, Date.now());
    }
  }
  const queueThumb = document.querySelector(`#queue-strip [data-page-id="${pageId}"] img`);
  if (queueThumb && page) queueThumb.src = src(page.thumb, Date.now());
  if (error) {
    console.error(`页面后台处理失败 (${docId}/${pageId}):`, error);
    if (currentDocId === docId) toast("照片已保存，但后台处理失败：" + error, 5000);
  } else if (page?.detection_confidence !== null && page?.detection_confidence < 0.45 &&
             currentDocId === docId) {
    toast("未检测到纸张边框，已按整图处理；请检查并手动调整裁剪框", 4200);
  } else if (page?.meta?.sharpness != null &&
             page.meta.sharpness < 80 && // 对应 core/src/quality.rs BLURRY_THRESHOLD
             currentDocId === docId) {
    toast("照片可能拍糊了，建议重拍", 4200);
  }
}

const processedPageUpdates = new Map();
// catch 直接接在 listen 上：失败时 promise 也 resolve，避免 importBlob 中
// await 永久抛出导致每次导入都静默失败
const pageProcessingListener = window.__TAURI__.event
  .listen("scan-page-processed", ({ payload }) => {
    if (payload.page?.processing_timings_ms) {
      console.info("[ScanKing timing] background_processing", {
        doc_id: payload.doc_id,
        page_id: payload.page_id,
        ...payload.page.processing_timings_ms,
      });
    }
    updateProcessedPage(payload);
  })
  .catch((error) => console.error("无法监听页面处理事件：", error));

$("btn-doc-back").onclick = () => backTo("view-library");
$("doc-title").addEventListener("change", async (e) => {
  await call("doc_rename", { docId: currentDocId, title: e.target.value });
});
$("btn-doc-menu").onclick = () => {
  menuSheet("文档操作", [
    { label: "编辑标签（逗号分隔）", fn: () => promptSheet("标签", currentDoc.meta.tags.join(","), "如: 发票,报销", async (v) => {
        const tags = v.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        await call("doc_set_tags", { docId: currentDocId, tags });
        refreshDoc();
      }) },
    { label: "分享 PDF（微信等）", fn: async () => {
        if (!currentDoc.pages.length) return toast("文档没有页面");
        loading(true, "正在准备分享…");
        try {
          const path = await call("doc_export_pdf", { docId: currentDocId, mode: "fit", quality: 85 });
          loading(false);
          sharePdf(path);
        } catch { loading(false); }
      } },
    { label: "证件拼页（选两页合成 A4）", fn: startIdCard },
    { label: "批量旋转页面", fn: startBatchRotate },
    { label: "批量移动页面", fn: startBatchMove },
    { label: "批量修改滤镜", fn: startBatchFilter },
    { label: "查看全部识别文本", fn: async () => {
        const t = await call("doc_ocr_text", { docId: currentDocId });
        t.trim() ? textSheet("识别文本", t) : toast("还没有已识别的页面");
      } },
    { label: "删除文档", danger: true, fn: () => confirmSheet("删除整个文档？", "删除", async () => {
        await call("doc_delete", { docId: currentDocId });
        await loadLibrary();
        backTo("view-library");
      }) },
  ]);
};
function startIdCard() {
  if (currentDoc.pages.length < 2) return toast("至少需要两页");
  selectMode = "idcard";
  selected = [];
  toast("依次点选两页（正面、反面）");
  refreshDoc();
}
function startBatchRotate() {
  if (!currentDoc.pages.length) return toast("文档没有页面");
  selectMode = "rotate";
  selected = [];
  toast("滑动选择要旋转的页面，然后使用底部旋转按钮");
  refreshDoc();
}
function startBatchMove() {
  if (!currentDoc.pages.length) return toast("文档没有页面");
  selectMode = "move";
  selected = [];
  toast("滑动选择要移动的页面，然后使用底部移动按钮");
  refreshDoc();
}
function startBatchFilter() {
  if (!currentDoc.pages.length) return toast("文档没有页面");
  selectMode = "filter";
  selected = [];
  toast("滑动选择要修改滤镜的页面，然后使用底部按钮");
  refreshDoc();
}
function stopPageSelectionDrag() {
  if (pageSelectionScrollFrame) cancelAnimationFrame(pageSelectionScrollFrame);
  pageSelectionScrollFrame = 0;
  pageSelectionDrag = null;
}
function isMultiPageSelectionMode() {
  return selectMode === "rotate" || selectMode === "move" || selectMode === "filter";
}
function updatePageSelectionActions() {
  const selectingForRotation = selectMode === "rotate";
  const selectingForMove = selectMode === "move";
  const selectingForFilter = selectMode === "filter";
  const selectingPages = selectingForRotation || selectingForMove || selectingForFilter;
  $("page-grid").classList.toggle("selecting", selectingPages);
  if (!selectingPages) stopPageSelectionDrag();
  $("page-selection-actions").style.display = selectingPages ? "flex" : "none";
  $("btn-rotate-selected-ccw").style.display = selectingForRotation ? "" : "none";
  $("btn-rotate-selected-cw").style.display = selectingForRotation ? "" : "none";
  $("btn-filter-selected").style.display = selectingForFilter ? "" : "none";
  $("btn-move-selected").style.display = selectingForMove ? "" : "none";
  $("btn-add-page").style.display = selectingPages ? "none" : "";
  $("btn-doc-ocr").style.display = selectingPages ? "none" : "";
  $("btn-export").style.display = selectingPages ? "none" : "";
  $("page-selection-count").textContent = `已选 ${selected.length} 页`;
}
function setBatchPageSelected(pageId, shouldSelect) {
  const page = currentDoc.pages.find((item) => item.meta.id === pageId);
  if (!page || page.meta.processing) return;
  const index = selected.indexOf(pageId);
  if (shouldSelect && index < 0) selected.push(pageId);
  else if (!shouldSelect && index >= 0) selected.splice(index, 1);

  const cell = $("page-grid").querySelector(`[data-page-id="${pageId}"]`);
  if (!cell) return;
  const selectedIndex = selected.indexOf(pageId);
  cell.classList.toggle("selected", selectedIndex >= 0);
  cell.querySelector(".sel-badge")?.remove();
  cell.querySelector(".ocr-mark")?.remove();
  if (selectedIndex >= 0) {
    const badge = document.createElement("span");
    badge.className = "sel-badge";
    badge.textContent = String(selectedIndex + 1);
    cell.appendChild(badge);
  } else if (page.meta.ocr_done) {
    const mark = document.createElement("span");
    mark.className = "ocr-mark";
    mark.textContent = "已识别";
    cell.appendChild(mark);
  }
  selected.forEach((id, i) => {
    const badge = $("page-grid").querySelector(`[data-page-id="${id}"] .sel-badge`);
    if (badge) badge.textContent = String(i + 1);
  });
  updatePageSelectionActions();
}
const pageGrid = $("page-grid");
function updatePageSelectionAtPoint(x, y) {
  const cell = document.elementFromPoint(x, y)?.closest(".page-cell");
  if (!cell || !pageGrid.contains(cell) || cell.dataset.pageId === pageSelectionDrag.lastPageId) return;
  pageSelectionDrag.lastPageId = cell.dataset.pageId;
  setBatchPageSelected(cell.dataset.pageId, pageSelectionDrag.select);
}
function autoScrollPageSelection() {
  pageSelectionScrollFrame = 0;
  if (!pageSelectionDrag?.moved) return;
  const scroll = pageGrid.closest(".scroll");
  const bounds = scroll.getBoundingClientRect();
  const edgeSize = 48;
  let speed = 0;
  if (pageSelectionDrag.y < bounds.top + edgeSize && scroll.scrollTop > 0) {
    speed = -Math.ceil((bounds.top + edgeSize - pageSelectionDrag.y) / 6);
  } else if (pageSelectionDrag.y > bounds.bottom - edgeSize &&
             scroll.scrollTop + scroll.clientHeight < scroll.scrollHeight) {
    speed = Math.ceil((pageSelectionDrag.y - (bounds.bottom - edgeSize)) / 6);
  }
  if (speed) {
    scroll.scrollTop += speed;
    updatePageSelectionAtPoint(pageSelectionDrag.x, pageSelectionDrag.y);
    pageSelectionScrollFrame = requestAnimationFrame(autoScrollPageSelection);
  }
}
pageGrid.addEventListener("pointerdown", (e) => {
  if (!isMultiPageSelectionMode() || pageSelectionDrag || e.button !== 0) return;
  const cell = e.target.closest(".page-cell");
  if (!cell || !pageGrid.contains(cell)) return;
  const page = currentDoc.pages.find((item) => item.meta.id === cell.dataset.pageId);
  if (page?.meta.processing) return toast("页面仍在处理中，请稍候");

  e.preventDefault();
  e.stopPropagation();
  const isSelected = selected.includes(cell.dataset.pageId);
  pageSelectionDrag = {
    pointerId: e.pointerId,
    select: !isSelected,
    lastPageId: null,
    startX: e.clientX,
    startY: e.clientY,
    x: e.clientX,
    y: e.clientY,
    moved: false,
  };
  pageGrid.setPointerCapture(e.pointerId);
  updatePageSelectionAtPoint(e.clientX, e.clientY);
}, true);
pageGrid.addEventListener("pointermove", (e) => {
  if (!pageSelectionDrag || pageSelectionDrag.pointerId !== e.pointerId) return;
  e.preventDefault();
  pageSelectionDrag.x = e.clientX;
  pageSelectionDrag.y = e.clientY;
  if (!pageSelectionDrag.moved &&
      Math.hypot(e.clientX - pageSelectionDrag.startX, e.clientY - pageSelectionDrag.startY) >= 8) {
    pageSelectionDrag.moved = true;
  }
  if (pageSelectionDrag.moved && !pageSelectionScrollFrame) {
    pageSelectionScrollFrame = requestAnimationFrame(autoScrollPageSelection);
  }
  updatePageSelectionAtPoint(e.clientX, e.clientY);
});
function endPageSelectionPointer(e) {
  if (pageSelectionDrag?.pointerId !== e.pointerId) return;
  stopPageSelectionDrag();
}
pageGrid.addEventListener("pointerup", endPageSelectionPointer);
pageGrid.addEventListener("pointercancel", endPageSelectionPointer);
pageGrid.addEventListener("lostpointercapture", endPageSelectionPointer);
pageGrid.addEventListener("click", (e) => {
  if (isMultiPageSelectionMode()) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);
async function toggleSelect(pageId) {
  const i = selected.indexOf(pageId);
  if (i >= 0) selected.splice(i, 1);
  else selected.push(pageId);
  if (isMultiPageSelectionMode()) {
    updatePageSelectionActions();
    return refreshDoc();
  }
  if (selected.length === 2) {
    const [a, b] = selected;
    selectMode = null;
    selected = [];
    loading(true, "正在合成证件页…");
    try {
      await call("idcard_compose", { docId: currentDocId, pageA: a, pageB: b });
      bust = Date.now();
      toast("已生成拼页，追加在文档末尾");
    } finally {
      loading(false);
      refreshDoc();
    }
  } else {
    refreshDoc();
  }
}
$("btn-cancel-page-selection").onclick = () => {
  selectMode = null;
  selected = [];
  refreshDoc();
};
async function rotateSelectedPages(direction) {
  if (selectMode !== "rotate") return;
  if (!selected.length) return toast("请先选择页面");
  const pageIds = [...selected];
  loading(true, `正在旋转 0/${pageIds.length} 页…`);
  try {
    for (let i = 0; i < pageIds.length; i++) {
      const page = currentDoc.pages.find((item) => item.meta.id === pageIds[i]);
      if (!page) throw new Error(`找不到页面：${pageIds[i]}`);
      const info = await call("page_set_geometry", {
        docId: currentDocId,
        pageId: page.meta.id,
        quad: page.meta.quad,
        rotation: (page.meta.rotation + direction + 4) % 4,
      });
      currentDoc.pages[currentDoc.pages.findIndex((item) => item.meta.id === page.meta.id)] = info;
      bust = Date.now();
      loading(true, `正在旋转 ${i + 1}/${pageIds.length} 页…`);
    }
    selectMode = null;
    selected = [];
    toast(`已旋转 ${pageIds.length} 页`);
  } catch (error) {
    console.error("批量旋转页面失败：", error);
    toast("批量旋转未完成，已完成的页面已保留");
  } finally {
    loading(false);
    await refreshDoc();
  }
}
$("btn-rotate-selected-ccw").onclick = () => rotateSelectedPages(-1);
$("btn-rotate-selected-cw").onclick = () => rotateSelectedPages(1);
const BATCH_FILTERS = [
  ["原图", "original"],
  ["增强", "enhance"],
  ["黑白", "bw"],
  ["黑字红章", "bw_red"],
  ["灰度", "gray"],
  ["去阴影", "shadow"],
];
async function applyBatchFilter(filter) {
  if (selectMode !== "filter") return;
  if (!selected.length) return toast("请先选择页面");
  const pageIds = [...selected];
  const docId = currentDocId;
  const label = BATCH_FILTERS.find((item) => item[1] === filter)?.[0] || filter;
  loading(true, `正在将「${label}」应用到 ${pageIds.length} 页…`);
  try {
    await call("pages_set_filter", { docId, pageIds, filter });
    if (currentDocId === docId) {
      selectMode = null;
      selected = [];
      bust = Date.now();
      await refreshDoc();
    }
    toast(`已将「${label}」应用到 ${pageIds.length} 页`);
  } catch (error) {
    console.error("批量修改滤镜失败：", error);
    toast("批量修改未完成，部分页面可能已修改");
    if (currentDocId === docId) await refreshDoc();
  } finally {
    loading(false);
  }
}
function openBatchFilterMenu() {
  if (selectMode !== "filter") return;
  if (!selected.length) return toast("请先选择页面");
  menuSheet("选择应用到所选页面的滤镜", BATCH_FILTERS.map(([label, filter]) => ({
    label,
    fn: () => applyBatchFilter(filter),
  })));
}
$("btn-filter-selected").onclick = openBatchFilterMenu;
async function movePagesToOtherDocument(pageIds) {
  if (!pageIds.length) return toast("请先选择页面");
  const sourceDocId = currentDocId;
  let destinations;
  try {
    destinations = (await call("lib_list")).filter((doc) => doc.id !== sourceDocId);
  } catch (error) {
    console.error("加载目标文档失败：", error);
    return;
  }
  if (!destinations.length) return toast("请先创建另一个文档");

  menuSheet("移动到其他文档", destinations.map((doc) => ({
    label: `${doc.title}（${doc.page_count} 页）`,
    fn: async () => {
      loading(true, `正在移动 ${pageIds.length} 页…`);
      try {
        await call("pages_move", {
          sourceDocId,
          targetDocId: doc.id,
          pageIds,
        });
        bust = Date.now();
        if (currentDocId === sourceDocId) {
          selectMode = null;
          selected = [];
          await refreshDoc();
        }
        await loadLibrary($("search-input").value);
        toast(`已移动 ${pageIds.length} 页到「${doc.title}」`);
      } catch (error) {
        console.error("移动页面失败：", error);
      } finally {
        loading(false);
      }
    },
  })));
}
const moveSinglePage = (pageId) => movePagesToOtherDocument([pageId]);
$("btn-move-selected").onclick = () => {
  if (selectMode !== "move") return;
  void movePagesToOtherDocument([...selected]);
};
function pageMenu(idx) {
  const p = currentDoc.pages[idx];
  const ids = currentDoc.pages.map((x) => x.meta.id);
  menuSheet(`第 ${idx + 1} 页`, [
    { label: "编辑（裁剪/滤镜）", fn: () => openEditor(idx) },
    { label: "识别文字", fn: async () => { openPage(idx); runPageOcr(); } },
    { label: "保存图片到相册", fn: () => savePageToGallery(idx) },
    { label: "分享图片（微信等）", fn: () => sharePage(idx) },
    ...(!selectMode ? [{ label: "移动到其他文档", fn: () => moveSinglePage(p.meta.id) }] : []),
    ...(idx > 0 ? [{ label: "前移", fn: async () => { [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]]; await call("pages_reorder", { docId: currentDocId, pageIds: ids }); refreshDoc(); } }] : []),
    ...(idx < ids.length - 1 ? [{ label: "后移", fn: async () => { [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]]; await call("pages_reorder", { docId: currentDocId, pageIds: ids }); refreshDoc(); } }] : []),
    { label: "删除此页", danger: true, fn: () => confirmSheet("删除此页？", "删除", async () => { await call("page_delete", { docId: currentDocId, pageId: p.meta.id }); await refreshDoc(); }) },
  ]);
}

// ---------------- 导出 ----------------
$("btn-export").onclick = () => {
  if (!currentDoc.pages.length) return toast("文档没有页面");
  openSheet(
    `<h3>导出 PDF</h3>
     <div class="seg" id="mode-seg">
       <button data-m="fit" class="active">自适应大小</button>
       <button data-m="a4">A4 页面</button>
     </div>
     <div class="slider-row">图像质量 <input type="range" id="q-slider" min="50" max="95" value="85" /> <span id="q-val">85</span></div>
     <div class="row">
       <button class="btn" id="sheet-cancel">取消</button>
       <button class="btn primary" id="sheet-ok">导出</button>
     </div>`
  );
  let mode = "fit";
  $("mode-seg").querySelectorAll("button").forEach((b) => {
    b.onclick = () => {
      $("mode-seg").querySelectorAll("button").forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      mode = b.dataset.m;
    };
  });
  $("q-slider").oninput = (e) => ($("q-val").textContent = e.target.value);
  $("sheet-cancel").onclick = closeSheet;
  $("sheet-ok").onclick = async () => {
    const quality = +$("q-slider").value;
    closeSheet();
    loading(true, "正在生成 PDF…");
    try {
      const path = await call("doc_export_pdf", { docId: currentDocId, mode, quality });
      loading(false);
      menuSheet("导出成功", [
        { label: "打开 PDF", fn: () => openPdf(path) },
        { label: "分享（微信 / QQ 等）", fn: () => sharePdf(path) },
        { label: "查看保存位置", fn: () => toast(path, 6000) },
      ]);
    } catch {
      loading(false);
    }
  };
};

// ---------------- 相机 / 导入 ----------------
let camStream = null;
let importedInSession = 0;
let captureStartPageCount = 0;
let captureCreatedDoc = false;
let captureImportInProgress = false;
let fileImportBatchActive = false;

$("btn-new-scan").onclick = async () => {
  const doc = await call("doc_create", { title: "" });
  currentDocId = doc.id;
  currentDoc = { meta: doc, pages: [] };
  captureCreatedDoc = true;
  openCapture();
};
$("btn-add-page").onclick = openCapture;

async function openCapture() {
  if (document.querySelector(".view.active")?.id === "view-doc") captureCreatedDoc = false;
  captureReturnView = document.querySelector(".view.active")?.id || "view-library";
  importedInSession = 0;
  captureStartPageCount = currentDoc.pages.length;
  $("queue-strip").innerHTML = "";
  updateQueueCount();
  show("view-capture");
  await startCam();
}
let camStartPromise = null;
async function startCam() {
  if (camStream || camStartPromise) return camStartPromise;
  $("cam-fallback").style.display = "none";
  camStartPromise = (async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 2560 }, height: { ideal: 1440 } },
        audio: false,
      });
      if (document.querySelector(".view.active")?.id !== "view-capture") {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      camStream = stream;
      $("cam-video").srcObject = camStream;
    } catch (e) {
      $("cam-fallback").style.display = "flex";
    }
  })();
  await camStartPromise;
  camStartPromise = null;
}
function stopCam() {
  if (camStream) {
    camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
  }
  $("cam-video").srcObject = null;
}
async function finishCapture() {
  if (captureImportInProgress) {
    toast("照片仍在保存，请稍候");
    return;
  }
  stopCam();
  if (captureCreatedDoc && currentDoc?.pages.length === 0) {
    try {
      await discardEmptyNewCapture();
    } catch (error) {
      console.error("清理空扫描文档失败：", error);
      await startCam();
      return;
    }
    captureReturnView = null;
    replaceCurrentView("view-library");
    await loadLibrary($("search-input").value);
    return;
  }
  if (captureReturnView === "view-doc") {
    backTo("view-doc");
  } else {
    await refreshDoc();
    captureCreatedDoc = false;
    captureReturnView = null;
    replaceCurrentView("view-doc");
  }
}
async function discardEmptyNewCapture() {
  if (!captureCreatedDoc) return;
  if (currentDoc?.pages.length === 0 && currentDocId) {
    await call("doc_delete", { docId: currentDocId });
    currentDocId = null;
    currentDoc = null;
  }
  captureCreatedDoc = false;
}
$("btn-cam-close").onclick = finishCapture;
$("btn-cam-done").onclick = finishCapture;

$("btn-shutter").disabled = false;
$("btn-shutter").onclick = async () => {
 const shutter = $("btn-shutter");
 if (shutter.disabled) return;
 shutter.disabled = true;
 const captureStart = performance.now();
 const timings = {};
 try {
   let photo = null;
   const track = camStream?.getVideoTracks()[0];
   if (track && typeof ImageCapture !== "undefined") {
     const photoStart = performance.now();
     try {
       photo = await new ImageCapture(track).takePhoto();
       timings.camera_photo_ms = Math.round(performance.now() - photoStart);
     } catch (error) {
       timings.camera_photo_ms = Math.round(performance.now() - photoStart);
       console.warn("原生相机拍照不可用，改用预览帧：", error);
     }
   }

   if (photo) {
     timings.photo_bytes = photo.size;
     await importBlob(photo, timings, captureStart);
     return;
   }

   const v = $("cam-video");
   if (!camStream || !v.videoWidth) return toast("相机未就绪，试试相册导入");
   const c = document.createElement("canvas");
   c.width = v.videoWidth;
   c.height = v.videoHeight;
   c.getContext("2d").drawImage(v, 0, 0);
   const encodeStart = performance.now();
   const blob = await new Promise((resolve, reject) => {
     c.toBlob((result) => result ? resolve(result) : reject(new Error("无法生成拍摄图像")), "image/jpeg", 0.93);
   });
   timings.video_frame_encode_ms = Math.round(performance.now() - encodeStart);
   timings.photo_bytes = blob.size;
   await importBlob(blob, timings, captureStart);
 } catch (error) {
   console.error("拍摄或导入照片失败：", error);
   toast("拍摄或导入照片失败：" + error);
 } finally {
   shutter.disabled = false;
 }
};
// 桌面 WebView2 对程序化触发隐藏 file input 兼容性差（点击可能不弹选择器），
// 改用后端 pick_images 原生多选对话框；Android 保留 <input type=file>（系统 SAF 选择器）
const isAndroid = /android/i.test(navigator.userAgent);
function openGallery() {
  if (isAndroid || !window.__TAURI__) {
    $("file-gallery").click();
    return;
  }
  importFromNativePicker();
}
async function importFromNativePicker() {
  if (fileImportBatchActive || captureImportInProgress) {
    toast("正在导入上一张照片，请稍候");
    return;
  }
  fileImportBatchActive = true;
  try {
    const images = await call("pick_images"); // 用户取消时返回空数组
    for (const data of images) {
      try {
        const blob = await (await fetch("data:image/jpeg;base64," + data)).blob();
        await importBlob(blob);
      } catch (error) {
        console.error("导入照片失败：", error);
        toast("导入照片失败：" + error);
      }
    }
  } catch (error) {
    console.error("打开文件选择器失败：", error);
    toast("打开文件选择器失败：" + error);
  } finally {
    fileImportBatchActive = false;
  }
}
$("btn-gallery").onclick = openGallery;
$("btn-fallback-gallery").onclick = openGallery;
$("btn-native-cam").onclick = () => $("file-camera").click();
$("file-gallery").addEventListener("change", (e) => importFiles(e.target));
$("file-camera").addEventListener("change", (e) => importFiles(e.target));

async function importFiles(input) {
  if (fileImportBatchActive || captureImportInProgress) {
    input.value = "";
    toast("正在导入上一张照片，请稍候");
    return;
  }
  fileImportBatchActive = true;
  try {
    for (const file of input.files) {
      try {
        await importBlob(file);
      } catch (error) {
        console.error("导入照片失败：", error);
        toast("导入照片失败：" + error);
      }
    }
  } finally {
    input.value = "";
    fileImportBatchActive = false;
  }
}

async function importBlob(blob, timings = {}, captureStart = performance.now()) {
  if (captureImportInProgress) return;
  captureImportInProgress = true;
  loading(true, "正在保存照片…");
  try {
    let stageStart = performance.now();
    await pageProcessingListener;
    timings.event_listener_ready_ms = Math.round(performance.now() - stageStart);
    stageStart = performance.now();
    const data = await blobToB64(blob);
    timings.base64_ms = Math.round(performance.now() - stageStart);
    timings.base64_chars = data.length;
    stageStart = performance.now();
    const info = await call("page_import", { docId: currentDocId, data });
    timings.save_invoke_ms = Math.round(performance.now() - stageStart);
    timings.backend_save = info.save_timings_ms || null;
    importedInSession++;
    bust = Date.now();
    stageStart = performance.now();
    const pageIdx = currentDoc.pages.length;
    currentDoc.pages.push(info);
    const thumb = document.createElement("button");
    thumb.className = "queue-thumb";
    thumb.type = "button";
    thumb.dataset.pageIndex = pageIdx;
    thumb.dataset.pageId = info.meta.id;
    thumb.setAttribute("aria-label", `预览第 ${pageIdx + 1} 页`);
    thumb.innerHTML = `<img src="${src(info.thumb, bust)}" alt="" />`;
    thumb.onclick = () => openPage(Number(thumb.dataset.pageIndex), "view-capture");
    $("queue-strip").appendChild(thumb);
    const completed = processedPageUpdates.get(`${currentDocId}:${info.meta.id}`);
    if (completed) {
      processedPageUpdates.delete(`${currentDocId}:${info.meta.id}`);
      updateProcessedPage(completed);
    }
    if ($("queue-strip").children.length > 5) $("queue-strip").removeChild($("queue-strip").firstChild);
    updateQueueCount();
    timings.update_ui_ms = Math.round(performance.now() - stageStart);
    timings.total_to_unlock_ms = Math.round(performance.now() - captureStart);
    console.info("[ScanKing timing] capture_save", timings);
  } finally {
    loading(false);
    captureImportInProgress = false;
  }
}
function updateQueueCount() {
  const el = $("queue-count");
  el.style.display = importedInSession ? "flex" : "none";
  el.textContent = importedInSession;
}

// ---------------- 分享 / 相册 ----------------
async function savePageToGallery(idx) {
  const p = currentDoc.pages[idx];
  loading(true, "正在保存到相册…");
  try {
    const where = await call("save_page_gallery", { docId: currentDocId, pageId: p.meta.id });
    toast("已保存：" + where, 3200);
  } finally {
    loading(false);
  }
}
async function sharePage(idx) {
  const p = currentDoc.pages[idx];
  try {
    await call("share_file", { path: p.work });
  } catch {}
}
async function sharePdf(path) {
  try {
    await call("share_file", { path });
  } catch {}
}
async function openPdf(path) {
  if (isAndroid) {
    try { await call("open_file", { path }); } catch {}
  } else if (openerApi && openerApi.openPath) {
    try { await openerApi.openPath(path); } catch (e) { toast("无法打开：" + e); }
  } else {
    toast("已保存：" + path, 5000);
  }
}

// ---------------- 页面查看 ----------------
let pageReturnView = "view-doc";
let pageZoom = 1;
let pageOffsetX = 0;
let pageOffsetY = 0;
let pageRotationDelta = 0;
let pageRotationSaving = false;
const pagePointers = new Map();
let pageGesture = null;
let lastPageTap = 0;

function updatePageZoom() {
  const image = $("page-img");
  const angle = pageRotationDelta * Math.PI / 2;
  if (image.naturalWidth && image.naturalHeight) {
    const viewer = $("page-viewer");
    const style = getComputedStyle(viewer);
    const width = viewer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const height = viewer.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    const cos = Math.abs(Math.cos(angle)), sin = Math.abs(Math.sin(angle));
    const scale = Math.min(
      width / (cos * image.naturalWidth + sin * image.naturalHeight),
      height / (sin * image.naturalWidth + cos * image.naturalHeight)
    );
    image.style.maxWidth = "none";
    image.style.maxHeight = "none";
    image.style.width = `${image.naturalWidth * scale}px`;
    image.style.height = `${image.naturalHeight * scale}px`;
  }
  image.style.transform =
    `translate(${pageOffsetX}px, ${pageOffsetY}px) scale(${pageZoom}) rotate(${pageRotationDelta * 90}deg)`;
  $("zoom-level").textContent = `${Math.round(pageZoom * 100)}%`;
}
function setPageZoom(zoom) {
  pageZoom = Math.max(1, Math.min(4, zoom));
  if (pageZoom === 1) {
    pageOffsetX = 0;
    pageOffsetY = 0;
  }
  updatePageZoom();
}
function openPage(idx, returnView = "view-doc") {
  if (!currentDoc || idx < 0 || idx >= currentDoc.pages.length) return;
  currentPageIdx = idx;
  pageReturnView = returnView;
  pagePointers.clear();
  pageGesture = null;
  lastPageTap = 0;
  const p = currentDoc.pages[idx];
  pageRotationDelta = 0;
  setPageZoom(1);
  updatePreviewPageNavigation();
  const image = $("page-img");
  image.onload = updatePageZoom;
  image.src = src(p.work, bust);
  show("view-page");
}
function updatePreviewPageNavigation() {
  $("page-title").textContent = `第 ${currentPageIdx + 1}/${currentDoc.pages.length} 页`;
  $("btn-page-prev").disabled = pageRotationSaving || currentPageIdx <= 0;
  $("btn-page-next").disabled = pageRotationSaving || currentPageIdx >= currentDoc.pages.length - 1;
}
function navigatePreviewPage(delta) {
  if (pageRotationSaving) return;
  const nextIdx = currentPageIdx + delta;
  if (nextIdx < 0 || nextIdx >= currentDoc.pages.length) return;
  openPage(nextIdx, pageReturnView);
}
$("btn-page-back").onclick = () => backTo(pageReturnView);
$("btn-page-prev").onclick = () => navigatePreviewPage(-1);
$("btn-page-next").onclick = () => navigatePreviewPage(1);
$("btn-page-edit").onclick = () => openEditor(currentPageIdx);
$("btn-page-save").onclick = () => savePageToGallery(currentPageIdx);
$("btn-page-share").onclick = () => sharePage(currentPageIdx);
$("btn-zoom-out").onclick = () => setPageZoom(pageZoom - 0.25);
$("btn-zoom-in").onclick = () => setPageZoom(pageZoom + 0.25);
$("btn-zoom-reset").onclick = () => setPageZoom(1);

const pageViewer = $("page-viewer");
pageViewer.addEventListener("pointerdown", (e) => {
  if (pageRotationSaving || e.target.closest(".zoom-controls")) return;
  pageViewer.setPointerCapture(e.pointerId);
  pagePointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pagePointers.size === 1) {
    pageGesture = { type: "pan", x: e.clientX, y: e.clientY, offsetX: pageOffsetX, offsetY: pageOffsetY, tap: Date.now() };
  } else if (pagePointers.size === 2) {
    const pts = [...pagePointers.values()];
    const rect = pageViewer.getBoundingClientRect();
    const cx = (pts[0][0] + pts[1][0]) / 2 - rect.left - rect.width / 2;
    const cy = (pts[0][1] + pts[1][1]) / 2 - rect.top - rect.height / 2;
    pageGesture = {
      type: "pinch",
      distance: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]),
      angle: Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]),
      startRotation: pageRotationDelta,
      zoom: pageZoom,
      anchorX: (cx - pageOffsetX) / pageZoom,
      anchorY: (cy - pageOffsetY) / pageZoom,
    };
  }
});
pageViewer.addEventListener("pointermove", (e) => {
  if (!pagePointers.has(e.pointerId)) return;
  pagePointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pagePointers.size === 1 && pageGesture?.type === "pan") {
    if (pageZoom > 1) {
      pageOffsetX = pageGesture.offsetX + e.clientX - pageGesture.x;
      pageOffsetY = pageGesture.offsetY + e.clientY - pageGesture.y;
      updatePageZoom();
    }
  } else if (pagePointers.size === 2 && pageGesture?.type === "pinch") {
    const pts = [...pagePointers.values()];
    const distance = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
    const angle = Math.atan2(pts[1][1] - pts[0][1], pts[1][0] - pts[0][0]);
    const rect = pageViewer.getBoundingClientRect();
    const cx = (pts[0][0] + pts[1][0]) / 2 - rect.left - rect.width / 2;
    const cy = (pts[0][1] + pts[1][1]) / 2 - rect.top - rect.height / 2;
    pageZoom = Math.max(1, Math.min(4, pageGesture.zoom * distance / pageGesture.distance));
    pageRotationDelta = pageGesture.startRotation +
      normalizeAngle(angle - pageGesture.angle) / (Math.PI / 2);
    pageOffsetX = cx - pageGesture.anchorX * pageZoom;
    pageOffsetY = cy - pageGesture.anchorY * pageZoom;
    if (pageZoom === 1) pageOffsetX = pageOffsetY = 0;
    updatePageZoom();
  }
});
function endPagePointer(e, canceled = false) {
  const gesture = pageGesture;
  const deltaX = e.clientX - (gesture?.x ?? e.clientX);
  const deltaY = e.clientY - (gesture?.y ?? e.clientY);
  const wasSwipe = !canceled && pagePointers.size === 1 && gesture?.type === "pan" &&
    pageZoom === 1 && pageRotationDelta === 0 &&
    Math.abs(deltaX) >= 56 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2;
  const wasSingleTap = !canceled && pagePointers.size === 1 && pageGesture?.type === "pan" &&
    Date.now() - pageGesture.tap < 280 &&
    Math.hypot(deltaX, deltaY) < 12;
  pagePointers.delete(e.pointerId);
  if (pagePointers.size === 1) {
    const [x, y] = [...pagePointers.values()][0];
    pageGesture = { type: "pan", x, y, offsetX: pageOffsetX, offsetY: pageOffsetY, tap: 0 };
  } else {
    pageGesture = null;
  }
  if (pagePointers.size === 0 && pageRotationDelta !== 0) {
    void finishPageRotation();
  }
  if (wasSingleTap) {
    const now = Date.now();
    if (now - lastPageTap < 320) {
      setPageZoom(pageZoom > 1 ? 1 : 2);
      lastPageTap = 0;
    } else {
      lastPageTap = now;
    }
  }
  if (wasSwipe) navigatePreviewPage(deltaX < 0 ? 1 : -1);
}
async function finishPageRotation() {
  const turns = Math.round(pageRotationDelta);
  pageRotationDelta = turns;
  updatePageZoom();
  if (!turns) return;

  pageRotationSaving = true;
  updatePreviewPageNavigation();
  const page = currentDoc.pages[currentPageIdx];
  const rotation = (page.meta.rotation + turns + 4) % 4;
  loading(true, "正在保存页面方向…");
  try {
    const info = await call("page_set_geometry", {
      docId: currentDocId,
      pageId: page.meta.id,
      quad: page.meta.quad,
      rotation,
    });
    bust = Date.now();
    currentDoc.pages[currentPageIdx] = info;
    const image = $("page-img");
    await new Promise((resolve) => {
      image.onload = () => {
        pageRotationDelta = 0;
        updatePageZoom();
        resolve();
      };
      image.onerror = () => {
        pageRotationDelta = 0;
        updatePageZoom();
        toast("页面预览加载失败");
        resolve();
      };
      image.src = src(info.work, bust);
    });
  } catch (error) {
    console.error("保存页面旋转失败：", error);
    pageRotationDelta = 0;
    updatePageZoom();
  } finally {
    loading(false);
    pageRotationSaving = false;
    updatePreviewPageNavigation();
  }
}
pageViewer.addEventListener("pointerup", endPagePointer);
pageViewer.addEventListener("pointercancel", (e) => endPagePointer(e, true));
pageViewer.addEventListener("wheel", (e) => {
  e.preventDefault();
  setPageZoom(pageZoom + (e.deltaY < 0 ? 0.2 : -0.2));
}, { passive: false });
$("btn-page-menu").onclick = () => {
  const returnView = pageReturnView;
  menuSheet("页面操作", [
    { label: "快速旋转 90°", fn: async () => {
        const p = currentDoc.pages[currentPageIdx];
        loading(true, "旋转中…");
        try {
          await call("page_set_geometry", { docId: currentDocId, pageId: p.meta.id, quad: p.meta.quad, rotation: (p.meta.rotation + 1) % 4 });
          bust = Date.now();
          currentDoc = await call("doc_get", { docId: currentDocId });
          openPage(currentPageIdx, pageReturnView);
        } finally { loading(false); }
      } },
    { label: "查看本页识别文本", fn: async () => {
        const p = currentDoc.pages[currentPageIdx];
        if (!p.meta.ocr_done) return toast("本页还未识别");
        const t = await call("page_ocr", { docId: currentDocId, pageId: p.meta.id });
        textSheet("识别文本", t);
      } },
    { label: "删除此页", danger: true, fn: () => confirmSheet("删除此页？", "删除", async () => {
        const p = currentDoc.pages[currentPageIdx];
        await call("page_delete", { docId: currentDocId, pageId: p.meta.id });
        await refreshDoc();
        if (returnView === "view-capture") {
          const deletedIdx = currentPageIdx;
          $("queue-strip").querySelectorAll(".queue-thumb").forEach((thumb) => {
            const pageIdx = Number(thumb.dataset.pageIndex);
            if (pageIdx === deletedIdx) {
              thumb.remove();
            } else if (pageIdx > deletedIdx) {
              thumb.dataset.pageIndex = pageIdx - 1;
              thumb.setAttribute("aria-label", `预览第 ${pageIdx} 页`);
              thumb.onclick = () => openPage(Number(thumb.dataset.pageIndex), "view-capture");
            }
          });
          if (deletedIdx >= captureStartPageCount) importedInSession--;
          updateQueueCount();
        }
        backTo(returnView);
      }) },
  ]);
};

// ---------------- OCR ----------------
let ocrInstalling = false;
async function ensureOcr() {
  if (await call("ocr_ready")) return true;
  if (ocrInstalling) { toast("OCR 初始化中，请稍候"); return false; }
  ocrInstalling = true;
  try {
    const files = ["det.onnx", "rec.onnx", "cls.onnx", "keys.txt"];
    const CHUNK = 2 * 1024 * 1024; // 2MB 分块，避免安卓 IPC 大消息截断
    for (let i = 0; i < files.length; i++) {
      const name = files[i];
      const resp = await fetch("models/" + name);
      if (!resp.ok) {
        if (name === "cls.onnx") continue; // cls 可选
        loading(false);
        toast("未找到内置模型，请先运行 scripts/fetch_models 再打包", 4200);
        return false;
      }
      const buf = await resp.arrayBuffer();
      const totalMB = (buf.byteLength / 1048576).toFixed(1);
      let written = 0;
      for (let off = 0; off < buf.byteLength; off += CHUNK) {
        const doneMB = (Math.min(off + CHUNK, buf.byteLength) / 1048576).toFixed(1);
        loading(true, `初始化离线 OCR：${name} ${doneMB}/${totalMB} MB`);
        written = await call("install_model", {
          name,
          data: bufToB64(buf.slice(off, off + CHUNK)),
          append: off > 0,
        });
      }
      if (written !== buf.byteLength) {
        loading(false);
        toast(`模型 ${name} 写入不完整 (${written}/${buf.byteLength})`, 4200);
        return false;
      }
    }
    loading(false);
    return await call("ocr_ready");
  } catch (e) {
    loading(false);
    toast("OCR 初始化失败: " + e);
    return false;
  } finally {
    ocrInstalling = false;
  }
}
async function runPageOcr() {
  const p = currentDoc.pages[currentPageIdx];
  if (!(await ensureOcr())) return;
  loading(true, "正在识别文字…");
  try {
    const text = await call("page_ocr", { docId: currentDocId, pageId: p.meta.id });
    loading(false);
    text.trim() ? textSheet("识别结果", text) : toast("没有识别到文字");
    currentDoc = await call("doc_get", { docId: currentDocId });
  } catch {
    loading(false);
  }
}
$("btn-page-ocr").onclick = runPageOcr;
$("btn-doc-ocr").onclick = async () => {
  if (!currentDoc.pages.length) return toast("文档没有页面");
  if (!(await ensureOcr())) return;
  try {
    for (let i = 0; i < currentDoc.pages.length; i++) {
      const p = currentDoc.pages[i];
      loading(true, `识别中 ${i + 1}/${currentDoc.pages.length} 页…`);
      await call("page_ocr", { docId: currentDocId, pageId: p.meta.id });
    }
    loading(false);
    const t = await call("doc_ocr_text", { docId: currentDocId });
    t.trim() ? textSheet("全文识别结果", t) : toast("没有识别到文字");
    refreshDoc();
  } catch {
    loading(false);
  }
};

// 黑白滤镜预设：数值与 core::filters::BwParams 一致（-50..=50）
const BW_PRESETS = {
  soft: { contrast: -20, brightness: 10, grain: -30 },
  classic: { contrast: 0, brightness: 0, grain: 0 },
  high: { contrast: 30, brightness: 0, grain: 10 },
};

// ---------------- 裁剪 / 滤镜编辑器 ----------------
const canvas = $("editor-canvas");
const ctx = canvas.getContext("2d");
const editor = {
  page: null,        // PageInfo
  img: null,         // preview 图（裁剪阶段）/ work 图（滤镜阶段）
  stage: "crop",     // crop | filter
  quad: null,        // 原图坐标
  rotation: 0,
  scale: 1,          // 原图 -> 画布
  ox: 0, oy: 0,      // 画布内偏移
  dragging: -1,
  pendingFilter: "bw_red",
  bw: { ...BW_PRESETS.classic, preset: "classic", dirty: false },
  compareImg: null,
  showOriginal: false,
  compareHeld: false,
  comparePointerId: null,
  compareSeq: 0,
  previewTimer: null,
  previewSeq: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  panning: false,
  panStart: null,
};
let editorReturnView = "view-doc";
let editorNavigating = false;
let editorRotationBusy = false;
let editorRotationQueue = 0;
const editorTouchPoints = new Map();
let editorTouchRotation = null;

async function openEditor(idx) {
  if (currentDoc.pages[idx]?.meta.processing) {
    toast("页面仍在处理中，请稍候");
    return;
  }
  editorReturnView = document.querySelector(".view.active")?.id || "view-doc";
  show("view-editor");
  await loadEditorPage(idx);
}
async function loadEditorPage(idx) {
  currentPageIdx = idx;
  editorTouchPoints.clear();
  editorTouchRotation = null;
  const p = currentDoc.pages[idx];
  editor.page = p;
  editor.stage = "crop";
  editor.quad = (p.meta.quad || p.quad).map((q) => [q[0], q[1]]);
  editor.rotation = p.meta.rotation;
  editor.pendingFilter = p.meta.filter;
  const saved = p.meta.bw_params || BW_PRESETS.classic;
  const preset = Object.keys(BW_PRESETS).find((name) => {
    const v = BW_PRESETS[name];
    return v.contrast === saved.contrast && v.brightness === saved.brightness && v.grain === saved.grain;
  });
  editor.bw = { ...saved, preset: preset || "classic", dirty: false };
  syncBwControls();
  resetCompare();
  editor.zoom = 1;
  editor.panX = 0;
  editor.panY = 0;
  editor.panning = false;
  editor.panStart = null;
  updateEditorZoomUI();
  updateEditorNavigation();
  $("crop-bar").style.display = "flex";
  $("filter-bar").style.display = "none";
  await loadEditorImage(src(p.preview, bust), 1 / p.preview_scale);
  drawEditor();
}
function updateEditorNavigation() {
  $("editor-title").textContent = `第 ${currentPageIdx + 1}/${currentDoc.pages.length} 页`;
  $("btn-editor-prev").disabled = editorNavigating || currentPageIdx <= 0;
  $("btn-editor-next").disabled = editorNavigating || currentPageIdx >= currentDoc.pages.length - 1;
}
async function navigateEditor(delta) {
  const nextIdx = currentPageIdx + delta;
  if (editorNavigating || nextIdx < 0 || nextIdx >= currentDoc.pages.length) return;
  editorNavigating = true;
  updateEditorNavigation();
  loading(true, "保存当前页并切换…");
  try {
    if (editor.stage === "crop") {
      if (!quadIsConvex(editor.quad)) return toast("边框形状无效，四角不能交叉");
      const info = await call("page_set_geometry", {
        docId: currentDocId,
        pageId: editor.page.meta.id,
        quad: editor.quad.map((q) => [q[0], q[1]]),
        rotation: editor.rotation,
      });
      currentDoc.pages[currentPageIdx] = info;
      bust = Date.now();
    }
    await loadEditorPage(nextIdx);
  } finally {
    loading(false);
    editorNavigating = false;
    updateEditorNavigation();
  }
}
$("btn-editor-prev").onclick = () => navigateEditor(-1);
$("btn-editor-next").onclick = () => navigateEditor(1);
$("filter-chips-scroll").addEventListener("wheel", (e) => {
  if (e.deltaY === 0) return;
  e.preventDefault();
  $("filter-chips-scroll").scrollLeft += e.deltaY;
}, { passive: false });
function loadEditorImage(url, toOrig) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      editor.img = img;
      editor.toOrig = toOrig; // 预览像素 -> 原图像素倍率
      if (editor.compareImg && (
        editor.compareImg.naturalWidth !== img.naturalWidth ||
        editor.compareImg.naturalHeight !== img.naturalHeight
      )) {
        editor.compareImg = null;
        editor.showOriginal = false;
        editor.compareHeld = false;
        editor.comparePointerId = null;
        updateFilterPanel();
      }
      fitCanvas();
      resolve();
    };
    img.onerror = () => { toast("图片加载失败"); resolve(); };
    img.src = url;
  });
}
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("预览图加载失败"));
    img.src = url;
  });
}
function jpegDataUrl(base64) { return `data:image/jpeg;base64,${base64}`; }
function currentBwParams() {
  return {
    contrast: editor.bw.contrast,
    brightness: editor.bw.brightness,
    grain: editor.bw.grain,
  };
}
function syncBwControls() {
  for (const key of ["contrast", "brightness", "grain"]) {
    const slider = $(`bw-${key}`);
    const label = $(`bw-${key}-val`);
    if (slider) slider.value = editor.bw[key];
    if (label) label.textContent = editor.bw[key] > 0 ? `+${editor.bw[key]}` : editor.bw[key];
  }
  document.querySelectorAll(".bw-preset").forEach((b) => {
    b.classList.toggle("active", b.dataset.preset === editor.bw.preset);
  });
}
function updateFilterPanel() {
  const inFilter = editor.stage === "filter";
  const isBw = inFilter && editor.page?.meta.filter === "bw";
  $("bw-controls").style.display = isBw ? "flex" : "none";
  if (!editor.compareImg) editor.showOriginal = false;
  $("editor-compare-hint").style.display = inFilter && !editor.showOriginal ? "" : "none";
}
function cancelBwPreview() {
  clearTimeout(editor.previewTimer);
  editor.previewTimer = null;
  editor.previewSeq++;
}
function resetCompare() {
  cancelBwPreview();
  editor.compareSeq++;
  editor.compareHeld = false;
  editor.comparePointerId = null;
  editor.compareImg = null;
  editor.showOriginal = false;
  updateFilterPanel();
}
function scheduleBwPreview() {
  clearTimeout(editor.previewTimer);
  editor.previewTimer = setTimeout(() => refreshBwPreview(), 180);
}
async function refreshBwPreview() {
  if (!editor.page || editor.stage !== "filter") return;
  const seq = ++editor.previewSeq;
  const filter = editor.page.meta.filter;
  try {
    const res = await call("page_preview_filter", {
      docId: currentDocId,
      pageId: editor.page.meta.id,
      filter,
      params: filter === "bw" ? currentBwParams() : null,
    });
    if (seq !== editor.previewSeq) return;
    const [original, filtered] = await Promise.all([
      loadImage(jpegDataUrl(res.original)),
      loadImage(jpegDataUrl(res.filtered)),
    ]);
    if (seq !== editor.previewSeq) return;
    editor.compareImg = original;
    editor.img = filtered;
    fitCanvas();
    drawEditor();
    updateFilterPanel();
  } catch (error) {
    console.error("滤镜预览失败：", error);
  }
}
async function persistBwParams() {
  if (!editor.page || editor.page.meta.filter !== "bw") return;
  cancelBwPreview();
  loading(true, "应用黑白参数…");
  try {
    const info = await call("page_set_filter", {
      docId: currentDocId,
      pageId: editor.page.meta.id,
      filter: "bw",
      params: currentBwParams(),
    });
    bust = Date.now();
    editor.page = info;
    currentDoc.pages[currentPageIdx] = info;
    editor.bw.dirty = false;
    await loadEditorImage(src(info.work, bust), 1);
    drawEditor();
  } catch (error) {
    console.error("保存黑白参数失败：", error);
    toast("保存黑白参数失败：" + error);
  } finally {
    loading(false);
  }
}
function applyBwPreset(name) {
  const preset = BW_PRESETS[name];
  if (!preset) return;
  editor.bw = { ...preset, preset: name, dirty: true };
  syncBwControls();
  scheduleBwPreview();
  persistBwParams();
}
function editorDisplaySize() {
  const img = editor.img;
  if (!img) return [0, 0];
  const rotated = editor.stage === "crop" && editor.rotation % 2 !== 0;
  return rotated ? [img.height, img.width] : [img.width, img.height];
}
function editorView() {
  return { scale: editor.scale * editor.zoom, ox: editor.ox + editor.panX, oy: editor.oy + editor.panY };
}
function pointerOnEditorImage(e) {
  if (!editor.img) return false;
  const [x, y] = evPos(e);
  const view = editorView();
  return x >= view.ox && x <= view.ox + editor.img.width * view.scale
    && y >= view.oy && y <= view.oy + editor.img.height * view.scale;
}
function editorDrawRect(img, view) {
  if (!img) return view;
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const baseWidth = editor.img?.naturalWidth || editor.img?.width || width;
  const baseHeight = editor.img?.naturalHeight || editor.img?.height || height;
  if (width === baseWidth && height === baseHeight) {
    return { ox: view.ox, oy: view.oy, scale: view.scale, w: width * view.scale, h: height * view.scale };
  }
  const dpr = window.devicePixelRatio || 1;
  const pad = 26 * dpr;
  const base = Math.min((canvas.width - pad * 2) / width, (canvas.height - pad * 2) / height);
  const scale = base * editor.zoom;
  return {
    ox: (canvas.width - width * base) / 2 + editor.panX,
    oy: (canvas.height - height * base) / 2 + editor.panY,
    scale,
    w: width * scale,
    h: height * scale,
  };
}
function clampEditorPan() {
  if (!editor.img || !canvas.width) return;
  if (editor.zoom <= 1.001) {
    editor.panX = 0;
    editor.panY = 0;
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  const [dw, dh] = editorDisplaySize();
  const slackX = Math.max(36 * dpr, (dw * editor.scale * editor.zoom - canvas.width) / 2 + 36 * dpr);
  const slackY = Math.max(36 * dpr, (dh * editor.scale * editor.zoom - canvas.height) / 2 + 36 * dpr);
  editor.panX = Math.max(-slackX, Math.min(slackX, editor.panX));
  editor.panY = Math.max(-slackY, Math.min(slackY, editor.panY));
}
function fitCanvas() {
  const wrap = $("editor-wrap");
  const dpr = window.devicePixelRatio || 1;
  canvas.width = wrap.clientWidth * dpr;
  canvas.height = wrap.clientHeight * dpr;
  const img = editor.img;
  if (!img) return;
  const pad = 26 * dpr;
  const [displayWidth, displayHeight] = editorDisplaySize();
  const s = Math.min((canvas.width - pad * 2) / displayWidth, (canvas.height - pad * 2) / displayHeight);
  editor.scale = s;
  editor.ox = (canvas.width - img.width * s) / 2;
  editor.oy = (canvas.height - img.height * s) / 2;
  clampEditorPan();
}
function updateEditorZoomUI() {
  const label = $("editor-zoom-level");
  if (label) label.textContent = `${Math.round(editor.zoom * 100)}%`;
}
function applyEditorZoom(next, anchorX, anchorY, baseZoom, basePanX, basePanY) {
  const zoom = Math.max(1, Math.min(4, next));
  if (!editor.img || !canvas.width) {
    editor.zoom = zoom;
    updateEditorZoomUI();
    return;
  }
  const ax = anchorX ?? canvas.width / 2;
  const ay = anchorY ?? canvas.height / 2;
  const baseScale = editor.scale * baseZoom;
  const ix = (ax - editor.ox - basePanX) / baseScale;
  const iy = (ay - editor.oy - basePanY) / baseScale;
  editor.zoom = zoom;
  if (zoom <= 1.001) {
    editor.panX = 0;
    editor.panY = 0;
  } else {
    const scale = editor.scale * zoom;
    editor.panX = ax - ix * scale - editor.ox;
    editor.panY = ay - iy * scale - editor.oy;
  }
  clampEditorPan();
  updateEditorZoomUI();
  drawEditor();
}
function setEditorZoom(next, anchorX, anchorY) {
  applyEditorZoom(next, anchorX, anchorY, editor.zoom, editor.panX, editor.panY);
}
function resetEditorView() {
  editor.zoom = 1;
  editor.panX = 0;
  editor.panY = 0;
  editor.panning = false;
  editor.panStart = null;
  canvas.style.cursor = "";
  updateEditorZoomUI();
  fitCanvas();
  drawEditor();
}
function startEditorPan(e) {
  const [x, y] = evPos(e);
  editor.dragging = -1;
  editor.panning = true;
  editor.panStart = { x, y, panX: editor.panX, panY: editor.panY };
  canvas.setPointerCapture?.(e.pointerId);
  canvas.style.cursor = "grabbing";
  drawEditor();
}
window.addEventListener("resize", () => { if ($("view-editor").classList.contains("active")) { fitCanvas(); drawEditor(); } });

// 原图坐标 -> 画布坐标（quad 存原图坐标；预览图 = 原图 * preview_scale）
function o2c(pt) {
  const ps = 1 / editor.toOrig;
  const view = editorView();
  return [view.ox + pt[0] * ps * view.scale, view.oy + pt[1] * ps * view.scale];
}
function c2o(x, y) {
  const ps = 1 / editor.toOrig;
  const view = editorView();
  return [(x - view.ox) / (ps * view.scale), (y - view.oy) / (ps * view.scale)];
}
function editorDisplayAngle() {
  return editor.stage === "crop" ? (editor.rotation % 4) * Math.PI / 2 : 0;
}
function rotateEditorPoint(x, y, angle = editorDisplayAngle()) {
  const cx = canvas.width / 2, cy = canvas.height / 2;
  const dx = x - cx, dy = y - cy;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}
function editorPointerPos(e) {
  const [x, y] = evPos(e);
  return rotateEditorPoint(x, y, -editorDisplayAngle());
}
function drawEditor() {
  if (!editor.img) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const view = editorView();
  const angle = editorDisplayAngle();
  ctx.save();
  if (angle) {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(angle);
    ctx.translate(-canvas.width / 2, -canvas.height / 2);
  }
  const shown = editor.showOriginal && editor.compareImg ? editor.compareImg : editor.img;
  const shownRect = editorDrawRect(shown, view);
  ctx.drawImage(shown, shownRect.ox, shownRect.oy, shownRect.w, shownRect.h);
  if (editor.stage !== "crop") {
    ctx.restore();
    return;
  }

  const pts = editor.quad.map(o2c);
  const dpr = window.devicePixelRatio || 1;
  // 阴影遮罩
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.45)";
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 3; i >= 0; i--) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill("evenodd");
  ctx.restore();
  // 边框
  ctx.strokeStyle = "#3b82f6";
  ctx.lineWidth = 2.5 * dpr;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.stroke();
  // 角点
  for (const [x, y] of pts) {
    ctx.beginPath();
    ctx.arc(x, y, 11 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(59,130,246,0.28)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, y, 5.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
  }
  // 边中点（仅够长的边）：拖动整边平移
  for (const m of edgeMidpoints(pts, dpr)) {
    if (!m.ok) continue;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 4.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 1.8 * dpr;
    ctx.stroke();
  }
  ctx.restore();
  // 放大镜：角点拖拽显示对应角点；整边平移（4~7）显示该边实时中点；
  // -2 为整体移动，无对应锚点
  let anchor = null;
  if (editor.dragging >= 0 && editor.dragging < 4) {
    anchor = pts[editor.dragging];
  } else if (editor.dragging >= 4) {
    const a = pts[editor.dragging - 4], b = pts[(editor.dragging - 3) % 4];
    anchor = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  if (anchor) {
    const [x, y] = rotateEditorPoint(...anchor, angle);
    const R = 52 * dpr, Z = 2.4;
    const mx = x < canvas.width / 2 ? canvas.width - R - 14 * dpr : R + 14 * dpr;
    const my = R + 14 * dpr;
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#000";
    ctx.fillRect(mx - R, my - R, R * 2, R * 2);
    ctx.translate(mx, my);
    ctx.scale(Z, Z);
    ctx.translate(-x, -y);
    if (angle) {
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(angle);
      ctx.translate(-canvas.width / 2, -canvas.height / 2);
    }
    const magnified = editor.showOriginal && editor.compareImg ? editor.compareImg : editor.img;
    ctx.drawImage(magnified, shownRect.ox, shownRect.oy, shownRect.w, shownRect.h);
    ctx.restore();
    // 放大镜十字
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath();
    ctx.moveTo(mx - 12 * dpr, my); ctx.lineTo(mx + 12 * dpr, my);
    ctx.moveTo(mx, my - 12 * dpr); ctx.lineTo(mx, my + 12 * dpr);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx, my, R, 0, Math.PI * 2);
    ctx.stroke();
  }
}
function evPos(e) {
  const r = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  return [(e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr];
}
function normalizeAngle(angle) {
  while (angle > Math.PI) angle -= Math.PI * 2;
  while (angle < -Math.PI) angle += Math.PI * 2;
  return angle;
}
canvas.addEventListener("pointerdown", (e) => {
  if (editor.stage === "filter" && e.button === 0 && pointerOnEditorImage(e)) {
    beginCompareHold(e);
  }
  if (e.pointerType === "touch") {
    editorTouchPoints.set(e.pointerId, [e.clientX, e.clientY]);
    canvas.setPointerCapture(e.pointerId);
    if (editorTouchPoints.size >= 2) {
      editor.dragging = -1;
      editor.panning = false;
      const points = [...editorTouchPoints.values()];
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const midX = ((points[0][0] + points[1][0]) / 2 - rect.left) * dpr;
      const midY = ((points[0][1] + points[1][1]) / 2 - rect.top) * dpr;
      editorTouchRotation = {
        angle: Math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0]),
        distance: Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]),
        accumulated: 0,
        zoom: editor.zoom,
        panX: editor.panX,
        panY: editor.panY,
        anchor: rotateEditorPoint(midX, midY, -editorDisplayAngle()),
      };
      return;
    }
  }
  if (editor.zoom > 1.001 && !editor.panning) {
    if (editor.stage !== "crop") {
      startEditorPan(e);
      return;
    }
    const [x, y] = editorPointerPos(e);
    const dpr = window.devicePixelRatio || 1;
    const pts = editor.quad.map(o2c);
    const nearCorner = pts.some(([px, py]) => Math.hypot(px - x, py - y) < 40 * dpr);
    const nearEdge = hitEdgeMidpoint(x, y, pts, dpr) >= 0;
    if (!nearCorner && !nearEdge) {
      startEditorPan(e);
      return;
    }
  }
  if (editor.stage !== "crop") return;
  const [x, y] = editorPointerPos(e);
  const dpr = window.devicePixelRatio || 1;
  const pts = editor.quad.map(o2c);
  let best = -1, bd = 40 * dpr;
  pts.forEach(([px, py], i) => {
    const d = Math.hypot(px - x, py - y);
    if (d < bd) { bd = d; best = i; }
  });
  editor.dragging = best;
  if (best >= 0) {
    canvas.setPointerCapture(e.pointerId);
  } else {
    const ei = hitEdgeMidpoint(x, y, pts, dpr);
    if (ei >= 0) {
      // 边中点：整边移动模式（dragging = 4 + 边号）
      editor.dragging = 4 + ei;
      editor.moveStart = c2o(x, y);
      editor.moveQuad = editor.quad.map((q) => [q[0], q[1]]);
      const a = editor.quad[ei], b = editor.quad[(ei + 1) % 4];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      editor.moveNormal = [(a[1] - b[1]) / len, (b[0] - a[0]) / len];
      canvas.setPointerCapture(e.pointerId);
    } else if (pointInQuad(x, y, pts)) {
      // 命中四边形内部（非角点/边中点）：整体拖动模式
      editor.dragging = -2;
      editor.moveStart = c2o(x, y);
      editor.moveQuad = editor.quad.map((q) => [q[0], q[1]]);
      canvas.setPointerCapture(e.pointerId);
    }
  }
  drawEditor();
});
canvas.addEventListener("pointermove", (e) => {
  if (editor.panning && editor.panStart) {
    const [x, y] = evPos(e);
    editor.panX = editor.panStart.panX + x - editor.panStart.x;
    editor.panY = editor.panStart.panY + y - editor.panStart.y;
    clampEditorPan();
    drawEditor();
    return;
  }
  if (editorTouchPoints.has(e.pointerId)) {
    editorTouchPoints.set(e.pointerId, [e.clientX, e.clientY]);
    if (editorTouchPoints.size >= 2) {
      const points = [...editorTouchPoints.values()];
      const angle = Math.atan2(points[1][1] - points[0][1], points[1][0] - points[0][0]);
      const distance = Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]);
      if (!editorTouchRotation) {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        const midX = ((points[0][0] + points[1][0]) / 2 - rect.left) * dpr;
        const midY = ((points[0][1] + points[1][1]) / 2 - rect.top) * dpr;
        editorTouchRotation = {
          angle, distance, accumulated: 0,
          zoom: editor.zoom, panX: editor.panX, panY: editor.panY,
          anchor: rotateEditorPoint(midX, midY, -editorDisplayAngle()),
        };
        return;
      }
      const gesture = editorTouchRotation;
      if (gesture.distance > 0) {
        applyEditorZoom(
          gesture.zoom * distance / gesture.distance,
          gesture.anchor[0], gesture.anchor[1],
          gesture.zoom, gesture.panX, gesture.panY,
        );
      }
      gesture.accumulated += normalizeAngle(angle - gesture.angle);
      gesture.angle = angle;
      const threshold = Math.PI / 3;
      if (Math.abs(gesture.accumulated) >= threshold) {
        const direction = Math.sign(gesture.accumulated);
        gesture.accumulated -= direction * threshold;
        rotateEditorBy(direction);
      }
      return;
    }
  }
  if (editor.dragging >= 4) {
    if (editor.stage !== "crop") return;
    const [x, y] = editorPointerPos(e);
    const o = c2o(x, y);
    const eIdx = editor.dragging - 4;
    const n = editor.moveNormal;
    // 位移只取法线方向分量：边线沿自身法向平移
    let amount = (o[0] - editor.moveStart[0]) * n[0] + (o[1] - editor.moveStart[1]) * n[1];
    const p = editor.page;
    const a = editor.moveQuad[eIdx], b = editor.moveQuad[(eIdx + 1) % 4];
    // 钳制位移量：两个动点始终保持在图内
    let lo = -Infinity, hi = Infinity;
    for (const pt of [a, b]) {
      if (n[0] > 1e-6) { lo = Math.max(lo, -pt[0] / n[0]); hi = Math.min(hi, (p.meta.width - 1 - pt[0]) / n[0]); }
      else if (n[0] < -1e-6) { lo = Math.max(lo, (p.meta.width - 1 - pt[0]) / n[0]); hi = Math.min(hi, -pt[0] / n[0]); }
      if (n[1] > 1e-6) { lo = Math.max(lo, -pt[1] / n[1]); hi = Math.min(hi, (p.meta.height - 1 - pt[1]) / n[1]); }
      else if (n[1] < -1e-6) { lo = Math.max(lo, (p.meta.height - 1 - pt[1]) / n[1]); hi = Math.min(hi, -pt[1] / n[1]); }
    }
    if (lo <= hi) amount = Math.max(lo, Math.min(hi, amount));
    const cand = editor.moveQuad.map((q) => [q[0], q[1]]);
    cand[eIdx] = [a[0] + n[0] * amount, a[1] + n[1] * amount];
    cand[(eIdx + 1) % 4] = [b[0] + n[0] * amount, b[1] + n[1] * amount];
    // 极端位移会破坏凸性，停在最后一个有效位置
    if (quadIsConvex(cand)) editor.quad = cand;
    drawEditor();
    return;
  }
  if (editor.dragging === -2) {
    if (editor.stage !== "crop") return;
    const [x, y] = editorPointerPos(e);
    const o = c2o(x, y);
    let dx = o[0] - editor.moveStart[0];
    let dy = o[1] - editor.moveStart[1];
    const p = editor.page;
    const xs = editor.moveQuad.map((q) => q[0] + dx);
    const ys = editor.moveQuad.map((q) => q[1] + dy);
    // 越界时整体回退位移量（而非逐点钳制），保持四边形形状不变
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    if (minX < 0) dx -= minX;
    if (maxX > p.meta.width - 1) dx -= maxX - (p.meta.width - 1);
    if (minY < 0) dy -= minY;
    if (maxY > p.meta.height - 1) dy -= maxY - (p.meta.height - 1);
    editor.quad = editor.moveQuad.map(([qx, qy]) => [qx + dx, qy + dy]);
    drawEditor();
    return;
  }
  if (editor.dragging < 0 && editor.stage === "crop" && !editorTouchPoints.size) {
    // 桌面端光标反馈：边中点"抓取"、框内"移动"
    const [x, y] = editorPointerPos(e);
    const pts = editor.quad.map(o2c);
    const dpr = window.devicePixelRatio || 1;
    canvas.style.cursor = hitEdgeMidpoint(x, y, pts, dpr) >= 0 ? "grab"
      : pointInQuad(x, y, pts) ? "move" : "";
  }
  if (editor.stage !== "crop") {
    canvas.style.cursor = editor.zoom > 1.001 ? "grab" : "";
    return;
  }
  if (editor.dragging < 0) return;
  const [x, y] = editorPointerPos(e);
  const o = c2o(x, y);
  const p = editor.page;
  o[0] = Math.max(0, Math.min(p.meta.width - 1, o[0]));
  o[1] = Math.max(0, Math.min(p.meta.height - 1, o[1]));
  editor.quad[editor.dragging] = o;
  drawEditor();
});
function endEditorPointer(e) {
  endCompareHold(e);
  editorTouchPoints.delete(e.pointerId);
  if (editorTouchPoints.size < 2) editorTouchRotation = null;
  editor.dragging = -1;
  editor.panning = false;
  editor.panStart = null;
  canvas.style.cursor = "";
  editor.moveStart = null;
  editor.moveQuad = null;
  editor.moveNormal = null;
  drawEditor();
}
canvas.addEventListener("pointerup", endEditorPointer);
canvas.addEventListener("pointercancel", endEditorPointer);
canvas.addEventListener("lostpointercapture", endCompareHold);
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  const [x, y] = evPos(e);
  setEditorZoom(editor.zoom + (e.deltaY < 0 ? 0.2 : -0.2), x, y);
}, { passive: false });
canvas.addEventListener("dblclick", (e) => {
  const [x, y] = evPos(e);
  setEditorZoom(editor.zoom > 1.001 ? 1 : 2, x, y);
});
$("btn-editor-zoom-out").onclick = () => setEditorZoom(editor.zoom - 0.25);
$("btn-editor-zoom-in").onclick = () => setEditorZoom(editor.zoom + 0.25);
$("btn-editor-zoom-reset").onclick = () => resetEditorView();

// 边中点拖点的最小边长（画布像素 × dpr）：短边不显示、不可拖
const EDGE_MID_MIN = 56;
function edgeMidpoints(pts, dpr) {
  const mids = [];
  for (let i = 0; i < 4; i++) {
    const a = pts[i], b = pts[(i + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    mids.push({ i, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, ok: len >= EDGE_MID_MIN * dpr });
  }
  return mids;
}
function hitEdgeMidpoint(x, y, pts, dpr) {
  let best = -1, bd = 30 * dpr;
  for (const m of edgeMidpoints(pts, dpr)) {
    if (!m.ok) continue;
    const d = Math.hypot(m.x - x, m.y - y);
    if (d < bd) { bd = d; best = m.i; }
  }
  return best;
}
function pointInQuad(x, y, pts) {
  // 射线法：顶点顺序任意、非凸也适用
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function quadIsConvex(q) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

$("btn-editor-cancel").onclick = () => backTo(editorReturnView);
async function rotateEditorBy(direction) {
  if (editorRotationBusy) {
    editorRotationQueue += direction;
    return;
  }
  const nextRotation = (editor.rotation + direction + 4) % 4;
  if (editor.stage === "crop") {
    editor.rotation = nextRotation;
    fitCanvas();
    drawEditor();
    toast(`页面旋转至 ${nextRotation * 90}°，点击「下一步」应用`);
    return;
  }

  editorRotationBusy = true;
  const page = editor.page;
  loading(true, "正在旋转页面…");
  try {
    const info = await call("page_set_geometry", {
      docId: currentDocId,
      pageId: page.meta.id,
      quad: page.meta.quad,
      rotation: nextRotation,
    });
    bust = Date.now();
    editor.page = info;
    editor.rotation = info.meta.rotation;
    currentDoc.pages[currentPageIdx] = info;
    await loadEditorImage(src(info.work, bust), 1);
    drawEditor();
    toast(`页面已旋转至 ${info.meta.rotation * 90}°`);
  } catch (error) {
    console.error("页面旋转失败：", error);
  } finally {
    loading(false);
    editorRotationBusy = false;
    if (editorRotationQueue !== 0) {
      const queuedDirection = Math.sign(editorRotationQueue);
      editorRotationQueue -= queuedDirection;
      rotateEditorBy(queuedDirection);
    }
  }
}
$("btn-editor-rotate").onclick = () => rotateEditorBy(1);
$("btn-auto-detect").onclick = async () => {
  const p = editor.page;
  loading(true, "重新检测…");
  try {
    editor.quad = await call("page_redetect", { docId: currentDocId, pageId: p.meta.id });
    drawEditor();
  } finally { loading(false); }
};
$("btn-full-page").onclick = () => {
  const p = editor.page;
  editor.quad = [[0, 0], [p.meta.width - 1, 0], [p.meta.width - 1, p.meta.height - 1], [0, p.meta.height - 1]];
  drawEditor();
};
$("btn-crop-next").onclick = async () => {
  if (!quadIsConvex(editor.quad)) return toast("边框形状无效，四角不能交叉");
  const p = editor.page;
  loading(true, "矫正处理中…");
  try {
    const info = await call("page_set_geometry", {
      docId: currentDocId,
      pageId: p.meta.id,
      quad: editor.quad.map((q) => [q[0], q[1]]),
      rotation: editor.rotation,
    });
    bust = Date.now();
    editor.page = info;
    editor.stage = "filter";
    $("editor-title").textContent = `第 ${currentPageIdx + 1}/${currentDoc.pages.length} 页`;
    $("crop-bar").style.display = "none";
    $("filter-bar").style.display = "flex";
    document.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c.dataset.filter === info.meta.filter));
    currentDoc.pages[currentPageIdx] = info;
    await loadEditorImage(src(info.work, bust), 1);
    resetEditorView();
    syncBwControls();
    resetCompare();
    if (info.meta.filter === "bw") refreshBwPreview();
    drawEditor();
  } finally { loading(false); }
};
document.querySelectorAll(".filter-chip").forEach((chip) => {
  chip.onclick = async () => {
    const p = editor.page;
    loading(true, "应用滤镜…");
    try {
      const nextFilter = chip.dataset.filter;
      const info = await call("page_set_filter", {
        docId: currentDocId,
        pageId: p.meta.id,
        filter: nextFilter,
        params: nextFilter === "bw" ? currentBwParams() : null,
      });
      bust = Date.now();
      editor.page = info;
      currentDoc.pages[currentPageIdx] = info;
      if (nextFilter === "bw" && info.meta.bw_params) {
        editor.bw = { ...info.meta.bw_params, preset: "classic", dirty: false };
        syncBwControls();
      }
      document.querySelectorAll(".filter-chip").forEach((c) => c.classList.toggle("active", c === chip));
      await loadEditorImage(src(info.work, bust), 1);
      resetEditorView();
      resetCompare();
      if (nextFilter === "bw") refreshBwPreview();
      drawEditor();
    } finally { loading(false); }
  };
});
for (const key of ["contrast", "brightness", "grain"]) {
  const slider = $(`bw-${key}`);
  slider.addEventListener("input", (event) => {
    editor.bw[key] = Number(event.target.value);
    editor.bw.preset = "";
    editor.bw.dirty = true;
    syncBwControls();
    scheduleBwPreview();
  });
  slider.addEventListener("change", () => {
    if (editor.page?.meta.filter === "bw") persistBwParams();
  });
}
document.querySelectorAll(".bw-preset").forEach((button) => {
  button.onclick = () => applyBwPreset(button.dataset.preset);
});
async function showCompareOriginal(show) {
  const seq = ++editor.compareSeq;
  if (!show) {
    editor.showOriginal = false;
    updateFilterPanel();
    drawEditor();
    return;
  }
  if (!editor.compareImg) await refreshBwPreview();
  if (seq !== editor.compareSeq || !editor.compareHeld) return;
  editor.showOriginal = true;
  updateFilterPanel();
  drawEditor();
}
function beginCompareHold(e) {
  if (editor.stage !== "filter" || editor.compareHeld) return;
  editor.compareHeld = true;
  editor.comparePointerId = e.pointerId ?? null;
  const target = e.currentTarget;
  if (e.pointerId != null) {
    try { target.setPointerCapture?.(e.pointerId); } catch (_) { /* 忽略捕获失败 */ }
  }
  showCompareOriginal(true);
}
function endCompareHold(e) {
  if (!editor.compareHeld) return;
  if (editor.comparePointerId != null && e?.pointerId != null && e.pointerId !== editor.comparePointerId) return;
  editor.compareHeld = false;
  editor.comparePointerId = null;
  const target = e?.currentTarget || canvas;
  if (e?.pointerId != null) {
    try {
      if (target.hasPointerCapture?.(e.pointerId)) target.releasePointerCapture(e.pointerId);
    } catch (_) { /* 忽略释放失败 */ }
  }
  showCompareOriginal(false);
}
$("btn-editor-done").onclick = async () => {
  if (editor.bw.dirty && editor.page?.meta.filter === "bw") await persistBwParams();
  backTo(editorReturnView);
};

window.addEventListener("scanking-native-menu", (event) => {
  const activeView = document.querySelector(".view.active")?.id;
  switch (event.detail) {
    case "new-scan":
      $("btn-new-scan").click();
      break;
    case "add-page":
      if (activeView === "view-doc") $("btn-add-page").click();
      else toast("请先打开一个文档");
      break;
    case "export-pdf":
      if (activeView === "view-doc") $("btn-export").click();
      else toast("请先打开一个文档");
      break;
    case "back":
      if (activeView === "view-editor") $("btn-editor-cancel").click();
      else if (activeView === "view-page") $("btn-page-back").click();
      else if (activeView === "view-doc") $("btn-doc-back").click();
      else if (activeView === "view-capture") $("btn-cam-done").click();
      else toast("当前已在文档库");
      break;
    case "edit-page":
      if (activeView === "view-page") $("btn-page-edit").click();
      else toast("请先打开页面预览");
      break;
    case "zoom-in":
      if (activeView === "view-page") $("btn-zoom-in").click();
      break;
    case "zoom-out":
      if (activeView === "view-page") $("btn-zoom-out").click();
      break;
    case "zoom-reset":
      if (activeView === "view-page") $("btn-zoom-reset").click();
      break;
    case "toggle-theme":
      $("btn-theme").click();
      break;
    case "about":
      openSheet("<h3>扫描王 ScanKing</h3><div>离线文档扫描与管理</div><div class=\"row\"><button class=\"btn primary\" id=\"sheet-close2\">关闭</button></div>");
      $("sheet-close2").onclick = closeSheet;
      break;
  }
});

// ---------------- 启动 ----------------
loadLibrary();
