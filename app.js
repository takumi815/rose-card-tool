/* =========================================================
   身心障礙福利機構專用－視覺圖卡製作與 A4 拼版工具
   純前端 300 DPI Canvas 渲染・本機 AI 去背・手動筆刷・A4 批次拼版
   ========================================================= */

(() => {
  'use strict';

  // ---------- 常數定義（300 DPI 印刷級換算） ----------
  const DPI = 300;
  const CM_TO_PX = DPI / 2.54;        // ~118.1102 px/cm
  const PT_TO_PX = DPI / 72;          // ~4.1667 px/pt
  const A4_W_CM = 21.0;
  const A4_H_CM = 29.7;
  const A4_W_PX = Math.round(A4_W_CM * CM_TO_PX); // 2480 px
  const A4_H_PX = Math.round(A4_H_CM * CM_TO_PX); // 3508 px
  const MAX_PHOTO_DIM = 1800;         // 限制上傳照片內部解析度以兼顧 300 DPI 清晰度與手機記憶體安全
  const MAX_UNDO_STEPS = 15;

  const cmToPx = (cm) => Math.round(cm * CM_TO_PX);
  const ptToPx = (pt) => Math.round(pt * PT_TO_PX);

  // ---------- 應用程式狀態 ----------
  const state = {
    cardWidthCm: 6.5,
    cardHeightCm: 6.5,
    borderColor: '#000000',
    borderWidthCm: 0.2,

    text: '',
    fontSizePt: 36,
    textOffsetCm: 0,
    textColor: '#000000',
    autoFitText: true,
    showGuides: false,

    // 照片變換參數
    photoScalePct: 100,
    photoOffsetX: 0,
    photoOffsetY: 0,

    // 畫布互動模式：'move' | 'erase' | 'restore'
    mode: 'move',
    brushSizePx: 28,
    brushSoftnessPct: 25,

    // A4 拼版設定與清單
    a4GapCm: 0.3,
    a4ShowCutLines: true,
    a4Queue: [],      // { id, title, widthCm, heightCm, widthPx, heightPx, copies, dataUrl, img }
    a4Pages: []       // layout pages cache
  };

  // 照片與遮罩離屏畫布狀態
  const photo = {
    loaded: false,
    width: 0,
    height: 0,
    originalCanvas: null,   // 原始照片像素
    maskCanvas: null,       // Alpha 遮罩（不透明區域保留原圖，透明區域擦除）
    compositedCanvas: null, // 套用遮罩後之透明底合成圖
    maskHistory: [],        // Undo 堆疊（儲存 ImageData）
    hasBgRemoved: false
  };

  // 互動指標狀態
  const pointer = {
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    origOffsetX: 0,
    origOffsetY: 0,
    lastImgX: null,
    lastImgY: null
  };

  // 快取動態載入的 @imgly/background-removal 模組
  let cachedRemoveBackgroundFn = null;
  let isRemovingBg = false;
  let lastLayoutCache = null;

  // ---------- DOM 元素參照 ----------
  const el = {
    cardCanvas: document.getElementById('cardCanvas'),
    canvasWrapper: document.getElementById('canvasWrapper'),
    brushCursor: document.getElementById('brushCursor'),
    resolutionBadge: document.getElementById('resolutionBadge'),
    showGuidesCheck: document.getElementById('showGuidesCheck'),
    stageHint: document.getElementById('stageHint'),

    // 模式與筆刷
    modeMoveBtn: document.getElementById('modeMoveBtn'),
    modeEraseBtn: document.getElementById('modeEraseBtn'),
    modeRestoreBtn: document.getElementById('modeRestoreBtn'),
    undoBrushBtn: document.getElementById('undoBrushBtn'),
    brushBar: document.getElementById('brushBar'),
    brushSizeSlider: document.getElementById('brushSizeSlider'),
    brushSizeVal: document.getElementById('brushSizeVal'),
    brushSoftnessSlider: document.getElementById('brushSoftnessSlider'),
    brushSoftnessVal: document.getElementById('brushSoftnessVal'),
    brushModeHint: document.getElementById('brushModeHint'),

    // 步驟 1：尺寸與邊框
    presetBtns: document.querySelectorAll('.preset-btn'),
    cardWidthInput: document.getElementById('cardWidthInput'),
    cardHeightInput: document.getElementById('cardHeightInput'),
    swatchBtns: document.querySelectorAll('.swatch-btn'),
    borderColorInput: document.getElementById('borderColorInput'),
    borderWidthSlider: document.getElementById('borderWidthSlider'),
    borderWidthVal: document.getElementById('borderWidthVal'),
    borderWidthPx: document.getElementById('borderWidthPx'),

    // 步驟 2：文字
    cardTextInput: document.getElementById('cardTextInput'),
    fontSizeSlider: document.getElementById('fontSizeSlider'),
    fontSizeVal: document.getElementById('fontSizeVal'),
    fontSizePx: document.getElementById('fontSizePx'),
    textOffsetSlider: document.getElementById('textOffsetSlider'),
    textOffsetVal: document.getElementById('textOffsetVal'),
    autoFitTextCheck: document.getElementById('autoFitTextCheck'),
    textColorInput: document.getElementById('textColorInput'),

    // 步驟 3：照片與去背
    uploadDropzone: document.getElementById('uploadDropzone'),
    photoFileInput: document.getElementById('photoFileInput'),
    photoControlsPanel: document.getElementById('photoControlsPanel'),
    removeBgBtn: document.getElementById('removeBgBtn'),
    restoreOriginalBtn: document.getElementById('restoreOriginalBtn'),
    clearPhotoBtn: document.getElementById('clearPhotoBtn'),
    bgProgressBox: document.getElementById('bgProgressBox'),
    bgProgressText: document.getElementById('bgProgressText'),
    bgProgressPct: document.getElementById('bgProgressPct'),
    bgProgressFill: document.getElementById('bgProgressFill'),
    brushShortcuts: document.querySelectorAll('.brush-shortcut'),
    photoScaleSlider: document.getElementById('photoScaleSlider'),
    photoScaleVal: document.getElementById('photoScaleVal'),
    dpadBtns: document.querySelectorAll('.dpad-btn[data-dx]'),
    resetPhotoPosBtn: document.getElementById('resetPhotoPosBtn'),
    resetPhotoAllBtn: document.getElementById('resetPhotoAllBtn'),
    photoOffsetXVal: document.getElementById('photoOffsetXVal'),
    photoOffsetYVal: document.getElementById('photoOffsetYVal'),

    // 步驟 4：匯出與快捷
    downloadJpgBtn: document.getElementById('downloadJpgBtn'),
    quickDownloadBtn: document.getElementById('quickDownloadBtn'),
    addToA4Btn: document.getElementById('addToA4Btn'),
    quickAddToA4Btn: document.getElementById('quickAddToA4Btn'),
    initialCopiesInput: document.getElementById('initialCopiesInput'),
    newCardBtn: document.getElementById('newCardBtn'),

    // 頁首與 A4 折疊區
    jumpToA4Btn: document.getElementById('jumpToA4Btn'),
    headerCartBadge: document.getElementById('headerCartBadge'),
    a4Section: document.getElementById('a4Section'),
    a4DrawerInner: document.querySelector('.a4-drawer-inner'),
    a4ToggleHeader: document.getElementById('a4ToggleHeader'),
    a4SummaryText: document.getElementById('a4SummaryText'),
    a4CountPill: document.getElementById('a4CountPill'),
    a4GapInput: document.getElementById('a4GapInput'),
    a4CutLinesCheck: document.getElementById('a4CutLinesCheck'),
    exportA4JpgBtn: document.getElementById('exportA4JpgBtn'),
    exportA4PdfBtn: document.getElementById('exportA4PdfBtn'),
    printA4Btn: document.getElementById('printA4Btn'),
    clearA4QueueBtn: document.getElementById('clearA4QueueBtn'),
    a4QueueList: document.getElementById('a4QueueList'),
    a4PagesContainer: document.getElementById('a4PagesContainer'),
    printContainer: document.getElementById('printContainer'),
    toastContainer: document.getElementById('toastContainer')
  };

  const ctx = el.cardCanvas.getContext('2d');

  // ---------- Toast 訊息工具 ----------
  function showToast(message, type = 'info', duration = 2800) {
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'success' ? 'toast-success' : type === 'error' ? 'toast-error' : ''}`;
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, duration);
  }

  // ---------- 輔助函式 ----------
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function formatTimestamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }

  function sanitizeFilename(name) {
    return name.replace(/[\\/:*?"<>|]/g, '').trim();
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // ---------- 1. 畫布尺寸與幾何配置計算（300 DPI） ----------
  function getCardDimensionsPx() {
    const wPx = Math.max(100, cmToPx(state.cardWidthCm));
    const hPx = Math.max(100, cmToPx(state.cardHeightCm));
    return { wPx, hPx };
  }

  function computeCardLayout(targetCtx, wPx, hPx) {
    const borderPx = cmToPx(state.borderWidthCm);
    const safeTopGapPx = cmToPx(0.3);     // 距上邊框內緣保留 0.3 cm 護貝安全距
    const safeSidePadPx = cmToPx(0.25);   // 左右內縮安全距
    const safeBottomPadPx = cmToPx(0.25); // 底部內縮安全距

    const innerLeft = borderPx;
    const innerTop = borderPx;
    const innerWidth = Math.max(20, wPx - borderPx * 2);
    const innerHeight = Math.max(20, hPx - borderPx * 2);

    const maxTextWidth = Math.max(20, innerWidth - safeSidePadPx * 2);
    const trimmedText = state.text.trim();
    const hasText = trimmedText.length > 0;

    let effectiveFontPx = ptToPx(state.fontSizePt);
    let textTopY = innerTop + safeTopGapPx + cmToPx(state.textOffsetCm);
    let textHeight = 0;

    if (hasText) {
      targetCtx.textBaseline = 'top';
      targetCtx.font = `700 ${effectiveFontPx}px 'Noto Sans TC', 'Microsoft JhengHei', 'PingFang TC', sans-serif`;
      let metrics = targetCtx.measureText(trimmedText);

      // 若勾選自動微縮，避免超長文字超出邊框
      if (state.autoFitText && metrics.width > maxTextWidth && metrics.width > 0) {
        const shrinkRatio = maxTextWidth / metrics.width;
        effectiveFontPx = Math.max(16, Math.floor(effectiveFontPx * shrinkRatio));
        targetCtx.font = `700 ${effectiveFontPx}px 'Noto Sans TC', 'Microsoft JhengHei', 'PingFang TC', sans-serif`;
        metrics = targetCtx.measureText(trimmedText);
      }

      const measuredDescent = metrics.actualBoundingBoxDescent || 0;
      textHeight = Math.max(measuredDescent, effectiveFontPx * 1.05);
    }

    // 圖片安全區：置於文字下方、下邊框上方
    const photoZoneLeft = innerLeft + safeSidePadPx;
    const photoZoneRight = wPx - borderPx - safeSidePadPx;
    const photoZoneTop = hasText
      ? Math.max(innerTop + safeTopGapPx, textTopY + textHeight + cmToPx(0.18))
      : innerTop + safeTopGapPx;
    const photoZoneBottom = hPx - borderPx - safeBottomPadPx;

    const photoZoneW = Math.max(40, photoZoneRight - photoZoneLeft);
    const photoZoneH = Math.max(40, photoZoneBottom - photoZoneTop);
    const photoCenterX = photoZoneLeft + photoZoneW / 2;
    const photoCenterY = photoZoneTop + photoZoneH / 2;

    // 計算照片實際繪製矩形（若已上傳照片）
    let photoDraw = null;
    if (photo.loaded && photo.width > 0 && photo.height > 0) {
      const baseScale = Math.min(photoZoneW / photo.width, photoZoneH / photo.height);
      const scale = baseScale * (state.photoScalePct / 100);
      const drawW = photo.width * scale;
      const drawH = photo.height * scale;
      const drawX = photoCenterX - drawW / 2 + state.photoOffsetX;
      const drawY = photoCenterY - drawH / 2 + state.photoOffsetY;
      photoDraw = { scale, baseScale, drawX, drawY, drawW, drawH };
    }

    return {
      wPx,
      hPx,
      borderPx,
      innerLeft,
      innerTop,
      innerWidth,
      innerHeight,
      hasText,
      trimmedText,
      effectiveFontPx,
      textTopY,
      textHeight,
      photoZoneLeft,
      photoZoneTop,
      photoZoneW,
      photoZoneH,
      photoDraw
    };
  }

  function renderCardToCanvas(targetCanvas, includeGuides = false) {
    const { wPx, hPx } = getCardDimensionsPx();
    if (targetCanvas.width !== wPx || targetCanvas.height !== hPx) {
      targetCanvas.width = wPx;
      targetCanvas.height = hPx;
    }

    const tCtx = targetCanvas.getContext('2d');
    const layout = computeCardLayout(tCtx, wPx, hPx);

    // 1. 純白背景（Easy-to-Read / TEACCH 無干擾原則）
    tCtx.fillStyle = '#FFFFFF';
    tCtx.fillRect(0, 0, wPx, hPx);

    // 2. 繪製去背/原圖照片（裁切於外框內側，不蓋過外框）
    if (photo.loaded && photo.compositedCanvas && layout.photoDraw) {
      tCtx.save();
      tCtx.beginPath();
      tCtx.rect(layout.innerLeft, layout.innerTop, layout.innerWidth, layout.innerHeight);
      tCtx.clip();

      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = 'high';
      const { drawX, drawY, drawW, drawH } = layout.photoDraw;
      tCtx.drawImage(photo.compositedCanvas, drawX, drawY, drawW, drawH);
      tCtx.restore();
    } else if (includeGuides) {
      // 尚未上傳照片時，於預覽畫布顯示淡灰引導佔位（不會出現在匯出圖檔）
      tCtx.save();
      tCtx.strokeStyle = '#CBD5E1';
      tCtx.lineWidth = Math.max(2, Math.round(wPx * 0.004));
      tCtx.setLineDash([Math.round(wPx * 0.018), Math.round(wPx * 0.014)]);
      tCtx.strokeRect(
        layout.photoZoneLeft,
        layout.photoZoneTop,
        layout.photoZoneW,
        layout.photoZoneH
      );
      tCtx.setLineDash([]);
      tCtx.fillStyle = '#94A3B8';
      const hintFont = Math.max(22, Math.round(wPx * 0.042));
      tCtx.font = `500 ${hintFont}px 'Noto Sans TC', 'Microsoft JhengHei', sans-serif`;
      tCtx.textAlign = 'center';
      tCtx.textBaseline = 'middle';
      tCtx.fillText(
        '照片自動置中區',
        layout.photoZoneLeft + layout.photoZoneW / 2,
        layout.photoZoneTop + layout.photoZoneH / 2
      );
      tCtx.restore();
    }

    // 3. 繪製上方置中標題文字（繪於圖片層上方，確保清晰不被遮蔽）
    if (layout.hasText) {
      tCtx.save();
      tCtx.font = `700 ${layout.effectiveFontPx}px 'Noto Sans TC', 'Microsoft JhengHei', 'PingFang TC', sans-serif`;
      tCtx.fillStyle = state.textColor;
      tCtx.textAlign = 'center';
      tCtx.textBaseline = 'top';
      tCtx.fillText(layout.trimmedText, wPx / 2, layout.textTopY);
      tCtx.restore();
    }

    // 4. 繪製外框（最外緣內側，四邊實心矩形確保邊角銳利）
    if (layout.borderPx > 0) {
      const b = layout.borderPx;
      tCtx.fillStyle = state.borderColor;
      tCtx.fillRect(0, 0, wPx, b);               // 上
      tCtx.fillRect(0, hPx - b, wPx, b);         // 下
      tCtx.fillRect(0, 0, b, hPx);               // 左
      tCtx.fillRect(wPx - b, 0, b, hPx);         // 右
    }

    // 5. 預覽專用安全輔助線（不會匯出）
    if (includeGuides && state.showGuides) {
      tCtx.save();
      const dashLen = Math.max(6, Math.round(wPx * 0.015));
      tCtx.lineWidth = Math.max(2, Math.round(wPx * 0.003));
      tCtx.setLineDash([dashLen, dashLen]);

      // 文字安全區線
      tCtx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
      tCtx.beginPath();
      tCtx.moveTo(layout.innerLeft, layout.innerTop + cmToPx(0.3));
      tCtx.lineTo(wPx - layout.borderPx, layout.innerTop + cmToPx(0.3));
      tCtx.stroke();

      // 圖片安全區框
      tCtx.strokeStyle = 'rgba(13, 148, 136, 0.65)';
      tCtx.strokeRect(
        layout.photoZoneLeft,
        layout.photoZoneTop,
        layout.photoZoneW,
        layout.photoZoneH
      );
      tCtx.restore();
    }

    return layout;
  }

  function renderPreview() {
    lastLayoutCache = renderCardToCanvas(el.cardCanvas, true);
    updateResolutionMeta();
  }

  function updateResolutionMeta() {
    const { wPx, hPx } = getCardDimensionsPx();
    el.resolutionBadge.textContent = `${state.cardWidthCm.toFixed(1)} × ${state.cardHeightCm.toFixed(1)} cm ・ ${wPx} × ${hPx} px (300 DPI)`;
    el.borderWidthVal.textContent = state.borderWidthCm.toFixed(2);
    el.borderWidthPx.textContent = `(${cmToPx(state.borderWidthCm)} px)`;
    el.fontSizeVal.textContent = state.fontSizePt;
    el.fontSizePx.textContent = `(${ptToPx(state.fontSizePt)} px)`;
    el.textOffsetVal.textContent = state.textOffsetCm.toFixed(2);
    el.photoScaleVal.textContent = state.photoScalePct;
    el.photoOffsetXVal.textContent = Math.round(state.photoOffsetX);
    el.photoOffsetYVal.textContent = Math.round(state.photoOffsetY);
  }

  // ---------- 2. 離屏遮罩合成與照片載入 ----------
  function rebuildCompositedPhoto() {
    if (!photo.loaded) return;
    const cCtx = photo.compositedCanvas.getContext('2d');
    cCtx.clearRect(0, 0, photo.width, photo.height);
    cCtx.globalCompositeOperation = 'source-over';
    cCtx.drawImage(photo.originalCanvas, 0, 0);
    cCtx.globalCompositeOperation = 'destination-in';
    cCtx.drawImage(photo.maskCanvas, 0, 0);
    cCtx.globalCompositeOperation = 'source-over';
  }

  function pushMaskHistory() {
    if (!photo.loaded || !photo.maskCanvas) return;
    const mCtx = photo.maskCanvas.getContext('2d', { willReadFrequently: true });
    const snapshot = mCtx.getImageData(0, 0, photo.width, photo.height);
    photo.maskHistory.push(snapshot);
    if (photo.maskHistory.length > MAX_UNDO_STEPS) {
      photo.maskHistory.shift();
    }
    updateUndoButtonState();
  }

  function undoMaskEdit() {
    if (!photo.loaded || photo.maskHistory.length === 0) return;
    const prev = photo.maskHistory.pop();
    const mCtx = photo.maskCanvas.getContext('2d');
    mCtx.putImageData(prev, 0, 0);
    rebuildCompositedPhoto();
    renderPreview();
    updateUndoButtonState();
    showToast('已復原上一步修圖');
  }

  function updateUndoButtonState() {
    el.undoBrushBtn.disabled = !photo.loaded || photo.maskHistory.length === 0;
  }

  function setPhotoControlsEnabled(enabled) {
    el.photoControlsPanel.classList.toggle('disabled-area', !enabled);
    el.removeBgBtn.disabled = !enabled || isRemovingBg;
    el.restoreOriginalBtn.disabled = !enabled || isRemovingBg;
    el.clearPhotoBtn.disabled = !enabled || isRemovingBg;
    el.modeEraseBtn.disabled = !enabled;
    el.modeRestoreBtn.disabled = !enabled;
    el.photoScaleSlider.disabled = !enabled;
    el.resetPhotoPosBtn.disabled = !enabled;
    el.resetPhotoAllBtn.disabled = !enabled;
    el.dpadBtns.forEach((btn) => { btn.disabled = !enabled; });
    el.brushShortcuts.forEach((btn) => { btn.disabled = !enabled; });
    updateUndoButtonState();

    if (!enabled) {
      setCanvasMode('move');
      el.stageHint.textContent = '請於右側輸入文字並上傳照片，即可直接在畫布上拖曳調整位置';
    } else {
      updateStageHint();
    }
  }

  function handlePhotoFile(file) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('請選擇 JPG、PNG 或 WEBP 格式的圖片檔案', 'error');
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);

      // 等比例限制最大邊長，確保手機也能順暢進行 300 DPI 合成與 AI 去背
      let targetW = img.naturalWidth || img.width;
      let targetH = img.naturalHeight || img.height;
      const maxDim = Math.max(targetW, targetH);
      if (maxDim > MAX_PHOTO_DIM) {
        const ratio = MAX_PHOTO_DIM / maxDim;
        targetW = Math.round(targetW * ratio);
        targetH = Math.round(targetH * ratio);
      }

      const origCanvas = document.createElement('canvas');
      origCanvas.width = targetW;
      origCanvas.height = targetH;
      const origCtx = origCanvas.getContext('2d');
      origCtx.drawImage(img, 0, 0, targetW, targetH);

      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = targetW;
      maskCanvas.height = targetH;
      const maskCtx = maskCanvas.getContext('2d', { willReadFrequently: true });
      // 若原圖本身已帶透明背景，保留其原始 Alpha 通道作為初始遮罩
      maskCtx.drawImage(origCanvas, 0, 0);
      // 確保原圖不透明區域 alpha 皆保留（對 PNG 去背圖友善，JPG 則全不透明）
      const compCanvas = document.createElement('canvas');
      compCanvas.width = targetW;
      compCanvas.height = targetH;

      photo.loaded = true;
      photo.width = targetW;
      photo.height = targetH;
      photo.originalCanvas = origCanvas;
      photo.maskCanvas = maskCanvas;
      photo.compositedCanvas = compCanvas;
      photo.maskHistory = [];
      photo.hasBgRemoved = false;

      // 重設縮放與位移，自動置中於文字下方安全區
      state.photoScalePct = 100;
      state.photoOffsetX = 0;
      state.photoOffsetY = 0;
      el.photoScaleSlider.value = 100;

      rebuildCompositedPhoto();
      setPhotoControlsEnabled(true);
      setCanvasMode('move');
      renderPreview();
      showToast('照片已載入（僅存於本機記憶體）', 'success');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      showToast('無法讀取此圖片檔案，請嘗試其他照片', 'error');
    };
    img.src = url;
  }

  function restoreOriginalPhoto() {
    if (!photo.loaded) return;
    pushMaskHistory();
    const mCtx = photo.maskCanvas.getContext('2d');
    mCtx.clearRect(0, 0, photo.width, photo.height);
    mCtx.drawImage(photo.originalCanvas, 0, 0);
    photo.hasBgRemoved = false;
    rebuildCompositedPhoto();
    renderPreview();
    showToast('已恢復為原始照片');
  }

  function clearCurrentPhoto() {
    photo.loaded = false;
    photo.width = 0;
    photo.height = 0;
    photo.originalCanvas = null;
    photo.maskCanvas = null;
    photo.compositedCanvas = null;
    photo.maskHistory = [];
    photo.hasBgRemoved = false;
    state.photoScalePct = 100;
    state.photoOffsetX = 0;
    state.photoOffsetY = 0;
    el.photoScaleSlider.value = 100;
    el.photoFileInput.value = '';
    setPhotoControlsEnabled(false);
    renderPreview();
  }

  // ---------- 3. 純前端本機 AI 去背（@imgly/background-removal via CDN） ----------
  async function loadBgRemovalLibrary() {
    if (cachedRemoveBackgroundFn) return cachedRemoveBackgroundFn;

    const cdnUrls = [
      'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm',
      'https://esm.sh/@imgly/background-removal@1.7.0'
    ];

    let lastErr = null;
    for (const url of cdnUrls) {
      try {
        const mod = await import(url);
        const fn = mod.removeBackground || mod.default;
        if (typeof fn === 'function') {
          cachedRemoveBackgroundFn = fn;
          return fn;
        }
      } catch (err) {
        lastErr = err;
        console.warn(`載入去背模組失敗 (${url}):`, err);
      }
    }
    throw lastErr || new Error('無法載入 AI 去背函式庫');
  }

  function updateBgProgress(text, pct) {
    el.bgProgressText.textContent = text;
    const clamped = clamp(Math.round(pct), 0, 100);
    el.bgProgressPct.textContent = `${clamped}%`;
    el.bgProgressFill.style.width = `${clamped}%`;
  }

  async function runAiBackgroundRemoval() {
    if (!photo.loaded || isRemovingBg) return;

    isRemovingBg = true;
    setPhotoControlsEnabled(true);
    el.bgProgressBox.classList.remove('hidden');
    updateBgProgress('正在初始化本機 AI 去背引擎...', 5);

    try {
      const removeBackground = await loadBgRemovalLibrary();

      // 將原圖轉為本機 Blob 傳入瀏覽器 WASM/ONNX 引擎（絕不上傳伺服器）
      const sourceBlob = await new Promise((resolve, reject) => {
        photo.originalCanvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error('無法轉換圖片資料'));
        }, 'image/png');
      });

      updateBgProgress('正在載入/快取本機 AI 模型...', 12);

      // 追蹤下載與推論進度；若直接以 file:// 開啟則改為主執行緒執行避免 Worker 跨來源限制
      let maxSeenPct = 12;
      const resultBlob = await removeBackground(sourceBlob, {
        model: 'isnet_quint8', // 輕量高準度量化模型（~40MB），適合電腦、平板與手機單執行緒執行
        proxyToWorker: window.location.protocol !== 'file:',
        output: {
          format: 'image/png',
          quality: 0.95
        },
        progress: (key, current, total) => {
          if (key && key.startsWith('fetch:')) {
            const ratio = total > 0 ? current / total : 0;
            const mapped = 12 + ratio * 68;
            if (mapped > maxSeenPct) maxSeenPct = mapped;
            updateBgProgress('首次下載 AI 模型至本機快取（不傳送照片）...', maxSeenPct);
          } else if (key && key.startsWith('compute:')) {
            const ratio = total > 0 ? current / total : 0.5;
            const mapped = 80 + ratio * 18;
            if (mapped > maxSeenPct) maxSeenPct = mapped;
            updateBgProgress('正在瀏覽器本機進行 AI 去背運算...', maxSeenPct);
          }
        }
      });

      updateBgProgress('正在合成純白圖卡底色...', 98);

      // 讀取透明 PNG 結果並寫入遮罩畫布（保留「保留筆刷」補回原圖能力）
      const resultUrl = URL.createObjectURL(resultBlob);
      const resultImg = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = (e) => reject(e);
        img.src = resultUrl;
      });
      URL.revokeObjectURL(resultUrl);

      pushMaskHistory();
      const mCtx = photo.maskCanvas.getContext('2d');
      mCtx.clearRect(0, 0, photo.width, photo.height);
      mCtx.drawImage(resultImg, 0, 0, photo.width, photo.height);

      photo.hasBgRemoved = true;
      rebuildCompositedPhoto();
      renderPreview();

      updateBgProgress('本機 AI 去背完成！', 100);
      showToast('AI 去背完成！可使用「擦除/保留筆刷」微調邊緣', 'success', 3500);

      setTimeout(() => {
        el.bgProgressBox.classList.add('hidden');
      }, 1500);
    } catch (err) {
      console.error('AI 去背錯誤:', err);
      el.bgProgressBox.classList.add('hidden');
      showToast('AI 去背模型載入失敗（首次使用需連網快取模型），您仍可使用「擦除筆刷」手動去背。', 'error', 5000);
    } finally {
      isRemovingBg = false;
      setPhotoControlsEnabled(photo.loaded);
    }
  }

  // ---------- 4. 畫布互動：拖曳移動 & 擦除/保留筆刷 ----------
  function setCanvasMode(mode) {
    if ((mode === 'erase' || mode === 'restore') && !photo.loaded) {
      mode = 'move';
    }
    state.mode = mode;

    [el.modeMoveBtn, el.modeEraseBtn, el.modeRestoreBtn].forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === mode);
    });

    const isBrush = mode === 'erase' || mode === 'restore';
    el.brushBar.classList.toggle('hidden', !isBrush);
    el.cardCanvas.classList.toggle('brush-mode', isBrush);
    el.brushCursor.classList.toggle('erase-cursor', mode === 'erase');
    el.brushCursor.classList.toggle('restore-cursor', mode === 'restore');

    if (!isBrush) {
      el.brushCursor.classList.add('hidden');
    }

    if (mode === 'erase') {
      el.brushModeHint.textContent = '目前為「擦除筆刷（紅框）」：在畫布上塗抹可去掉多餘背景雜物。';
    } else if (mode === 'restore') {
      el.brushModeHint.textContent = '目前為「保留筆刷（綠框）」：在畫布上塗抹可補回被誤刪的物體邊緣。';
    }

    updateStageHint();
  }

  function updateStageHint() {
    if (!photo.loaded) {
      el.stageHint.textContent = '請於右側輸入文字並上傳照片，即可直接在畫布上拖曳調整位置';
      return;
    }
    if (state.mode === 'move') {
      el.stageHint.textContent = '目前模式：移動圖片（直接拖曳畫布可微調主體位置）';
    } else if (state.mode === 'erase') {
      el.stageHint.textContent = '目前模式：擦除筆刷（直接塗抹多餘背景，支援觸控與復原）';
    } else {
      el.stageHint.textContent = '目前模式：保留筆刷（塗抹可將被誤刪的原圖邊緣補回）';
    }
  }

  function clientToCardCoords(clientX, clientY) {
    const rect = el.cardCanvas.getBoundingClientRect();
    const scaleX = el.cardCanvas.width / rect.width;
    const scaleY = el.cardCanvas.height / rect.height;
    return {
      cardX: (clientX - rect.left) * scaleX,
      cardY: (clientY - rect.top) * scaleY,
      relX: clientX - rect.left,
      relY: clientY - rect.top,
      displayScale: scaleX
    };
  }

  function paintBrushAt(cardX, cardY, displayScale, isStart) {
    if (!photo.loaded || !lastLayoutCache || !lastLayoutCache.photoDraw) return;

    const { drawX, drawY, scale } = lastLayoutCache.photoDraw;
    const imgX = (cardX - drawX) / scale;
    const imgY = (cardY - drawY) / scale;

    // 螢幕顯示的筆刷直徑（px）轉換到遮罩畫布像素半徑
    const cardRadius = (state.brushSizePx / 2) * displayScale;
    const imgRadius = Math.max(1, cardRadius / scale);

    const mCtx = photo.maskCanvas.getContext('2d');
    const isErase = state.mode === 'erase';
    const softness = state.brushSoftnessPct / 100; // 0 ~ 0.8

    const drawStamp = (cx, cy) => {
      mCtx.save();
      mCtx.globalCompositeOperation = isErase ? 'destination-out' : 'source-over';

      if (softness <= 0.01) {
        mCtx.fillStyle = '#FFFFFF';
        mCtx.beginPath();
        mCtx.arc(cx, cy, imgRadius, 0, Math.PI * 2);
        mCtx.fill();
      } else {
        const innerR = imgRadius * (1 - softness);
        const grad = mCtx.createRadialGradient(cx, cy, innerR, cx, cy, imgRadius);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        mCtx.fillStyle = grad;
        mCtx.beginPath();
        mCtx.arc(cx, cy, imgRadius, 0, Math.PI * 2);
        mCtx.fill();
      }
      mCtx.restore();
    };

    if (isStart || pointer.lastImgX === null) {
      drawStamp(imgX, imgY);
    } else {
      const dx = imgX - pointer.lastImgX;
      const dy = imgY - pointer.lastImgY;
      const dist = Math.hypot(dx, dy);
      const step = Math.max(1.5, imgRadius * 0.25);
      const steps = Math.ceil(dist / step);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        drawStamp(pointer.lastImgX + dx * t, pointer.lastImgY + dy * t);
      }
    }

    pointer.lastImgX = imgX;
    pointer.lastImgY = imgY;

    rebuildCompositedPhoto();
    renderPreview();
  }

  function updateBrushCursorVisual(clientX, clientY) {
    if (state.mode !== 'erase' && state.mode !== 'restore') {
      el.brushCursor.classList.add('hidden');
      return;
    }
    const rect = el.cardCanvas.getBoundingClientRect();
    const relX = clientX - rect.left;
    const relY = clientY - rect.top;
    if (relX < 0 || relY < 0 || relX > rect.width || relY > rect.height) {
      el.brushCursor.classList.add('hidden');
      return;
    }
    el.brushCursor.classList.remove('hidden');
    el.brushCursor.style.width = `${state.brushSizePx}px`;
    el.brushCursor.style.height = `${state.brushSizePx}px`;
    el.brushCursor.style.left = `${relX}px`;
    el.brushCursor.style.top = `${relY}px`;
  }

  // 綁定指標事件（統一支援滑鼠與手機/平板觸控）
  el.cardCanvas.addEventListener('pointerdown', (e) => {
    if (!photo.loaded) return;
    e.preventDefault();
    el.cardCanvas.setPointerCapture(e.pointerId);
    pointer.active = true;
    pointer.pointerId = e.pointerId;

    const coords = clientToCardCoords(e.clientX, e.clientY);

    if (state.mode === 'move') {
      el.cardCanvas.classList.add('dragging');
      pointer.startX = coords.cardX;
      pointer.startY = coords.cardY;
      pointer.origOffsetX = state.photoOffsetX;
      pointer.origOffsetY = state.photoOffsetY;
    } else {
      pushMaskHistory();
      pointer.lastImgX = null;
      pointer.lastImgY = null;
      updateBrushCursorVisual(e.clientX, e.clientY);
      paintBrushAt(coords.cardX, coords.cardY, coords.displayScale, true);
    }
  });

  el.cardCanvas.addEventListener('pointermove', (e) => {
    if (state.mode === 'erase' || state.mode === 'restore') {
      updateBrushCursorVisual(e.clientX, e.clientY);
    }
    if (!pointer.active || e.pointerId !== pointer.pointerId) return;
    e.preventDefault();

    const coords = clientToCardCoords(e.clientX, e.clientY);
    if (state.mode === 'move') {
      state.photoOffsetX = Math.round(pointer.origOffsetX + (coords.cardX - pointer.startX));
      state.photoOffsetY = Math.round(pointer.origOffsetY + (coords.cardY - pointer.startY));
      renderPreview();
    } else {
      paintBrushAt(coords.cardX, coords.cardY, coords.displayScale, false);
    }
  });

  const endPointerInteraction = (e) => {
    if (!pointer.active) return;
    if (e.pointerId === pointer.pointerId) {
      pointer.active = false;
      pointer.pointerId = null;
      pointer.lastImgX = null;
      el.cardCanvas.classList.remove('dragging');
    }
  };

  el.cardCanvas.addEventListener('pointerup', endPointerInteraction);
  el.cardCanvas.addEventListener('pointercancel', endPointerInteraction);
  el.cardCanvas.addEventListener('pointerleave', () => {
    el.brushCursor.classList.add('hidden');
  });

  // ---------- 5. 單張 300 DPI JPG 匯出 ----------
  function createCleanExportCanvas() {
    const exportCanvas = document.createElement('canvas');
    renderCardToCanvas(exportCanvas, false);
    return exportCanvas;
  }

  function exportSingleCardJpg() {
    const exportCanvas = createCleanExportCanvas();
    const baseName = sanitizeFilename(state.text) || `視覺圖卡_${formatTimestamp()}`;
    exportCanvas.toBlob(
      (blob) => {
        if (!blob) {
          showToast('匯出失敗，請重試', 'error');
          return;
        }
        downloadBlob(blob, `${baseName}.jpg`);
        showToast(`已下載「${baseName}.jpg」(300 DPI)`, 'success');
      },
      'image/jpeg',
      0.95
    );
  }

  // ---------- 6. A4 拼版購物車與自動排版引擎 ----------
  function addCurrentCardToA4(copiesCount) {
    const copies = clamp(parseInt(copiesCount, 10) || 1, 1, 50);
    const exportCanvas = createCleanExportCanvas();
    const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.95);
    const title = state.text.trim() || `未命名圖卡 #${state.a4Queue.length + 1}`;
    const { wPx, hPx } = getCardDimensionsPx();

    const img = new Image();
    img.onload = () => {
      state.a4Queue.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title,
        widthCm: state.cardWidthCm,
        heightCm: state.cardHeightCm,
        widthPx: wPx,
        heightPx: hPx,
        copies,
        dataUrl,
        img
      });
      renderA4All();
      // 若折疊中則自動展開提醒
      if (el.a4DrawerInner.classList.contains('collapsed')) {
        setA4Collapsed(false);
      }
      showToast(`已將「${title}」× ${copies} 張加入 A4 拼版清單`, 'success');
    };
    img.src = dataUrl;
  }

  // 計算 A4 多頁自動拼版座標（300 DPI，保留裁切間距，整頁置中對齊）
  function computeA4Pages() {
    const items = [];
    for (const entry of state.a4Queue) {
      for (let i = 0; i < entry.copies; i++) {
        items.push(entry);
      }
    }
    if (items.length === 0) return [];

    const gapPx = cmToPx(state.a4GapCm);
    const minMarginX = cmToPx(0.3); // 讓兩張 10cm 標示卡也能並排不浪費紙張
    const minMarginY = cmToPx(0.4);
    const usableW = A4_W_PX - minMarginX * 2;
    const usableH = A4_H_PX - minMarginY * 2;

    const pages = [];
    let currentPageRows = [];
    let currentPageUsedH = 0;

    let rowItems = [];
    let rowUsedW = 0;
    let rowMaxH = 0;

    const finalizeRow = () => {
      if (rowItems.length === 0) return;
      const neededH = currentPageRows.length === 0 ? rowMaxH : currentPageUsedH + gapPx + rowMaxH;
      if (currentPageRows.length > 0 && neededH > usableH) {
        pages.push({ rows: currentPageRows, totalH: currentPageUsedH });
        currentPageRows = [];
        currentPageUsedH = 0;
      }
      currentPageRows.push({
        items: rowItems,
        rowW: rowUsedW,
        rowH: rowMaxH
      });
      currentPageUsedH =
        currentPageRows.length === 1 ? rowMaxH : currentPageUsedH + gapPx + rowMaxH;
      rowItems = [];
      rowUsedW = 0;
      rowMaxH = 0;
    };

    for (const card of items) {
      // 確保單張超寬圖卡不會超出 A4 可用寬度
      const w = Math.min(card.widthPx, usableW);
      const h = Math.min(card.heightPx, usableH);
      const neededW = rowItems.length === 0 ? w : rowUsedW + gapPx + w;

      if (rowItems.length > 0 && neededW > usableW) {
        finalizeRow();
      }
      rowItems.push({ card, w, h });
      rowUsedW = rowItems.length === 1 ? w : rowUsedW + gapPx + w;
      rowMaxH = Math.max(rowMaxH, h);
    }
    finalizeRow();

    if (currentPageRows.length > 0) {
      pages.push({ rows: currentPageRows, totalH: currentPageUsedH });
    }

    // 將每頁區塊水平與垂直置中於 A4 紙面（6.5×6.5cm 自然成為 3欄×4列 = 12張整齊居中）
    return pages.map((page) => {
      const placements = [];
      const maxRowW = Math.max(...page.rows.map((r) => r.rowW));
      const startY = Math.round((A4_H_PX - page.totalH) / 2);
      const blockStartX = Math.round((A4_W_PX - maxRowW) / 2);

      let cursorY = startY;
      for (const row of page.rows) {
        let cursorX = blockStartX;
        for (const item of row.items) {
          placements.push({
            card: item.card,
            x: cursorX,
            y: cursorY,
            w: item.w,
            h: item.h
          });
          cursorX += item.w + gapPx;
        }
        cursorY += row.rowH + gapPx;
      }
      return { placements };
    });
  }

  // 將單一 A4 頁繪製到指定解析度 Canvas（scale=1 為 300 DPI 原寸，預覽可用縮放比例省記憶體）
  function renderA4PageToCanvas(pageData, targetCanvas, scale = 1) {
    const w = Math.round(A4_W_PX * scale);
    const h = Math.round(A4_H_PX * scale);
    targetCanvas.width = w;
    targetCanvas.height = h;
    const pCtx = targetCanvas.getContext('2d');

    pCtx.fillStyle = '#FFFFFF';
    pCtx.fillRect(0, 0, w, h);

    pCtx.imageSmoothingEnabled = true;
    pCtx.imageSmoothingQuality = 'high';

    for (const p of pageData.placements) {
      const dx = p.x * scale;
      const dy = p.y * scale;
      const dw = p.w * scale;
      const dh = p.h * scale;

      pCtx.drawImage(p.card.img, dx, dy, dw, dh);

      // 選用：淡灰裁切參考線（方便教保人員使用裁紙機對齊）
      if (state.a4ShowCutLines) {
        pCtx.save();
        pCtx.strokeStyle = '#94A3B8';
        pCtx.lineWidth = Math.max(1, 2 * scale);
        const tick = Math.max(6, 22 * scale);
        const offset = Math.max(1, 3 * scale);

        // 四角十字裁切標記
        pCtx.beginPath();
        // 左上
        pCtx.moveTo(dx - tick, dy);
        pCtx.lineTo(dx - offset, dy);
        pCtx.moveTo(dx, dy - tick);
        pCtx.lineTo(dx, dy - offset);
        // 右上
        pCtx.moveTo(dx + dw + offset, dy);
        pCtx.lineTo(dx + dw + tick, dy);
        pCtx.moveTo(dx + dw, dy - tick);
        pCtx.lineTo(dx + dw, dy - offset);
        // 左下
        pCtx.moveTo(dx - tick, dy + dh);
        pCtx.lineTo(dx - offset, dy + dh);
        pCtx.moveTo(dx, dy + dh + offset);
        pCtx.lineTo(dx, dy + dh + tick);
        // 右下
        pCtx.moveTo(dx + dw + offset, dy + dh);
        pCtx.lineTo(dx + dw + tick, dy + dh);
        pCtx.moveTo(dx + dw, dy + dh + offset);
        pCtx.lineTo(dx + dw, dy + dh + tick);
        pCtx.stroke();
        pCtx.restore();
      }
    }
  }

  function renderA4QueueList() {
    el.a4QueueList.innerHTML = '';

    if (state.a4Queue.length === 0) {
      el.a4QueueList.innerHTML = `
        <div class="empty-state">
          <p>目前清單為空</p>
          <span>在上方製作完圖卡後，點擊「加入 A4 拼版清單」，即可批次排版列印。</span>
        </div>`;
      return;
    }

    state.a4Queue.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'queue-item';

      const thumb = document.createElement('img');
      thumb.className = 'queue-thumb';
      thumb.src = item.dataUrl;
      thumb.alt = item.title;

      const info = document.createElement('div');
      info.className = 'queue-info';

      const titleEl = document.createElement('div');
      titleEl.className = 'queue-title';
      titleEl.textContent = item.title;

      const metaEl = document.createElement('div');
      metaEl.className = 'queue-meta';
      metaEl.textContent = `${item.widthCm.toFixed(1)} × ${item.heightCm.toFixed(1)} cm`;

      const controls = document.createElement('div');
      controls.className = 'queue-controls';

      const minusBtn = document.createElement('button');
      minusBtn.type = 'button';
      minusBtn.className = 'qty-btn';
      minusBtn.textContent = '−';
      minusBtn.setAttribute('aria-label', '減少份數');
      minusBtn.addEventListener('click', () => updateQueueItemCopies(item.id, item.copies - 1));

      const qtyInput = document.createElement('input');
      qtyInput.type = 'number';
      qtyInput.className = 'qty-input';
      qtyInput.value = item.copies;
      qtyInput.min = 1;
      qtyInput.max = 50;
      qtyInput.setAttribute('aria-label', '列印份數');
      qtyInput.addEventListener('change', () => {
        updateQueueItemCopies(item.id, parseInt(qtyInput.value, 10) || 1);
      });

      const plusBtn = document.createElement('button');
      plusBtn.type = 'button';
      plusBtn.className = 'qty-btn';
      plusBtn.textContent = '+';
      plusBtn.setAttribute('aria-label', '增加份數');
      plusBtn.addEventListener('click', () => updateQueueItemCopies(item.id, item.copies + 1));

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'queue-remove-btn';
      removeBtn.textContent = '移除';
      removeBtn.addEventListener('click', () => removeQueueItem(item.id));

      controls.append(minusBtn, qtyInput, plusBtn, removeBtn);
      info.append(titleEl, metaEl, controls);
      row.append(thumb, info);
      el.a4QueueList.appendChild(row);
    });
  }

  function updateQueueItemCopies(id, newCopies) {
    const item = state.a4Queue.find((q) => q.id === id);
    if (!item) return;
    item.copies = clamp(newCopies, 1, 50);
    renderA4All();
  }

  function removeQueueItem(id) {
    state.a4Queue = state.a4Queue.filter((q) => q.id !== id);
    renderA4All();
  }

  function renderA4PreviewPages() {
    state.a4Pages = computeA4Pages();
    el.a4PagesContainer.innerHTML = '';

    const totalCards = state.a4Queue.reduce((sum, item) => sum + item.copies, 0);
    const totalPages = state.a4Pages.length;

    el.headerCartBadge.textContent = totalCards;
    el.a4CountPill.textContent = `共 ${totalCards} 張 / ${totalPages} 頁 A4`;

    const hasItems = totalPages > 0;
    el.exportA4JpgBtn.disabled = !hasItems;
    el.exportA4PdfBtn.disabled = !hasItems;
    el.printA4Btn.disabled = !hasItems;
    el.clearA4QueueBtn.disabled = !hasItems;

    if (!hasItems) {
      el.a4SummaryText.textContent =
        '尚未加入圖卡・A4 標準尺寸（21.0 × 29.7 cm，300 DPI），6.5×6.5cm 圖卡每頁可排 12 張';
      el.a4PagesContainer.innerHTML = `
        <div class="empty-a4-sheet">
          <div class="empty-a4-inner">
            <strong>A4 紙張預覽區</strong>
            <span>21.0 × 29.7 cm（300 DPI）</span>
            <small>6.5 × 6.5 cm 圖卡可自動排入 3 欄 × 4 列 = 12 張</small>
          </div>
        </div>`;
      return;
    }

    el.a4SummaryText.textContent = `已加入 ${state.a4Queue.length} 款圖卡、共 ${totalCards} 張，自動排版為 ${totalPages} 頁 A4（間距 ${state.a4GapCm.toFixed(1)} cm）`;

    // 預覽以 0.35 縮放渲染（約 868×1228 px）兼顧清晰度與流暢度；實際匯出與列印則使用 1.0 全 300 DPI
    state.a4Pages.forEach((pageData, idx) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'a4-page-card';

      const previewCanvas = document.createElement('canvas');
      previewCanvas.className = 'a4-page-canvas';
      renderA4PageToCanvas(pageData, previewCanvas, 0.35);

      const label = document.createElement('div');
      label.className = 'a4-page-label';
      label.textContent = `第 ${idx + 1} 頁 / 共 ${totalPages} 頁（本頁 ${pageData.placements.length} 張）`;

      wrapper.append(previewCanvas, label);
      el.a4PagesContainer.appendChild(wrapper);
    });
  }

  function renderA4All() {
    renderA4QueueList();
    renderA4PreviewPages();
  }

  // 匯出 A4 全解析 300 DPI JPG
  async function exportA4Jpg() {
    if (state.a4Pages.length === 0) return;
    const ts = formatTimestamp();
    const fullCanvas = document.createElement('canvas');

    for (let i = 0; i < state.a4Pages.length; i++) {
      renderA4PageToCanvas(state.a4Pages[i], fullCanvas, 1);
      const blob = await new Promise((resolve) => fullCanvas.toBlob(resolve, 'image/jpeg', 0.95));
      if (blob) {
        const suffix = state.a4Pages.length > 1 ? `_第${i + 1}頁` : '';
        downloadBlob(blob, `A4圖卡拼版_${ts}${suffix}.jpg`);
      }
      // 多頁下載時稍作間隔避免瀏覽器阻擋連續下載
      if (state.a4Pages.length > 1) {
        await new Promise((r) => setTimeout(r, 260));
      }
    }
    showToast(`已匯出 ${state.a4Pages.length} 頁 A4 拼版 JPG（300 DPI）`, 'success');
  }

  // 匯出原寸 A4 PDF（210 × 297 mm）
  async function exportA4Pdf() {
    if (state.a4Pages.length === 0) return;

    if (!window.jspdf || !window.jspdf.jsPDF) {
      showToast('PDF 函式庫尚未載入（離線狀態請改按「直接瀏覽器列印 → 另存為 PDF」）', 'error', 4500);
      return;
    }

    try {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true
      });

      const fullCanvas = document.createElement('canvas');
      for (let i = 0; i < state.a4Pages.length; i++) {
        if (i > 0) doc.addPage('a4', 'portrait');
        renderA4PageToCanvas(state.a4Pages[i], fullCanvas, 1);
        const imgData = fullCanvas.toDataURL('image/jpeg', 0.94);
        doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }

      const filename = `A4圖卡拼版_${formatTimestamp()}.pdf`;
      doc.save(filename);
      showToast(`已匯出原寸 A4 PDF（共 ${state.a4Pages.length} 頁）`, 'success');
    } catch (err) {
      console.error('PDF 匯出錯誤:', err);
      showToast('PDF 產生過程發生錯誤，建議改用「直接瀏覽器列印」', 'error');
    }
  }

  // 直接呼叫瀏覽器列印（全 300 DPI 原寸 A4）
  async function printA4Pages() {
    if (state.a4Pages.length === 0) return;
    el.printContainer.innerHTML = '';

    const fullCanvas = document.createElement('canvas');
    const decodePromises = [];

    for (let i = 0; i < state.a4Pages.length; i++) {
      renderA4PageToCanvas(state.a4Pages[i], fullCanvas, 1);
      const pageDiv = document.createElement('div');
      pageDiv.className = 'print-page';

      const img = document.createElement('img');
      img.src = fullCanvas.toDataURL('image/jpeg', 0.95);
      img.alt = `A4 圖卡拼版第 ${i + 1} 頁`;
      pageDiv.appendChild(img);
      el.printContainer.appendChild(pageDiv);

      if (img.decode) {
        decodePromises.push(img.decode().catch(() => {}));
      }
    }

    await Promise.all(decodePromises);
    window.print();
  }

  function setA4Collapsed(collapsed) {
    el.a4DrawerInner.classList.toggle('collapsed', collapsed);
    el.a4ToggleHeader.setAttribute('aria-expanded', String(!collapsed));
  }

  // ---------- 7. 事件監聽綁定 ----------
  function bindEvents() {
    // 預覽輔助線開關
    el.showGuidesCheck.addEventListener('change', () => {
      state.showGuides = el.showGuidesCheck.checked;
      renderPreview();
    });

    // 工具列模式切換
    [el.modeMoveBtn, el.modeEraseBtn, el.modeRestoreBtn].forEach((btn) => {
      btn.addEventListener('click', () => setCanvasMode(btn.dataset.mode));
    });

    el.brushShortcuts.forEach((btn) => {
      btn.addEventListener('click', () => {
        setCanvasMode(btn.dataset.mode);
        if (window.innerWidth <= 980) {
          el.cardCanvas.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      });
    });

    el.undoBrushBtn.addEventListener('click', undoMaskEdit);

    // 筆刷大小與柔化
    el.brushSizeSlider.addEventListener('input', () => {
      state.brushSizePx = parseInt(el.brushSizeSlider.value, 10);
      el.brushSizeVal.textContent = state.brushSizePx;
    });

    el.brushSoftnessSlider.addEventListener('input', () => {
      state.brushSoftnessPct = parseInt(el.brushSoftnessSlider.value, 10);
      el.brushSoftnessVal.textContent = state.brushSoftnessPct;
    });

    // 步驟 1：快速尺寸切換
    el.presetBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        el.presetBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');

        const w = parseFloat(btn.dataset.w);
        const h = parseFloat(btn.dataset.h);
        const recFont = parseInt(btn.dataset.font, 10);

        state.cardWidthCm = w;
        state.cardHeightCm = h;
        state.fontSizePt = recFont;
        state.photoOffsetX = 0;
        state.photoOffsetY = 0;

        el.cardWidthInput.value = w.toFixed(1);
        el.cardHeightInput.value = h.toFixed(1);
        el.fontSizeSlider.value = recFont;

        renderPreview();
      });
    });

    // 自訂公分尺寸輸入
    const onCustomDimChange = () => {
      const w = clamp(parseFloat(el.cardWidthInput.value) || 6.5, 2.0, 20.0);
      const h = clamp(parseFloat(el.cardHeightInput.value) || 6.5, 2.0, 28.0);
      state.cardWidthCm = w;
      state.cardHeightCm = h;

      // 更新預設按鈕選中狀態
      el.presetBtns.forEach((btn) => {
        const match =
          Math.abs(parseFloat(btn.dataset.w) - w) < 0.05 &&
          Math.abs(parseFloat(btn.dataset.h) - h) < 0.05;
        btn.classList.toggle('active', match);
      });

      renderPreview();
    };
    el.cardWidthInput.addEventListener('input', onCustomDimChange);
    el.cardHeightInput.addEventListener('input', onCustomDimChange);

    // 外框顏色與粗細
    el.swatchBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        el.swatchBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.borderColor = btn.dataset.color;
        el.borderColorInput.value = state.borderColor;
        renderPreview();
      });
    });

    el.borderColorInput.addEventListener('input', () => {
      state.borderColor = el.borderColorInput.value;
      el.swatchBtns.forEach((b) => {
        b.classList.toggle('active', b.dataset.color.toLowerCase() === state.borderColor.toLowerCase());
      });
      renderPreview();
    });

    el.borderWidthSlider.addEventListener('input', () => {
      state.borderWidthCm = parseFloat(el.borderWidthSlider.value);
      renderPreview();
    });

    // 步驟 2：文字設定
    el.cardTextInput.addEventListener('input', () => {
      state.text = el.cardTextInput.value;
      renderPreview();
    });

    el.fontSizeSlider.addEventListener('input', () => {
      state.fontSizePt = parseInt(el.fontSizeSlider.value, 10);
      renderPreview();
    });

    el.textOffsetSlider.addEventListener('input', () => {
      state.textOffsetCm = parseFloat(el.textOffsetSlider.value);
      renderPreview();
    });

    el.autoFitTextCheck.addEventListener('change', () => {
      state.autoFitText = el.autoFitTextCheck.checked;
      renderPreview();
    });

    el.textColorInput.addEventListener('input', () => {
      state.textColor = el.textColorInput.value;
      renderPreview();
    });

    // 步驟 3：上傳照片（點擊、鍵盤與拖曳）
    el.uploadDropzone.addEventListener('click', () => el.photoFileInput.click());
    el.uploadDropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.photoFileInput.click();
      }
    });

    el.photoFileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        handlePhotoFile(e.target.files[0]);
      }
    });

    el.uploadDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      el.uploadDropzone.classList.add('dragover');
    });
    el.uploadDropzone.addEventListener('dragleave', () => {
      el.uploadDropzone.classList.remove('dragover');
    });
    el.uploadDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.uploadDropzone.classList.remove('dragover');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) {
        handlePhotoFile(e.dataTransfer.files[0]);
      }
    });

    // AI 去背與原圖管理
    el.removeBgBtn.addEventListener('click', runAiBackgroundRemoval);
    el.restoreOriginalBtn.addEventListener('click', restoreOriginalPhoto);
    el.clearPhotoBtn.addEventListener('click', () => {
      clearCurrentPhoto();
      showToast('已移除目前照片');
    });

    // 照片縮放與方向微調
    el.photoScaleSlider.addEventListener('input', () => {
      state.photoScalePct = parseInt(el.photoScaleSlider.value, 10);
      renderPreview();
    });

    el.dpadBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!photo.loaded) return;
        state.photoOffsetX += parseInt(btn.dataset.dx, 10);
        state.photoOffsetY += parseInt(btn.dataset.dy, 10);
        renderPreview();
      });
    });

    el.resetPhotoPosBtn.addEventListener('click', () => {
      state.photoOffsetX = 0;
      state.photoOffsetY = 0;
      renderPreview();
    });

    el.resetPhotoAllBtn.addEventListener('click', () => {
      state.photoScalePct = 100;
      state.photoOffsetX = 0;
      state.photoOffsetY = 0;
      el.photoScaleSlider.value = 100;
      renderPreview();
    });

    // 步驟 4 & 快捷按鈕
    el.downloadJpgBtn.addEventListener('click', exportSingleCardJpg);
    el.quickDownloadBtn.addEventListener('click', exportSingleCardJpg);

    el.addToA4Btn.addEventListener('click', () => {
      addCurrentCardToA4(el.initialCopiesInput.value);
    });
    el.quickAddToA4Btn.addEventListener('click', () => {
      addCurrentCardToA4(el.initialCopiesInput.value);
    });

    el.newCardBtn.addEventListener('click', () => {
      state.text = '';
      el.cardTextInput.value = '';
      clearCurrentPhoto();
      el.initialCopiesInput.value = 1;
      renderPreview();
      el.cardTextInput.focus();
      showToast('已清空文字與照片，可製作下一張圖卡');
    });

    // 頁首跳轉與 A4 折疊切換
    el.jumpToA4Btn.addEventListener('click', () => {
      setA4Collapsed(false);
      el.a4Section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    el.a4ToggleHeader.addEventListener('click', () => {
      const isCollapsed = el.a4DrawerInner.classList.contains('collapsed');
      setA4Collapsed(!isCollapsed);
    });

    el.a4GapInput.addEventListener('input', () => {
      state.a4GapCm = clamp(parseFloat(el.a4GapInput.value) || 0, 0, 2.0);
      renderA4PreviewPages();
    });

    el.a4CutLinesCheck.addEventListener('change', () => {
      state.a4ShowCutLines = el.a4CutLinesCheck.checked;
      renderA4PreviewPages();
    });

    el.exportA4JpgBtn.addEventListener('click', exportA4Jpg);
    el.exportA4PdfBtn.addEventListener('click', exportA4Pdf);
    el.printA4Btn.addEventListener('click', printA4Pages);
    el.clearA4QueueBtn.addEventListener('click', () => {
      if (state.a4Queue.length === 0) return;
      state.a4Queue = [];
      renderA4All();
      showToast('已清空 A4 拼版清單');
    });

    // 鍵盤快捷鍵：Ctrl+Z 復原筆刷
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA' && photo.maskHistory.length > 0) {
          e.preventDefault();
          undoMaskEdit();
        }
      }
    });
  }

  // ---------- 初始化 ----------
  function init() {
    bindEvents();
    setPhotoControlsEnabled(false);
    renderPreview();
    renderA4All();

    // 等待 Google Fonts Noto Sans TC 載入完成後重繪，確保首次顯示即為清晰黑體
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        renderPreview();
      });
    }
  }

  init();
})();
