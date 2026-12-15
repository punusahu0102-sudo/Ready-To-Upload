/**
 * Ready To Upload — Multi-File Client-Side Photo & Document Preparation Engine
 * Operates purely on Canvas API and in-memory pixel state.
 */

document.addEventListener('DOMContentLoaded', () => {
  // =========================================================================
  // MULTI-FILE APPLICATION STATE
  // =========================================================================
  const state = {
    files: [],                   // Array of loaded file state objects (max 6)
    activeFileIndex: -1,         // Index into state.files
    activeTool: null,            // 'crop' | 'adjust' | 'converter' | 'compress' | null (No tool pre-selected on first entry!)
    lastSelectedFormat: null,    // Most recent format selected across session
    lastSelectedCompress: null,  // Most recent compress target selected across session
    showDimensions: false,       // Toggle pixel resolution overlay on canvas
    applyAllConverter: false,    // Batch apply format to all documents
    applyAllCompress: false      // Batch apply compression to all documents
  };

  // Configure PDF.js Worker
  if (window.pdfjsLib) {
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  }

  // Next tool sequence map
  const nextToolMap = {
    crop: 'adjust',
    adjust: 'converter',
    converter: 'compress',
    compress: 'converter' // Reverse sequence for 4th tool!
  };

  const toolDisplayNames = {
    crop: 'Crop & Ratio',
    adjust: 'Adjust Tone',
    converter: 'Convert Format',
    compress: 'Compress Size'
  };

  const toolStepNumbers = {
    crop: 1,
    adjust: 2,
    converter: 3,
    compress: 4
  };

  const formatDisplayNames = {
    JPG: 'JPG',
    PDF: 'PDF',
    PNG: 'PNG',
    WEBP: 'WebP'
  };

  const toolIcons = {
    crop: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"></path><path d="M18 22V8a2 2 0 0 0-2-2H2"></path></svg>',
    adjust: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"></circle><line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line><line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line></svg>',
    converter: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line></svg>',
    compress: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>'
  };

  // Aspect ratio numerical map (Width / Height)
  const ratioValues = {
    '3.5:4.5': 3.5 / 4.5,        // ~0.7778 (Passport)
    '3.5x4.5': 3.5 / 4.5,        // ~0.7778 (Passport alternate format)
    '7:2': 7 / 2,                // 3.5 (Signature Strip)
    '7x2': 7 / 2,                // 3.5 (Signature Strip alternate format)
    '1:1': 1.0,                  // 1.0 (Square)
    '1x1': 1.0,                  // 1.0 (Square alternate format)
    '2:1': 2.0,                  // 2.0 (Declaration Banner)
    '2x1': 2.0,                  // 2.0 (Declaration Banner alternate format)
    '1:1.41': 1 / 1.414,         // ~0.707 (Document / A4 Ratio)
    '1x1.41': 1 / 1.414,         // ~0.707 (Document alternate format)
    'custom': null               // Freeform
  };

  function getNormalizedRatioValue(ratio) {
    if (!ratio || ratio === 'custom' || ratio === 'free') return null;
    if (typeof ratio === 'number') return ratio > 0 ? ratio : null;
    const str = String(ratio).trim().toLowerCase();
    if (ratioValues[str] !== undefined) return ratioValues[str];
    const normalizedKey = str.replace(':', 'x');
    if (ratioValues[normalizedKey] !== undefined) return ratioValues[normalizedKey];
    const parts = str.split(/[:xX\/]/);
    if (parts.length === 2) {
      const w = parseFloat(parts[0]);
      const h = parseFloat(parts[1]);
      if (!isNaN(w) && !isNaN(h) && w > 0 && h > 0) {
        return w / h;
      }
    }
    return null;
  }

  // Helper to get active file object
  function getActiveFile() {
    if (state.activeFileIndex >= 0 && state.activeFileIndex < state.files.length) {
      return state.files[state.activeFileIndex];
    }
    return null;
  }

  // =========================================================================
  // DOM ELEMENT REFERENCES
  // =========================================================================
  // Top navigation & Header
  const topToolNav = document.getElementById('top-tool-nav');
  const topPillBtns = document.querySelectorAll('.tool-pill-btn');

  // Sidebar Accordion & Actions
  const accordionItems = document.querySelectorAll('.accordion-item');
  const sidebarAddFileBtn = document.getElementById('sidebar-add-file-btn');

  // Main Card Views
  const emptyStateView = document.getElementById('empty-state-view');
  const workingStateView = document.getElementById('working-state-view');
  const dropzoneBox = document.getElementById('dropzone-box');
  const primaryFileInput = document.getElementById('primary-file-input');
  const btnBrowseTrigger = document.getElementById('btn-browse-trigger');

  // URL input elements
  const urlFileInput = document.getElementById('url-file-input');
  const btnLoadUrl = document.getElementById('btn-load-url');
  const btnClearUrl = document.getElementById('btn-clear-url');
  const urlUploadWrapper = document.getElementById('url-upload-wrapper');
  const urlInputContainer = document.getElementById('url-input-container');

  // Multi-file strip
  const multiFileStrip = document.getElementById('multi-file-strip');
  const fileTabsScroll = document.getElementById('file-tabs-scroll');
  const btnAddMoreFiles = document.getElementById('btn-add-more-files');

  // PDF Page Navigation Toolbar
  const pdfPageToolbar = document.getElementById('pdf-page-toolbar');
  const pdfPrevBtn = document.getElementById('pdf-prev-btn');
  const pdfNextBtn = document.getElementById('pdf-next-btn');
  const pdfPageInfo = document.getElementById('pdf-page-info');

  // Canvas Stage & Overlay
  const canvasViewport = document.getElementById('canvas-viewport');
  const canvasStage = document.getElementById('canvas-stage');
  const displayCanvas = document.getElementById('display-canvas');
  const displayCtx = displayCanvas.getContext('2d');
  const cropOverlay = document.getElementById('crop-overlay');
  const cropRatioLabel = document.getElementById('crop-ratio-label');
  const canvasResText = document.getElementById('canvas-res-text');
  const btnToggleDimensions = document.getElementById('btn-toggle-dimensions');
  const canvasResolutionBadge = document.getElementById('canvas-resolution-badge');

  // Canvas Top Floating Preview Bar & Split Viewer Elements
  const canvasTopBar = document.getElementById('canvas-top-bar');
  const canvasPreviewPill = document.getElementById('canvas-preview-pill');
  const canvasPreviewPillText = document.getElementById('canvas-preview-pill-text');
  const btnHoldOriginal = document.getElementById('btn-hold-original');
  const btnSplitCompare = document.getElementById('btn-split-compare');
  const btnOpenPreviewModal = document.getElementById('btn-open-preview-modal');
  const btnMetaPreview = document.getElementById('btn-meta-preview');
  const splitCompareOverlay = document.getElementById('split-compare-overlay');
  const splitBeforeLayer = document.getElementById('split-before-layer');
  const splitBeforeCanvas = document.getElementById('split-before-canvas');
  const splitDividerLine = document.getElementById('split-divider-line');
  const splitDividerHandle = document.getElementById('split-divider-handle');

  // Fullscreen Document Inspection Preview Modal Elements
  const previewModalBackdrop = document.getElementById('preview-modal-backdrop');
  const previewModalDialog = document.getElementById('preview-modal-dialog');
  const previewModalFileName = document.getElementById('preview-modal-file-name');
  const previewModeTabs = document.getElementById('preview-mode-tabs');
  const btnClosePreviewModal = document.getElementById('btn-close-preview-modal');
  const btnPreviewModalBack = document.getElementById('btn-preview-modal-back');
  const btnPreviewModalPrint = document.getElementById('btn-preview-modal-print');
  const btnPreviewModalDownload = document.getElementById('btn-preview-modal-download');
  const btnPreviewZoomOut = document.getElementById('btn-preview-zoom-out');
  const btnPreviewZoomIn = document.getElementById('btn-preview-zoom-in');
  const btnPreviewZoomFit = document.getElementById('btn-preview-zoom-fit');
  const btnPreviewZoom100 = document.getElementById('btn-preview-zoom-100');
  const previewZoomLevel = document.getElementById('preview-zoom-level');
  const modalSpecFormat = document.getElementById('modal-spec-format');
  const modalSpecDims = document.getElementById('modal-spec-dims');
  const modalSpecSize = document.getElementById('modal-spec-size');
  const modalSpecStatus = document.getElementById('modal-spec-status');
  const modalStageWrapper = document.getElementById('preview-stage-wrapper');
  const modalModeFinal = document.getElementById('modal-mode-final');
  const modalModeSplit = document.getElementById('modal-mode-split');
  const modalModeSide = document.getElementById('modal-mode-side');
  const modalCanvasPanWrap = document.getElementById('modal-canvas-pan-wrap');
  const modalFinalCanvas = document.getElementById('modal-final-canvas');
  const modalSplitBox = document.getElementById('modal-split-box');
  const modalSplitBeforeLayer = document.getElementById('modal-split-before-layer');
  const modalSplitBeforeCanvas = document.getElementById('modal-split-before-canvas');
  const modalSplitAfterCanvas = document.getElementById('modal-split-after-canvas');
  const modalSplitBar = document.getElementById('modal-split-bar');
  const modalSideOrigCanvas = document.getElementById('modal-side-orig-canvas');
  const modalSideResultCanvas = document.getElementById('modal-side-result-canvas');
  const modalBtnPrevDoc = document.getElementById('modal-btn-prev-doc');
  const modalBtnNextDoc = document.getElementById('modal-btn-next-doc');
  const modalDocCounter = document.getElementById('modal-doc-counter');
  const modalDocCounterText = document.getElementById('modal-doc-counter-text');
  const previewZoomToast = document.getElementById('preview-zoom-toast');

  // Unapplied Preset Preview Alert Modal Elements
  const unappliedAlertBackdrop = document.getElementById('unapplied-alert-backdrop');
  const unappliedAlertTitle = document.getElementById('unapplied-alert-title');
  const unappliedMainMsg = document.getElementById('unapplied-main-msg');
  const unappliedToolName = document.getElementById('unapplied-tool-name');
  const unappliedPresetName = document.getElementById('unapplied-preset-name');
  const unappliedPresetPill = document.getElementById('unapplied-preset-pill');
  const btnCloseUnappliedModal = document.getElementById('btn-close-unapplied-modal');
  const btnUnappliedCancel = document.getElementById('btn-unapplied-cancel');
  const btnUnappliedApply = document.getElementById('btn-unapplied-apply');

  // Name & Date on Photo Modal Elements
  const nameDateModalBackdrop = document.getElementById('name-date-modal-backdrop');
  const btnCloseNameDateModal = document.getElementById('btn-close-name-date-modal');
  const btnNameDateCancel = document.getElementById('btn-name-date-cancel');
  const btnNameDateApply = document.getElementById('btn-name-date-apply');
  const inpCandidateName = document.getElementById('inp-candidate-name');
  const inpPhotoDate = document.getElementById('inp-photo-date');

  // Metadata Bar
  const metaFormat = document.getElementById('meta-format');
  const metaDimensions = document.getElementById('meta-dimensions');
  const metaSize = document.getElementById('meta-size');
  const headerUndoBtn = document.getElementById('header-undo-btn');
  const btnDeleteActiveFile = document.getElementById('btn-delete-active-file');
  const headerResetAllBtn = document.getElementById('header-reset-all-btn');

  // Active Tool Mirrored Area
  const activeToolMirror = document.getElementById('active-tool-mirror');
  const mirrorToolTag = document.getElementById('mirror-tool-tag');
  const mirrorCloseBtn = document.getElementById('mirror-close-btn');
  const mirrorControlsBody = document.getElementById('mirror-controls-body');

  // Action Area & Recommendation
  const mainNextStepRow = document.getElementById('main-next-step-row');
  const recStepBadge = document.getElementById('rec-step-badge');
  const recPrefix = document.getElementById('rec-prefix');
  const recTargetBtn = document.getElementById('rec-target-btn');
  const recToolIcon = document.getElementById('rec-tool-icon');
  const recTargetName = document.getElementById('rec-target-name');
  const recTargetDesc = document.getElementById('rec-target-desc');
  const recHotPill = document.getElementById('rec-hot-pill');
  const recActionLabel = document.getElementById('rec-action-label');
  const recTargetArrow = document.getElementById('rec-target-arrow');
  const smartPipelineDots = document.querySelectorAll('.pipeline-mini-dot');
  const downloadAllWrapper = document.getElementById('download-all-wrapper');
  const mainDownloadAllBtn = document.getElementById('main-download-all-btn');
  const downloadAllPopover = document.getElementById('download-all-popover');

  // Real-Time File Upload Loading Progress Modal Elements
  const uploadProgressBackdrop = document.getElementById('upload-progress-backdrop');
  const uploadProgressTitle = document.getElementById('upload-progress-title');
  const uploadProgressPercent = document.getElementById('upload-progress-percent');
  const uploadProgressSub = document.getElementById('upload-progress-sub');
  const uploadProgressFill = document.getElementById('upload-progress-fill');
  const uploadFilesBadge = document.getElementById('upload-files-badge');

  function showUploadProgress(totalCount) {
    if (!uploadProgressBackdrop) return;
    if (uploadProgressFill) uploadProgressFill.style.width = '0%';
    if (uploadProgressPercent) uploadProgressPercent.textContent = '0%';
    if (uploadProgressTitle) uploadProgressTitle.textContent = totalCount > 1 ? `Loading ${totalCount} Documents...` : 'Loading Document...';
    if (uploadProgressSub) uploadProgressSub.textContent = 'Preparing files...';
    if (uploadFilesBadge) uploadFilesBadge.textContent = `0 / ${totalCount} Loaded`;
    uploadProgressBackdrop.style.display = 'flex';
    uploadProgressBackdrop.setAttribute('aria-hidden', 'false');
  }

  function updateUploadProgress(loadedCount, totalCount, currentFileName = '') {
    if (!uploadProgressBackdrop) return;
    const pct = Math.min(100, Math.round((loadedCount / totalCount) * 100));
    if (uploadProgressFill) uploadProgressFill.style.width = `${pct}%`;
    if (uploadProgressPercent) uploadProgressPercent.textContent = `${pct}%`;
    if (uploadFilesBadge) uploadFilesBadge.textContent = `${loadedCount} / ${totalCount} Loaded`;
    if (uploadProgressSub) {
      if (loadedCount >= totalCount) {
        uploadProgressSub.textContent = '✓ All documents loaded! Opening workspace...';
      } else {
        const cleanName = currentFileName ? currentFileName.replace(/\.[^/.]+$/, '') : 'document';
        uploadProgressSub.textContent = `Processing file ${loadedCount + 1} of ${totalCount}: ${cleanName}`;
      }
    }
  }

  function hideUploadProgress() {
    if (!uploadProgressBackdrop) return;
    uploadProgressBackdrop.style.display = 'none';
    uploadProgressBackdrop.setAttribute('aria-hidden', 'true');
  }

  // =========================================================================
  // UTILITIES & CANVAS HELPERS
  // =========================================================================
  function cloneCanvas(sourceCanvas) {
    if (!sourceCanvas) return null;
    const clone = document.createElement('canvas');
    clone.width = sourceCanvas.width;
    clone.height = sourceCanvas.height;
    const ctx = clone.getContext('2d');
    ctx.drawImage(sourceCanvas, 0, 0);
    return clone;
  }

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes >= 1024 * 1024) {
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    }
    return `${Math.round(bytes / 1024)} KB`;
  }

  function generateThumbnailUrl(canvas) {
    if (!canvas) return '';
    try {
      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = 40;
      thumbCanvas.height = 40;
      const tctx = thumbCanvas.getContext('2d');
      tctx.imageSmoothingQuality = 'medium';
      tctx.drawImage(canvas, 0, 0, 40, 40);
      const url = thumbCanvas.toDataURL('image/jpeg', 0.55);
      thumbCanvas.width = 0;
      thumbCanvas.height = 0;
      return url;
    } catch (e) {
      return '';
    }
  }

  // =========================================================================
  // HISTORY ENGINE (Undo & Reset)
  // =========================================================================
  function pushHistoryState(actionDescription = 'Edit') {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;

    file.historyStack.push({
      canvas: cloneCanvas(file.workingCanvas),
      unadjustedCanvas: file.unadjustedCanvas ? cloneCanvas(file.unadjustedCanvas) : null,
      nameDateBaseCanvas: file.nameDateBaseCanvas ? cloneCanvas(file.nameDateBaseCanvas) : null,
      appliedTonePreset: file.appliedTonePreset || null,
      activeTonePreset: file.activeTonePreset || null,
      format: file.currentFormat,
      byteSize: file.currentByteSize,
      userSelectedFormat: file.userSelectedFormat,
      targetKb: file.targetKb,
      compressedQuality: file.compressedQuality || null,
      isCustomKb: file.isCustomKb || false,
      targetDisplayVal: file.targetDisplayVal || null,
      targetUnit: file.targetUnit || 'KB',
      appliedTools: new Set(file.appliedTools),
      tool: state.activeTool,
      description: actionDescription
    });

    // Memory Guard: Bound history stack to 5 states and explicitly release GPU canvas memory
    if (file.historyStack.length > 5) {
      const discarded = file.historyStack.shift();
      if (discarded) {
        if (discarded.canvas) {
          discarded.canvas.width = 0;
          discarded.canvas.height = 0;
        }
        if (discarded.unadjustedCanvas) {
          discarded.unadjustedCanvas.width = 0;
          discarded.unadjustedCanvas.height = 0;
        }
        if (discarded.nameDateBaseCanvas) {
          discarded.nameDateBaseCanvas.width = 0;
          discarded.nameDateBaseCanvas.height = 0;
        }
      }
    }

    updateUndoButtonsState();
  }

  function undoLastAction() {
    const file = getActiveFile();
    if (!file) return;

    // Refined Undo: If user has live uncommitted tone preset in 'adjust' tool,
    // reset tone preset back to the previously applied tone preset or neutral!
    if (state.activeTool === 'adjust' && file.activeTonePreset && file.activeTonePreset !== file.appliedTonePreset) {
      file.activeTonePreset = file.appliedTonePreset || null;
      if (file.appliedTonePreset && tonePresets[file.appliedTonePreset]) {
        const p = tonePresets[file.appliedTonePreset];
        file.brightness = p.b;
        file.contrast = p.c;
        file.temperature = p.t;
      } else {
        file.brightness = 0;
        file.contrast = 0;
        file.temperature = 0;
      }
      updateTonePresetButtonsActiveState(file.activeTonePreset);
      renderAdjustLivePreview();
      showToast('↩ Undone: Tone preset reset');
      return;
    }

    if (!file.historyStack || file.historyStack.length === 0) {
      showToast('No actions to undo for this file');
      return;
    }

    const previous = file.historyStack.pop();
    file.workingCanvas = cloneCanvas(previous.canvas);
    file.unadjustedCanvas = previous.unadjustedCanvas ? cloneCanvas(previous.unadjustedCanvas) : cloneCanvas(previous.canvas);
    file.nameDateBaseCanvas = previous.nameDateBaseCanvas ? cloneCanvas(previous.nameDateBaseCanvas) : cloneCanvas(previous.canvas);
    file.appliedTonePreset = previous.appliedTonePreset || null;
    file.activeTonePreset = previous.activeTonePreset || null;
    file.currentFormat = previous.format;
    file.currentByteSize = previous.byteSize;
    file.userSelectedFormat = previous.userSelectedFormat;
    file.targetKb = previous.targetKb;
    file.compressedQuality = previous.compressedQuality || null;
    file.isCustomKb = previous.isCustomKb || false;
    file.targetDisplayVal = previous.targetDisplayVal || null;
    file.targetUnit = previous.targetUnit || 'KB';
    file.appliedTools = new Set(previous.appliedTools);

    if (file.appliedTonePreset && tonePresets[file.appliedTonePreset]) {
      const p = tonePresets[file.appliedTonePreset];
      file.brightness = p.b;
      file.contrast = p.c;
      file.temperature = p.t;
    } else {
      file.brightness = 0;
      file.contrast = 0;
      file.temperature = 0;
    }

    if (state.activeTool === 'adjust') {
      captureAdjustSnapshot();
      updateTonePresetButtonsActiveState(file.activeTonePreset || file.appliedTonePreset);
    }

    file.thumbnailUrl = generateThumbnailUrl(file.workingCanvas);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    updateUndoButtonsState();

    showToast(`↩ Undone: ${previous.description}`);
  }

  function resetCurrentFileToOriginal() {
    const file = getActiveFile();
    if (!file || !file.originalCanvasSnapshot) return;

    const confirmReset = confirm(`Reset "${file.name}" back to its original uploaded state?`);
    if (!confirmReset) return;

    pushHistoryState('Before Reset All');

    file.workingCanvas = cloneCanvas(file.originalCanvasSnapshot);
    file.unadjustedCanvas = cloneCanvas(file.originalCanvasSnapshot);
    file.appliedTonePreset = null;
    file.activeTonePreset = null;
    file.currentFormat = file.originalFormat;
    file.appliedTools.clear();
    file.brightness = 0;
    file.contrast = 0;
    file.activeRatio = null;
    file.cropBox = { x: 0, y: 0, w: 0, h: 0, _lastCanvasW: 0, _lastCanvasH: 0 };
    if (cropper && typeof cropper.destroy === 'function') {
      cropper.destroy();
    }
    cropper = null;
    if (cropOverlay) {
      cropOverlay.style.display = 'none';
    }
    updateRatioChipsActiveState(null);
    file.nameDateBaseCanvas = cloneCanvas(file.originalCanvasSnapshot);
    file.targetKb = null;
    file.compressedQuality = null;
    file.isCustomKb = false;
    file.targetDisplayVal = null;
    file.targetUnit = 'KB';
    file.userSelectedFormat = null;
    file.adjustSnapshotCanvas = null;

    measureCurrentSize(true);
    file.thumbnailUrl = generateThumbnailUrl(file.workingCanvas);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    updateUndoButtonsState();
    if (state.activeTool === 'adjust') {
      captureAdjustSnapshot();
      updateTonePresetButtonsActiveState(null);
    }
    showToast(`⟲ "${file.name}" reset to original`);
  }

  function updateUndoButtonsState() {
    const file = getActiveFile();
    const hasHistory = file && file.historyStack && file.historyStack.length > 0;
    if (headerUndoBtn) {
      headerUndoBtn.disabled = !hasHistory;
    }
  }

  // Global Keyboard Productivity Shortcuts (Zero on-screen text clutter)
  window.addEventListener('keydown', (e) => {
    const activeEl = document.activeElement;
    const tag = activeEl ? activeEl.tagName : '';
    const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (activeEl && activeEl.isContentEditable);
    if (isInput) return;

    // 0. Add / Upload File Shortcut: Ctrl+A, Cmd+A, Ctrl+O, Cmd+O, Ctrl+U, Cmd+U, Alt+A, or 'U'/'O' key
    const keyLower = e.key.toLowerCase();
    const isAddShortcut =
      ((e.ctrlKey || e.metaKey) && (keyLower === 'a' || keyLower === 'o' || keyLower === 'u')) ||
      (e.altKey && keyLower === 'a') ||
      (!e.ctrlKey && !e.metaKey && !e.altKey && (keyLower === 'u' || keyLower === 'o'));

    if (isAddShortcut) {
      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      if (!isPreviewOpen && !isAlertOpen && !isNameDateOpen) {
        e.preventDefault();
        triggerUploadDialog();
      }
      return;
    }

    // 0.1 DOWNLOAD / SAVE SHORTCUTS:
    // A) ZIP ALL FILES: Ctrl+Shift+S or Cmd+Shift+S
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && keyLower === 's') {
      e.preventDefault();
      e.stopPropagation();

      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      if (isAlertOpen || isNameDateOpen) return;

      if (state.files.length > 1) {
        downloadAllFilesZip();
      } else if (state.files.length === 1) {
        triggerDownload();
      } else {
        showToast('Please upload files first to download');
      }
      return;
    }

    // B) SEPARATE FILES (ALL): Shift+S (or Alt+S)
    if ((e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && keyLower === 's') || (e.altKey && keyLower === 's')) {
      e.preventDefault();
      e.stopPropagation();

      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      if (isAlertOpen || isNameDateOpen) return;

      if (state.files.length > 0) {
        const unapplied = getUnappliedChangesInfo();
        if (unapplied) {
          showUnappliedAlertModal(unapplied);
          return;
        }
        if (state.files.length === 1) {
          triggerDownload();
        } else {
          downloadAllFilesSeparately();
        }
      } else {
        showToast('Please upload files first to download');
      }
      return;
    }

    // C) SINGLE FILE DOWNLOAD: Ctrl+S or Cmd+S
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && keyLower === 's') {
      e.preventDefault();
      e.stopPropagation();

      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
      if (isPreviewOpen) {
        const modalDlBtn = document.getElementById('btn-preview-modal-download');
        if (modalDlBtn) modalDlBtn.click();
        else triggerDownload();
        return;
      }

      if (state.files.length > 0) {
        const unapplied = getUnappliedChangesInfo();
        if (unapplied) {
          showUnappliedAlertModal(unapplied);
          return;
        }
        triggerDownload();
      } else {
        showToast('Please upload a file first to download');
      }
      return;
    }

    // D) QUICK DOWNLOAD: Single 'S' key
    if (keyLower === 's' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';

      if (isPreviewOpen) {
        e.preventDefault();
        const modalDlBtn = document.getElementById('btn-preview-modal-download');
        if (modalDlBtn) modalDlBtn.click();
        else triggerDownload();
        return;
      }

      if (!isAlertOpen && !isNameDateOpen && state.files.length > 0) {
        e.preventDefault();
        const unapplied = getUnappliedChangesInfo();
        if (unapplied) {
          showUnappliedAlertModal(unapplied);
          return;
        }
        triggerDownload();
      }
      return;
    }

    // 1. Apply Active Preset / Action on Enter Key (Crop, Adjust, Compress, Modals)
    if (e.key === 'Enter') {
      const isUnappliedOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';

      if (isUnappliedOpen) {
        e.preventDefault();
        if (btnUnappliedApply) btnUnappliedApply.click();
        return;
      }

      if (isNameDateOpen) {
        e.preventDefault();
        applyNameDateToActivePhoto();
        return;
      }

      if (isPreviewOpen) {
        return;
      }

      const file = getActiveFile();
      if (file && state.activeTool) {
        if (state.activeTool === 'crop') {
          if (file.activeRatio) {
            e.preventDefault();
            applyCrop();
          }
        } else if (state.activeTool === 'adjust') {
          if (file.activeTonePreset) {
            e.preventDefault();
            applyAdjustments();
          }
        } else if (state.activeTool === 'compress') {
          const customInput = document.querySelector('.custom-kb-sync:focus');
          const isCustomActive = file.isCustomKb || customInput || Array.from(document.querySelectorAll('.custom-kb-sync')).some(inp => inp.value && inp.value.trim().length > 0);
          if (isCustomActive) {
            e.preventDefault();
            executeCustomCompress();
          } else if (file.targetKb) {
            e.preventDefault();
            compressToTarget(file.targetKb, false);
          }
        } else if (state.activeTool === 'converter') {
          if (file.userSelectedFormat) {
            e.preventDefault();
            setFormat(file.userSelectedFormat);
          }
        }
      }
      return;
    }

    // 2. Undo: Ctrl+Z or Cmd+Z
    if ((e.ctrlKey || e.metaKey) && keyLower === 'z') {
      if (!e.shiftKey) {
        e.preventDefault();
        undoLastAction();
      }
      return;
    }

    // 3. Delete Active File: Delete key
    if (e.key === 'Delete') {
      if (state.files.length > 0 && state.activeFileIndex >= 0) {
        const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
        const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
        if (!isPreviewOpen && !isAlertOpen) {
          e.preventDefault();
          deleteFile(state.activeFileIndex);
        }
      }
      return;
    }

    // 4. Navigate Previous / Next File: Left & Right Arrow keys
    if (e.key === 'ArrowLeft' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (state.files.length > 1 && state.activeFileIndex > 0) {
        const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
        const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
        if (!isPreviewOpen && !isAlertOpen) {
          e.preventDefault();
          switchActiveFile(state.activeFileIndex - 1);
        }
      }
      return;
    }

    if (e.key === 'ArrowRight' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (state.files.length > 1 && state.activeFileIndex < state.files.length - 1) {
        const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
        const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
        if (!isPreviewOpen && !isAlertOpen) {
          e.preventDefault();
          switchActiveFile(state.activeFileIndex + 1);
        }
      }
      return;
    }

    // 5. Toggle Resolution & Dimensions: 'D' key
    if (keyLower === 'd' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      if (!isPreviewOpen && !isAlertOpen && !isNameDateOpen) {
        e.preventDefault();
        toggleDimensions();
      }
      return;
    }

    // 6. Tool Quick Switch Shortcuts: '1', '2', '3', '4' keys
    if (['1', '2', '3', '4'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) {
      const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';
      const isAlertOpen = unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none';
      const isNameDateOpen = nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none';
      if (!isPreviewOpen && !isAlertOpen && !isNameDateOpen) {
        e.preventDefault();
        switchPageView('home');
        const toolMap = {
          '1': 'crop',
          '2': 'adjust',
          '3': 'converter',
          '4': 'compress'
        };
        const targetTool = toolMap[e.key];
        if (targetTool) {
          openTool(targetTool);
          const toolNames = {
            'crop': '1: Crop & Aspect Ratio',
            'adjust': '2: Adjust Tone',
            'converter': '3: Convert Format',
            'compress': '4: Compress Size'
          };
          showToast(`⚡ Tool ${toolNames[targetTool]}`);
        }
      }
      return;
    }
  });

  // Toggle Resolution & Pixel Dimensions Overlay Function
  function toggleDimensions(forceState) {
    state.showDimensions = (typeof forceState === 'boolean') ? forceState : !state.showDimensions;
    if (btnToggleDimensions) {
      btnToggleDimensions.classList.toggle('active', state.showDimensions);
    }
    if (canvasResolutionBadge) {
      canvasResolutionBadge.style.display = state.showDimensions ? 'inline-flex' : 'none';
    }
    const file = getActiveFile();
    if (file && canvasResText) {
      canvasResText.textContent = `${file.workingCanvas.width} × ${file.workingCanvas.height} px`;
    }
  }

  if (btnToggleDimensions) {
    btnToggleDimensions.onclick = (e) => {
      e.stopPropagation();
      toggleDimensions();
    };
  }

  if (canvasResolutionBadge) {
    canvasResolutionBadge.onclick = (e) => {
      e.stopPropagation();
      toggleDimensions(false);
    };
  }

  if (headerUndoBtn) headerUndoBtn.onclick = undoLastAction;
  if (headerResetAllBtn) headerResetAllBtn.onclick = resetCurrentFileToOriginal;

  // =========================================================================
  // MULTI-FILE MANAGEMENT, SWITCHING & AUTO-SCROLL
  // =========================================================================
  const btnFilePrev = document.getElementById('btn-file-prev');
  const btnFileNext = document.getElementById('btn-file-next');
  const btnMetaPrevFile = document.getElementById('btn-meta-prev-file');
  const btnMetaNextFile = document.getElementById('btn-meta-next-file');
  const metaFileNavGroup = document.getElementById('meta-file-nav-group');

  function scrollActiveFileTabIntoView(smooth = true) {
    if (!fileTabsScroll) return;
    const activeTab = fileTabsScroll.querySelector('.file-tab-item.active');
    if (!activeTab) return;

    requestAnimationFrame(() => {
      const containerRect = fileTabsScroll.getBoundingClientRect();
      const tabRect = activeTab.getBoundingClientRect();
      const currentScroll = fileTabsScroll.scrollLeft;
      const offsetWithin = tabRect.left - containerRect.left + currentScroll;
      
      // Position active tab at the start/front (offset - 8px),
      // so earlier files slide out to the left and upcoming files stay directly visible in front!
      const targetScroll = Math.max(0, offsetWithin - 8);

      fileTabsScroll.scrollTo({
        left: targetScroll,
        behavior: smooth ? 'smooth' : 'auto'
      });
    });
  }

  function switchActiveFile(index) {
    if (index < 0 || index >= state.files.length) return;
    if (cropper && typeof cropper.destroy === 'function') {
      cropper.destroy();
    }
    state.activeFileIndex = index;

    if (displayCanvas) {
      displayCanvas.classList.remove('canvas-switching');
      void displayCanvas.offsetWidth;
      displayCanvas.classList.add('canvas-switching');
    }

    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    updateUndoButtonsState();
    updatePdfPageToolbar();
    updateApplyAllUI();

    if (state.activeTool) {
      openTool(state.activeTool);
    }

    scrollActiveFileTabIntoView(true);
  }

  if (btnFilePrev) {
    btnFilePrev.onclick = () => {
      if (state.activeFileIndex > 0) {
        switchActiveFile(state.activeFileIndex - 1);
      }
    };
  }

  if (btnFileNext) {
    btnFileNext.onclick = () => {
      if (state.activeFileIndex < state.files.length - 1) {
        switchActiveFile(state.activeFileIndex + 1);
      }
    };
  }

  if (btnMetaPrevFile) {
    btnMetaPrevFile.onclick = (e) => {
      e.stopPropagation();
      if (state.activeFileIndex > 0) {
        switchActiveFile(state.activeFileIndex - 1);
      }
    };
  }

  if (btnMetaNextFile) {
    btnMetaNextFile.onclick = (e) => {
      e.stopPropagation();
      if (state.activeFileIndex < state.files.length - 1) {
        switchActiveFile(state.activeFileIndex + 1);
      }
    };
  }

  if (fileTabsScroll) {
    fileTabsScroll.addEventListener('wheel', (e) => {
      if (e.deltaY !== 0) {
        e.preventDefault();
        fileTabsScroll.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  function disposeFileCanvases(file) {
    if (!file) return;
    if (file.workingCanvas) { file.workingCanvas.width = 0; file.workingCanvas.height = 0; file.workingCanvas = null; }
    if (file.originalCanvasSnapshot) { file.originalCanvasSnapshot.width = 0; file.originalCanvasSnapshot.height = 0; file.originalCanvasSnapshot = null; }
    if (file.unadjustedCanvas) { file.unadjustedCanvas.width = 0; file.unadjustedCanvas.height = 0; file.unadjustedCanvas = null; }
    if (file.masterSourceCanvas) { file.masterSourceCanvas.width = 0; file.masterSourceCanvas.height = 0; file.masterSourceCanvas = null; }
    if (file.adjustSnapshotCanvas) { file.adjustSnapshotCanvas.width = 0; file.adjustSnapshotCanvas.height = 0; file.adjustSnapshotCanvas = null; }
    if (file.historyStack && Array.isArray(file.historyStack)) {
      file.historyStack.forEach(h => {
        if (h) {
          if (h.canvas) { h.canvas.width = 0; h.canvas.height = 0; h.canvas = null; }
          if (h.unadjustedCanvas) { h.unadjustedCanvas.width = 0; h.unadjustedCanvas.height = 0; h.unadjustedCanvas = null; }
        }
      });
      file.historyStack = [];
    }
  }

  function deleteFile(index, e) {
    if (e) e.stopPropagation();
    if (index < 0 || index >= state.files.length) return;

    const fileName = state.files[index].name;
    const confirmDelete = confirm(`Delete "${fileName}"?`);
    if (!confirmDelete) return;

    const [deleted] = state.files.splice(index, 1);
    disposeFileCanvases(deleted);

    if (state.files.length === 0) {
      // All files deleted -> return cleanly to empty state dropzone!
      document.body.classList.add('state-not-uploaded');
      state.activeFileIndex = -1;
      emptyStateView.style.display = 'flex';
      workingStateView.style.display = 'none';
      if (activeToolMirror) activeToolMirror.style.display = 'none';
      if (previewModalBackdrop) closeDocumentPreviewModal();
      closeTool();
      updateApplyAllUI();
      showToast('All files removed. Ready to upload.');
    } else {
      if (state.activeFileIndex >= state.files.length) {
        state.activeFileIndex = state.files.length - 1;
      }
      switchActiveFile(state.activeFileIndex);
      showToast(`Deleted "${fileName}"`);
    }
  }

  if (btnDeleteActiveFile) {
    btnDeleteActiveFile.onclick = () => {
      deleteFile(state.activeFileIndex);
    };
  }

  function renderNextFileButton() {
    const totalFiles = state.files.length;
    const currentIdx = state.activeFileIndex;
    const metaNavCenter = document.getElementById('meta-file-nav-center');
    const curNumEl = document.getElementById('meta-file-current-num');
    const totalNumEl = document.getElementById('meta-file-total-num');

    if (totalFiles <= 1) {
      if (metaNavCenter) metaNavCenter.style.display = 'none';
      if (btnMetaPrevFile) btnMetaPrevFile.style.display = 'none';
      if (btnMetaNextFile) btnMetaNextFile.style.display = 'none';
      return;
    }

    if (metaNavCenter) {
      metaNavCenter.style.display = 'inline-flex';
    }

    if (curNumEl) {
      curNumEl.textContent = String(currentIdx + 1);
      curNumEl.classList.remove('switching');
      void curNumEl.offsetWidth; // Force CSS reflow to replay smooth pop animation
      curNumEl.classList.add('switching');
    }
    if (totalNumEl) {
      totalNumEl.textContent = String(totalFiles);
    }

    // --- Prev File Button in Centered Pill ---
    if (btnMetaPrevFile) {
      btnMetaPrevFile.style.display = 'inline-flex';
      const canGoPrev = currentIdx > 0;
      btnMetaPrevFile.disabled = !canGoPrev;
      btnMetaPrevFile.classList.toggle('disabled', !canGoPrev);
      btnMetaPrevFile.title = canGoPrev 
        ? `Previous File: ${state.files[currentIdx - 1]?.name || 'File'} (Shortcut: ← Arrow or [ )` 
        : 'First file (no previous file)';
    }

    // --- Next File Button in Centered Pill ---
    if (btnMetaNextFile) {
      btnMetaNextFile.style.display = 'inline-flex';
      const canGoNext = currentIdx < totalFiles - 1;
      btnMetaNextFile.disabled = !canGoNext;
      btnMetaNextFile.classList.toggle('disabled', !canGoNext);
      btnMetaNextFile.title = canGoNext 
        ? `Next File: ${state.files[currentIdx + 1]?.name || 'File'} (Shortcut: → Arrow or ] )` 
        : 'Last file';
    }
  }

  function updateApplyAllUI() {
    const hasMultipleFiles = !!(state.files && state.files.length > 1);
    const displayVal = hasMultipleFiles ? 'inline-flex' : 'none';

    // Converter
    document.querySelectorAll('.apply-all-label-converter').forEach(el => {
      el.style.display = displayVal;
      el.classList.toggle('active', !!state.applyAllConverter);
    });
    document.querySelectorAll('#sidebar-apply-all-converter, #mirror-apply-all-converter').forEach(cb => {
      cb.checked = !!state.applyAllConverter;
    });

    // Compress
    document.querySelectorAll('.apply-all-label-compress').forEach(el => {
      el.style.display = displayVal;
      el.classList.toggle('active', !!state.applyAllCompress);
    });
    document.querySelectorAll('#sidebar-apply-all-compress, #mirror-apply-all-compress').forEach(cb => {
      cb.checked = !!state.applyAllCompress;
    });
  }

  function showBatchProcessing(tool, currentIdx, totalCount, customText = '') {
    const text = customText || (tool === 'converter' ? `Converting ${currentIdx}/${totalCount}...` : `Compressing ${currentIdx}/${totalCount}...`);
    document.querySelectorAll(`.batch-proc-${tool}`).forEach(el => {
      el.style.display = 'inline-flex';
      const textEl = el.querySelector('.batch-proc-text');
      if (textEl) textEl.textContent = text;
    });
  }

  function hideBatchProcessing() {
    document.querySelectorAll('.batch-proc-pill').forEach(el => {
      el.style.display = 'none';
    });
    if (fileTabsScroll) {
      fileTabsScroll.querySelectorAll('.file-tab-item').forEach(tab => {
        tab.classList.remove('tab-processing');
      });
    }
  }

  function setTabProcessing(idx) {
    if (!fileTabsScroll) return;
    const tabs = fileTabsScroll.querySelectorAll('.file-tab-item');
    tabs.forEach((tab, i) => {
      if (i === idx) {
        tab.classList.add('tab-processing');
      } else {
        tab.classList.remove('tab-processing');
      }
    });
  }

  async function toggleApplyAllConverter(forceVal) {
    const nextVal = (typeof forceVal === 'boolean') ? forceVal : !state.applyAllConverter;
    state.applyAllConverter = nextVal;
    updateApplyAllUI();

    if (nextVal) {
      const activeFile = getActiveFile();
      const targetFormat = (activeFile && activeFile.userSelectedFormat) || state.lastSelectedFormat;

      if (targetFormat && state.files.length > 0) {
        showBatchProcessing('converter', 1, state.files.length);
        for (let i = 0; i < state.files.length; i++) {
          const f = state.files[i];
          if (f) {
            setTabProcessing(i);
            showBatchProcessing('converter', i + 1, state.files.length);
            f.userSelectedFormat = targetFormat;
            f.currentFormat = targetFormat;
            f.appliedTools.add('converter');
            measureSizeForFile(f, true);
            await new Promise(r => setTimeout(r, 0));
          }
        }
        hideBatchProcessing();

        renderMultiFileTabs();
        renderDisplayCanvas();
        updateMetadataDisplay();
        markToolDone('converter');
        updateFormatChipsActiveState(targetFormat);
        showToast(`✓ Applied ${targetFormat} format to all ${state.files.length} documents!`);
      }
    }
  }

  async function toggleApplyAllCompress(forceVal) {
    const nextVal = (typeof forceVal === 'boolean') ? forceVal : !state.applyAllCompress;
    state.applyAllCompress = nextVal;
    updateApplyAllUI();

    if (nextVal) {
      const activeFile = getActiveFile();
      let target = null;
      if (activeFile && (activeFile.targetKb || activeFile.isCustomKb)) {
        target = { 
          targetKb: activeFile.targetKb, 
          isCustom: !!activeFile.isCustomKb, 
          displayVal: activeFile.targetDisplayVal || activeFile.targetKb, 
          displayUnit: activeFile.targetUnit || 'KB' 
        };
      } else if (state.lastSelectedCompress && state.lastSelectedCompress.targetKb) {
        target = state.lastSelectedCompress;
      }

      if (target && target.targetKb && state.files.length > 0) {
        showBatchProcessing('compress', 1, state.files.length);
        for (let i = 0; i < state.files.length; i++) {
          const f = state.files[i];
          if (f) {
            setTabProcessing(i);
            showBatchProcessing('compress', i + 1, state.files.length);
            compressSingleFileToTarget(f, target.targetKb, target.isCustom, target.displayVal, target.displayUnit);
            await new Promise(r => setTimeout(r, 0));
          }
        }
        hideBatchProcessing();

        renderMultiFileTabs();
        renderDisplayCanvas();
        updateMetadataDisplay();
        triggerSizePulseAnimation();
        markToolDone('compress');
        updateCompressChipsActiveState(target.targetKb, target.isCustom);
        if (target.isCustom) {
          const sBox = document.getElementById('sidebar-custom-kb-box');
          const mBox = document.getElementById('mirror-custom-kb-box');
          if (sBox) sBox.style.display = 'flex';
          if (mBox) mBox.style.display = 'flex';
        }
        showToast(`✓ Applied ~${target.targetKb}KB compression to all ${state.files.length} documents!`);
      }
    }
  }

  function initApplyAllListeners() {
    // Converter checkboxes: listen strictly on change to avoid double-toggle
    document.querySelectorAll('#sidebar-apply-all-converter, #mirror-apply-all-converter').forEach(input => {
      input.onchange = (e) => {
        e.stopPropagation();
        toggleApplyAllConverter(input.checked);
      };
    });

    // Compress checkboxes: listen strictly on change to avoid double-toggle
    document.querySelectorAll('#sidebar-apply-all-compress, #mirror-apply-all-compress').forEach(input => {
      input.onchange = (e) => {
        e.stopPropagation();
        toggleApplyAllCompress(input.checked);
      };
    });
  }

  function updateDownloadAllCounters() {
    const count = state.files.length;
    const isMulti = count > 1;

    document.querySelectorAll('.dl-all-count-tag').forEach(el => {
      el.textContent = isMulti ? `${count}` : '1';
    });

    if (downloadAllWrapper) {
      downloadAllWrapper.style.display = isMulti ? 'flex' : 'none';
    }
  }

  function toggleDownloadAllPopover(show) {
    if (!downloadAllPopover) return;
    const isVisible = downloadAllPopover.style.display !== 'none';
    const nextState = (typeof show === 'boolean') ? show : !isVisible;

    downloadAllPopover.style.display = nextState ? 'flex' : 'none';
    if (mainDownloadAllBtn) {
      mainDownloadAllBtn.setAttribute('aria-expanded', nextState ? 'true' : 'false');
    }
  }

  function renderMultiFileTabs() {
    if (!fileTabsScroll) return;
    fileTabsScroll.innerHTML = '';

    const counterEl = document.getElementById('multi-file-counter');
    if (counterEl) {
      counterEl.textContent = `${state.files.length}/10`;
    }

    if (btnFilePrev) {
      btnFilePrev.disabled = state.activeFileIndex <= 0;
      btnFilePrev.style.display = state.files.length > 1 ? 'inline-flex' : 'none';
    }
    if (btnFileNext) {
      btnFileNext.disabled = state.activeFileIndex >= state.files.length - 1;
      btnFileNext.style.display = state.files.length > 1 ? 'inline-flex' : 'none';
    }

    state.files.forEach((file, idx) => {
      const tab = document.createElement('div');
      const isActive = idx === state.activeFileIndex;
      tab.className = `file-tab-item ${isActive ? 'active' : ''}`;
      tab.title = `File ${idx + 1}: ${file.name} (${file.currentFormat}, ${formatBytes(file.currentByteSize)}) — Drag to reorder`;

      const formatClass = `format-${file.currentFormat.toLowerCase()}`;
      const thumbHtml = file.thumbnailUrl 
        ? `<div class="file-tab-thumb-wrap"><img class="file-tab-thumb" src="${file.thumbnailUrl}" alt="thumb"></div>`
        : `<div class="file-tab-thumb-wrap"><div class="file-tab-thumb file-tab-thumb-placeholder">${file.currentFormat}</div></div>`;

      tab.innerHTML = `
        <span class="file-tab-index-badge">${idx + 1}</span>
        ${thumbHtml}
        <div class="file-tab-meta">
          <span class="file-tab-name">${file.name}</span>
          <div class="file-tab-sub-line">
            <span class="file-tab-size mono-val ${file.appliedTools && file.appliedTools.has('compress') ? 'compressed-size-badge' : ''}">${formatBytes(file.currentByteSize)}</span>
            <span class="file-tab-format-pill ${formatClass}">${file.currentFormat}</span>
          </div>
        </div>
        <button type="button" class="file-tab-delete" title="Delete file" aria-label="Delete file">✕</button>
      `;

      // HTML5 Drag & Drop Tab Reordering (Item 1.3)
      if (state.files.length > 1) {
        tab.draggable = true;

        tab.addEventListener('dragstart', (e) => {
          e.dataTransfer.setData('text/plain', String(idx));
          e.dataTransfer.effectAllowed = 'move';
          tab.classList.add('is-dragging');
        });

        tab.addEventListener('dragover', (e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          tab.classList.add('drag-over');
        });

        tab.addEventListener('dragleave', () => {
          tab.classList.remove('drag-over');
        });

        tab.addEventListener('dragend', () => {
          tab.classList.remove('is-dragging');
          if (fileTabsScroll) {
            fileTabsScroll.querySelectorAll('.file-tab-item').forEach(t => t.classList.remove('drag-over'));
          }
        });

        tab.addEventListener('drop', (e) => {
          e.preventDefault();
          tab.classList.remove('drag-over');
          const fromIdx = parseInt(e.dataTransfer.getData('text/plain'), 10);
          const toIdx = idx;
          if (!isNaN(fromIdx) && fromIdx !== toIdx && fromIdx >= 0 && fromIdx < state.files.length && toIdx >= 0 && toIdx < state.files.length) {
            const activeFile = state.files[state.activeFileIndex];
            const [moved] = state.files.splice(fromIdx, 1);
            state.files.splice(toIdx, 0, moved);
            state.activeFileIndex = state.files.indexOf(activeFile);
            renderMultiFileTabs();
            renderDisplayCanvas();
            updateMetadataDisplay();
            showToast(`↔ Reordered: "${moved.name}" moved to position ${toIdx + 1}`);
          }
        });
      }

      tab.onclick = () => switchActiveFile(idx);
      const delBtn = tab.querySelector('.file-tab-delete');
      if (delBtn) {
        delBtn.onclick = (ev) => deleteFile(idx, ev);
      }

      fileTabsScroll.appendChild(tab);
    });

    renderNextFileButton();
    updateDownloadAllCounters();

    if (btnAddMoreFiles) {
      const remainingSlots = MAX_FILES - state.files.length;
      btnAddMoreFiles.style.display = remainingSlots <= 0 ? 'none' : 'inline-flex';
      btnAddMoreFiles.title = `Add more files (${remainingSlots} slots remaining, max ${MAX_FILES})`;
    }

    scrollActiveFileTabIntoView(true);
  }

  // =========================================================================
  // FILE UPLOADS (Up to 10 files, Max 1GB, URL link paste)
  // =========================================================================
  function triggerUploadDialog() {
    if (state.files.length >= 10) {
      alert('Maximum 10 files can be loaded at once. Please delete a file before adding more.');
      return;
    }
    primaryFileInput.click();
  }

  if (dropzoneBox) dropzoneBox.onclick = triggerUploadDialog;
  if (btnBrowseTrigger) {
    btnBrowseTrigger.onclick = (e) => {
      e.stopPropagation();
      triggerUploadDialog();
    };
  }
  if (btnAddMoreFiles) btnAddMoreFiles.onclick = triggerUploadDialog;
  if (sidebarAddFileBtn) sidebarAddFileBtn.onclick = triggerUploadDialog;

  primaryFileInput.addEventListener('change', (e) => {
    const selected = Array.from(e.target.files);
    if (selected.length > 0) {
      handleMultipleFiles(selected);
    }
    primaryFileInput.value = ''; // Reset input to allow re-uploading same file name
  });

  // =========================================================================
  // GLOBAL DRAG-AND-DROP FILE UPLOAD ENGINE
  // =========================================================================
  let globalDragCounter = 0;

  function isDragWithFiles(e) {
    if (!e.dataTransfer || !e.dataTransfer.types) return false;
    const types = Array.from(e.dataTransfer.types);
    return types.includes('Files') || types.includes('application/x-moz-file');
  }

  // 1. Window-Level Global Drag Handlers
  window.addEventListener('dragenter', (e) => {
    if (!isDragWithFiles(e)) return;
    e.preventDefault();
    globalDragCounter++;
    if (globalDragCounter === 1) {
      document.body.classList.add('global-dragging-files');
    }
  });

  window.addEventListener('dragover', (e) => {
    if (!isDragWithFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });

  window.addEventListener('dragleave', (e) => {
    if (!isDragWithFiles(e)) return;
    e.preventDefault();
    globalDragCounter--;
    if (globalDragCounter <= 0) {
      globalDragCounter = 0;
      document.body.classList.remove('global-dragging-files');
      if (dropzoneBox) dropzoneBox.classList.remove('drag-over');
      if (btnAddMoreFiles) btnAddMoreFiles.classList.remove('drag-over', 'drag-target-active');
      if (canvasViewport) canvasViewport.classList.remove('drag-over');
      if (sidebarAddFileBtn) sidebarAddFileBtn.classList.remove('drag-over');
    }
  });

  window.addEventListener('drop', (e) => {
    if (!isDragWithFiles(e)) return;
    e.preventDefault();
    globalDragCounter = 0;
    document.body.classList.remove('global-dragging-files');
    if (dropzoneBox) dropzoneBox.classList.remove('drag-over');
    if (btnAddMoreFiles) btnAddMoreFiles.classList.remove('drag-over', 'drag-target-active');
    if (canvasViewport) canvasViewport.classList.remove('drag-over');
    if (sidebarAddFileBtn) sidebarAddFileBtn.classList.remove('drag-over');

    if (e.defaultPrevented && e._processedByTarget) return;

    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      handleMultipleFiles(files);
      showToast(`✓ Processing ${files.length} dropped file${files.length > 1 ? 's' : ''}...`);
    }
  });

  // 2. Targeted Drag & Drop directly onto the "Add" Button (#btn-add-more-files)
  if (btnAddMoreFiles) {
    btnAddMoreFiles.addEventListener('dragenter', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      btnAddMoreFiles.classList.add('drag-over', 'drag-target-active');
      e.dataTransfer.dropEffect = 'copy';
    });

    btnAddMoreFiles.addEventListener('dragover', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      btnAddMoreFiles.classList.add('drag-over', 'drag-target-active');
      e.dataTransfer.dropEffect = 'copy';
    });

    btnAddMoreFiles.addEventListener('dragleave', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      btnAddMoreFiles.classList.remove('drag-over');
    });

    btnAddMoreFiles.addEventListener('drop', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e._processedByTarget = true;
      globalDragCounter = 0;
      document.body.classList.remove('global-dragging-files');
      btnAddMoreFiles.classList.remove('drag-over', 'drag-target-active');

      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        handleMultipleFiles(files);
        showToast(`✓ Dropped onto Add button: processing ${files.length} file${files.length > 1 ? 's' : ''}...`);
      }
    });
  }

  // 3. Dropzone Box Drag & Drop Target
  if (dropzoneBox) {
    ['dragenter', 'dragover'].forEach(name => {
      dropzoneBox.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dropzoneBox.classList.add('drag-over');
        e.dataTransfer.dropEffect = 'copy';
      });
    });

    ['dragleave'].forEach(name => {
      dropzoneBox.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        dropzoneBox.classList.remove('drag-over');
      });
    });

    dropzoneBox.addEventListener('drop', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e._processedByTarget = true;
      globalDragCounter = 0;
      document.body.classList.remove('global-dragging-files');
      dropzoneBox.classList.remove('drag-over');

      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        handleMultipleFiles(files);
      }
    });
  }

  // 4. Canvas Viewport Drag & Drop Target
  if (canvasViewport) {
    ['dragenter', 'dragover'].forEach(name => {
      canvasViewport.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        if (e.target.closest('.crop-overlay')) return;
        e.preventDefault();
        e.stopPropagation();
        canvasViewport.classList.add('drag-over');
        e.dataTransfer.dropEffect = 'copy';
      });
    });

    ['dragleave'].forEach(name => {
      canvasViewport.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        canvasViewport.classList.remove('drag-over');
      });
    });

    canvasViewport.addEventListener('drop', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e._processedByTarget = true;
      globalDragCounter = 0;
      document.body.classList.remove('global-dragging-files');
      canvasViewport.classList.remove('drag-over');

      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        handleMultipleFiles(files);
        showToast(`✓ Dropped onto canvas: processing ${files.length} file${files.length > 1 ? 's' : ''}...`);
      }
    });
  }

  // 5. Sidebar "Upload New File" Button Drag & Drop Target
  if (sidebarAddFileBtn) {
    ['dragenter', 'dragover'].forEach(name => {
      sidebarAddFileBtn.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        sidebarAddFileBtn.classList.add('drag-over');
        e.dataTransfer.dropEffect = 'copy';
      });
    });

    ['dragleave'].forEach(name => {
      sidebarAddFileBtn.addEventListener(name, (e) => {
        if (!isDragWithFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        sidebarAddFileBtn.classList.remove('drag-over');
      });
    });

    sidebarAddFileBtn.addEventListener('drop', (e) => {
      if (!isDragWithFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e._processedByTarget = true;
      globalDragCounter = 0;
      document.body.classList.remove('global-dragging-files');
      sidebarAddFileBtn.classList.remove('drag-over');

      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        handleMultipleFiles(files);
        showToast(`✓ Dropped onto sidebar upload: processing ${files.length} file${files.length > 1 ? 's' : ''}...`);
      }
    });
  }

  // Link / URL Upload Support & Instant Auto-Load on Paste
  if (btnLoadUrl && urlFileInput) {
    let isUrlLoading = false;

    const setUrlLoading = (loading) => {
      isUrlLoading = loading;
      btnLoadUrl.disabled = loading;
      urlFileInput.disabled = loading;
      if (urlInputContainer) {
        urlInputContainer.classList.toggle('is-loading', loading);
      }
      if (loading) {
        btnLoadUrl.classList.add('loading');
        btnLoadUrl.innerHTML = `
          <span class="btn-spinner"></span>
          <span>Loading...</span>
        `;
      } else {
        btnLoadUrl.classList.remove('loading');
        btnLoadUrl.innerHTML = `
          <span class="btn-load-text">Load</span>
          <svg class="btn-load-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="9 18 15 12 9 6"></polyline>
          </svg>
        `;
      }
    };

    const updateClearBtnVisibility = () => {
      if (btnClearUrl) {
        btnClearUrl.style.display = (urlFileInput.value.trim().length > 0 && !isUrlLoading) ? 'flex' : 'none';
      }
    };

    urlFileInput.addEventListener('input', updateClearBtnVisibility);

    if (btnClearUrl) {
      btnClearUrl.onclick = (e) => {
        e.stopPropagation();
        urlFileInput.value = '';
        updateClearBtnVisibility();
        urlFileInput.focus();
      };
    }

    if (urlUploadWrapper) {
      urlUploadWrapper.addEventListener('click', (e) => e.stopPropagation());
    }

    const loadFromUrl = async (customUrl) => {
      if (isUrlLoading) return;
      const rawUrl = (typeof customUrl === 'string' ? customUrl : urlFileInput.value).trim();
      if (!rawUrl) {
        showToast('Please paste a valid image or document URL');
        return;
      }

      // Check for Base64 Data URL
      if (rawUrl.startsWith('data:image/')) {
        try {
          setUrlLoading(true);
          const parts = rawUrl.split(',');
          const mimeMatch = parts[0].match(/:(.*?);/);
          const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
          const bstr = atob(parts[1]);
          let n = bstr.length;
          const u8arr = new Uint8Array(n);
          while (n--) {
            u8arr[n] = bstr.charCodeAt(n);
          }
          const blob = new Blob([u8arr], { type: mime });
          const ext = mime.includes('png') ? 'png' : (mime.includes('webp') ? 'webp' : 'jpg');
          const fileObj = new File([blob], `pasted_image_${Date.now()}.${ext}`, { type: mime });
          urlFileInput.value = '';
          updateClearBtnVisibility();
          handleMultipleFiles([fileObj]);
          return;
        } catch (e) {
          console.warn('Data URI parsing failed:', e);
          showToast('⚠️ Invalid image data URL');
        } finally {
          setUrlLoading(false);
        }
        return;
      }

      // Prepend https:// if protocol is missing
      let url = rawUrl;
      if (!/^https?:\/\//i.test(url) && !url.startsWith('blob:')) {
        url = 'https://' + url;
      }

      setUrlLoading(true);
      showToast('⚡ Fetching file from link...');

      // 12-second safety timeout so it never hangs
      const safetyTimer = setTimeout(() => {
        if (isUrlLoading) {
          setUrlLoading(false);
          updateClearBtnVisibility();
          showToast('⚠️ Request timed out. Please upload the file directly.');
        }
      }, 12000);

      try {
        const response = await fetch(url, { mode: 'cors' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        
        let fileName = url.split('/').pop().split('?')[0] || 'linked_file';
        if (!fileName.includes('.')) {
          fileName += blob.type.includes('pdf') ? '.pdf' : '.jpg';
        }
        const fileObj = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
        clearTimeout(safetyTimer);
        urlFileInput.value = '';
        updateClearBtnVisibility();
        setUrlLoading(false);
        handleMultipleFiles([fileObj]);
      } catch (err) {
        console.warn('Direct fetch failed, trying Image element fallback:', err);
        // Fallback for standard web images
        const testImg = new Image();
        testImg.crossOrigin = 'anonymous';
        
        testImg.onload = () => {
          clearTimeout(safetyTimer);
          try {
            const c = document.createElement('canvas');
            c.width = testImg.width;
            c.height = testImg.height;
            const ctx = c.getContext('2d');
            ctx.drawImage(testImg, 0, 0);
            c.toBlob((blob) => {
              setUrlLoading(false);
              if (blob) {
                let nameFromUrl = url.split('/').pop().split('?')[0] || 'image_from_link';
                if (!/\.(jpe?g|png|webp)$/i.test(nameFromUrl)) nameFromUrl += '.jpg';
                const fileObj = new File([blob], nameFromUrl, { type: 'image/jpeg' });
                urlFileInput.value = '';
                updateClearBtnVisibility();
                handleMultipleFiles([fileObj]);
              } else {
                showToast('⚠️ Could not process image from link. Please upload directly.');
              }
            }, 'image/jpeg', 0.95);
          } catch (canvasErr) {
            setUrlLoading(false);
            updateClearBtnVisibility();
            showToast('⚠️ CORS security restriction. Tip: Copy image & paste directly or upload.');
          }
        };

        testImg.onerror = () => {
          clearTimeout(safetyTimer);
          setUrlLoading(false);
          updateClearBtnVisibility();
          showToast('⚠️ Could not load link due to CORS. Tip: Copy image & paste directly or upload.');
        };

        testImg.src = url;
      }
    };

    // Auto-load instantly on Paste into input
    urlFileInput.addEventListener('paste', (e) => {
      e.stopPropagation();
      const clipboardData = e.clipboardData || window.clipboardData;
      if (clipboardData) {
        // 1. Direct Image file in clipboard (e.g. screenshot or copied image)
        if (clipboardData.items) {
          for (let i = 0; i < clipboardData.items.length; i++) {
            const item = clipboardData.items[i];
            if (item.type && item.type.indexOf('image') !== -1) {
              const file = item.getAsFile();
              if (file) {
                e.preventDefault();
                showToast('✓ Image pasted directly from clipboard!');
                handleMultipleFiles([file]);
                return;
              }
            }
          }
        }

        // 2. URL string in clipboard
        const pastedText = clipboardData.getData('text');
        if (pastedText && pastedText.trim()) {
          const trimmed = pastedText.trim();
          if (/^(https?:\/\/|data:image\/|blob:)/i.test(trimmed) || /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
            e.preventDefault();
            urlFileInput.value = trimmed;
            updateClearBtnVisibility();
            // AUTOMATIC LOAD - user doesn't need to click the Load button!
            loadFromUrl(trimmed);
            return;
          }
        }
      }

      // Fallback for native paste completion
      setTimeout(() => {
        const val = urlFileInput.value.trim();
        updateClearBtnVisibility();
        if (val && (/^(https?:\/\/|data:image\/|blob:)/i.test(val) || /^[a-zA-Z0-9-]+\.[a-zA-Z]{2,}/.test(val))) {
          loadFromUrl(val);
        }
      }, 35);
    });

    // Manual button click still works anytime
    btnLoadUrl.onclick = (e) => {
      e.stopPropagation();
      loadFromUrl();
    };

    // Enter key press
    urlFileInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        loadFromUrl();
      }
    });

    urlFileInput.addEventListener('click', (e) => e.stopPropagation());

    // Global Paste Support (Empty State or Workspace)
    window.addEventListener('paste', (e) => {
      // Don't intercept if user is typing in another input
      if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
        return;
      }
      const clipboardData = e.clipboardData || window.clipboardData;
      if (!clipboardData) return;

      // Direct image in clipboard
      if (clipboardData.items) {
        for (let i = 0; i < clipboardData.items.length; i++) {
          const item = clipboardData.items[i];
          if (item.type && item.type.indexOf('image') !== -1) {
            const file = item.getAsFile();
            if (file) {
              e.preventDefault();
              showToast('✓ Image pasted directly from clipboard!');
              handleMultipleFiles([file]);
              return;
            }
          }
        }
      }

      // URL in clipboard
      const text = (clipboardData.getData('text') || '').trim();
      if (text && (/^(https?:\/\/|data:image\/)/i.test(text) || /\.(jpe?g|png|webp|gif|pdf)(\?.*)?$/i.test(text))) {
        e.preventDefault();
        urlFileInput.value = text;
        updateClearBtnVisibility();
        loadFromUrl(text);
      }
    });
  }

  // =========================================================================
  // PROGRAMMATIC SEO PRESET ENGINE (Smart Auto-Config for Landing Pages & Queries)
  // =========================================================================
  const PRESET_CONFIGS = {
    // 1. Government & Competitive Exam Presets
    'ssc-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', title: 'SSC Photo Tool (3.5×4.5 cm / 50 KB)' },
    'ssc-signature': { ratio: '7x2', targetKb: 20, tool: 'crop', title: 'SSC Signature Tool (7×2 cm / 20 KB)' },
    'upsc-photo': { ratio: '3.5x4.5', targetKb: 100, tool: 'crop', title: 'UPSC Photo Tool (3.5×4.5 cm / 100 KB)' },
    'upsc-signature': { ratio: '7x2', targetKb: 20, tool: 'crop', title: 'UPSC Signature Tool (7×2 cm / 20 KB)' },
    'ibps-signature': { ratio: '7x2', targetKb: 20, tool: 'crop', title: 'IBPS Signature Tool (10–20 KB)' },
    'ibps-thumb': { ratio: '1x1', targetKb: 20, tool: 'crop', title: 'IBPS Left Thumb Impression (20–50 KB)' },
    'ibps-declaration': { ratio: '2x1', targetKb: 100, tool: 'crop', title: 'IBPS Handwritten Declaration (50–100 KB)' },
    'neet-photo': { ratio: '3.5x4.5', targetKb: 200, tool: 'crop', title: 'NEET Photo Tool (3.5×4.5 cm / 200 KB)' },
    'neet-signature': { ratio: '7x2', targetKb: 30, tool: 'crop', title: 'NEET Signature Tool (10–30 KB)' },
    'jee-photo': { ratio: '3.5x4.5', targetKb: 200, tool: 'crop', title: 'JEE Main Photo Tool (10–200 KB)' },
    'gate-photo': { ratio: '3.5x4.5', targetKb: 200, tool: 'crop', title: 'GATE Photo & Signature (5–200 KB)' },
    'rrb-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', title: 'RRB Railway Photo Tool (20–50 KB)' },
    'pan-photo': { ratio: '1x1', targetKb: 30, tool: 'crop', title: 'PAN Card Photo Tool (213×213 px / 30 KB)' },
    'pan-signature': { ratio: '2x1', targetKb: 30, tool: 'crop', title: 'PAN Card Signature (400×200 px / 30 KB)' },
    'dl-photo': { ratio: '3.5x4.5', targetKb: 20, tool: 'crop', title: 'Driving License Photo & Sign (10–20 KB)' },
    'bpsc-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', title: 'BPSC Bihar Exam Photo (50 KB)' },
    'uppsc-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', title: 'UPPSC & UP Police Photo (50 KB)' },
    'ctet-photo': { ratio: '3.5x4.5', targetKb: 100, tool: 'crop', title: 'CTET Teacher Exam Photo (100 KB)' },
    'name-date': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', action: 'name-date', title: 'Name & Date on Photo (DOP Stamp)' },
    'name-date-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', action: 'name-date', title: 'Name & Date on Photo (DOP Stamp)' },

    // 2. Passport & Visa Presets
    'passport-photo': { ratio: '3.5x4.5', targetKb: 50, tool: 'crop', title: 'Passport Photo Maker (3.5×4.5 cm)' },
    'us-visa-photo': { ratio: '1x1', targetKb: 200, tool: 'crop', title: 'US Visa Photo Maker (2×2 inch / 600×600 px)' },
    'signature-crop': { ratio: '7x2', targetKb: 20, tool: 'crop', title: 'Signature Cropper (7×2 cm)' },

    // 3. Target Size Compression Presets
    'compress-10kb': { targetKb: 10, tool: 'compress', title: 'Compress to 10 KB' },
    'compress-15kb': { targetKb: 15, tool: 'compress', title: 'Compress to 15 KB' },
    'compress-20kb': { targetKb: 20, tool: 'compress', title: 'Compress to 20 KB' },
    'compress-25kb': { targetKb: 25, tool: 'compress', title: 'Compress to 25 KB' },
    'compress-30kb': { targetKb: 30, tool: 'compress', title: 'Compress to 30 KB' },
    'compress-40kb': { targetKb: 40, tool: 'compress', title: 'Compress to 40 KB' },
    'compress-50kb': { targetKb: 50, tool: 'compress', title: 'Compress to 50 KB' },
    'compress-75kb': { targetKb: 75, tool: 'compress', title: 'Compress to 75 KB' },
    'compress-100kb': { targetKb: 100, tool: 'compress', title: 'Compress to 100 KB' },
    'compress-150kb': { targetKb: 150, tool: 'compress', title: 'Compress to 150 KB' },
    'compress-200kb': { targetKb: 200, tool: 'compress', title: 'Compress to 200 KB' },
    'compress-250kb': { targetKb: 250, tool: 'compress', title: 'Compress to 250 KB' },
    'compress-300kb': { targetKb: 300, tool: 'compress', title: 'Compress to 300 KB' },
    'compress-500kb': { targetKb: 500, tool: 'compress', title: 'Compress to 500 KB' },
    'compress-1mb': { targetKb: 1024, tool: 'compress', title: 'Compress to 1 MB' },
    'compress-2mb': { targetKb: 2048, tool: 'compress', title: 'Compress to 2 MB' },
    'compress-pdf-100kb': { targetKb: 100, tool: 'compress', title: 'Compress PDF to 100 KB' },
    'compress-pdf-200kb': { targetKb: 200, tool: 'compress', title: 'Compress PDF to 200 KB' },
    'compress-pdf-300kb': { targetKb: 300, tool: 'compress', title: 'Compress PDF to 300 KB' },
    'compress-pdf-500kb': { targetKb: 500, tool: 'compress', title: 'Compress PDF to 500 KB' },
    'compress-pdf-1mb': { targetKb: 1024, tool: 'compress', title: 'Compress PDF to 1 MB' },
    'compress-pdf-2mb': { targetKb: 2048, tool: 'compress', title: 'Compress PDF to 2 MB' },

    // 4. Format Converter Presets
    'jpg-to-pdf': { format: 'PDF', tool: 'converter', title: 'Convert JPG to PDF' },
    'pdf-to-jpg': { format: 'JPG', tool: 'converter', title: 'Convert PDF to JPG' },
    'png-to-jpg': { format: 'JPG', tool: 'converter', title: 'Convert PNG to JPG' },
    'webp-to-jpg': { format: 'JPG', tool: 'converter', title: 'Convert WebP to JPG' }
  };

  function getActiveLandingPreset() {
    // 1. Check Body Data-Preset
    const bodyPreset = document.body.getAttribute('data-preset');
    if (bodyPreset && PRESET_CONFIGS[bodyPreset]) {
      return PRESET_CONFIGS[bodyPreset];
    }
    // 2. Check URL search params: ?preset=... or ?kb=... or ?ratio=...
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const p = urlParams.get('preset');
      if (p && PRESET_CONFIGS[p]) return PRESET_CONFIGS[p];

      const kb = urlParams.get('kb');
      const ratio = urlParams.get('ratio');
      const format = urlParams.get('format');
      if (kb || ratio || format) {
        return {
          targetKb: kb ? parseInt(kb, 10) : undefined,
          ratio: ratio || undefined,
          format: format ? format.toUpperCase() : undefined,
          tool: ratio ? 'crop' : (kb ? 'compress' : (format ? 'converter' : 'crop')),
          title: 'Custom Preset'
        };
      }
    } catch (e) {}
    return null;
  }

  let isAddingToExisting = false;
  let targetFocusIndexAfterBatch = 0;
  const MAX_FILES = 10;

  async function handleMultipleFiles(filesList) {
    if (!filesList || filesList.length === 0) return;

    // 1. Check & Filter Duplicate Documents (prevent uploading the exact same file twice)
    const uniqueFiles = [];
    let duplicateCount = 0;

    for (const file of filesList) {
      const cleanName = file.name.replace(/\.[^/.]+$/, '') || file.name;
      const isDuplicate = state.files.some(existing => {
        const matchName = (existing.originalFileName && existing.originalFileName === file.name) ||
                          (existing.name === cleanName) ||
                          (existing.name === file.name);
        const matchSize = (existing.originalByteSize > 0 && file.size > 0)
                          ? (existing.originalByteSize === file.size)
                          : true;
        return matchName && matchSize;
      }) || uniqueFiles.some(u => {
        const uClean = u.name.replace(/\.[^/.]+$/, '') || u.name;
        return (u.name === file.name || uClean === cleanName) && (u.size === file.size);
      });

      if (isDuplicate) {
        duplicateCount++;
      } else {
        uniqueFiles.push(file);
      }
    }

    if (duplicateCount > 0) {
      showToast(`⚠️ Skipped ${duplicateCount} duplicate file${duplicateCount > 1 ? 's' : ''} (Already uploaded)`);
    }

    if (uniqueFiles.length === 0) {
      if (duplicateCount > 0) {
        showToast('⚠️ Document is already uploaded in workspace');
      }
      return;
    }

    // 2. Check Available Slots for Max 10 limit
    const availableSlots = MAX_FILES - state.files.length;
    if (availableSlots <= 0) {
      alert(`Maximum ${MAX_FILES} files reached. Please remove an existing file first.`);
      return;
    }

    const previousCount = state.files.length;
    isAddingToExisting = (previousCount > 0);
    targetFocusIndexAfterBatch = isAddingToExisting ? previousCount : 0;

    const filesToLoad = uniqueFiles.slice(0, availableSlots);
    if (uniqueFiles.length > availableSlots) {
      showToast(`Loaded ${availableSlots} files (Max ${MAX_FILES} limit reached)`);
    }

    const maxBytes = 1024 * 1024 * 1024; // 1 GB maximum limit
    const totalFiles = filesToLoad.length;
    showUploadProgress(totalFiles);

    const activePreset = getActiveLandingPreset();
    let loadedCount = 0;
    let isFirstFileIngested = false;

    // Helper to configure a record according to active preset / apply-all rules
    function configureRecordWithPresets(record) {
      if (activePreset) {
        if (activePreset.ratio) {
          record.activeRatio = activePreset.ratio;
          record.appliedTools.add('crop');
        }
        if (activePreset.targetKb) {
          const isStandardChip = [20, 50, 100, 200, 500].includes(activePreset.targetKb);
          compressSingleFileToTarget(record, activePreset.targetKb, !isStandardChip, activePreset.targetKb, 'KB');
        }
        if (activePreset.format) {
          record.userSelectedFormat = activePreset.format;
          record.currentFormat = activePreset.format;
          record.appliedTools.add('converter');
        }
      }

      if (state.applyAllConverter && state.lastSelectedFormat) {
        record.userSelectedFormat = state.lastSelectedFormat;
        record.currentFormat = state.lastSelectedFormat;
        record.appliedTools.add('converter');
      }

      if (state.applyAllCompress && state.lastSelectedCompress && state.lastSelectedCompress.targetKb) {
        const t = state.lastSelectedCompress;
        compressSingleFileToTarget(record, t.targetKb, t.isCustom, t.displayVal, t.displayUnit);
      }
    }

    // Process files asynchronously with instant first-file preview rendering!
    const filePromises = filesToLoad.map(async (file) => {
      let record = null;
      try {
        if (file.size > maxBytes) {
          alert(`"${file.name}" exceeds the 1GB limit.`);
        } else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          record = await loadPdfFileObject(file);
        } else if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name)) {
          record = await loadImageFileObject(file);
        } else {
          alert(`Unsupported file format for "${file.name}". Please upload JPG, PNG, WebP or PDF.`);
        }
      } catch (err) {
        console.error('File load error for', file.name, err);
      }

      loadedCount++;
      updateUploadProgress(loadedCount, totalFiles, file.name);

      if (record) {
        configureRecordWithPresets(record);
        state.files.push(record);

        // INSTANTANEOUS ASYNCHRONOUS PREVIEW INITIALIZATION (0ms latency upon first ingestion)
        if (!isFirstFileIngested) {
          isFirstFileIngested = true;
          document.body.classList.remove('state-not-uploaded');
          emptyStateView.style.display = 'none';
          workingStateView.style.display = 'flex';

          if (!isAddingToExisting) {
            state.activeFileIndex = 0;
          } else if (targetFocusIndexAfterBatch >= 0) {
            state.activeFileIndex = Math.min(targetFocusIndexAfterBatch, state.files.length - 1);
          }

          renderMultiFileTabs();
          renderDisplayCanvas(true); // Establish accurate canvas CSS dimensions for the uploaded document!

          if (!isAddingToExisting) {
            if (activePreset && activePreset.tool) {
              openTool(activePreset.tool);
            } else {
              // Automatically initialize the "Crop & Ratio" module immediately upon document upload!
              openTool('crop');
            }
          }
          updateMetadataDisplay();
          updateUndoButtonsState();
          updatePdfPageToolbar();
        } else {
          renderMultiFileTabs();
          updateDownloadAllCounters();
        }
      }

      return record;
    });

    const results = await Promise.all(filePromises);
    const validRecords = results.filter(Boolean);

    updateUploadProgress(totalFiles, totalFiles, 'Complete!');
    hideUploadProgress();

    if (validRecords.length > 0) {
      // Coordinated Final UI Render Pass
      measureCurrentSize();
      renderMultiFileTabs();
      renderDisplayCanvas(true);
      updateMetadataDisplay();
      updateUndoButtonsState();
      updatePdfPageToolbar();
      updateApplyAllUI();

      if (activePreset) {
        showToast(`⚡ Configured for ${activePreset.title}`);
        if (activePreset.action === 'name-date' || (activePreset.title && activePreset.title.includes('Name & Date'))) {
          setTimeout(() => {
            openNameDateModal();
          }, 150);
        }
      } else if (validRecords.length === 1) {
        showToast(`✓ Loaded "${validRecords[0].name}"`);
      } else {
        showToast(`✓ Loaded ${validRecords.length} files`);
      }
    }
  }

  async function loadImageFileObject(file) {
    const rawName = file.name.replace(/\.[^/.]+$/, '') || 'photo_document';
    const format = (file.type && file.type.includes('png')) ? 'PNG' : ((file.type && file.type.includes('webp')) ? 'WEBP' : 'JPG');

    let w, h;
    let source = null;
    let objectUrl = null;

    // Fast-path: Hardware-accelerated off-main-thread ImageBitmap decoding
    if (window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(file);
        w = bitmap.width;
        h = bitmap.height;
        source = bitmap;
      } catch (e) {
        source = null;
      }
    }

    if (!source) {
      objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve(i);
          i.onerror = reject;
          i.src = objectUrl;
        });
        w = img.width;
        h = img.height;
        source = img;
      } catch (err) {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        console.error('Image load error:', err);
        return null;
      }
    }

    if (objectUrl) URL.revokeObjectURL(objectUrl);

    // High-DPI Resolution Optimizer: Limits canvas to max 2400px (crisp 300+ DPI print quality)
    const maxDim = 2400;
    if (w > maxDim || h > maxDim) {
      const scale = Math.min(maxDim / w, maxDim / h);
      w = Math.max(30, Math.round(w * scale));
      h = Math.max(30, Math.round(h * scale));
    }

    const workingCanvas = document.createElement('canvas');
    workingCanvas.width = w;
    workingCanvas.height = h;
    const wctx = workingCanvas.getContext('2d');
    wctx.imageSmoothingEnabled = true;
    wctx.imageSmoothingQuality = 'high';
    wctx.drawImage(source, 0, 0, w, h);

    if (source.close) {
      try { source.close(); } catch (e) {} // Free ImageBitmap GPU buffer immediately
    }

    return createFileRecordObject({
      name: rawName,
      originalFileName: file.name,
      format: format,
      workingCanvas: workingCanvas,
      originalByteSize: file.size || 0
    });
  }

  async function loadPdfFileObject(file) {
    try {
      if (!window.pdfjsLib) {
        alert('PDF rendering engine is loading. Please try again.');
        return null;
      }

      const buffer = await file.arrayBuffer();
      const typedArray = new Uint8Array(buffer);
      const loadingTask = window.pdfjsLib.getDocument({ data: typedArray });
      const pdf = await loadingTask.promise;

      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 2.0 }); // High-DPI crisp scale
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.round(viewport.width);
      pageCanvas.height = Math.round(viewport.height);
      const pctx = pageCanvas.getContext('2d');

      await page.render({ canvasContext: pctx, viewport: viewport }).promise;

      return createFileRecordObject({
        name: file.name.replace(/\.[^/.]+$/, '') || 'document',
        originalFileName: file.name,
        format: 'PDF',
        workingCanvas: pageCanvas,
        originalByteSize: file.size || 0,
        pdfDoc: pdf,
        pdfTotalPages: pdf.numPages,
        pdfCurrentPage: 1
      });
    } catch (err) {
      console.error('PDF error:', err);
      alert(`Could not parse PDF "${file.name}". File might be password protected.`);
      return null;
    }
  }

  function createFileRecordObject({ name, originalFileName = '', format, workingCanvas, originalByteSize = 0, pdfDoc = null, pdfTotalPages = 1, pdfCurrentPage = 1 }) {
    return {
      id: 'file_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
      name: name,
      originalFileName: originalFileName || name,
      format: format,
      originalFormat: format,
      currentFormat: format,
      byteSize: originalByteSize || 0,
      currentByteSize: originalByteSize || 0,
      originalByteSize: originalByteSize || 0,
      workingCanvas: workingCanvas,
      originalCanvasSnapshot: cloneCanvas(workingCanvas),
      unadjustedCanvas: null, // Lazy initialized on-demand
      nameDateBaseCanvas: null, // Lazy initialized on-demand
      appliedTonePreset: null,
      activeTonePreset: null,
      adjustSnapshotCanvas: null,
      pdfDoc: pdfDoc,
      pdfTotalPages: pdfTotalPages,
      pdfCurrentPage: pdfCurrentPage,
      historyStack: [],
      appliedTools: new Set(),
      brightness: 0,
      contrast: 0,
      temperature: 0,
      activeRatio: null,
      cropBox: { x: 0, y: 0, w: 0, h: 0, _lastCanvasW: 0, _lastCanvasH: 0 },
      straightenAngle: 0,
      straightenBaseCanvas: null,
      userSelectedFormat: null,
      targetKb: null,
      compressedQuality: null,
      isCustomKb: false,
      targetDisplayVal: null,
      targetUnit: 'KB',
      masterSourceCanvas: cloneCanvas(workingCanvas),
      thumbnailUrl: generateThumbnailUrl(workingCanvas)
    };
  }

  // =========================================================================
  // PDF MULTI-PAGE TOOLBAR
  // =========================================================================
  if (pdfPrevBtn) {
    pdfPrevBtn.onclick = (e) => {
      e.stopPropagation();
      const file = getActiveFile();
      if (file && file.pdfDoc && file.pdfCurrentPage > 1) {
        changePdfPage(file.pdfCurrentPage - 1);
      }
    };
  }

  if (pdfNextBtn) {
    pdfNextBtn.onclick = (e) => {
      e.stopPropagation();
      const file = getActiveFile();
      if (file && file.pdfDoc && file.pdfCurrentPage < file.pdfTotalPages) {
        changePdfPage(file.pdfCurrentPage + 1);
      }
    };
  }

  async function changePdfPage(pageNum) {
    const file = getActiveFile();
    if (!file || !file.pdfDoc) return;

    try {
      file.pdfCurrentPage = pageNum;
      const page = await file.pdfDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.round(viewport.width);
      pageCanvas.height = Math.round(viewport.height);
      const pctx = pageCanvas.getContext('2d');

      await page.render({ canvasContext: pctx, viewport: viewport }).promise;

      file.workingCanvas = pageCanvas;
      file.originalCanvasSnapshot = cloneCanvas(pageCanvas);
      file.thumbnailUrl = generateThumbnailUrl(pageCanvas);

      measureCurrentSize();
      renderMultiFileTabs();
      renderDisplayCanvas();
      updateMetadataDisplay();
      updatePdfPageToolbar();
      showToast(`Page ${pageNum} loaded`);
    } catch (err) {
      console.error('Failed to change PDF page:', err);
    }
  }

  function updatePdfPageToolbar() {
    if (!pdfPageToolbar) return;
    const file = getActiveFile();
    if (file && file.currentFormat === 'PDF' && file.pdfTotalPages > 1) {
      pdfPageToolbar.style.display = 'flex';
      if (pdfPageInfo) pdfPageInfo.textContent = `Page ${file.pdfCurrentPage} of ${file.pdfTotalPages}`;
      if (pdfPrevBtn) pdfPrevBtn.disabled = file.pdfCurrentPage <= 1;
      if (pdfNextBtn) pdfNextBtn.disabled = file.pdfCurrentPage >= file.pdfTotalPages;
    } else {
      pdfPageToolbar.style.display = 'none';
    }
  }

  // =========================================================================
  // RENDERING & INTERACTIVE CANVAS CONTROLS
  // =========================================================================
  // RENDERING & INTERACTIVE CANVAS CONTROLS (Ultra-Sharp Hi-Res Clarity & Free Pan)
  // =========================================================================
  let currentCanvasZoom = 1.0;
  let canvasPanX = 0;
  let canvasPanY = 0;
  let isCanvasPanning = false;
  let canvasPanStartX = 0;
  let canvasPanStartY = 0;

  function applyCanvasZoom() {
    const stage = document.getElementById('canvas-stage');
    const zoomText = document.getElementById('canvas-zoom-level-text');
    if (!stage) return;
    
    if (currentCanvasZoom <= 1.0) {
      canvasPanX = 0;
      canvasPanY = 0;
      stage.style.transform = 'none';
      if (canvasViewport) canvasViewport.style.cursor = 'default';
    } else {
      stage.style.transform = `translate3d(${canvasPanX}px, ${canvasPanY}px, 0px) scale(${currentCanvasZoom})`;
      if (canvasViewport) canvasViewport.style.cursor = isCanvasPanning ? 'grabbing' : 'grab';
    }

    if (zoomText) {
      zoomText.textContent = currentCanvasZoom === 1.0 ? 'Fit' : `${Math.round(currentCanvasZoom * 100)}%`;
    }

    renderDisplayCanvas();
  }

  function bindCanvasInteractiveControls() {
    // Zoom In
    const btnZoomIn = document.getElementById('btn-canvas-zoom-in');
    if (btnZoomIn) {
      btnZoomIn.onclick = (e) => {
        e.stopPropagation();
        currentCanvasZoom = Math.min(3.5, Math.round((currentCanvasZoom + 0.25) * 100) / 100);
        applyCanvasZoom();
      };
    }

    // Zoom Out
    const btnZoomOut = document.getElementById('btn-canvas-zoom-out');
    if (btnZoomOut) {
      btnZoomOut.onclick = (e) => {
        e.stopPropagation();
        currentCanvasZoom = Math.max(0.5, Math.round((currentCanvasZoom - 0.25) * 100) / 100);
        if (currentCanvasZoom <= 1.0) {
          canvasPanX = 0;
          canvasPanY = 0;
        }
        applyCanvasZoom();
      };
    }

    // Zoom Reset / Fit (if triggered)
    const btnZoomReset = document.getElementById('btn-canvas-zoom-reset');
    if (btnZoomReset) {
      btnZoomReset.onclick = (e) => {
        e.stopPropagation();
        currentCanvasZoom = 1.0;
        canvasPanX = 0;
        canvasPanY = 0;
        applyCanvasZoom();
      };
    }

    // Mouse Drag & Pan on main canvas when zoomed in
    if (canvasViewport) {
      canvasViewport.addEventListener('mousedown', (e) => {
        if (currentCanvasZoom <= 1.0) return;
        if (e.target.closest('button') || e.target.closest('.crop-handle') || e.target.closest('.crop-overlay')) return;
        isCanvasPanning = true;
        canvasPanStartX = e.clientX - canvasPanX;
        canvasPanStartY = e.clientY - canvasPanY;
        canvasViewport.style.cursor = 'grabbing';
        e.preventDefault();
      });

      window.addEventListener('mousemove', (e) => {
        if (!isCanvasPanning) return;
        canvasPanX = e.clientX - canvasPanStartX;
        canvasPanY = e.clientY - canvasPanStartY;
        const stage = document.getElementById('canvas-stage');
        if (stage) {
          stage.style.transform = `translate3d(${canvasPanX}px, ${canvasPanY}px, 0px) scale(${currentCanvasZoom})`;
        }
      });

      window.addEventListener('mouseup', () => {
        if (isCanvasPanning) {
          isCanvasPanning = false;
          if (canvasViewport) {
            canvasViewport.style.cursor = currentCanvasZoom > 1.0 ? 'grab' : 'default';
          }
        }
      });

      // 1-Finger Touch Pan when zoomed in
      canvasViewport.addEventListener('touchstart', (e) => {
        if (currentCanvasZoom <= 1.0 || e.touches.length !== 1) return;
        if (e.target.closest('button') || e.target.closest('.crop-handle') || e.target.closest('.crop-overlay')) return;
        isCanvasPanning = true;
        canvasPanStartX = e.touches[0].clientX - canvasPanX;
        canvasPanStartY = e.touches[0].clientY - canvasPanY;
      }, { passive: true });

      canvasViewport.addEventListener('touchmove', (e) => {
        if (!isCanvasPanning || e.touches.length !== 1) return;
        e.preventDefault();
        canvasPanX = e.touches[0].clientX - canvasPanStartX;
        canvasPanY = e.touches[0].clientY - canvasPanStartY;
        const stage = document.getElementById('canvas-stage');
        if (stage) {
          stage.style.transform = `translate3d(${canvasPanX}px, ${canvasPanY}px, 0px) scale(${currentCanvasZoom})`;
        }
      }, { passive: false });

      canvasViewport.addEventListener('touchend', () => {
        isCanvasPanning = false;
      }, { passive: true });
    }

    // Multi-touch pinch-to-zoom for main canvas stage on mobile
    if (canvasViewport) {
      let initialStageTouchDist = 0;
      let initialStageZoom = currentCanvasZoom;

      canvasViewport.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          initialStageTouchDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          initialStageZoom = currentCanvasZoom;
        }
      }, { passive: true });

      canvasViewport.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && initialStageTouchDist > 0) {
          e.preventDefault();
          const curDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          const scaleChange = curDist / initialStageTouchDist;
          currentCanvasZoom = Math.min(3.5, Math.max(0.5, Math.round(initialStageZoom * scaleChange * 100) / 100));
          applyCanvasZoom();
        }
      }, { passive: false });

      canvasViewport.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) {
          initialStageTouchDist = 0;
        }
      }, { passive: true });
    }
  }

  function drawHighQualityCanvas(ctx, sourceCanvas, destW, destH) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, destW, destH);
    ctx.drawImage(sourceCanvas, 0, 0, destW, destH);
  }

  function getDisplayCssDims() {
    if (displayCanvas) {
      const rect = displayCanvas.getBoundingClientRect ? displayCanvas.getBoundingClientRect() : null;
      if (rect && rect.width > 0 && rect.height > 0) {
        return { w: Math.round(rect.width), h: Math.round(rect.height) };
      }
      const w = parseFloat(displayCanvas.style.width) || displayCanvas.offsetWidth || displayCanvas.width || 300;
      const h = parseFloat(displayCanvas.style.height) || displayCanvas.offsetHeight || displayCanvas.height || 200;
      return { w: Math.round(w), h: Math.round(h) };
    }
    return { w: 300, h: 200 };
  }

  let renderDisplayRafId = null;

  function renderDisplayCanvas(immediate = false) {
    if (immediate) {
      renderDisplayCanvasDirect();
    }
    if (renderDisplayRafId) cancelAnimationFrame(renderDisplayRafId);
    renderDisplayRafId = requestAnimationFrame(renderDisplayCanvasDirect);
  }

  function renderDisplayCanvasDirect() {
    renderDisplayRafId = null;
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;

    // Guarantee working state is active and visible
    if (workingStateView && workingStateView.style.display === 'none') {
      emptyStateView.style.display = 'none';
      workingStateView.style.display = 'flex';
      document.body.classList.remove('state-not-uploaded');
    }

    const isMobile = window.innerWidth <= 768;
    const viewportPadX = isMobile ? 24 : 32;
    const viewportPadY = isMobile ? 32 : 40;
    const clientW = canvasViewport ? canvasViewport.clientWidth : 0;
    const clientH = canvasViewport ? canvasViewport.clientHeight : 0;
    const maxViewportW = Math.max((clientW || 360) - viewportPadX, 160);
    const maxViewportH = Math.max((clientH || (isMobile ? 300 : 260)) - viewportPadY, 150);

    const imgW = file.workingCanvas.width;
    const imgH = file.workingCanvas.height;

    const scale = Math.min(maxViewportW / imgW, maxViewportH / imgH, 1.0);
    const dispW = Math.max(Math.round(imgW * scale), 80);
    const dispH = Math.max(Math.round(imgH * scale), 80);

    // Ultra-Sharp Hi-DPI Clarity Buffer with GPU Optimization
    const dpr = Math.max(window.devicePixelRatio || 1, 2);
    const zoomFactor = Math.max(currentCanvasZoom, 1.0);
    const targetDensity = Math.min(Math.max(dpr * zoomFactor * 1.5, 3), 4);

    const targetW = Math.min(imgW, Math.max(Math.round(dispW * targetDensity), dispW * 2));
    const targetH = Math.min(imgH, Math.max(Math.round(dispH * targetDensity), dispH * 2));

    if (displayCanvas.width !== targetW || displayCanvas.height !== targetH) {
      displayCanvas.width = targetW;
      displayCanvas.height = targetH;
    }
    displayCanvas.style.width = `${dispW}px`;
    displayCanvas.style.height = `${dispH}px`;

    displayCanvas.style.filter = 'none';
    drawHighQualityCanvas(displayCtx, file.workingCanvas, targetW, targetH);

    if (canvasResText) {
      canvasResText.textContent = `${imgW} × ${imgH} px`;
    }

    updateStraightenUI(file.straightenAngle || 0);

    if (state.activeTool === 'crop') {
      if (file.activeRatio) {
        cropOverlay.style.display = 'block';
        initCropOverlay(dispW, dispH, false);
      } else {
        cropOverlay.style.display = 'none';
      }
    } else {
      cropOverlay.style.display = 'none';
    }
  }

  function measureSizeForFile(file, forceRecalc = false) {
    if (!file || !file.workingCanvas) return 0;

    const format = file.currentFormat || 'JPG';
    const canvas = file.workingCanvas;
    const isCompressed = Boolean(file.appliedTools && file.appliedTools.has('compress') && file.compressedQuality != null);

    // Fast-path: if file size is already calculated and recalculation is not explicitly forced, return cached size
    if (!forceRecalc && file.currentByteSize > 0) {
      return file.currentByteSize;
    }

    const quality = isCompressed ? file.compressedQuality : 0.92;

    if (format === 'PDF') {
      try {
        const pdfQ = isCompressed ? file.compressedQuality : 0.92;
        const dUrl = canvas.toDataURL('image/jpeg', pdfQ);
        file.currentByteSize = Math.round((dUrl.length - 23) * 0.75) + 1150;
      } catch (e) {
        file.currentByteSize = (file.currentByteSize || 100000) + 1150;
      }
    } else if (format === 'PNG') {
      try {
        const dUrl = canvas.toDataURL('image/png');
        file.currentByteSize = Math.round((dUrl.length - 22) * 0.75);
      } catch (e) {
        file.currentByteSize = Math.round(canvas.width * canvas.height * 1.5);
      }
    } else if (format === 'WEBP') {
      try {
        const dUrl = canvas.toDataURL('image/webp', quality);
        file.currentByteSize = Math.round((dUrl.length - 23) * 0.75);
      } catch (e) {
        file.currentByteSize = Math.round(canvas.width * canvas.height * 0.35);
      }
    } else {
      // JPG
      try {
        const dUrl = canvas.toDataURL('image/jpeg', quality);
        file.currentByteSize = Math.round((dUrl.length - 23) * 0.75);
      } catch (e) {
        file.currentByteSize = Math.round(canvas.width * canvas.height * 0.45);
      }
    }
    return file.currentByteSize;
  }

  function measureCurrentSize(forceRecalc = false) {
    const file = getActiveFile();
    if (file) measureSizeForFile(file, forceRecalc);
  }

  function triggerSizePulseAnimation() {
    const targets = [
      document.getElementById('meta-size'),
      document.getElementById('sidebar-compress-size'),
      document.getElementById('mirror-compress-size'),
      ...document.querySelectorAll('.file-tab-item.active .file-tab-size'),
      ...document.querySelectorAll('.dl-size-tag')
    ].filter(Boolean);

    targets.forEach(el => {
      el.classList.remove('size-pulse-highlight');
      void el.offsetWidth; // Force CSS reflow to replay animation cleanly
      el.classList.add('size-pulse-highlight');
    });
  }

  function updateMetadataDisplay() {
    const file = getActiveFile();
    if (!file) return;

    const formattedSize = formatBytes(file.currentByteSize);
    const isCompressed = Boolean(file.appliedTools && file.appliedTools.has('compress'));

    // Meta bar (Hide upper format in compress mode to avoid duplicate format labels)
    const metaItemFormat = document.getElementById('meta-item-format');
    if (metaItemFormat) {
      metaItemFormat.style.display = (state.activeTool === 'compress') ? 'none' : '';
    }
    if (metaFormat) metaFormat.textContent = file.currentFormat;
    if (canvasResText) canvasResText.textContent = `${file.workingCanvas.width} × ${file.workingCanvas.height} px`;
    if (metaDimensions) metaDimensions.textContent = `${file.workingCanvas.width} × ${file.workingCanvas.height} px`;
    if (metaSize) {
      metaSize.textContent = formattedSize;
      metaSize.classList.toggle('compressed-size-badge', isCompressed);
    }

    // Sidebar text labels
    const sidebarConverterCurrent = document.getElementById('sidebar-converter-current');
    if (sidebarConverterCurrent) {
      sidebarConverterCurrent.innerHTML = `Current format: <strong class="badge-format-text">${file.currentFormat}</strong>`;
    }

    const sidebarCompressFormat = document.getElementById('sidebar-compress-format');
    if (sidebarCompressFormat) {
      sidebarCompressFormat.textContent = file.currentFormat;
    }

    const sidebarCompressSize = document.getElementById('sidebar-compress-size');
    if (sidebarCompressSize) {
      sidebarCompressSize.textContent = formattedSize;
      sidebarCompressSize.classList.toggle('compressed-size-badge', isCompressed);
    }

    const mirrorCompressSize = document.getElementById('mirror-compress-size');
    if (mirrorCompressSize) {
      mirrorCompressSize.textContent = formattedSize;
      mirrorCompressSize.classList.toggle('compressed-size-badge', isCompressed);
    }

    // Update all dynamic format and size tags inside Download buttons
    document.querySelectorAll('.dl-format-tag').forEach(tag => {
      tag.textContent = file.currentFormat;
    });
    document.querySelectorAll('.dl-size-tag').forEach(tag => {
      tag.textContent = formattedSize;
    });

    // Sync Converter format card active state
    document.querySelectorAll('[data-format]').forEach(chip => {
      if (file.userSelectedFormat !== null && chip.getAttribute('data-format') === file.userSelectedFormat) {
        chip.classList.add('active');
      } else {
        chip.classList.remove('active');
      }
    });

    // Sync Compress chips active state
    document.querySelectorAll('[data-kb]').forEach(chip => {
      const kbAttr = chip.getAttribute('data-kb');
      if (file.targetKb !== null && !file.isCustomKb && kbAttr === String(file.targetKb)) {
        chip.classList.add('active');
      } else if (file.isCustomKb && kbAttr === 'custom') {
        chip.classList.add('active');
      } else {
        chip.classList.remove('active');
      }
    });

    const sBox = document.getElementById('sidebar-custom-kb-box');
    const mBox = document.getElementById('mirror-custom-kb-box');
    if (file.isCustomKb) {
      if (sBox) sBox.style.display = 'flex';
      if (mBox) mBox.style.display = 'flex';
      document.querySelectorAll('.custom-kb-sync').forEach(inp => {
        if (inp !== document.activeElement) {
          inp.value = file.targetDisplayVal || (file.targetKb ? (file.targetUnit === 'MB' ? (file.targetKb / 1024) : file.targetKb) : '');
        }
      });
      const activeUnit = file.targetUnit || 'KB';
      document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
        if (btn.getAttribute('data-unit') === activeUnit) {
          btn.classList.add('active');
        } else {
          btn.classList.remove('active');
        }
      });
      document.querySelectorAll('.custom-unit-sync').forEach(sel => {
        sel.value = activeUnit;
      });
    } else {
      if (sBox) sBox.style.display = 'none';
      if (mBox) mBox.style.display = 'none';
    }

    // Synchronize Next File button in meta bar
    renderNextFileButton();

    // Update Action Area Navigation & Reverse Sequence
    updateActionAreaLabels();

    // Synchronize Completed Badges (1, 2, 3, 4 vs ✓)
    updateCompletedBadges();
  }

  function updateActionAreaLabels() {
    if (!mainNextStepRow) return;

    mainNextStepRow.style.display = 'flex';

    if (!state.activeTool) {
      // Entry State (No tool open yet) -> Suggest Step 1 Crop
      if (recStepBadge) recStepBadge.textContent = '1';
      if (recPrefix) recPrefix.textContent = 'Recommended:';
      if (recTargetName) recTargetName.textContent = 'Crop & Aspect Ratio';
      if (recActionLabel) recActionLabel.textContent = 'Step 1';
      if (recToolIcon && toolIcons.crop) recToolIcon.innerHTML = toolIcons.crop;
      if (recTargetArrow) {
        recTargetArrow.innerHTML = '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>';
      }
      if (recTargetBtn) {
        recTargetBtn.title = 'Start with Step 1: Crop & Aspect Ratio';
        recTargetBtn.onclick = () => openTool('crop');
      }
      return;
    }

    if (state.activeTool === 'crop') {
      // Next: Step 2 Tone
      if (recStepBadge) recStepBadge.textContent = '2';
      if (recPrefix) recPrefix.textContent = 'Next:';
      if (recTargetName) recTargetName.textContent = 'Adjust Tone & Lighting';
      if (recActionLabel) recActionLabel.textContent = 'Step 2';
      if (recToolIcon && toolIcons.adjust) recToolIcon.innerHTML = toolIcons.adjust;
      if (recTargetArrow) {
        recTargetArrow.innerHTML = '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>';
      }
      if (recTargetBtn) {
        recTargetBtn.title = 'Proceed to Step 2: Adjust Tone';
        recTargetBtn.onclick = () => openTool('adjust');
      }
    } else if (state.activeTool === 'adjust') {
      // Next: Step 3 Format
      if (recStepBadge) recStepBadge.textContent = '3';
      if (recPrefix) recPrefix.textContent = 'Next:';
      if (recTargetName) recTargetName.textContent = 'Convert Format';
      if (recActionLabel) recActionLabel.textContent = 'Step 3';
      if (recToolIcon && toolIcons.converter) recToolIcon.innerHTML = toolIcons.converter;
      if (recTargetArrow) {
        recTargetArrow.innerHTML = '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>';
      }
      if (recTargetBtn) {
        recTargetBtn.title = 'Proceed to Step 3: Convert Format';
        recTargetBtn.onclick = () => openTool('converter');
      }
    } else if (state.activeTool === 'converter') {
      // Next: Step 4 Compress
      if (recStepBadge) recStepBadge.textContent = '4';
      if (recPrefix) recPrefix.textContent = 'Next:';
      if (recTargetName) recTargetName.textContent = 'Compress File Size';
      if (recActionLabel) recActionLabel.textContent = 'Step 4';
      if (recToolIcon && toolIcons.compress) recToolIcon.innerHTML = toolIcons.compress;
      if (recTargetArrow) {
        recTargetArrow.innerHTML = '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>';
      }
      if (recTargetBtn) {
        recTargetBtn.title = 'Proceed to Step 4: Compress Size';
        recTargetBtn.onclick = () => openTool('compress');
      }
    } else if (state.activeTool === 'compress') {
      // Final Step -> Full Preview Inspection Modal!
      if (recStepBadge) recStepBadge.textContent = '✓';
      if (recPrefix) recPrefix.textContent = 'Inspect:';
      if (recTargetName) recTargetName.textContent = 'Document Preview';
      if (recActionLabel) recActionLabel.textContent = 'Preview (P)';
      if (recToolIcon) {
        recToolIcon.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
      }
      if (recTargetArrow) {
        recTargetArrow.innerHTML = '<path d="M5 12h14"></path><path d="m12 5 7 7-7 7"></path>';
      }
      if (recTargetBtn) {
        recTargetBtn.title = 'Open Full Document Inspection Preview (Shortcut: P)';
        recTargetBtn.onclick = () => openDocumentPreviewModal();
      }
    }
  }

  // =========================================================================
  // SIDEBAR ACCORDION & TOP PILL SYNC (With Collapse / Close support!)
  // =========================================================================
  function openTool(toolName) {
    state.activeTool = toolName;

    // Expand sidebar if collapsed on desktop
    if (document.body.classList.contains('sidebar-collapsed')) {
      document.body.classList.remove('sidebar-collapsed');
    }

    // Synchronize Top Pill Buttons
    topPillBtns.forEach(btn => {
      const t = btn.getAttribute('data-tool');
      if (t === toolName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Synchronize Sidebar Quick Nav Chips
    document.querySelectorAll('.sidebar-quick-chip').forEach(chip => {
      chip.classList.toggle('active', chip.getAttribute('data-quick-tool') === toolName);
    });

    // Synchronize Sidebar Accordion Items
    accordionItems.forEach(item => {
      const t = item.getAttribute('data-tool');
      const header = item.querySelector('.accordion-header');
      if (t === toolName) {
        item.classList.add('active');
        if (header) header.setAttribute('aria-expanded', 'true');
      } else {
        item.classList.remove('active');
        if (header) header.setAttribute('aria-expanded', 'false');
      }
    });

    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      bindGlobalButtons();
      return;
    }

    // Adjust snapshot handling
    if (toolName === 'adjust') {
      captureAdjustSnapshot();
    } else {
      file.adjustSnapshotCanvas = null;
    }

    // Toggle Crop Overlay (Only shown when a preset or freeform ratio is active)
    if (toolName === 'crop') {
      if (file.activeRatio) {
        cropOverlay.style.display = 'block';
        updateRatioChipsActiveState(file.activeRatio);
        if (!cropper || cropper.isDestroyed) {
          const targetAspectRatio = getNormalizedRatioValue(file.activeRatio);
          cropper = new Cropper(displayCanvas, {
            aspectRatio: targetAspectRatio,
            ratio: file.activeRatio,
            ready() {
              const containerData = this.getContainerData();
              let cropBoxWidth = containerData.width * 0.8;
              let cropBoxHeight;
              if (targetAspectRatio && targetAspectRatio > 0) {
                cropBoxHeight = cropBoxWidth / targetAspectRatio;
                if (cropBoxHeight > containerData.height * 0.85) {
                  cropBoxHeight = containerData.height * 0.85;
                  cropBoxWidth = cropBoxHeight * targetAspectRatio;
                }
              } else {
                cropBoxHeight = containerData.height * 0.8;
              }

              const MIN_SIZE = 30;
              cropBoxWidth = Math.max(MIN_SIZE, Math.min(containerData.width, Math.round(cropBoxWidth)));
              cropBoxHeight = Math.max(MIN_SIZE, Math.min(containerData.height, Math.round(cropBoxHeight)));

              const left = Math.max(0, Math.round((containerData.width - cropBoxWidth) / 2));
              const top = Math.max(0, Math.round((containerData.height - cropBoxHeight) / 2));

              this.setCropBoxData({
                left: left,
                top: top,
                width: cropBoxWidth,
                height: cropBoxHeight
              });
            }
          });
        } else {
          const { w: cW, h: cH } = getDisplayCssDims();
          initCropOverlay(cW, cH);
        }
      } else {
        cropOverlay.style.display = 'none';
        updateRatioChipsActiveState(null);
      }
    } else {
      cropOverlay.style.display = 'none';
    }

    if (toolName === 'adjust') {
      updateTonePresetButtonsActiveState(file.activeTonePreset || file.appliedTonePreset);
      if (file.activeTonePreset && file.activeTonePreset !== file.appliedTonePreset) {
        renderAdjustLivePreview();
      } else {
        renderDisplayCanvas(true);
      }
    } else {
      renderDisplayCanvas(true);
    }

    if (toolName === 'converter') {
      updateFormatChipsActiveState(file.userSelectedFormat);
      updateApplyAllUI();
    }

    if (toolName === 'compress') {
      updateCompressChipsActiveState(file.targetKb, file.isCustomKb);
      updateApplyAllUI();
    }

    // Render Mirrored Controls in Main View
    if (activeToolMirror) {
      activeToolMirror.style.display = 'flex';
      renderActiveToolMirror();
    }

    updateMetadataDisplay();
    updateUndoButtonsState();
    updateApplyAllUI();
    bindGlobalButtons();
  }

  function closeTool() {
    state.activeTool = null;

    // Deactivate all top pills & sidebar quick chips
    topPillBtns.forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.sidebar-quick-chip').forEach(chip => chip.classList.remove('active'));

    // Collapse all accordion items
    accordionItems.forEach(item => {
      item.classList.remove('active');
      const header = item.querySelector('.accordion-header');
      if (header) header.setAttribute('aria-expanded', 'false');
    });

    // Hide crop overlay & mirror card
    if (cropOverlay) cropOverlay.style.display = 'none';
    if (activeToolMirror) activeToolMirror.style.display = 'none';

    const metaItemFormat = document.getElementById('meta-item-format');
    if (metaItemFormat) metaItemFormat.style.display = '';

    renderDisplayCanvas(true);
    updateActionAreaLabels();
    renderNextFileButton();
  }

  // Top pill click handlers (toggle open/close!)
  topPillBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const tool = btn.getAttribute('data-tool');
      if (state.activeTool === tool) {
        closeTool();
      } else {
        openTool(tool);
      }
    });
  });

  // Accordion header click handlers (toggle open/close!)
  accordionItems.forEach(item => {
    const header = item.querySelector('.accordion-header');
    header.addEventListener('click', (e) => {
      e.stopPropagation();
      const tool = item.getAttribute('data-tool');
      if (state.activeTool === tool) {
        closeTool();
      } else {
        openTool(tool);
      }
    });
  });

  if (mirrorCloseBtn) {
    mirrorCloseBtn.addEventListener('click', closeTool);
  }

  function updateCompletedBadges() {
    const file = getActiveFile();
    const applied = file ? file.appliedTools : new Set();

    ['crop', 'adjust', 'converter', 'compress'].forEach(toolKey => {
      const isDone = applied ? applied.has(toolKey) : false;
      
      // Top pill buttons
      const topBtn = document.getElementById(`nav-step-${toolKey}`);
      if (topBtn) {
        topBtn.classList.toggle('completed', isDone);
        const topBadge = document.getElementById(`top-badge-${toolKey}`);
        if (topBadge) {
          topBadge.textContent = isDone ? '✓' : (toolStepNumbers[toolKey] || '1');
        }
      }

      // Sidebar accordion items
      const accItem = document.getElementById(`accordion-${toolKey}`);
      if (accItem) {
        accItem.classList.toggle('completed', isDone);
        const accBadge = document.getElementById(`badge-${toolKey}`);
        if (accBadge) {
          accBadge.textContent = isDone ? '✓' : (toolStepNumbers[toolKey] || '1');
        }
      }
    });

    renderNextFileButton();
  }

  function markToolDone(toolName) {
    const file = getActiveFile();
    if (file) {
      file.appliedTools.add(toolName);
    }
    updateCompletedBadges();
  }

  // =========================================================================
  // ACTIVE TOOL PRESET MIRROR AREA (Fast In-Workspace Controls)
  // =========================================================================
  function renderActiveToolMirror() {
    if (!mirrorControlsBody) return;
    mirrorControlsBody.innerHTML = '';
    const tool = state.activeTool;
    const file = getActiveFile();
    if (!file) return;

    if (tool === 'crop') {
      mirrorToolTag.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2v14a2 2 0 0 0 2 2h14"></path><path d="M18 22V8a2 2 0 0 0-2-2H2"></path></svg>
        <span>Crop & Aspect Ratio</span>
      `;
      mirrorControlsBody.innerHTML = `
        <div class="ratio-chips-group" id="mirror-ratio-chips">
          <button type="button" class="chip-btn ${file.activeRatio === '3.5:4.5' ? 'active' : ''}" data-ratio="3.5:4.5">
            <div class="ratio-visual-preview ratio-preview-passport"></div>
            <div class="chip-text-wrap">
              <span class="chip-title">3.5 : 4.5</span>
              <span class="chip-sub">Passport</span>
            </div>
          </button>
          <button type="button" class="chip-btn ${file.activeRatio === '7:2' ? 'active' : ''}" data-ratio="7:2">
            <div class="ratio-visual-preview ratio-preview-sign"></div>
            <div class="chip-text-wrap">
              <span class="chip-title">7 : 2</span>
              <span class="chip-sub">Signature</span>
            </div>
          </button>
          <button type="button" class="chip-btn ${file.activeRatio === '1:1' ? 'active' : ''}" data-ratio="1:1">
            <div class="ratio-visual-preview ratio-preview-square"></div>
            <div class="chip-text-wrap">
              <span class="chip-title">1 : 1</span>
              <span class="chip-sub">Square</span>
            </div>
          </button>
          <button type="button" class="chip-btn ${file.activeRatio === '1:1.41' ? 'active' : ''}" data-ratio="1:1.41">
            <div class="ratio-visual-preview ratio-preview-doc"></div>
            <div class="chip-text-wrap">
              <span class="chip-title">1 : 1.41</span>
              <span class="chip-sub">Document</span>
            </div>
          </button>
          <button type="button" class="chip-btn ${file.activeRatio === 'custom' ? 'active' : ''}" data-ratio="custom">
            <div class="ratio-visual-preview ratio-preview-free"></div>
            <div class="chip-text-wrap">
              <span class="chip-title">Custom</span>
            </div>
          </button>
          <div class="chip-btn chip-orient-combo" title="Rotate image or Add Name & Date">
            <button type="button" class="orient-sub-btn" id="mirror-orient-rotate" title="Rotate 90° clockwise">
              <div class="ratio-visual-preview ratio-preview-rotate">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"></path></svg>
              </div>
              <span class="orient-sub-title">Rotate</span>
            </button>
            <div class="orient-divider"></div>
            <button type="button" class="orient-sub-btn" id="mirror-name-date" title="Add Name & Date on Photo (SSC / Govt Form)">
              <div class="ratio-visual-preview ratio-preview-name-date">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="6" y1="14" x2="18" y2="14"></line><line x1="8" y1="17" x2="16" y2="17"></line></svg>
              </div>
              <span class="orient-sub-title">Name/Date</span>
            </button>
          </div>
        </div>

        <div class="tool-btn-cluster">
          <button type="button" class="btn-primary apply-crop-btn" title="Apply Crop (Press Enter)">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="6" cy="6" r="3"></circle>
              <circle cx="6" cy="18" r="3"></circle>
              <line x1="20" y1="4" x2="8.12" y2="15.88"></line>
              <line x1="14.47" y1="14.48" x2="20" y2="20"></line>
              <line x1="8.12" y1="8.12" x2="12" y2="12"></line>
            </svg>
            <span>Apply Crop</span>
            <kbd class="btn-kbd-badge" title="Shortcut: Enter">↵</kbd>
          </button>
        </div>
      `;
      bindCropEvents();

    } else if (tool === 'adjust') {
      const curTonePreset = file.activeTonePreset || file.appliedTonePreset;
      mirrorToolTag.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line><line x1="1" y1="14" x2="7" y2="14"></line><line x1="9" y1="8" x2="15" y2="8"></line><line x1="17" y1="16" x2="23" y2="16"></line></svg>
        <span>Adjust Tone</span>
      `;
      mirrorControlsBody.innerHTML = `
        <div class="tone-presets-grid" id="mirror-tone-presets">
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'crisp' ? 'active' : ''}" data-tone-preset="crisp" title="Crisp HD clarity">
            <div class="tone-visual-icon tone-icon-crisp">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Crisp</span>
            </div>
          </button>
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'bright' ? 'active' : ''}" data-tone-preset="bright" title="Bright boost">
            <div class="tone-visual-icon tone-icon-bright">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Bright</span>
            </div>
          </button>
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'vivid' ? 'active' : ''}" data-tone-preset="vivid" title="High contrast">
            <div class="tone-visual-icon tone-icon-vivid">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><circle cx="12" cy="12" r="10"></circle><path d="M12 2a10 10 0 0 1 0 20z" fill="currentColor"></path></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Contrast</span>
            </div>
          </button>
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'warm' ? 'active' : ''}" data-tone-preset="warm" title="Warm glow tone">
            <div class="tone-visual-icon tone-icon-warm">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"></path></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Warm</span>
            </div>
          </button>
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'cool' ? 'active' : ''}" data-tone-preset="cool" title="Cool studio tone">
            <div class="tone-visual-icon tone-icon-cool">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><line x1="12" y1="2" x2="12" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line><line x1="19.07" y1="4.93" x2="4.93" y2="19.07"></line></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Cool</span>
            </div>
          </button>
          <button type="button" class="chip-btn tone-card-btn ${curTonePreset === 'doc' ? 'active' : ''}" data-tone-preset="doc" title="Document clean clear text">
            <div class="tone-visual-icon tone-icon-doc">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>
            </div>
            <div class="chip-text-wrap">
              <span class="chip-title">Doc</span>
            </div>
          </button>
        </div>

        <div class="tool-btn-cluster">
          <button type="button" class="btn-primary apply-adjust-btn" title="Apply Adjustments (Press Enter)">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"></path>
            </svg>
            <span>Apply Adjustments</span>
            <kbd class="btn-kbd-badge" title="Shortcut: Enter">↵</kbd>
          </button>
        </div>
      `;
      bindAdjustEvents();

    } else if (tool === 'converter') {
      mirrorToolTag.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 4 4-4 4"></path><path d="M20 7H4a4 4 0 0 0-4 4v1"></path><path d="m8 21-4-4 4-4"></path><path d="M4 17h16a4 4 0 0 0 4-4v-1"></path></svg>
        <span>Convert Format</span>
      `;
      mirrorControlsBody.innerHTML = `
        <div class="tool-section-header-row">
          <p class="tool-desc">Select target format:</p>
          <div class="batch-proc-pill batch-proc-converter" style="display: none;">
            <span class="batch-proc-spinner"></span>
            <span class="batch-proc-text">Processing...</span>
          </div>
          <label class="apply-all-label apply-all-label-converter ${state.applyAllConverter ? 'active' : ''}" style="display: ${state.files.length > 1 ? 'inline-flex' : 'none'};" title="Apply format conversion to all uploaded documents">
            <input type="checkbox" class="apply-all-checkbox" id="mirror-apply-all-converter" ${state.applyAllConverter ? 'checked' : ''}>
            <span class="apply-all-box"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>
            <span class="apply-all-title">Apply All</span>
          </label>
        </div>
        <div class="format-cards-group" id="mirror-format-chips">
          <button type="button" class="format-card-btn ${file.userSelectedFormat === 'JPG' ? 'active' : ''}" data-format="JPG">
            <span class="format-badge-icon format-jpg">JPG</span>
            <span class="format-main-label">JPG</span>
          </button>
          
          <button type="button" class="format-card-btn ${file.userSelectedFormat === 'PDF' ? 'active' : ''}" data-format="PDF">
            <span class="format-badge-icon format-pdf">PDF</span>
            <span class="format-main-label">PDF</span>
          </button>

          <button type="button" class="format-card-btn ${file.userSelectedFormat === 'PNG' ? 'active' : ''}" data-format="PNG">
            <span class="format-badge-icon format-png">PNG</span>
            <span class="format-main-label">PNG</span>
          </button>

          <button type="button" class="format-card-btn ${file.userSelectedFormat === 'WEBP' ? 'active' : ''}" data-format="WEBP">
            <span class="format-badge-icon format-webp">WEBP</span>
            <span class="format-main-label">WebP</span>
          </button>
        </div>
      `;
      bindConverterEvents();
      initApplyAllListeners();
      updateApplyAllUI();
      updateFormatChipsActiveState(file.userSelectedFormat);

    } else if (tool === 'compress') {
      const formattedSize = formatBytes(file.currentByteSize);
      mirrorToolTag.innerHTML = `
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
        <span>Compress Size</span>
      `;
      mirrorControlsBody.innerHTML = `
        <div class="tool-section-header-row">
          <p class="tool-desc">Target size options:</p>
          <div class="batch-proc-pill batch-proc-compress" style="display: none;">
            <span class="batch-proc-spinner"></span>
            <span class="batch-proc-text">Processing...</span>
          </div>
          <label class="apply-all-label apply-all-label-compress ${state.applyAllCompress ? 'active' : ''}" style="display: ${state.files.length > 1 ? 'inline-flex' : 'none'};" title="Apply compression to all uploaded documents">
            <input type="checkbox" class="apply-all-checkbox" id="mirror-apply-all-compress" ${state.applyAllCompress ? 'checked' : ''}>
            <span class="apply-all-box"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg></span>
            <span class="apply-all-title">Apply All</span>
          </label>
        </div>
        <p class="current-meta-text">Format: <strong>${file.currentFormat}</strong> · Current size: <strong class="mono-size ${file.appliedTools && file.appliedTools.has('compress') ? 'compressed-size-badge' : ''}" id="mirror-compress-size">${formattedSize}</strong></p>

        <div class="compress-chips-group" id="mirror-compress-chips">
          <button type="button" class="chip-btn chip-compress ${file.targetKb === 20 && !file.isCustomKb ? 'active' : ''}" data-kb="20">
            <span class="chip-title">20 KB</span>
          </button>
          <button type="button" class="chip-btn chip-compress ${file.targetKb === 50 && !file.isCustomKb ? 'active' : ''}" data-kb="50">
            <span class="chip-title">50 KB</span>
          </button>
          <button type="button" class="chip-btn chip-compress ${file.targetKb === 100 && !file.isCustomKb ? 'active' : ''}" data-kb="100">
            <span class="chip-title">100 KB</span>
          </button>
          <button type="button" class="chip-btn chip-compress ${file.targetKb === 200 && !file.isCustomKb ? 'active' : ''}" data-kb="200">
            <span class="chip-title">200 KB</span>
          </button>
          <button type="button" class="chip-btn chip-compress ${file.targetKb === 500 && !file.isCustomKb ? 'active' : ''}" data-kb="500">
            <span class="chip-title">500 KB</span>
          </button>
          <button type="button" class="chip-btn chip-compress ${file.isCustomKb ? 'active' : ''}" data-kb="custom">
            <span class="chip-title">Custom</span>
          </button>
        </div>

        <!-- Custom Target Size Input with Separated Compact Numeric Box & KB/MB Selector inside Mirror -->
        <div class="custom-kb-box" id="mirror-custom-kb-box" style="${file.isCustomKb ? 'display: flex;' : 'display: none;'}">
          <div class="custom-kb-compact-wrap">
            <input type="number" id="mirror-custom-kb-input" class="custom-kb-input custom-kb-sync" placeholder="500" min="1" step="any" value="${file.isCustomKb && file.targetDisplayVal ? file.targetDisplayVal : ''}" aria-label="Target Size">
            <div class="unit-toggle-pill">
              <button type="button" class="unit-toggle-btn ${(!file.targetUnit || file.targetUnit === 'KB') ? 'active' : ''}" data-unit="KB">KB</button>
              <button type="button" class="unit-toggle-btn ${file.targetUnit === 'MB' ? 'active' : ''}" data-unit="MB">MB</button>
            </div>
            <input type="hidden" id="mirror-custom-unit-select" class="custom-unit-sync" value="${file.targetUnit || 'KB'}">
            <button type="button" class="btn-custom-compress btn-compress-trigger" title="Compress to target size (Press Enter)">
              <svg class="compress-btn-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="4 14 10 14 10 20"></polyline>
                <polyline points="20 10 14 10 14 4"></polyline>
                <line x1="14" y1="10" x2="21" y2="3"></line>
                <line x1="3" y1="21" x2="10" y2="14"></line>
              </svg>
              <span>Compress</span>
              <kbd class="btn-kbd-badge" title="Shortcut: Enter">↵</kbd>
            </button>
          </div>
        </div>
      `;
      bindCompressEvents();
      initApplyAllListeners();
      updateApplyAllUI();
      updateCompressChipsActiveState(file.targetKb, file.isCustomKb);
    }
  }

  // =========================================================================
  // TOOL 1: CROP ENGINE & CROPPER INSTANCE ARCHITECTURE
  // =========================================================================
  function calculateInitialCropData(canvasW, canvasH, ratioVal) {
    const MIN_SIZE = 30;
    let cropW, cropH;

    if (ratioVal && ratioVal > 0) {
      // Perfectly frame the image: expand to maximum possible bounds of canvas
      // ensuring the crop box frames the photo/document without defaulting to minimum size
      const canvasRatio = canvasW / canvasH;
      if (canvasRatio > ratioVal) {
        // Canvas is wider than target ratio: fit full canvas height
        cropH = canvasH;
        cropW = Math.round(cropH * ratioVal);
        if (cropW > canvasW) {
          cropW = canvasW;
          cropH = Math.round(cropW / ratioVal);
        }
      } else {
        // Canvas is taller than target ratio: fit full canvas width
        cropW = canvasW;
        cropH = Math.round(cropW / ratioVal);
        if (cropH > canvasH) {
          cropH = canvasH;
          cropW = Math.round(cropH * ratioVal);
        }
      }
    } else {
      // Freeform / Custom / 1:1.41: frame the entire image display area
      cropW = canvasW;
      cropH = canvasH;
    }

    // Ensure valid bounds without falling back to minimum size
    cropW = Math.max(MIN_SIZE, Math.min(canvasW, Math.round(cropW)));
    cropH = Math.max(MIN_SIZE, Math.min(canvasH, Math.round(cropH)));

    const cropX = Math.max(0, Math.round((canvasW - cropW) / 2));
    const cropY = Math.max(0, Math.round((canvasH - cropH) / 2));

    return {
      x: cropX,
      y: cropY,
      width: cropW,
      height: cropH,
      w: cropW,
      h: cropH,
      left: cropX,
      top: cropY
    };
  }

  let cropper = null;

  class Cropper {
    constructor(element, options = {}) {
      this.element = element || displayCanvas;
      this.options = Object.assign({
        aspectRatio: null,
        initialAspectRatio: null,
        autoCropArea: 1.0,
        viewMode: 1,
        responsive: true,
        restore: true,
        checkCrossOrigin: true,
        zoomable: false,
        rotatable: true,
        scalable: true
      }, options);

      this.isDestroyed = false;
      this.aspectRatio = typeof this.options.aspectRatio === 'number' && this.options.aspectRatio > 0 
        ? this.options.aspectRatio 
        : getNormalizedRatioValue(this.options.ratio || this.options.aspectRatio);

      this.init();
    }

    init() {
      const file = getActiveFile();
      if (!file) return;

      const { w: cW, h: cH } = getDisplayCssDims();
      if (!cW || !cH) return;

      // Calculate initial data ensuring the crop box perfectly frames the image without defaulting to minimum size
      const initialData = calculateInitialCropData(cW, cH, this.aspectRatio);

      file.cropBox = {
        x: initialData.x,
        y: initialData.y,
        w: initialData.w,
        h: initialData.h,
        _lastCanvasW: cW,
        _lastCanvasH: cH
      };

      if (cropOverlay) {
        cropOverlay.style.display = 'block';
        updateCropOverlayStyles();
      }

      this.initialData = { ...initialData };
      this.cropBoxData = { ...initialData };

      file.cropper = this;
      cropper = this;
      window.cropper = this;

      if (typeof this.options.ready === 'function') {
        try {
          this.options.ready.call(this);
        } catch (err) {
          console.warn('[Cropper] ready callback error:', err);
        }
      }
      if (this.element && typeof this.element.dispatchEvent === 'function') {
        try {
          const evt = typeof CustomEvent === 'function' ? new CustomEvent('ready') : { type: 'ready' };
          this.element.dispatchEvent(evt);
        } catch (e) {}
      }
    }

    destroy() {
      this.isDestroyed = true;
      const file = getActiveFile();
      if (file && file.cropper === this) {
        file.cropper = null;
      }
      if (cropper === this) {
        cropper = null;
      }
      if (window.cropper === this) {
        window.cropper = null;
      }

      if (cropOverlay) {
        cropOverlay.style.display = 'none';
      }
      isDraggingCrop = false;
      activeHandle = null;
      if (cropRaf) {
        cancelAnimationFrame(cropRaf);
        cropRaf = null;
      }
      return null;
    }

    getData() {
      const file = getActiveFile();
      if (!file || !file.cropBox) return { x: 0, y: 0, width: 0, height: 0 };
      const { w: dispW, h: dispH } = getDisplayCssDims();
      const origW = file.workingCanvas ? file.workingCanvas.width : dispW;
      const origH = file.workingCanvas ? file.workingCanvas.height : dispH;
      const scaleX = dispW > 0 ? origW / dispW : 1;
      const scaleY = dispH > 0 ? origH / dispH : 1;
      return {
        x: Math.round(file.cropBox.x * scaleX),
        y: Math.round(file.cropBox.y * scaleY),
        width: Math.round(file.cropBox.w * scaleX),
        height: Math.round(file.cropBox.h * scaleY),
        rotate: file.straightenAngle || 0,
        scaleX: 1,
        scaleY: 1
      };
    }

    setData(data) {
      const file = getActiveFile();
      if (!file || !data) return this;
      const { w: dispW, h: dispH } = getDisplayCssDims();
      const origW = file.workingCanvas ? file.workingCanvas.width : dispW;
      const origH = file.workingCanvas ? file.workingCanvas.height : dispH;
      const scaleX = origW > 0 ? dispW / origW : 1;
      const scaleY = origH > 0 ? dispH / origH : 1;

      const nx = data.x !== undefined ? Math.round(data.x * scaleX) : file.cropBox.x;
      const ny = data.y !== undefined ? Math.round(data.y * scaleY) : file.cropBox.y;
      const nw = data.width !== undefined ? Math.round(data.width * scaleX) : file.cropBox.w;
      const nh = data.height !== undefined ? Math.round(data.height * scaleY) : file.cropBox.h;

      file.cropBox = {
        x: Math.max(0, Math.min(dispW - nw, nx)),
        y: Math.max(0, Math.min(dispH - nh, ny)),
        w: Math.max(30, Math.min(dispW, nw)),
        h: Math.max(30, Math.min(dispH, nh)),
        _lastCanvasW: dispW,
        _lastCanvasH: dispH
      };
      updateCropOverlayStyles();
      return this;
    }

    getCropBoxData() {
      const file = getActiveFile();
      if (!file || !file.cropBox) return { left: 0, top: 0, width: 0, height: 0 };
      return {
        left: file.cropBox.x,
        top: file.cropBox.y,
        width: file.cropBox.w,
        height: file.cropBox.h
      };
    }

    setCropBoxData(data) {
      const file = getActiveFile();
      if (!file || !data) return this;
      const { w: dispW, h: dispH } = getDisplayCssDims();
      const boundW = dispW || 800;
      const boundH = dispH || 600;
      const curBox = file.cropBox || { x: 0, y: 0, w: boundW, h: boundH };
      const x = data.left !== undefined ? data.left : (data.x !== undefined ? data.x : curBox.x);
      const y = data.top !== undefined ? data.top : (data.y !== undefined ? data.y : curBox.y);
      const w = data.width !== undefined ? data.width : (data.w !== undefined ? data.w : curBox.w);
      const h = data.height !== undefined ? data.height : (data.h !== undefined ? data.h : curBox.h);

      const finalW = Math.max(30, Math.min(boundW, Math.round(w)));
      const finalH = Math.max(30, Math.min(boundH, Math.round(h)));
      const finalX = Math.max(0, Math.min(boundW - finalW, Math.round(x)));
      const finalY = Math.max(0, Math.min(boundH - finalH, Math.round(y)));

      file.cropBox = {
        x: finalX,
        y: finalY,
        w: finalW,
        h: finalH,
        _lastCanvasW: boundW,
        _lastCanvasH: boundH
      };
      this.cropBoxData = { ...file.cropBox };
      if (cropOverlay) {
        cropOverlay.style.display = 'block';
      }
      updateCropOverlayStyles();
      return this;
    }

    getContainerData() {
      const { w, h } = getDisplayCssDims();
      let width = w;
      let height = h;
      if ((!width || !height) && this.element) {
        width = this.element.offsetWidth || this.element.width || width;
        height = this.element.offsetHeight || this.element.height || height;
      }
      return {
        width: width || (cropOverlay ? cropOverlay.parentElement?.offsetWidth : 800) || 800,
        height: height || (cropOverlay ? cropOverlay.parentElement?.offsetHeight : 600) || 600
      };
    }

    setAspectRatio(aspectRatio) {
      this.aspectRatio = typeof aspectRatio === 'number' && aspectRatio > 0 
        ? aspectRatio 
        : getNormalizedRatioValue(aspectRatio);
      return this;
    }

    getCanvasData() {
      const { w, h } = getDisplayCssDims();
      return { left: 0, top: 0, width: w, height: h, naturalWidth: w, naturalHeight: h };
    }

    getImageData() {
      const file = getActiveFile();
      const origW = file && file.workingCanvas ? file.workingCanvas.width : 0;
      const origH = file && file.workingCanvas ? file.workingCanvas.height : 0;
      return { left: 0, top: 0, width: origW, height: origH, naturalWidth: origW, naturalHeight: origH, aspectRatio: origH > 0 ? origW / origH : 1 };
    }

    getCroppedCanvas(options = {}) {
      const file = getActiveFile();
      if (!file || !file.workingCanvas || !file.cropBox) return null;
      const { w: dispW, h: dispH } = getDisplayCssDims();
      const origW = file.workingCanvas.width;
      const origH = file.workingCanvas.height;
      const scaleX = origW / dispW;
      const scaleY = origH / dispH;

      const sx = Math.max(0, Math.round(file.cropBox.x * scaleX));
      const sy = Math.max(0, Math.round(file.cropBox.y * scaleY));
      const sw = Math.min(origW - sx, Math.round(file.cropBox.w * scaleX));
      const sh = Math.min(origH - sy, Math.round(file.cropBox.h * scaleY));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = options.width || sw;
      outCanvas.height = options.height || sh;
      const ctx = outCanvas.getContext('2d');
      if (options.fillColor) {
        ctx.fillStyle = options.fillColor;
        ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      }
      ctx.drawImage(file.workingCanvas, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);
      return outCanvas;
    }

    reset() {
      const containerData = this.getContainerData();
      const targetAspectRatio = this.aspectRatio;
      let cropBoxWidth = containerData.width * 0.8;
      let cropBoxHeight;
      if (targetAspectRatio && targetAspectRatio > 0) {
        cropBoxHeight = cropBoxWidth / targetAspectRatio;
        if (cropBoxHeight > containerData.height * 0.85) {
          cropBoxHeight = containerData.height * 0.85;
          cropBoxWidth = cropBoxHeight * targetAspectRatio;
        }
      } else {
        cropBoxHeight = containerData.height * 0.8;
      }

      const MIN_SIZE = 30;
      cropBoxWidth = Math.max(MIN_SIZE, Math.min(containerData.width, Math.round(cropBoxWidth)));
      cropBoxHeight = Math.max(MIN_SIZE, Math.min(containerData.height, Math.round(cropBoxHeight)));

      const left = Math.max(0, Math.round((containerData.width - cropBoxWidth) / 2));
      const top = Math.max(0, Math.round((containerData.height - cropBoxHeight) / 2));

      this.setCropBoxData({
        left: left,
        top: top,
        width: cropBoxWidth,
        height: cropBoxHeight
      });
      return this;
    }
  }

  // Expose Cropper to window for global access
  window.Cropper = Cropper;
  window.cropper = cropper;

  function initCropOverlay(canvasW, canvasH, forceReset = false) {
    const file = getActiveFile();
    if (!file || !canvasW || !canvasH) return;

    const ratioVal = getNormalizedRatioValue(file.activeRatio);

    // If cropBox exists, has valid dimensions, and we're not forcing a reset:
    if (!forceReset && file.cropBox && file.cropBox.w > 0 && file.cropBox.h > 0 && file.cropBox._lastCanvasW > 0) {
      // If canvas display dimensions changed (e.g. window resized / zoomed):
      if (canvasW !== file.cropBox._lastCanvasW || canvasH !== file.cropBox._lastCanvasH) {
        const scaleX = canvasW / file.cropBox._lastCanvasW;
        const scaleY = canvasH / file.cropBox._lastCanvasH;
        let nw = Math.max(30, Math.round(file.cropBox.w * scaleX));
        let nh = Math.max(30, Math.round(file.cropBox.h * scaleY));
        if (ratioVal) {
          nh = Math.max(30, Math.round(nw / ratioVal));
          if (nh > canvasH) {
            nh = canvasH;
            nw = Math.round(nh * ratioVal);
          }
        }
        let nx = Math.round(file.cropBox.x * scaleX);
        let ny = Math.round(file.cropBox.y * scaleY);
        nx = Math.max(0, Math.min(canvasW - nw, nx));
        ny = Math.max(0, Math.min(canvasH - nh, ny));
        file.cropBox.x = nx;
        file.cropBox.y = ny;
        file.cropBox.w = nw;
        file.cropBox.h = nh;
        file.cropBox._lastCanvasW = canvasW;
        file.cropBox._lastCanvasH = canvasH;
      }
      updateCropOverlayStyles();
      return;
    }

    // Compute fresh centered crop box strictly framed without defaulting to minimum size
    const initialData = calculateInitialCropData(canvasW, canvasH, ratioVal);
    file.cropBox = {
      x: initialData.x,
      y: initialData.y,
      w: initialData.w,
      h: initialData.h,
      _lastCanvasW: canvasW,
      _lastCanvasH: canvasH
    };

    updateCropOverlayStyles();
  }

  function updateCropOverlayStyles() {
    const file = getActiveFile();
    if (!file || !file.cropBox) return;

    const { w: cW, h: cH } = getDisplayCssDims();
    const boundW = cW || file.cropBox._lastCanvasW || 800;
    const boundH = cH || file.cropBox._lastCanvasH || 600;

    // Strict clamping ensuring crop box NEVER exceeds document canvas boundaries
    const clampedW = Math.max(30, Math.min(boundW, Math.round(file.cropBox.w)));
    const clampedH = Math.max(30, Math.min(boundH, Math.round(file.cropBox.h)));
    const clampedX = Math.max(0, Math.min(boundW - clampedW, Math.round(file.cropBox.x)));
    const clampedY = Math.max(0, Math.min(boundH - clampedH, Math.round(file.cropBox.y)));

    file.cropBox.x = clampedX;
    file.cropBox.y = clampedY;
    file.cropBox.w = clampedW;
    file.cropBox.h = clampedH;
    file.cropBox._lastCanvasW = boundW;
    file.cropBox._lastCanvasH = boundH;

    cropOverlay.style.left = `${clampedX}px`;
    cropOverlay.style.top = `${clampedY}px`;
    cropOverlay.style.width = `${clampedW}px`;
    cropOverlay.style.height = `${clampedH}px`;
  }

  function updateRatioChipsActiveState(activeRatio) {
    const norm = activeRatio ? String(activeRatio).trim().toLowerCase().replace('x', ':') : null;
    document.querySelectorAll('[data-ratio]').forEach(chip => {
      const r = chip.getAttribute('data-ratio');
      const rNorm = r ? String(r).trim().toLowerCase().replace('x', ':') : null;
      chip.classList.toggle('active', !!(norm && rNorm === norm));
    });
  }

  function selectRatioPreset(ratio) {
    const file = getActiveFile();
    if (!file) return;

    const ratioLabelMap = {
      '3.5:4.5': 'Passport (3.5 : 4.5)',
      '3.5x4.5': 'Passport (3.5 : 4.5)',
      '7:2': 'Signature (7 : 2)',
      '7x2': 'Signature (7 : 2)',
      '1:1': 'Square (1 : 1)',
      '1x1': 'Square (1 : 1)',
      '2:1': 'Declaration (2 : 1)',
      '2x1': 'Declaration (2 : 1)',
      '1:1.41': 'Document (1 : 1.41)',
      '1x1.41': 'Document (1 : 1.41)',
      'custom': 'Custom'
    };
    const rName = ratioLabelMap[ratio] || ratio;

    // Toggle/unselect if clicking already active ratio
    const currentNorm = file.activeRatio ? String(file.activeRatio).trim().toLowerCase().replace('x', ':') : null;
    const incomingNorm = ratio ? String(ratio).trim().toLowerCase().replace('x', ':') : null;
    if (currentNorm && currentNorm === incomingNorm) {
      if (cropper && typeof cropper.destroy === 'function') {
        cropper.destroy();
      }
      file.activeRatio = null;
      updateRatioChipsActiveState(null);
      if (cropOverlay) cropOverlay.style.display = 'none';
      showToast(`✓ ${rName} crop preset unselected`);
      return;
    }

    // Reset the cropper instance on preset change: clear current instance
    if (cropper && typeof cropper.destroy === 'function') {
      cropper.destroy();
    }
    cropper = null;

    file.activeRatio = ratio;
    updateRatioChipsActiveState(ratio);
    if (cropOverlay) cropOverlay.style.display = 'block';

    const targetAspectRatio = getNormalizedRatioValue(ratio);

    // Instantiate with the new aspect ratio and bind the ready event to calculate centered bounds preventing minimum size collapse
    cropper = new Cropper(displayCanvas, {
      aspectRatio: targetAspectRatio,
      ratio: ratio,
      ready() {
        const containerData = this.getContainerData();
        let cropBoxWidth = containerData.width * 0.8;
        let cropBoxHeight;
        if (targetAspectRatio && targetAspectRatio > 0) {
          cropBoxHeight = cropBoxWidth / targetAspectRatio;
          if (cropBoxHeight > containerData.height * 0.85) {
            cropBoxHeight = containerData.height * 0.85;
            cropBoxWidth = cropBoxHeight * targetAspectRatio;
          }
        } else {
          cropBoxHeight = containerData.height * 0.8;
        }

        const MIN_SIZE = 30;
        cropBoxWidth = Math.max(MIN_SIZE, Math.min(containerData.width, Math.round(cropBoxWidth)));
        cropBoxHeight = Math.max(MIN_SIZE, Math.min(containerData.height, Math.round(cropBoxHeight)));

        const left = Math.max(0, Math.round((containerData.width - cropBoxWidth) / 2));
        const top = Math.max(0, Math.round((containerData.height - cropBoxHeight) / 2));

        this.setCropBoxData({
          left: left,
          top: top,
          width: cropBoxWidth,
          height: cropBoxHeight
        });
      }
    });

    showToast(`✓ Selected ${rName} crop preset`);
  }

  function applyCrop() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;
    if (!file.activeRatio || !file.cropBox || file.cropBox.w <= 10 || file.cropBox.h <= 10) {
      showToast('⚠️ Please select a crop preset or ratio first');
      return;
    }

    const { w: dispW, h: dispH } = getDisplayCssDims();
    const origW = file.workingCanvas.width;
    const origH = file.workingCanvas.height;

    const scaleX = origW / dispW;
    const scaleY = origH / dispH;

    const sx = Math.max(0, Math.round(file.cropBox.x * scaleX));
    const sy = Math.max(0, Math.round(file.cropBox.y * scaleY));
    const sw = Math.min(origW - sx, Math.round(file.cropBox.w * scaleX));
    const sh = Math.min(origH - sy, Math.round(file.cropBox.h * scaleY));

    if (sw <= 10 || sh <= 10) return;

    pushHistoryState('Crop');

    const croppedCanvas = document.createElement('canvas');
    croppedCanvas.width = sw;
    croppedCanvas.height = sh;
    const cctx = croppedCanvas.getContext('2d');

    cctx.drawImage(file.workingCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
    file.workingCanvas = croppedCanvas;

    if (file.unadjustedCanvas) {
      const croppedU = document.createElement('canvas');
      croppedU.width = sw;
      croppedU.height = sh;
      const uctx = croppedU.getContext('2d');
      uctx.drawImage(file.unadjustedCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      file.unadjustedCanvas = croppedU;
    } else {
      file.unadjustedCanvas = cloneCanvas(croppedCanvas);
    }

    file.masterSourceCanvas = cloneCanvas(croppedCanvas);
    file.nameDateBaseCanvas = cloneCanvas(croppedCanvas);
    file.straightenBaseCanvas = cloneCanvas(croppedCanvas);
    file.straightenAngle = 0;
    updateStraightenUI(0);
    file.thumbnailUrl = generateThumbnailUrl(croppedCanvas);
    if (cropper && typeof cropper.destroy === 'function') {
      cropper.destroy();
    }
    file.activeRatio = null;
    updateRatioChipsActiveState(null);
    if (cropOverlay) cropOverlay.style.display = 'none';

    measureCurrentSize(true);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    markToolDone('crop');
    showToast(`✓ Cropped to ${sw} × ${sh} px`);
  }

  function rotateActiveImage() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('⚠️ Please upload a file to rotate');
      return;
    }
    pushHistoryState('Rotate 90°');
    const oldCanvas = file.workingCanvas;
    const rotatedCanvas = document.createElement('canvas');
    rotatedCanvas.width = oldCanvas.height;
    rotatedCanvas.height = oldCanvas.width;
    const rctx = rotatedCanvas.getContext('2d');
    rctx.translate(rotatedCanvas.width / 2, rotatedCanvas.height / 2);
    rctx.rotate((90 * Math.PI) / 180);
    rctx.drawImage(oldCanvas, -oldCanvas.width / 2, -oldCanvas.height / 2);
    file.workingCanvas = rotatedCanvas;

    if (file.unadjustedCanvas) {
      const oldU = file.unadjustedCanvas;
      const rotatedU = document.createElement('canvas');
      rotatedU.width = oldU.height;
      rotatedU.height = oldU.width;
      const ructx = rotatedU.getContext('2d');
      ructx.translate(rotatedU.width / 2, rotatedU.height / 2);
      ructx.rotate((90 * Math.PI) / 180);
      ructx.drawImage(oldU, -oldU.width / 2, -oldU.height / 2);
      file.unadjustedCanvas = rotatedU;
    } else {
      file.unadjustedCanvas = cloneCanvas(rotatedCanvas);
    }

    file.masterSourceCanvas = cloneCanvas(rotatedCanvas);
    file.nameDateBaseCanvas = cloneCanvas(rotatedCanvas);
    file.thumbnailUrl = generateThumbnailUrl(rotatedCanvas);
    measureCurrentSize(true);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    markToolDone('crop');
    showToast('✓ Rotated 90° clockwise');
  }

  // =========================================================================
  // NAME & DATE ON PHOTO ENGINE (Custom Photo Stamping)
  // =========================================================================
  let selectedNameDateMode = 'both'; // 'both', 'name', 'date'

  function getTodayFormattedDate() {
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function formatSmartDateString(rawVal, isFinal = false) {
    if (!rawVal) return '';

    const cleaned = rawVal.replace(/[^\d/]/g, '');
    if (!cleaned) return '';

    const hasTrailingSlash = cleaned.endsWith('/');
    const slashParts = cleaned.split('/');

    let d = slashParts[0] || '';
    let m = slashParts.length > 1 ? slashParts[1] : '';
    let y = slashParts.length > 2 ? slashParts[2] : '';

    if (slashParts.length === 1 && !hasTrailingSlash) {
      let digits = d.replace(/[^\d]/g, '');
      d = ''; m = ''; y = '';

      if (digits.length >= 1) {
        let first = parseInt(digits[0], 10);
        if (first > 3) {
          d = '0' + first;
          digits = digits.slice(1);
        } else if (digits.length >= 2) {
          let dVal = parseInt(digits.slice(0, 2), 10);
          if (dVal === 0) dVal = 1;
          if (dVal > 31) dVal = 31;
          d = String(dVal).padStart(2, '0');
          digits = digits.slice(2);
        } else {
          d = digits;
          digits = '';
        }
      }

      if (digits.length >= 1) {
        let firstM = parseInt(digits[0], 10);
        if (firstM > 1) {
          m = '0' + firstM;
          digits = digits.slice(1);
        } else if (digits.length >= 2) {
          let mVal = parseInt(digits.slice(0, 2), 10);
          if (mVal === 0) mVal = 1;
          if (mVal > 12) mVal = 12;
          m = String(mVal).padStart(2, '0');
          digits = digits.slice(2);
        } else {
          m = digits;
          digits = '';
        }
      }

      if (digits.length > 0) {
        y = digits.slice(0, 4);
      }
    } else {
      if (d.length > 0) {
        let dNum = parseInt(d, 10);
        if (isNaN(dNum) || dNum <= 0) dNum = 1;
        if (dNum > 31) dNum = 31;

        if (d.length === 1 && (slashParts.length > 1 || hasTrailingSlash || isFinal || dNum > 3)) {
          d = '0' + dNum;
        } else if (d.length >= 2) {
          d = String(dNum).padStart(2, '0');
        } else {
          d = String(dNum);
        }
      }

      if (m.length > 0) {
        let mNum = parseInt(m, 10);
        if (isNaN(mNum) || mNum <= 0) mNum = 1;
        if (mNum > 12) mNum = 12;

        if (m.length === 1 && (slashParts.length > 2 || (hasTrailingSlash && slashParts.length >= 2) || isFinal || mNum > 1)) {
          m = '0' + mNum;
        } else if (m.length >= 2) {
          m = String(mNum).padStart(2, '0');
        } else {
          m = String(mNum);
        }
      }

      if (y.length > 0) {
        y = y.replace(/[^\d]/g, '').slice(0, 4);
        if (isFinal && y.length === 2) {
          y = '20' + y;
        }
      }
    }

    let out = '';
    if (d.length === 2) {
      out = d + '/';
      if (m.length === 2) {
        out += m + '/';
        if (y) out += y;
      } else if (m.length > 0) {
        out += m;
      }
    } else if (d.length > 0) {
      out = d;
    }

    return out;
  }

  function updateNameDateLivePreview() {
    const file = getActiveFile();
    const previewCanvas = document.getElementById('name-date-preview-canvas');
    if (!previewCanvas) return;

    if (!file || !file.workingCanvas) {
      previewCanvas.width = 280;
      previewCanvas.height = 350;
      const pctx = previewCanvas.getContext('2d');
      pctx.fillStyle = '#1E293B';
      pctx.fillRect(0, 0, 280, 350);
      pctx.fillStyle = '#94A3B8';
      pctx.font = '600 13px sans-serif';
      pctx.textAlign = 'center';
      pctx.fillText('Upload Photo to Preview', 140, 175);
      return;
    }

    if (!file.nameDateBaseCanvas) {
      file.nameDateBaseCanvas = cloneCanvas(file.workingCanvas);
    }
    const baseCanvas = file.nameDateBaseCanvas;
    const W = baseCanvas.width;
    const H = baseCanvas.height;

    previewCanvas.width = W;
    previewCanvas.height = H;
    const pctx = previewCanvas.getContext('2d');

    // 1. Draw base photo
    pctx.imageSmoothingEnabled = true;
    pctx.imageSmoothingQuality = 'high';
    pctx.drawImage(baseCanvas, 0, 0);

    // 2. Proportional compact strip height (approx 9.5% - 10% of image height, minimum 26px)
    const stripH = Math.max(26, Math.round(H * 0.095));
    const stripY = H - stripH;

    // 3. Draw pure solid white background strip
    pctx.fillStyle = '#FFFFFF';
    pctx.fillRect(0, stripY, W, stripH);

    // 4. Clean crisp top divider line
    pctx.strokeStyle = '#CBD5E1';
    pctx.lineWidth = Math.max(1, Math.round(H * 0.002));
    pctx.beginPath();
    pctx.moveTo(0, stripY);
    pctx.lineTo(W, stripY);
    pctx.stroke();

    // 5. Build text string
    const nameVal = (inpCandidateName ? inpCandidateName.value : '').trim();
    let dateVal = (inpPhotoDate ? inpPhotoDate.value : '').trim();

    let fullText = '';
    if (selectedNameDateMode === 'both') {
      if (nameVal && dateVal) {
        fullText = `${nameVal.toUpperCase()}   ${dateVal}`;
      } else if (nameVal) {
        fullText = nameVal.toUpperCase();
      } else if (dateVal) {
        fullText = dateVal;
      } else {
        fullText = 'CANDIDATE NAME   DD/MM/YYYY';
      }
    } else if (selectedNameDateMode === 'name') {
      fullText = nameVal ? nameVal.toUpperCase() : 'CANDIDATE NAME';
    } else if (selectedNameDateMode === 'date') {
      fullText = dateVal ? dateVal : 'DD/MM/YYYY';
    }

    // 6. High-Definition Solid Bold Typography
    pctx.fillStyle = '#000000';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'middle';

    const maxTextW = W * 0.94;
    let fontSize = Math.max(10, Math.round(stripH * 0.52));
    pctx.font = `800 ${fontSize}px Arial, 'Segoe UI', -apple-system, sans-serif`;
    while (fontSize > 7 && pctx.measureText(fullText).width > maxTextW) {
      fontSize -= 0.5;
      pctx.font = `800 ${fontSize}px Arial, 'Segoe UI', -apple-system, sans-serif`;
    }

    const centerY = stripY + (stripH * 0.50);
    pctx.fillText(fullText, W / 2, centerY);
    pctx.fillText(fullText, W / 2, centerY);
  }

  function openNameDateModal() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('⚠️ Please upload a photo first');
      return;
    }

    if (inpPhotoDate && !inpPhotoDate.value.trim()) {
      inpPhotoDate.value = getTodayFormattedDate();
    }

    if (nameDateModalBackdrop) {
      nameDateModalBackdrop.style.display = 'flex';
      nameDateModalBackdrop.setAttribute('aria-hidden', 'false');
    }

    updateNameDateLivePreview();

    setTimeout(() => {
      if (selectedNameDateMode === 'date' && inpPhotoDate) {
        inpPhotoDate.focus();
      } else if (inpCandidateName) {
        inpCandidateName.focus();
      }
    }, 50);
  }

  function closeNameDateModal() {
    if (nameDateModalBackdrop) {
      nameDateModalBackdrop.style.display = 'none';
      nameDateModalBackdrop.setAttribute('aria-hidden', 'true');
    }
  }

  function applyNameDateToActivePhoto() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('⚠️ Please upload a photo first');
      closeNameDateModal();
      return;
    }

    const nameVal = (inpCandidateName ? inpCandidateName.value : '').trim();
    let dateVal = (inpPhotoDate ? inpPhotoDate.value : '').trim();
    if (dateVal) {
      dateVal = formatSmartDateString(dateVal, true);
      if (inpPhotoDate) inpPhotoDate.value = dateVal;
    }

    if (selectedNameDateMode === 'both' && !nameVal && !dateVal) {
      showToast('⚠️ Please enter candidate name or date');
      if (inpCandidateName) inpCandidateName.focus();
      return;
    } else if (selectedNameDateMode === 'name' && !nameVal) {
      showToast('⚠️ Please enter candidate name');
      if (inpCandidateName) inpCandidateName.focus();
      return;
    } else if (selectedNameDateMode === 'date' && !dateVal) {
      showToast('⚠️ Please enter date');
      if (inpPhotoDate) inpPhotoDate.focus();
      return;
    }

    pushHistoryState('Add Name & Date');

    // Always draw on pristine un-stamped base photo to eliminate stacking/overlaying bugs
    if (!file.nameDateBaseCanvas) {
      file.nameDateBaseCanvas = cloneCanvas(file.workingCanvas);
    }
    const baseCanvas = file.nameDateBaseCanvas;
    const W = baseCanvas.width;
    const H = baseCanvas.height;

    const stampedCanvas = document.createElement('canvas');
    stampedCanvas.width = W;
    stampedCanvas.height = H;
    const sctx = stampedCanvas.getContext('2d');

    // 1. Draw pristine original base photo
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(baseCanvas, 0, 0);

    // 2. Proportional compact strip height (approx 9.5% - 10% of image height, minimum 26px)
    const stripH = Math.max(26, Math.round(H * 0.095));
    const stripY = H - stripH;

    // 3. Draw pure solid white background strip
    sctx.fillStyle = '#FFFFFF';
    sctx.fillRect(0, stripY, W, stripH);

    // 4. Clean crisp top divider line
    sctx.strokeStyle = '#CBD5E1';
    sctx.lineWidth = Math.max(1, Math.round(H * 0.002));
    sctx.beginPath();
    sctx.moveTo(0, stripY);
    sctx.lineTo(W, stripY);
    sctx.stroke();

    // 5. Build text string with high readability
    let fullText = '';
    if (selectedNameDateMode === 'both') {
      if (nameVal && dateVal) {
        fullText = `${nameVal.toUpperCase()}   ${dateVal}`;
      } else if (nameVal) {
        fullText = nameVal.toUpperCase();
      } else {
        fullText = dateVal;
      }
    } else if (selectedNameDateMode === 'name') {
      fullText = nameVal.toUpperCase();
    } else if (selectedNameDateMode === 'date') {
      fullText = dateVal;
    }

    // 6. High-Definition Solid Bold Typography (Eliminates pixel dropout / faint edges)
    sctx.fillStyle = '#000000';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';

    const maxTextW = W * 0.94;
    let fontSize = Math.max(10, Math.round(stripH * 0.52));
    sctx.font = `800 ${fontSize}px Arial, 'Segoe UI', -apple-system, sans-serif`;
    while (fontSize > 7 && sctx.measureText(fullText).width > maxTextW) {
      fontSize -= 0.5;
      sctx.font = `800 ${fontSize}px Arial, 'Segoe UI', -apple-system, sans-serif`;
    }

    const centerY = stripY + (stripH * 0.50);
    // Double-pass rendering for 100% deep solid black opacity across all canvas renderers
    sctx.fillText(fullText, W / 2, centerY);
    sctx.fillText(fullText, W / 2, centerY);

    file.workingCanvas = stampedCanvas;

    if (file.unadjustedCanvas) {
      file.unadjustedCanvas = cloneCanvas(stampedCanvas);
    }
    file.masterSourceCanvas = cloneCanvas(stampedCanvas);
    file.thumbnailUrl = generateThumbnailUrl(stampedCanvas);

    measureCurrentSize(true);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    markToolDone('crop');
    closeNameDateModal();
    showToast('✓ Name & Date added to photo');
  }

  function bindNameDateModalEvents() {
    if (btnCloseNameDateModal) {
      btnCloseNameDateModal.onclick = closeNameDateModal;
    }
    if (btnNameDateCancel) {
      btnNameDateCancel.onclick = closeNameDateModal;
    }
    if (btnNameDateApply) {
      btnNameDateApply.onclick = applyNameDateToActivePhoto;
    }
    if (nameDateModalBackdrop) {
      nameDateModalBackdrop.onclick = (e) => {
        if (e.target === nameDateModalBackdrop) {
          closeNameDateModal();
        }
      };
    }

    // Auto-capitalize first character of each word for Candidate Name & update live preview
    if (inpCandidateName) {
      inpCandidateName.addEventListener('input', () => {
        const val = inpCandidateName.value;
        const start = inpCandidateName.selectionStart;
        const end = inpCandidateName.selectionEnd;
        const formatted = val.replace(/(?:^|\s)\S/g, a => a.toUpperCase());
        if (val !== formatted) {
          inpCandidateName.value = formatted;
          inpCandidateName.setSelectionRange(start, end);
        }
        updateNameDateLivePreview();
      });
      inpCandidateName.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          applyNameDateToActivePhoto();
        }
      });
    }

    // Smart date formatting, validation, and real-time live preview for Date input
    if (inpPhotoDate) {
      inpPhotoDate.addEventListener('input', (e) => {
        if (e.inputType && e.inputType.startsWith('delete')) {
          updateNameDateLivePreview();
          return;
        }
        const val = inpPhotoDate.value;
        const formatted = formatSmartDateString(val, false);
        if (formatted) {
          inpPhotoDate.value = formatted;
        }
        updateNameDateLivePreview();
      });
      inpPhotoDate.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace') {
          const val = inpPhotoDate.value;
          if (val.endsWith('/')) {
            e.preventDefault();
            inpPhotoDate.value = val.slice(0, -2);
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          applyNameDateToActivePhoto();
        }
        setTimeout(updateNameDateLivePreview, 10);
      });
      inpPhotoDate.addEventListener('blur', () => {
        const raw = inpPhotoDate.value.trim();
        if (raw) {
          inpPhotoDate.value = formatSmartDateString(raw, true);
        }
        updateNameDateLivePreview();
      });
    }

    // Today Date Chip
    const btnTodayChip = document.getElementById('btn-name-date-today');
    if (btnTodayChip) {
      btnTodayChip.addEventListener('click', () => {
        if (inpPhotoDate) {
          inpPhotoDate.value = getTodayFormattedDate();
          updateNameDateLivePreview();
          inpPhotoDate.focus();
        }
      });
    }

    // Prefix Chips (+ DOP:, + DOB:)
    document.querySelectorAll('.name-date-prefix-chips .prefix-chip').forEach(pChip => {
      pChip.addEventListener('click', () => {
        const prefix = pChip.getAttribute('data-prefix') || 'DOP: ';
        if (inpPhotoDate) {
          const raw = inpPhotoDate.value.trim().replace(/^(DOP:\s*|DOB:\s*)/i, '');
          const currentVal = raw || getTodayFormattedDate();
          inpPhotoDate.value = `${prefix}${currentVal}`;
          updateNameDateLivePreview();
          inpPhotoDate.focus();
        }
      });
    });

    // 3 Quick Preset Chips: 'both', 'name', 'date'
    document.querySelectorAll('.name-date-style-chips .style-chip').forEach(chip => {
      chip.onclick = () => {
        document.querySelectorAll('.name-date-style-chips .style-chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        selectedNameDateMode = chip.getAttribute('data-mode') || 'both';
        updateNameDateLivePreview();
        if (selectedNameDateMode === 'name' && inpCandidateName) {
          inpCandidateName.focus();
        } else if (selectedNameDateMode === 'date' && inpPhotoDate) {
          inpPhotoDate.focus();
        }
      };
    });
  }
  bindNameDateModalEvents();

  // =========================================================================
  // DOCUMENT STRAIGHTENING ENGINE
  // =========================================================================
  function rotateCanvasByAngle(sourceCanvas, angleDeg) {
    if (!sourceCanvas) return null;
    if (Math.abs(angleDeg) < 0.001) return cloneCanvas(sourceCanvas);

    const rad = (angleDeg * Math.PI) / 180;
    const sin = Math.abs(Math.sin(rad));
    const cos = Math.abs(Math.cos(rad));

    const origW = sourceCanvas.width;
    const origH = sourceCanvas.height;

    const newW = Math.max(1, Math.round(origW * cos + origH * sin));
    const newH = Math.max(1, Math.round(origW * sin + origH * cos));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = newW;
    outCanvas.height = newH;
    const ctx = outCanvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    ctx.translate(newW / 2, newH / 2);
    ctx.rotate(rad);
    ctx.drawImage(sourceCanvas, -origW / 2, -origH / 2);

    return outCanvas;
  }

  let straightenGridTimer = null;

  function updateStraightenUI(angle) {
    const angleBadge = document.getElementById('straighten-angle-val');
    const rangeInput = document.getElementById('straighten-range');
    const rounded = Math.round(angle * 10) / 10;
    if (angleBadge) {
      angleBadge.textContent = `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}°`;
    }
    if (rangeInput && Math.abs(parseFloat(rangeInput.value) - rounded) > 0.05) {
      rangeInput.value = rounded;
    }
  }

  function setDocumentStraightenAngle(angleDeg, isFinal = false) {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;

    if (!file.straightenBaseCanvas) {
      file.straightenBaseCanvas = cloneCanvas(file.workingCanvas);
    }

    const clampedAngle = Math.max(-45, Math.min(45, Math.round(angleDeg * 10) / 10));
    file.straightenAngle = clampedAngle;
    updateStraightenUI(clampedAngle);

    // Show alignment grid
    const gridOverlay = document.getElementById('straighten-grid-overlay');
    if (gridOverlay) {
      gridOverlay.style.display = 'block';
      gridOverlay.classList.add('active');
      if (straightenGridTimer) clearTimeout(straightenGridTimer);
      if (isFinal) {
        straightenGridTimer = setTimeout(() => {
          gridOverlay.classList.remove('active');
          setTimeout(() => { gridOverlay.style.display = 'none'; }, 200);
        }, 800);
      }
    }

    // Apply rotation from straightenBaseCanvas
    const rotated = rotateCanvasByAngle(file.straightenBaseCanvas, clampedAngle);
    file.workingCanvas = rotated;
    if (file.unadjustedCanvas && file.straightenBaseUnadjusted) {
      file.unadjustedCanvas = rotateCanvasByAngle(file.straightenBaseUnadjusted, clampedAngle);
    }

    renderDisplayCanvasDirect();

    // Adapt crop box to new rotated canvas bounds without shifting off-screen
    const { w: cW, h: cH } = getDisplayCssDims();
    if (file.cropBox && file.cropBox.w > 0 && file.cropBox.h > 0) {
      let nw = Math.min(cW, file.cropBox.w);
      let nh = Math.min(cH, file.cropBox.h);
      let nx = Math.max(0, Math.min(cW - nw, file.cropBox.x));
      let ny = Math.max(0, Math.min(cH - nh, file.cropBox.y));
      file.cropBox.x = nx;
      file.cropBox.y = ny;
      file.cropBox.w = nw;
      file.cropBox.h = nh;
      file.cropBox._lastCanvasW = cW;
      file.cropBox._lastCanvasH = cH;
      updateCropOverlayStyles();
    }

    if (isFinal && clampedAngle !== 0) {
      pushHistoryState(`Straighten ${clampedAngle > 0 ? '+' : ''}${clampedAngle.toFixed(1)}°`);
      showToast(`✓ Document straightened to ${clampedAngle > 0 ? '+' : ''}${clampedAngle.toFixed(1)}°`);
    }
  }

  function resetDocumentStraighten() {
    const file = getActiveFile();
    if (!file) return;
    if (file.straightenBaseCanvas) {
      file.workingCanvas = cloneCanvas(file.straightenBaseCanvas);
      file.straightenBaseCanvas = null;
    }
    file.straightenAngle = 0;
    updateStraightenUI(0);
    const gridOverlay = document.getElementById('straighten-grid-overlay');
    if (gridOverlay) {
      gridOverlay.classList.remove('active');
      gridOverlay.style.display = 'none';
    }
    renderDisplayCanvasDirect();
    const { w: cW, h: cH } = getDisplayCssDims();
    initCropOverlay(cW, cH, false);
    showToast('✓ Straighten reset to 0°');
  }

  function bindStraightenEvents() {
    const range = document.getElementById('straighten-range');
    const btnMinus = document.getElementById('btn-straighten-minus');
    const btnPlus = document.getElementById('btn-straighten-plus');
    const btnReset = document.getElementById('btn-straighten-reset');

    if (range) {
      range.addEventListener('input', (e) => {
        setDocumentStraightenAngle(parseFloat(e.target.value), false);
      });
      range.addEventListener('change', (e) => {
        setDocumentStraightenAngle(parseFloat(e.target.value), true);
      });
    }

    if (btnMinus) {
      btnMinus.addEventListener('click', () => {
        const file = getActiveFile();
        const current = file ? (file.straightenAngle || 0) : 0;
        setDocumentStraightenAngle(current - 1, true);
      });
    }

    if (btnPlus) {
      btnPlus.addEventListener('click', () => {
        const file = getActiveFile();
        const current = file ? (file.straightenAngle || 0) : 0;
        setDocumentStraightenAngle(current + 1, true);
      });
    }

    if (btnReset) {
      btnReset.addEventListener('click', resetDocumentStraighten);
    }
  }

  // =========================================================================
  // CORNER-ANCHORED CROP DRAG ENGINE
  // =========================================================================
  let isDraggingCrop = false;
  let activeHandle = null;
  let dragStartX = 0, dragStartY = 0;
  let initialBox = { x: 0, y: 0, w: 0, h: 0 };
  let cropPointerId = null;
  let cropRaf = null;

  function handleCropPointerDown(e) {
    const file = getActiveFile();
    if (!file || !file.cropBox) return;

    const handleEl = e.target.closest('.crop-handle');
    const interiorEl = e.target.closest('.crop-box-interior');

    if (handleEl) {
      activeHandle = handleEl.getAttribute('data-handle');
      isDraggingCrop = false;
    } else if (interiorEl || e.target === cropOverlay) {
      activeHandle = null;
      isDraggingCrop = true;
    } else {
      return;
    }

    cropPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    initialBox = { ...file.cropBox };

    try {
      if (cropOverlay && cropOverlay.setPointerCapture) {
        cropOverlay.setPointerCapture(e.pointerId);
      }
    } catch (err) {}

    e.preventDefault();
  }

  function handleCropPointerMove(e) {
    if (!isDraggingCrop && !activeHandle) return;
    const file = getActiveFile();
    if (!file || !file.cropBox) return;

    const zoom = Math.max(0.1, (typeof currentCanvasZoom === 'number' ? currentCanvasZoom : 1.0));
    const dx = (e.clientX - dragStartX) / zoom;
    const dy = (e.clientY - dragStartY) / zoom;

    const { w: canvasW, h: canvasH } = getDisplayCssDims();
    const ratioVal = getNormalizedRatioValue(file.activeRatio);
    const MIN_SIZE = 30;

    if (isDraggingCrop) {
      let nx = initialBox.x + dx;
      let ny = initialBox.y + dy;

      nx = Math.max(0, Math.min(canvasW - initialBox.w, nx));
      ny = Math.max(0, Math.min(canvasH - initialBox.h, ny));

      file.cropBox.x = Math.round(nx);
      file.cropBox.y = Math.round(ny);
      file.cropBox.w = initialBox.w;
      file.cropBox.h = initialBox.h;
      file.cropBox._lastCanvasW = canvasW;
      file.cropBox._lastCanvasH = canvasH;
    } else if (activeHandle) {
      let nx = initialBox.x;
      let ny = initialBox.y;
      let nw = initialBox.w;
      let nh = initialBox.h;

      const L = initialBox.x;
      const R = initialBox.x + initialBox.w;
      const T = initialBox.y;
      const B = initialBox.y + initialBox.h;

      if (ratioVal) {
        const minW = Math.max(MIN_SIZE, Math.round(MIN_SIZE * ratioVal));
        const minH = Math.max(MIN_SIZE, Math.round(MIN_SIZE / ratioVal));
        const denom = ratioVal * ratioVal + 1;

        if (activeHandle === 'se') {
          // Opposite anchor: Top-Left (L, T) is strictly fixed
          const vX = initialBox.w + dx;
          const vY = initialBox.h + dy;
          const projW = (vX * ratioVal + vY) * ratioVal / denom;
          const maxAllowedW = Math.min(canvasW - L, (canvasH - T) * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, projW));
          nx = L;
          ny = T;
          nw = clampedW;
          nh = clampedW / ratioVal;
        } else if (activeHandle === 'sw') {
          // Opposite anchor: Top-Right (R, T) is strictly fixed
          const vX = initialBox.w - dx;
          const vY = initialBox.h + dy;
          const projW = (vX * ratioVal + vY) * ratioVal / denom;
          const maxAllowedW = Math.min(R, (canvasH - T) * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, projW));
          nx = R - clampedW;
          ny = T;
          nw = clampedW;
          nh = clampedW / ratioVal;
        } else if (activeHandle === 'ne') {
          // Opposite anchor: Bottom-Left (L, B) is strictly fixed
          const vX = initialBox.w + dx;
          const vY = initialBox.h - dy;
          const projW = (vX * ratioVal + vY) * ratioVal / denom;
          const maxAllowedW = Math.min(canvasW - L, B * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, projW));
          nh = clampedW / ratioVal;
          nx = L;
          ny = B - nh;
          nw = clampedW;
        } else if (activeHandle === 'nw') {
          // Opposite anchor: Bottom-Right (R, B) is strictly fixed
          const vX = initialBox.w - dx;
          const vY = initialBox.h - dy;
          const projW = (vX * ratioVal + vY) * ratioVal / denom;
          const maxAllowedW = Math.min(R, B * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, projW));
          nh = clampedW / ratioVal;
          nx = R - clampedW;
          ny = B - nh;
          nw = clampedW;
        } else if (activeHandle === 'e') {
          // East: Left edge L is strictly anchored
          const maxAllowedW = Math.min(canvasW - L, (canvasH - T) * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, initialBox.w + dx));
          nx = L;
          nw = clampedW;
          nh = clampedW / ratioVal;
          ny = Math.min(canvasH - nh, Math.max(0, T));
        } else if (activeHandle === 'w') {
          // West: Right edge R is strictly anchored
          const maxAllowedW = Math.min(R, (canvasH - T) * ratioVal);
          const clampedW = Math.max(minW, Math.min(maxAllowedW, initialBox.w - dx));
          nx = R - clampedW;
          nw = clampedW;
          nh = clampedW / ratioVal;
          ny = Math.min(canvasH - nh, Math.max(0, T));
        } else if (activeHandle === 's') {
          // South: Top edge T is strictly anchored
          const maxAllowedH = Math.min(canvasH - T, (canvasW - L) / ratioVal);
          const clampedH = Math.max(minH, Math.min(maxAllowedH, initialBox.h + dy));
          ny = T;
          nh = clampedH;
          nw = clampedH * ratioVal;
          nx = Math.min(canvasW - nw, Math.max(0, L));
        } else if (activeHandle === 'n') {
          // North: Bottom edge B is strictly anchored
          const maxAllowedH = Math.min(B, (canvasW - L) / ratioVal);
          const clampedH = Math.max(minH, Math.min(maxAllowedH, initialBox.h - dy));
          ny = B - clampedH;
          nh = clampedH;
          nw = clampedH * ratioVal;
          nx = Math.min(canvasW - nw, Math.max(0, L));
        }
      } else {
        // Freeform / Custom / Document mode: Independent corner and edge resizing!
        let newL = L;
        let newR = R;
        let newT = T;
        let newB = B;

        if (activeHandle === 'nw') {
          newL = Math.max(0, Math.min(R - MIN_SIZE, L + dx));
          newT = Math.max(0, Math.min(B - MIN_SIZE, T + dy));
        } else if (activeHandle === 'ne') {
          newR = Math.min(canvasW, Math.max(L + MIN_SIZE, R + dx));
          newT = Math.max(0, Math.min(B - MIN_SIZE, T + dy));
        } else if (activeHandle === 'sw') {
          newL = Math.max(0, Math.min(R - MIN_SIZE, L + dx));
          newB = Math.min(canvasH, Math.max(T + MIN_SIZE, B + dy));
        } else if (activeHandle === 'se') {
          newR = Math.min(canvasW, Math.max(L + MIN_SIZE, R + dx));
          newB = Math.min(canvasH, Math.max(T + MIN_SIZE, B + dy));
        } else if (activeHandle === 'e') {
          newR = Math.min(canvasW, Math.max(L + MIN_SIZE, R + dx));
        } else if (activeHandle === 'w') {
          newL = Math.max(0, Math.min(R - MIN_SIZE, L + dx));
        } else if (activeHandle === 's') {
          newB = Math.min(canvasH, Math.max(T + MIN_SIZE, B + dy));
        } else if (activeHandle === 'n') {
          newT = Math.max(0, Math.min(B - MIN_SIZE, T + dy));
        }

        nx = newL;
        ny = newT;
        nw = newR - newL;
        nh = newB - newT;
      }

      file.cropBox = {
        x: Math.round(nx),
        y: Math.round(ny),
        w: Math.round(nw),
        h: Math.round(nh),
        _lastCanvasW: canvasW,
        _lastCanvasH: canvasH
      };
    }

    if (cropRaf) cancelAnimationFrame(cropRaf);
    cropRaf = requestAnimationFrame(updateCropOverlayStyles);
  }

  function handleCropPointerUp(e) {
    if (!isDraggingCrop && !activeHandle) return;
    isDraggingCrop = false;
    activeHandle = null;
    if (cropRaf) cancelAnimationFrame(cropRaf);
    updateCropOverlayStyles();
    try {
      if (cropPointerId !== null && cropOverlay && cropOverlay.releasePointerCapture) {
        cropOverlay.releasePointerCapture(cropPointerId);
      }
    } catch (err) {}
    cropPointerId = null;
  }

  cropOverlay.addEventListener('pointerdown', handleCropPointerDown);
  cropOverlay.addEventListener('pointermove', handleCropPointerMove);
  window.addEventListener('pointermove', handleCropPointerMove, { passive: false });
  cropOverlay.addEventListener('pointerup', handleCropPointerUp);
  window.addEventListener('pointerup', handleCropPointerUp);
  cropOverlay.addEventListener('pointercancel', handleCropPointerUp);
  window.addEventListener('pointercancel', handleCropPointerUp);

  function bindCropEvents() {
    document.querySelectorAll('[data-ratio]').forEach(btn => {
      btn.onclick = () => selectRatioPreset(btn.getAttribute('data-ratio'));
    });

    document.querySelectorAll('.apply-crop-btn').forEach(btn => {
      btn.onclick = applyCrop;
    });

    ['btn-orient-rotate', 'mirror-orient-rotate'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.onclick = rotateActiveImage;
    });

    ['btn-name-date', 'mirror-name-date'].forEach(id => {
      const btn = document.getElementById(id);
      if (btn) btn.onclick = openNameDateModal;
    });

    bindStraightenEvents();
  }
  bindCropEvents();

  // =========================================================================
  // TOOL 2: ADJUST ENGINE
  // =========================================================================
  function captureAdjustSnapshot() {
    const file = getActiveFile();
    if (!file) return;
    if (!file.unadjustedCanvas) {
      file.unadjustedCanvas = cloneCanvas(file.workingCanvas);
    }
    file.adjustSnapshotCanvas = cloneCanvas(file.unadjustedCanvas);
  }

  function setTonePresetValues(brightness, contrast, temperature) {
    const file = getActiveFile();
    if (!file) return;

    file.brightness = parseInt(brightness, 10);
    file.contrast = parseInt(contrast, 10);
    file.temperature = parseInt(temperature, 10);

    renderAdjustLivePreview();
  }

  let adjustAnimFrame = null;
  function renderAdjustLivePreview() {
    if (adjustAnimFrame) cancelAnimationFrame(adjustAnimFrame);
    adjustAnimFrame = requestAnimationFrame(() => {
      const file = getActiveFile();
      if (!file) return;
      if (!file.adjustSnapshotCanvas) {
        captureAdjustSnapshot();
      }
      if (!file.adjustSnapshotCanvas) return;

      const dispW = displayCanvas.width;
      const dispH = displayCanvas.height;

      displayCtx.imageSmoothingEnabled = true;
      displayCtx.imageSmoothingQuality = 'high';
      displayCtx.clearRect(0, 0, dispW, dispH);

      // Draw the crisp original bitmap without 2D context filter downsample
      displayCtx.drawImage(file.adjustSnapshotCanvas, 0, 0, dispW, dispH);

      if (file.temperature !== 0) {
        displayCtx.save();
        displayCtx.globalCompositeOperation = 'overlay';
        if (file.temperature > 0) {
          const alpha = (file.temperature / 100).toFixed(2);
          displayCtx.fillStyle = `rgba(255, 140, 0, ${alpha})`;
        } else {
          const alpha = (Math.abs(file.temperature) / 100).toFixed(2);
          displayCtx.fillStyle = `rgba(0, 140, 255, ${alpha})`;
        }
        displayCtx.fillRect(0, 0, dispW, dispH);
        displayCtx.restore();
      }

      // Hardware CSS filter on canvas element for 100% crystal-clear clarity:
      const b = 1 + (file.brightness / 50);
      const c = 1 + (file.contrast / 50);
      displayCanvas.style.filter = `brightness(${b}) contrast(${c})`;
    });
  }

  function applyAdjustments() {
    const file = getActiveFile();
    if (!file || !file.activeTonePreset) return;
    if (!file.unadjustedCanvas) {
      file.unadjustedCanvas = cloneCanvas(file.workingCanvas);
    }

    const presetName = tonePresets[file.activeTonePreset]?.name || 'Tone Adjustments';

    pushHistoryState(`Adjust Tone (${presetName})`);

    const w = file.unadjustedCanvas.width;
    const h = file.unadjustedCanvas.height;

    const appliedCanvas = document.createElement('canvas');
    appliedCanvas.width = w;
    appliedCanvas.height = h;
    const actx = appliedCanvas.getContext('2d');

    const b = 1 + (file.brightness / 50);
    const c = 1 + (file.contrast / 50);

    actx.save();
    actx.filter = `brightness(${b}) contrast(${c})`;
    actx.drawImage(file.unadjustedCanvas, 0, 0, w, h);
    actx.filter = 'none';

    if (file.temperature !== 0) {
      actx.globalCompositeOperation = 'overlay';
      if (file.temperature > 0) {
        const alpha = (file.temperature / 100).toFixed(2);
        actx.fillStyle = `rgba(255, 140, 0, ${alpha})`;
      } else {
        const alpha = (Math.abs(file.temperature) / 100).toFixed(2);
        actx.fillStyle = `rgba(0, 140, 255, ${alpha})`;
      }
      actx.fillRect(0, 0, w, h);
    }
    actx.restore();

    file.workingCanvas = appliedCanvas;
    file.masterSourceCanvas = cloneCanvas(appliedCanvas);
    file.nameDateBaseCanvas = cloneCanvas(appliedCanvas);
    file.activeTonePreset = null;
    file.appliedTonePreset = null;
    file.brightness = 0;
    file.contrast = 0;
    file.temperature = 0;
    file.adjustSnapshotCanvas = cloneCanvas(file.unadjustedCanvas);

    file.thumbnailUrl = generateThumbnailUrl(file.workingCanvas);
    displayCanvas.style.filter = 'none';
    measureCurrentSize(true);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    updateTonePresetButtonsActiveState(null);
    markToolDone('adjust');
    showToast(`✓ Tone adjustments committed (${presetName})`);
  }

  const tonePresets = {
    crisp: { b: 8, c: 18, t: 0, name: 'Crisp' },
    bright: { b: 24, c: 8, t: 2, name: 'Bright' },
    vivid: { b: 4, c: 28, t: 4, name: 'Contrast' },
    warm: { b: 6, c: 10, t: 24, name: 'Warm' },
    cool: { b: 4, c: 8, t: -22, name: 'Cool' },
    doc: { b: 18, c: 24, t: -8, name: 'Doc' }
  };

  function updateTonePresetButtonsActiveState(activePreset) {
    document.querySelectorAll('[data-tone-preset]').forEach(pill => {
      pill.classList.toggle('active', !!(activePreset && pill.getAttribute('data-tone-preset') === activePreset));
    });
  }

  function applyTonePreset(presetKey) {
    const file = getActiveFile();
    if (!file) return;

    if (!file.unadjustedCanvas) {
      file.unadjustedCanvas = cloneCanvas(file.workingCanvas);
    }

    if (file.activeTonePreset === presetKey) {
      // Toggle unselect -> revert back to clean unadjusted image!
      file.activeTonePreset = null;
      file.appliedTonePreset = null;
      file.brightness = 0;
      file.contrast = 0;
      file.temperature = 0;

      file.workingCanvas = cloneCanvas(file.unadjustedCanvas);
      file.masterSourceCanvas = cloneCanvas(file.unadjustedCanvas);
      file.adjustSnapshotCanvas = cloneCanvas(file.unadjustedCanvas);
      file.thumbnailUrl = generateThumbnailUrl(file.workingCanvas);

      displayCanvas.style.filter = 'none';
      updateTonePresetButtonsActiveState(null);
      measureCurrentSize(true);
      renderMultiFileTabs();
      renderDisplayCanvas();
      updateMetadataDisplay();
      showToast('✓ Tone preset removed (Original tone restored)');
      return;
    }

    const preset = tonePresets[presetKey];
    if (!preset) return;

    file.activeTonePreset = presetKey;
    updateTonePresetButtonsActiveState(presetKey);
    setTonePresetValues(preset.b, preset.c, preset.t);
    showToast(`✓ Tone set to ${preset.name} (Click "Apply Adjustments" to save)`);
  }

  function bindAdjustEvents() {
    document.querySelectorAll('[data-tone-preset]').forEach(pill => {
      pill.onclick = (e) => {
        e.stopPropagation();
        applyTonePreset(pill.getAttribute('data-tone-preset'));
      };
    });

    document.querySelectorAll('.apply-adjust-btn').forEach(btn => {
      btn.onclick = applyAdjustments;
    });
  }
  bindAdjustEvents();

  // =========================================================================
  // TOOL 3: CONVERTER ENGINE
  // =========================================================================
  function updateFormatChipsActiveState(selectedFormat) {
    document.querySelectorAll('[data-format]').forEach(chip => {
      chip.classList.toggle('active', !!(selectedFormat && chip.getAttribute('data-format') === selectedFormat));
    });
  }

  async function setFormat(format) {
    const file = getActiveFile();
    if (!file) return;

    const fLabel = formatDisplayNames[format] || format;

    if (state.applyAllConverter && state.files.length > 1) {
      // Toggle unselect if clicking already active format preset across all files
      if (file.userSelectedFormat === format) {
        state.files.forEach(f => {
          if (f) {
            const origFormat = f.originalFormat || 'JPG';
            f.userSelectedFormat = null;
            f.currentFormat = origFormat;
            f.appliedTools.delete('converter');
            measureSizeForFile(f, true);
          }
        });
        state.lastSelectedFormat = null;
        pushHistoryState(`Revert all formats`);
        updateFormatChipsActiveState(null);
        renderMultiFileTabs();
        renderDisplayCanvas();
        updateMetadataDisplay();
        updateCompletedBadges();
        showToast(`✓ Format preset unselected across all documents`);
        return;
      }

      pushHistoryState(`Convert all files to ${format}`);
      showBatchProcessing('converter', 1, state.files.length);
      for (let i = 0; i < state.files.length; i++) {
        const f = state.files[i];
        if (f) {
          setTabProcessing(i);
          showBatchProcessing('converter', i + 1, state.files.length);
          f.userSelectedFormat = format;
          f.currentFormat = format;
          f.appliedTools.add('converter');
          measureSizeForFile(f, true);
          await new Promise(r => setTimeout(r, 0));
        }
      }
      hideBatchProcessing();

      state.lastSelectedFormat = format;
      renderMultiFileTabs();
      renderDisplayCanvas();
      updateMetadataDisplay();
      markToolDone('converter');

      // Keep visual active state highlighted for the selected format preset
      updateFormatChipsActiveState(format);
      showToast(`✓ Converted all ${state.files.length} documents to ${fLabel}!`);
      return;
    }

    // Toggle unselect if clicking already active format preset on single file
    if (file.userSelectedFormat === format) {
      const origFormat = file.originalFormat || 'JPG';
      const origLabel = formatDisplayNames[origFormat] || origFormat;
      file.userSelectedFormat = null;
      file.currentFormat = origFormat;
      file.appliedTools.delete('converter');
      state.lastSelectedFormat = null;
      pushHistoryState(`Revert format to ${origFormat}`);

      updateFormatChipsActiveState(null);
      measureCurrentSize(true);
      renderMultiFileTabs();
      renderDisplayCanvas();
      updateMetadataDisplay();
      updateCompletedBadges();
      showToast(`✓ ${fLabel} preset unselected (Reverted to original ${origLabel})`);
      return;
    }

    file.userSelectedFormat = format;
    pushHistoryState(`Convert to ${format}`);
    file.currentFormat = format;
    file.appliedTools.add('converter');

    state.lastSelectedFormat = format;
    measureCurrentSize(true);
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    markToolDone('converter');

    // Keep visual active state highlighted for the selected format preset
    updateFormatChipsActiveState(format);
    showToast(`✓ Converted to ${fLabel} (${formatBytes(file.currentByteSize)})`);
  }

  function bindConverterEvents() {
    document.querySelectorAll('[data-format]').forEach(chip => {
      chip.onclick = () => setFormat(chip.getAttribute('data-format'));
    });
  }
  bindConverterEvents();

  // =========================================================================
  // TOOL 4: ULTRA-FAST HIGH-PRECISION COMPRESS ENGINE (Accurate [Target - 10KB, Target - 2KB] Window)
  // =========================================================================
  function compressSingleFileToTarget(file, targetKb, isCustom = false, displayVal = null, displayUnit = 'KB') {
    if (!file || !file.workingCanvas || isNaN(targetKb) || targetKb <= 0) return;

    // Always keep pristine master source uncompressed canvas
    if (!file.masterSourceCanvas) {
      file.masterSourceCanvas = cloneCanvas(file.originalCanvasSnapshot || file.workingCanvas);
    }

    file.targetKb = targetKb;
    file.isCustomKb = isCustom;
    if (displayVal !== null) {
      file.targetDisplayVal = displayVal;
      file.targetUnit = displayUnit;
    } else {
      file.targetDisplayVal = targetKb;
      file.targetUnit = 'KB';
    }

    // 1. Calculate the exact Min, Max, and Optimal Target Range
    let minTargetKb, maxTargetKb, optimalTargetKb;
    if (targetKb <= 60) {
      minTargetKb = Math.max(5, targetKb - 10);
      maxTargetKb = Math.max(minTargetKb + 1, targetKb - 2);
      optimalTargetKb = Math.round((minTargetKb + maxTargetKb) / 2);
    } else if (targetKb <= 120) {
      minTargetKb = targetKb - 10;
      maxTargetKb = targetKb - 2;
      optimalTargetKb = Math.round((minTargetKb + maxTargetKb) / 2);
    } else if (targetKb <= 300) {
      minTargetKb = targetKb - 15;
      maxTargetKb = targetKb - 3;
      optimalTargetKb = Math.round((minTargetKb + maxTargetKb) / 2);
    } else {
      minTargetKb = Math.round(targetKb * 0.90);
      maxTargetKb = targetKb - 5;
      optimalTargetKb = Math.round(targetKb * 0.95);
    }

    const minBytes = Math.round(minTargetKb * 1024);
    const maxBytes = Math.round(maxTargetKb * 1024);
    const optimalBytes = Math.round(optimalTargetKb * 1024);
    const hardCeilingBytes = Math.round(targetKb * 1024);

    const sourceCanvas = file.masterSourceCanvas || file.originalCanvasSnapshot || file.workingCanvas;
    const origW = sourceCanvas.width;
    const origH = sourceCanvas.height;
    const format = (file.currentFormat || 'JPG').toUpperCase();

    function measureCanvas(canvas, q) {
      if (format === 'PNG') {
        const dUrl = canvas.toDataURL('image/png');
        const bytes = Math.round((dUrl.length - 22) * 0.75);
        return { bytes, q: 1.0 };
      } else if (format === 'WEBP') {
        const dUrl = canvas.toDataURL('image/webp', q);
        const bytes = Math.round((dUrl.length - 23) * 0.75);
        return { bytes, q };
      } else if (format === 'PDF') {
        const dUrl = canvas.toDataURL('image/jpeg', q);
        const bytes = Math.round((dUrl.length - 23) * 0.75) + 1150;
        return { bytes, q };
      } else {
        // JPG
        const dUrl = canvas.toDataURL('image/jpeg', q);
        const bytes = Math.round((dUrl.length - 23) * 0.75);
        return { bytes, q };
      }
    }

    let curW = origW;
    let curH = origH;
    const maxInitialDim = 2400;
    if (curW > maxInitialDim || curH > maxInitialDim) {
      const s = Math.min(maxInitialDim / curW, maxInitialDim / curH);
      curW = Math.round(curW * s);
      curH = Math.round(curH * s);
    }

    function createWorkCanvas(w, h) {
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(sourceCanvas, 0, 0, w, h);
      return cv;
    }

    let workCanvas = createWorkCanvas(curW, curH);
    let bestResult = null;
    let bestCanvas = workCanvas;
    let minDiff = Infinity;

    if (format === 'PNG') {
      let sz = measureCanvas(workCanvas, 1.0);
      let attempts = 0;
      while (sz.bytes > maxBytes && attempts < 8 && curW > 30 && curH > 30) {
        attempts++;
        const ratio = Math.sqrt(optimalBytes / sz.bytes);
        const newW = Math.max(30, Math.round(curW * ratio));
        const newH = Math.max(30, Math.round(curH * ratio));
        if (newW === curW && newH === curH) break;
        curW = newW;
        curH = newH;

        const nextCanvas = createWorkCanvas(curW, curH);
        workCanvas.width = 0;
        workCanvas.height = 0;
        workCanvas = nextCanvas;
        sz = measureCanvas(workCanvas, 1.0);
      }
      bestResult = sz;
      bestCanvas = workCanvas;
    } else {
      // JPEG / WEBP / PDF:
      const atLow = measureCanvas(workCanvas, 0.15);
      if (atLow.bytes > maxBytes) {
        const atMid = measureCanvas(workCanvas, 0.70);
        const scale = Math.min(0.98, Math.max(0.12, Math.sqrt(optimalBytes / atMid.bytes) * 1.02));
        curW = Math.max(40, Math.round(curW * scale));
        curH = Math.max(40, Math.round(curH * scale));
        const nextCanvas = createWorkCanvas(curW, curH);
        workCanvas.width = 0;
        workCanvas.height = 0;
        workCanvas = nextCanvas;
      }

      // Fast Binary search over quality q in [0.08, 0.98]
      let lowQ = 0.08, highQ = 0.98;
      for (let iter = 0; iter < 6; iter++) {
        const midQ = Math.round(((lowQ + highQ) / 2) * 100) / 100;
        const res = measureCanvas(workCanvas, midQ);

        if (res.bytes <= hardCeilingBytes) {
          const diff = Math.abs(res.bytes - optimalBytes);
          if (res.bytes >= minBytes && res.bytes <= maxBytes) {
            if (!bestResult || diff < minDiff) {
              minDiff = diff;
              bestResult = res;
              bestCanvas = workCanvas;
            }
            if (res.bytes < optimalBytes) {
              lowQ = midQ;
            } else {
              highQ = midQ;
            }
          } else {
            if (!bestResult || diff < minDiff) {
              minDiff = diff;
              bestResult = res;
              bestCanvas = workCanvas;
            }
            lowQ = midQ;
          }
        } else {
          highQ = midQ;
        }
      }

      // If bestResult is not strictly in [minBytes, maxBytes], do a quick micro-scale tune
      if (bestResult && (bestResult.bytes < minBytes || bestResult.bytes > maxBytes)) {
        const microScale = Math.sqrt(optimalBytes / bestResult.bytes);
        const mW = Math.max(30, Math.round(curW * microScale));
        const mH = Math.max(30, Math.round(curH * microScale));
        const microCanvas = createWorkCanvas(mW, mH);

        let mLowQ = 0.20, mHighQ = 0.95;
        for (let iter = 0; iter < 4; iter++) {
          const mQ = Math.round(((mLowQ + mHighQ) / 2) * 100) / 100;
          const res = measureCanvas(microCanvas, mQ);
          if (res.bytes <= hardCeilingBytes) {
            const diff = Math.abs(res.bytes - optimalBytes);
            if (diff < minDiff) {
              minDiff = diff;
              bestResult = res;
              bestCanvas = microCanvas;
              if (res.bytes >= minBytes && res.bytes <= maxBytes) {
                break;
              }
            }
            if (res.bytes < optimalBytes) mLowQ = mQ;
            else mHighQ = mQ;
          } else {
            mHighQ = mQ;
          }
        }

        if (bestCanvas !== microCanvas) {
          microCanvas.width = 0;
          microCanvas.height = 0;
        }
      }

      if (!bestResult) {
        bestResult = measureCanvas(workCanvas, 0.75);
        bestCanvas = workCanvas;
      }
    }

    // Commit compressed canvas
    const appliedCanvas = document.createElement('canvas');
    appliedCanvas.width = bestCanvas.width;
    appliedCanvas.height = bestCanvas.height;
    appliedCanvas.getContext('2d').drawImage(bestCanvas, 0, 0);

    if (bestCanvas !== appliedCanvas) {
      bestCanvas.width = 0;
      bestCanvas.height = 0;
    }

    file.workingCanvas = appliedCanvas;
    file.compressedQuality = bestResult ? bestResult.q : (format === 'PNG' ? 1.0 : 0.85);
    file.currentByteSize = bestResult ? bestResult.bytes : Math.round(optimalTargetKb * 1024);
    file.thumbnailUrl = generateThumbnailUrl(file.workingCanvas);
    file.appliedTools.add('compress');
  }

  async function compressToTarget(targetKb, isCustom = false, displayVal = null, displayUnit = 'KB') {
    const file = getActiveFile();
    if (!file || !file.workingCanvas || isNaN(targetKb) || targetKb <= 0) return;

    state.lastSelectedCompress = { targetKb, isCustom, displayVal, displayUnit };

    if (state.applyAllCompress && state.files.length > 1) {
      pushHistoryState(`Compress all files to ${targetKb}KB`);
      showBatchProcessing('compress', 1, state.files.length);

      for (let i = 0; i < state.files.length; i++) {
        const f = state.files[i];
        if (f) {
          setTabProcessing(i);
          showBatchProcessing('compress', i + 1, state.files.length);
          compressSingleFileToTarget(f, targetKb, isCustom, displayVal, displayUnit);
          // Yield to let browser paint progress smoothly without UI freeze
          await new Promise(r => setTimeout(r, 0));
        }
      }
      hideBatchProcessing();

      renderMultiFileTabs();
      renderDisplayCanvas();
      updateMetadataDisplay();
      triggerSizePulseAnimation();
      markToolDone('compress');

      // Keep visual active state highlighted for the selected compression preset
      updateCompressChipsActiveState(targetKb, isCustom);
      const sBox = document.getElementById('sidebar-custom-kb-box');
      const mBox = document.getElementById('mirror-custom-kb-box');
      if (isCustom) {
        if (sBox) sBox.style.display = 'flex';
        if (mBox) mBox.style.display = 'flex';
      } else {
        if (sBox) sBox.style.display = 'none';
        if (mBox) mBox.style.display = 'none';
      }

      if (isCustom && displayVal !== null) {
        showToast(`✓ Compressed all ${state.files.length} documents to ~${displayVal} ${displayUnit}!`);
      } else {
        showToast(`✓ Compressed all ${state.files.length} documents to target ~${targetKb}KB!`);
      }
      return;
    }

    // Single file compression
    pushHistoryState(`Compress to ${targetKb}KB (${file.currentFormat})`);
    compressSingleFileToTarget(file, targetKb, isCustom, displayVal, displayUnit);

    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
    triggerSizePulseAnimation();
    markToolDone('compress');

    // Keep visual active state highlighted for the selected compression preset
    updateCompressChipsActiveState(targetKb, isCustom);

    if (isCustom && displayVal !== null) {
      showToast(`✓ Compressed to ${formatBytes(file.currentByteSize)} (Target: ${displayVal} ${displayUnit})`);
    } else {
      showToast(`✓ Compressed to ${formatBytes(file.currentByteSize)} (${file.currentFormat}, Target: ${targetKb}KB)`);
    }
  }

  function updateCompressChipsActiveState(targetKb, isCustom) {
    document.querySelectorAll('[data-kb]').forEach(chip => {
      const val = chip.getAttribute('data-kb');
      if (isCustom && val === 'custom') {
        chip.classList.add('active');
      } else if (!isCustom && targetKb && parseInt(val, 10) === targetKb) {
        chip.classList.add('active');
      } else {
        chip.classList.remove('active');
      }
    });
  }

  function bindCompressEvents() {
    document.querySelectorAll('[data-kb]').forEach(chip => {
      chip.onclick = () => {
        const file = getActiveFile();
        if (!file) return;
        const val = chip.getAttribute('data-kb');

        if (val === 'custom') {
          // Toggle/unselect if custom is already active
          if (file.isCustomKb) {
            if (state.applyAllCompress && state.files.length > 1) {
              state.files.forEach(f => {
                if (f) {
                  f.isCustomKb = false;
                  f.targetKb = null;
                  f.targetDisplayVal = null;
                  f.compressedQuality = null;
                  f.appliedTools.delete('compress');
                  if (f.masterSourceCanvas) {
                    f.workingCanvas = cloneCanvas(f.masterSourceCanvas);
                  }
                }
              });
            } else {
              file.isCustomKb = false;
              file.targetKb = null;
              file.targetDisplayVal = null;
              file.compressedQuality = null;
              file.appliedTools.delete('compress');
              if (file.masterSourceCanvas) {
                file.workingCanvas = cloneCanvas(file.masterSourceCanvas);
              }
            }
            state.lastSelectedCompress = null;
            updateCompressChipsActiveState(null, false);

            const sBox = document.getElementById('sidebar-custom-kb-box');
            const mBox = document.getElementById('mirror-custom-kb-box');
            if (sBox) sBox.style.display = 'none';
            if (mBox) mBox.style.display = 'none';

            measureCurrentSize(true);
            renderMultiFileTabs();
            renderDisplayCanvas();
            updateMetadataDisplay();
            showToast('✓ Custom size preset unselected');
            return;
          }

          file.isCustomKb = true;
          file.targetKb = null;
          file.compressedQuality = null;
          updateCompressChipsActiveState(null, true);

          // Show custom boxes in both sidebar and mirror
          const sBox = document.getElementById('sidebar-custom-kb-box');
          const mBox = document.getElementById('mirror-custom-kb-box');
          if (sBox) sBox.style.display = 'flex';
          if (mBox) mBox.style.display = 'flex';

          const sInput = document.getElementById('sidebar-custom-kb-input');
          const mInput = document.getElementById('mirror-custom-kb-input');
          if (chip.closest('.active-tool-mirror') && mInput) {
            mInput.focus();
          } else if (sInput) {
            sInput.focus();
          }
        } else {
          const numKb = parseInt(val, 10);
          // Toggle/unselect if clicking already active target KB preset
          if (file.targetKb === numKb && !file.isCustomKb) {
            if (state.applyAllCompress && state.files.length > 1) {
              state.files.forEach(f => {
                if (f) {
                  f.targetKb = null;
                  f.targetDisplayVal = null;
                  f.compressedQuality = null;
                  f.isCustomKb = false;
                  f.appliedTools.delete('compress');
                  if (f.masterSourceCanvas) {
                    f.workingCanvas = cloneCanvas(f.masterSourceCanvas);
                  }
                }
              });
            } else {
              file.targetKb = null;
              file.targetDisplayVal = null;
              file.compressedQuality = null;
              file.isCustomKb = false;
              file.appliedTools.delete('compress');
              if (file.masterSourceCanvas) {
                file.workingCanvas = cloneCanvas(file.masterSourceCanvas);
              }
            }
            state.lastSelectedCompress = null;
            updateCompressChipsActiveState(null, false);

            const sBox = document.getElementById('sidebar-custom-kb-box');
            const mBox = document.getElementById('mirror-custom-kb-box');
            if (sBox) sBox.style.display = 'none';
            if (mBox) mBox.style.display = 'none';

            measureCurrentSize(true);
            renderMultiFileTabs();
            renderDisplayCanvas();
            updateMetadataDisplay();
            showToast(`✓ Size preset ${numKb} KB unselected (Reverted to original)`);
            return;
          }

          file.isCustomKb = false;
          const sBox = document.getElementById('sidebar-custom-kb-box');
          const mBox = document.getElementById('mirror-custom-kb-box');
          if (sBox) sBox.style.display = 'none';
          if (mBox) mBox.style.display = 'none';

          updateCompressChipsActiveState(numKb, false);
          compressToTarget(numKb, false);
        }
      };
    });

    // Wire up all custom inputs and keep them in sync
    document.querySelectorAll('.custom-kb-sync').forEach(input => {
      input.oninput = () => {
        const val = input.value;
        document.querySelectorAll('.custom-kb-sync').forEach(other => {
          if (other !== input) other.value = val;
        });
        const file = getActiveFile();
        if (file) {
          file.targetDisplayVal = val;
          file.isCustomKb = true;
          const num = parseFloat(val);
          if (!isNaN(num) && num > 0) {
            const unit = file.targetUnit || 'KB';
            const kb = (unit === 'MB') ? Math.round(num * 1024) : Math.round(num);
            file.targetKb = kb;
            state.lastSelectedCompress = { targetKb: kb, isCustom: true, displayVal: val, displayUnit: unit };
          }
        }
      };

      input.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          executeCustomCompress();
        }
      };
    });

    // Wire up all custom unit toggle buttons (KB / MB segmented pill)
    document.querySelectorAll('.unit-toggle-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const unit = btn.getAttribute('data-unit') || 'KB';
        const file = getActiveFile();
        if (file) file.targetUnit = unit;

        document.querySelectorAll('.unit-toggle-btn').forEach(b => {
          if (b.getAttribute('data-unit') === unit) {
            b.classList.add('active');
          } else {
            b.classList.remove('active');
          }
        });

        document.querySelectorAll('.custom-unit-sync').forEach(other => {
          other.value = unit;
        });
      };
    });

    // Wire up any legacy select change if present
    document.querySelectorAll('.custom-unit-sync').forEach(sel => {
      sel.onchange = () => {
        const unit = sel.value;
        const file = getActiveFile();
        if (file) file.targetUnit = unit;
        document.querySelectorAll('.unit-toggle-btn').forEach(b => {
          if (b.getAttribute('data-unit') === unit) {
            b.classList.add('active');
          } else {
            b.classList.remove('active');
          }
        });
        document.querySelectorAll('.custom-unit-sync').forEach(other => {
          if (other !== sel) other.value = unit;
        });
      };
    });

    document.querySelectorAll('.btn-compress-trigger').forEach(btn => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        executeCustomCompress();
      };
    });
  }

  function executeCustomCompress() {
    const file = getActiveFile();
    let valStr = '';

    // 1. If active element is a custom-kb-sync input, read its current value
    if (document.activeElement && document.activeElement.classList.contains('custom-kb-sync')) {
      valStr = document.activeElement.value.trim();
    }
    // 2. Otherwise search all inputs for non-empty value
    if (!valStr) {
      const inputs = document.querySelectorAll('.custom-kb-sync');
      for (const inp of inputs) {
        if (inp.value && inp.value.trim()) {
          valStr = inp.value.trim();
          break;
        }
      }
    }
    // 3. Fallback to file's saved targetDisplayVal
    if (!valStr && file && file.targetDisplayVal) {
      valStr = String(file.targetDisplayVal);
    }

    let unit = 'KB';
    if (file && file.targetUnit) {
      unit = file.targetUnit;
    } else {
      const activeUnitBtn = document.querySelector('.unit-toggle-btn.active');
      unit = activeUnitBtn ? activeUnitBtn.getAttribute('data-unit') || 'KB' : 'KB';
    }

    const num = parseFloat(valStr);
    if (isNaN(num) || num <= 0) {
      showToast('Please enter a target size (e.g. 500 KB or 1 MB)');
      return;
    }

    let targetKb;
    if (unit === 'MB') {
      targetKb = Math.round(num * 1024);
    } else {
      targetKb = Math.round(num);
    }

    if (targetKb < 10) {
      showToast('Please enter a target size of at least 10 KB');
      return;
    }

    // Keep all custom inputs synchronized with the entered value
    document.querySelectorAll('.custom-kb-sync').forEach(inp => {
      inp.value = valStr;
    });

    if (file) {
      file.targetDisplayVal = num;
      file.targetUnit = unit;
      file.isCustomKb = true;
    }

    compressToTarget(targetKb, true, num, unit);
  }
  bindCompressEvents();

  // =========================================================================
  // UNAPPLIED CHANGES DETECTION & PREVIEW VALIDATION ENGINE
  // =========================================================================
  let currentUnappliedInfo = null;

  function getUnappliedChangesInfo() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return null;

    // 1. Check Adjust Tone unapplied preset or pending values
    if (file.activeTonePreset !== (file.appliedTonePreset || null)) {
      const pKey = file.activeTonePreset;
      const pName = (pKey && tonePresets[pKey]) ? tonePresets[pKey].name : 'Original Tone (Neutral)';
      return {
        tool: 'adjust',
        toolName: 'Adjust Tone',
        presetName: pName,
        applyBtnClass: '.apply-adjust-btn',
        applyFn: () => {
          applyAdjustments();
        }
      };
    }

    // 2. Check Crop & Ratio unapplied preset (Freedom/custom is default -> only alert for explicit presets)
    if (state.activeTool === 'crop' && file.activeRatio && file.activeRatio !== 'custom') {
      const ratioNameMap = {
        '3.5:4.5': '3.5 : 4.5 (Passport)',
        '7:2': '7 : 2 (Signature)',
        '1:1': '1 : 1 (Square)',
        '1:1.41': '1 : 1.41 (Document)'
      };
      const rName = ratioNameMap[file.activeRatio] || file.activeRatio;
      return {
        tool: 'crop',
        toolName: 'Crop & Ratio',
        presetName: rName,
        applyBtnClass: '.apply-crop-btn',
        applyFn: () => {
          applyCrop();
        }
      };
    }

    return null;
  }

  function showUnappliedAlertModal(info) {
    currentUnappliedInfo = info;
    const pill = document.getElementById('unapplied-preset-pill');
    if (pill) pill.textContent = info.presetName;
    const tName = document.getElementById('unapplied-tool-name');
    if (tName) tName.textContent = info.toolName;
    const pName = document.getElementById('unapplied-preset-name');
    if (pName) pName.textContent = info.presetName;

    if (unappliedAlertBackdrop) {
      unappliedAlertBackdrop.style.display = 'flex';
      unappliedAlertBackdrop.setAttribute('aria-hidden', 'false');
    }

    showToast(`⚠️ Please apply ${info.presetName} to preview!`);
  }

  function closeUnappliedAlertModal() {
    if (unappliedAlertBackdrop) {
      unappliedAlertBackdrop.style.display = 'none';
      unappliedAlertBackdrop.setAttribute('aria-hidden', 'true');
    }
  }

  function cancelUnappliedAlert() {
    const info = currentUnappliedInfo;
    closeUnappliedAlertModal();
    currentUnappliedInfo = null;

    if (info && info.applyBtnClass) {
      // Glow and pulse the tool's apply button on the workspace to guide the user
      document.querySelectorAll(info.applyBtnClass).forEach(btn => {
        btn.classList.remove('btn-pulse-highlight');
        void btn.offsetWidth;
        btn.classList.add('btn-pulse-highlight');
      });
    }
  }

  if (btnUnappliedCancel) btnUnappliedCancel.onclick = cancelUnappliedAlert;
  if (btnCloseUnappliedModal) btnCloseUnappliedModal.onclick = cancelUnappliedAlert;
  if (unappliedAlertBackdrop) {
    unappliedAlertBackdrop.onclick = (e) => {
      if (e.target === unappliedAlertBackdrop) {
        cancelUnappliedAlert();
      }
    };
  }

  if (btnUnappliedApply) {
    btnUnappliedApply.onclick = () => {
      if (currentUnappliedInfo && typeof currentUnappliedInfo.applyFn === 'function') {
        const info = currentUnappliedInfo;
        currentUnappliedInfo.applyFn();
        closeUnappliedAlertModal();
        currentUnappliedInfo = null;

        // Open Document Preview Modal directly with the applied result!
        setTimeout(() => {
          openDocumentPreviewModal();
        }, 50);
      } else {
        closeUnappliedAlertModal();
        openDocumentPreviewModal();
      }
    };
  }

  function handlePreviewRequest() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('Please upload a file to preview');
      return;
    }

    const unapplied = getUnappliedChangesInfo();
    if (unapplied) {
      showUnappliedAlertModal(unapplied);
      return;
    }

    openDocumentPreviewModal();
  }

  // =========================================================================
  // DOCUMENT PREVIEW & INSPECTION ENGINE
  // (Fullscreen modal & clean final output inspector)
  // =========================================================================

  // 1. Keyboard Shortcut for Document Preview Modal ('P' key, Arrows & Escape)
  window.addEventListener('keydown', (e) => {
    const tag = document.activeElement ? document.activeElement.tagName : '';
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;

    const isPreviewOpen = previewModalBackdrop && previewModalBackdrop.style.display !== 'none';

    // Slide between documents inside Preview Modal using Arrow keys!
    if (isPreviewOpen && state.files.length > 1) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        slidePreviewDocument(1);
        return;
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        slidePreviewDocument(-1);
        return;
      }
    }

    // Toggle Before / After Quality Inspection ('C' key)
    if (isPreviewOpen && e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      toggleComparingOriginal();
      return;
    }

    // Command Palette Trigger: Ctrl+K or Cmd+K or '/' (Only active if component is present in DOM)
    const paletteBackdropEl = document.getElementById('command-palette-backdrop');
    if (paletteBackdropEl && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      toggleCommandPalette();
      return;
    }

    if (paletteBackdropEl && e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) && !isPreviewOpen) {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    if (isPreviewOpen && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      const modalDlBtn = document.getElementById('btn-preview-modal-download');
      if (modalDlBtn) modalDlBtn.click();
      else triggerDownload();
      return;
    }

    if (e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none') {
        closeUnappliedAlertModal();
      } else if (previewModalBackdrop && previewModalBackdrop.style.display !== 'none') {
        closeDocumentPreviewModal();
      } else {
        handlePreviewRequest();
      }
    } else if (e.key === 'Escape') {
      const paletteBackdrop = document.getElementById('command-palette-backdrop');
      if (paletteBackdrop && paletteBackdrop.style.display !== 'none') {
        closeCommandPalette();
      } else if (nameDateModalBackdrop && nameDateModalBackdrop.style.display !== 'none') {
        closeNameDateModal();
      } else if (unappliedAlertBackdrop && unappliedAlertBackdrop.style.display !== 'none') {
        cancelUnappliedAlert();
      } else if (previewModalBackdrop && previewModalBackdrop.style.display !== 'none') {
        closeDocumentPreviewModal();
      }
    }
  });

  // 2. Document Preview Modal (Clean Final Output Inspection, Multi-Document Slider & Smooth Pan/Zoom Engine)
  let modalZoomScale = 1.0;
  let modalPanX = 0;
  let modalPanY = 0;
  let isModalPanning = false;
  let panStartX = 0;
  let panStartY = 0;
  let panStartModalX = 0;
  let panStartModalY = 0;

  function updateModalDocumentInfo() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;

    if (previewModalFileName) previewModalFileName.textContent = file.name;
    if (modalSpecFormat) modalSpecFormat.textContent = file.currentFormat;
    if (modalSpecDims) modalSpecDims.textContent = `${file.workingCanvas.width} × ${file.workingCanvas.height} px`;
    if (modalSpecSize) modalSpecSize.textContent = formatBytes(file.currentByteSize);

    if (modalDocCounter && modalDocCounterText) {
      if (state.files.length > 1) {
        modalDocCounter.style.display = 'inline-flex';
        modalDocCounterText.textContent = `${state.activeFileIndex + 1} / ${state.files.length}`;
      } else {
        modalDocCounter.style.display = 'none';
      }
    }

    if (modalBtnPrevDoc) {
      modalBtnPrevDoc.style.display = state.files.length > 1 ? 'inline-flex' : 'none';
      modalBtnPrevDoc.disabled = state.activeFileIndex <= 0;
      modalBtnPrevDoc.title = state.activeFileIndex > 0 ? `Previous: ${state.files[state.activeFileIndex - 1]?.name || 'Document'} (← Left Arrow / Swipe Right)` : 'First document';
    }
    if (modalBtnNextDoc) {
      modalBtnNextDoc.style.display = state.files.length > 1 ? 'inline-flex' : 'none';
      modalBtnNextDoc.disabled = state.activeFileIndex >= state.files.length - 1;
      modalBtnNextDoc.title = state.activeFileIndex < state.files.length - 1 ? `Next: ${state.files[state.activeFileIndex + 1]?.name || 'Document'} (→ Right Arrow / Swipe Left)` : 'Last document';
    }
  }

  function updateModalZoom(isDragging = false) {
    if (previewZoomLevel) {
      previewZoomLevel.textContent = `${Math.round(modalZoomScale * 100)}%`;
    }
    if (modalCanvasPanWrap) {
      if (modalZoomScale <= 1.0) {
        modalPanX = 0;
        modalPanY = 0;
      }
      if (isDragging) {
        modalCanvasPanWrap.classList.add('is-panning');
      } else {
        modalCanvasPanWrap.classList.remove('is-panning');
      }
      modalCanvasPanWrap.style.transform = `translate3d(${modalPanX}px, ${modalPanY}px, 0px) scale(${modalZoomScale})`;
    }
    if (modalStageWrapper) {
      if (modalZoomScale > 1.0) {
        modalStageWrapper.style.cursor = isModalPanning ? 'grabbing' : 'grab';
      } else {
        modalStageWrapper.style.cursor = 'default';
      }
    }
  }

  function resetModalZoomAndPan() {
    modalZoomScale = 1.0;
    modalPanX = 0;
    modalPanY = 0;
    updateModalZoom(false);
  }

  function slidePreviewDocument(direction) {
    if (!previewModalBackdrop || previewModalBackdrop.style.display === 'none') return;
    if (state.files.length <= 1) return;

    const newIndex = state.activeFileIndex + direction;
    if (newIndex < 0 || newIndex >= state.files.length) {
      return;
    }

    state.activeFileIndex = newIndex;
    const file = getActiveFile();

    modalPanX = 0;
    modalPanY = 0;
    modalZoomScale = 1.0;
    updateModalZoom(false);

    if (modalCanvasPanWrap) {
      modalCanvasPanWrap.classList.remove('slide-in-right', 'slide-in-left');
      void modalCanvasPanWrap.offsetWidth; // DOM reflow to restart animation
      modalCanvasPanWrap.classList.add(direction > 0 ? 'slide-in-right' : 'slide-in-left');
    }

    renderModalFinalCanvas(file);
    updateModalDocumentInfo();

    // Synchronize workspace background state
    renderMultiFileTabs();
    renderDisplayCanvas();
    updateMetadataDisplay();
  }

  let previewZoomToastTimer = null;

  function showPreviewZoomToast() {
    if (!previewZoomToast) return;
    if (previewZoomToastTimer) {
      clearTimeout(previewZoomToastTimer);
      previewZoomToastTimer = null;
    }

    previewZoomToast.classList.remove('fade-out');
    previewZoomToast.style.display = 'inline-flex';
    void previewZoomToast.offsetWidth; // DOM reflow to replay smooth pop-in animation

    previewZoomToastTimer = setTimeout(() => {
      previewZoomToast.classList.add('fade-out');
      previewZoomToastTimer = setTimeout(() => {
        previewZoomToast.style.display = 'none';
        previewZoomToast.classList.remove('fade-out');
        previewZoomToastTimer = null;
      }, 400);
    }, 2400);
  }

  function hidePreviewZoomToast() {
    if (previewZoomToastTimer) {
      clearTimeout(previewZoomToastTimer);
      previewZoomToastTimer = null;
    }
    if (previewZoomToast) {
      previewZoomToast.style.display = 'none';
      previewZoomToast.classList.remove('fade-out');
    }
  }

  function openDocumentPreviewModal() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('Please upload a file to preview');
      return;
    }

    resetModalZoomAndPan();

    if (modalCanvasPanWrap) {
      modalCanvasPanWrap.classList.remove('slide-in-right', 'slide-in-left');
    }

    if (previewModalBackdrop) {
      previewModalBackdrop.style.display = 'flex';
      previewModalBackdrop.setAttribute('aria-hidden', 'false');
    }

    renderModalFinalCanvas(file);
    updateModalDocumentInfo();
    showPreviewZoomToast();
  }

  function closeDocumentPreviewModal() {
    if (previewModalBackdrop) {
      previewModalBackdrop.style.display = 'none';
      previewModalBackdrop.setAttribute('aria-hidden', 'true');
    }
    hidePreviewZoomToast();
    resetModalZoomAndPan();
  }

  function renderModalFinalCanvas(file) {
    if (!modalFinalCanvas || !file || !file.workingCanvas) return;
    modalFinalCanvas.width = file.workingCanvas.width;
    modalFinalCanvas.height = file.workingCanvas.height;
    const ctx = modalFinalCanvas.getContext('2d');
    ctx.clearRect(0, 0, modalFinalCanvas.width, modalFinalCanvas.height);
    ctx.drawImage(file.workingCanvas, 0, 0);
  }

  // Modal Zoom controls
  if (btnPreviewZoomIn) {
    btnPreviewZoomIn.onclick = () => {
      modalZoomScale = Math.min(4.0, Math.round((modalZoomScale + 0.25) * 100) / 100);
      updateModalZoom(false);
    };
  }
  if (btnPreviewZoomOut) {
    btnPreviewZoomOut.onclick = () => {
      modalZoomScale = Math.max(0.4, Math.round((modalZoomScale - 0.25) * 100) / 100);
      if (modalZoomScale <= 1.0) {
        modalPanX = 0;
        modalPanY = 0;
      }
      updateModalZoom(false);
    };
  }
  if (previewZoomLevel) {
    previewZoomLevel.onclick = () => {
      resetModalZoomAndPan();
    };
  }
  if (btnPreviewZoomFit) {
    btnPreviewZoomFit.onclick = () => {
      resetModalZoomAndPan();
    };
  }
  if (btnPreviewZoom100) {
    btnPreviewZoom100.onclick = () => {
      resetModalZoomAndPan();
    };
  }

  // Mouse & Touch Pan and Zoom in Preview Modal
  if (modalStageWrapper) {
    // Mouse Pan Drag
    modalStageWrapper.addEventListener('mousedown', (e) => {
      if (!previewModalBackdrop || previewModalBackdrop.style.display === 'none') return;
      if (e.target.closest('button')) return;

      if (modalZoomScale > 1.0) {
        isModalPanning = true;
        panStartX = e.clientX;
        panStartY = e.clientY;
        panStartModalX = modalPanX;
        panStartModalY = modalPanY;
        updateModalZoom(true);
        e.preventDefault();
      }
    });

    window.addEventListener('mousemove', (e) => {
      if (!isModalPanning) return;
      const dx = e.clientX - panStartX;
      const dy = e.clientY - panStartY;
      modalPanX = panStartModalX + dx;
      modalPanY = panStartModalY + dy;
      updateModalZoom(true);
    });

    window.addEventListener('mouseup', () => {
      if (isModalPanning) {
        isModalPanning = false;
        updateModalZoom(false);
      }
    });

    // Mouse wheel zoom in modal
    modalStageWrapper.addEventListener('wheel', (e) => {
      if (previewModalBackdrop && previewModalBackdrop.style.display !== 'none') {
        e.preventDefault();
        if (e.deltaY < 0) {
          modalZoomScale = Math.min(4.0, Math.round((modalZoomScale + 0.15) * 100) / 100);
        } else {
          modalZoomScale = Math.max(0.4, Math.round((modalZoomScale - 0.15) * 100) / 100);
        }
        if (modalZoomScale <= 1.0) {
          modalPanX = 0;
          modalPanY = 0;
        }
        updateModalZoom(false);
      }
    }, { passive: false });

    // Touch Handling (Pinch to Zoom, 1-finger Pan when zoomed, 1-finger Swipe to slide when zoom <= 1.05)
    let initialTouchDist = 0;
    let initialZoom = modalZoomScale;
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let touchPanStartX = 0;
    let touchPanStartY = 0;
    let isTouchPanning = false;

    modalStageWrapper.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
        touchStartTime = Date.now();
        touchPanStartX = modalPanX;
        touchPanStartY = modalPanY;
        if (modalZoomScale > 1.05) {
          isTouchPanning = true;
        }
      } else if (e.touches.length === 2) {
        isTouchPanning = false;
        initialTouchDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        initialZoom = modalZoomScale;
      }
    }, { passive: true });

    modalStageWrapper.addEventListener('touchmove', (e) => {
      if (e.touches.length === 2 && initialTouchDist > 0) {
        e.preventDefault();
        const currentDist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY
        );
        const scaleChange = currentDist / initialTouchDist;
        modalZoomScale = Math.min(4.0, Math.max(0.4, Math.round(initialZoom * scaleChange * 100) / 100));
        if (modalZoomScale <= 1.0) {
          modalPanX = 0;
          modalPanY = 0;
        }
        updateModalZoom(false);
      } else if (e.touches.length === 1 && modalZoomScale > 1.05) {
        e.preventDefault();
        const dx = e.touches[0].clientX - touchStartX;
        const dy = e.touches[0].clientY - touchStartY;
        modalPanX = touchPanStartX + dx;
        modalPanY = touchPanStartY + dy;
        updateModalZoom(true);
      }
    }, { passive: false });

    modalStageWrapper.addEventListener('touchend', (e) => {
      if (e.touches.length < 2) {
        initialTouchDist = 0;
      }
      if (isTouchPanning) {
        isTouchPanning = false;
        updateModalZoom(false);
      }
      if (e.changedTouches.length === 1 && modalZoomScale <= 1.05) {
        const diffX = e.changedTouches[0].clientX - touchStartX;
        const diffY = e.changedTouches[0].clientY - touchStartY;
        const elapsed = Date.now() - touchStartTime;

        // Horizontal swipe gesture (distance > 40px, fast swipe < 600ms, more horizontal than vertical)
        if (elapsed < 600 && Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY) * 1.3) {
          if (diffX < 0) {
            // Swipe Left -> Next Document
            slidePreviewDocument(1);
          } else {
            // Swipe Right -> Previous Document
            slidePreviewDocument(-1);
          }
        }
      }
    }, { passive: true });
  }

  // Direct Document Printing Engine
  function printActiveDocument() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) {
      showToast('⚠️ No document available to print');
      return;
    }

    try {
      const dataUrl = file.workingCanvas.toDataURL('image/jpeg', 0.98);
      const printWin = window.open('', '_blank');
      if (!printWin) {
        showToast('⚠️ Pop-up blocked! Please allow pop-ups to print directly.');
        return;
      }
      const pageTitle = (file.name || 'Document').replace(/\.[^/.]+$/, '');
      printWin.document.open();
      printWin.document.write(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8">
          <title>${pageTitle} — Print</title>
          <style>
            @page { margin: 0; size: auto; }
            * { margin: 0; padding: 0; box-sizing: border-box; }
            html, body { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #fff; }
            img { max-width: 100%; max-height: 100%; object-fit: contain; display: block; margin: auto; }
          </style>
        </head>
        <body>
          <img src="${dataUrl}" alt="${pageTitle}" onload="setTimeout(function(){ window.focus(); window.print(); window.close(); }, 250);" />
        </body>
        </html>
      `);
      printWin.document.close();
      showToast('🖨️ Opening print window...');
    } catch (err) {
      console.error('Direct print failed, using fallback:', err);
      window.print();
    }
  }

  // Modal triggers & actions
  if (modalBtnPrevDoc) {
    modalBtnPrevDoc.onclick = (e) => {
      e.stopPropagation();
      slidePreviewDocument(-1);
    };
  }
  if (modalBtnNextDoc) {
    modalBtnNextDoc.onclick = (e) => {
      e.stopPropagation();
      slidePreviewDocument(1);
    };
  }
  if (btnOpenPreviewModal) {
    btnOpenPreviewModal.onclick = (e) => {
      e.stopPropagation();
      handlePreviewRequest();
    };
  }
  if (btnMetaPreview) {
    btnMetaPreview.onclick = (e) => {
      e.stopPropagation();
      handlePreviewRequest();
    };
  }
  if (btnClosePreviewModal) btnClosePreviewModal.onclick = closeDocumentPreviewModal;
  if (btnPreviewModalBack) btnPreviewModalBack.onclick = closeDocumentPreviewModal;
  if (btnPreviewModalPrint) btnPreviewModalPrint.onclick = printActiveDocument;
  if (previewModalBackdrop) {
    previewModalBackdrop.onclick = (e) => {
      if (e.target === previewModalBackdrop) {
        closeDocumentPreviewModal();
      }
    };
  }
  if (btnPreviewModalDownload) {
    btnPreviewModalDownload.onclick = () => {
      triggerDownload();
    };
  }

  // =========================================================================
  // DOWNLOAD DISPATCHER & BATCH DOWNLOAD ENGINES (100% Client-Side & Fast)
  // =========================================================================
  function getFileBinaryData(file) {
    if (!file || !file.workingCanvas) return null;
    const format = file.currentFormat || 'JPG';
    const canvas = file.workingCanvas;
    const w = canvas.width;
    const h = canvas.height;
    const isCompressed = Boolean(file.appliedTools && file.appliedTools.has('compress') && file.compressedQuality != null);
    const quality = isCompressed ? file.compressedQuality : 0.92;

    let ext = 'jpg';
    let mime = 'image/jpeg';
    if (format === 'PNG') { ext = 'png'; mime = 'image/png'; }
    else if (format === 'WEBP') { ext = 'webp'; mime = 'image/webp'; }
    else if (format === 'PDF') { ext = 'pdf'; mime = 'application/pdf'; }

    if (format === 'PDF') {
      try {
        if (window.jspdf && window.jspdf.jsPDF) {
          const { jsPDF } = window.jspdf;
          const orientation = w >= h ? 'l' : 'p';
          const doc = new jsPDF({
            orientation: orientation,
            unit: 'px',
            format: [w, h]
          });
          const pdfQuality = isCompressed ? file.compressedQuality : 0.95;
          const imgData = canvas.toDataURL('image/jpeg', pdfQuality);
          doc.addImage(imgData, 'JPEG', 0, 0, w, h);
          const pdfDataUri = doc.output('datauristring');
          const pdfBase64 = pdfDataUri.split(',')[1];
          return {
            base64: pdfBase64,
            ext: 'pdf',
            mime: 'application/pdf'
          };
        }
      } catch (e) {
        console.warn('PDF export in zip failed, falling back to JPG:', e);
        ext = 'jpg';
        mime = 'image/jpeg';
      }
    }

    try {
      const dUrl = canvas.toDataURL(mime, (ext === 'png' ? undefined : quality));
      const b64 = dUrl.split(',')[1];
      return {
        base64: b64,
        ext: ext,
        mime: mime
      };
    } catch (e) {
      console.error('Failed to get file data:', e);
      return null;
    }
  }

  function triggerDownload() {
    const file = getActiveFile();
    if (!file || !file.workingCanvas) return;

    const rawName = (file.name || 'document').trim().replace(/\.[^/.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
    const baseName = rawName || 'document';
    const format = file.currentFormat || 'JPG';
    const isCompressed = Boolean(file.appliedTools && file.appliedTools.has('compress') && file.compressedQuality != null);
    const quality = isCompressed ? file.compressedQuality : 0.92;

    if (format === 'PDF') {
      if (window.jspdf && window.jspdf.jsPDF) {
        const { jsPDF } = window.jspdf;
        const w = file.workingCanvas.width;
        const h = file.workingCanvas.height;
        const orientation = w >= h ? 'l' : 'p';
        
        const doc = new jsPDF({
          orientation: orientation,
          unit: 'px',
          format: [w, h]
        });

        const pdfQuality = isCompressed ? file.compressedQuality : 0.95;
        const imgData = file.workingCanvas.toDataURL('image/jpeg', pdfQuality);
        doc.addImage(imgData, 'JPEG', 0, 0, w, h);
        doc.save(`${baseName}.pdf`);
        showToast(`✓ Downloaded as PDF (${formatBytes(file.currentByteSize)})`);
      } else {
        downloadCanvasAsFile(file.workingCanvas, 'image/jpeg', `${baseName}.jpg`, quality);
      }
    } else if (format === 'PNG') {
      downloadCanvasAsFile(file.workingCanvas, 'image/png', `${baseName}.png`);
    } else if (format === 'WEBP') {
      downloadCanvasAsFile(file.workingCanvas, 'image/webp', `${baseName}.webp`, quality);
    } else {
      // JPG
      downloadCanvasAsFile(file.workingCanvas, 'image/jpeg', `${baseName}.jpg`, quality);
    }
  }

  function downloadCanvasAsBlobFile(canvas, mimeType, filename, quality = 0.92) {
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, mimeType, quality);
    } else {
      const dataUrl = canvas.toDataURL(mimeType, quality);
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  }

  function downloadCanvasAsFile(canvas, mimeType, filename, quality = 0.92) {
    const file = getActiveFile();
    const sizeStr = (file && file.currentByteSize) ? ` (${formatBytes(file.currentByteSize)})` : '';
    downloadCanvasAsBlobFile(canvas, mimeType, filename, quality);
    showToast(`✓ Downloaded ${filename}${sizeStr}`);
  }

  async function downloadAllFilesZip() {
    if (!state.files || state.files.length === 0) {
      showToast('No files available to download');
      return;
    }

    if (state.files.length === 1) {
      triggerDownload();
      return;
    }

    showToast(`⚡ Packaging ${state.files.length} documents into ZIP...`);

    // Ensure JSZip is available (loaded via CDN or dynamic injection)
    let JSZipClass = window.JSZip;
    if (!JSZipClass) {
      try {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
          s.onload = resolve;
          s.onerror = reject;
          document.head.appendChild(s);
        });
        JSZipClass = window.JSZip;
      } catch (e) {
        console.warn('Could not dynamically load JSZip from CDN:', e);
      }
    }

    if (!JSZipClass) {
      showToast('⚠️ ZIP engine unavailable, downloading separately...');
      await downloadAllFilesSeparately();
      return;
    }

    try {
      const zip = new JSZipClass();
      const usedNames = new Set();
      let addedCount = 0;

      for (let i = 0; i < state.files.length; i++) {
        const file = state.files[i];
        if (!file || !file.workingCanvas) continue;

        let rawName = (file.name || `document_${i + 1}`).trim().replace(/\.[^/.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
        if (!rawName) rawName = `document_${i + 1}`;

        const fileData = getFileBinaryData(file);
        if (!fileData || !fileData.base64) continue;

        let finalName = `${rawName}.${fileData.ext}`;
        let count = 1;
        while (usedNames.has(finalName.toLowerCase())) {
          finalName = `${rawName}_${count}.${fileData.ext}`;
          count++;
        }
        usedNames.add(finalName.toLowerCase());

        zip.file(finalName, fileData.base64, { base64: true });
        addedCount++;
      }

      if (addedCount === 0) {
        showToast('⚠️ No files available to package');
        return;
      }

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 }
      });

      const zipUrl = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = zipUrl;
      link.download = `ReadyToUpload_All_Documents.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(zipUrl), 10000);

      showToast(`✓ Downloaded all ${addedCount} files in ReadyToUpload_All_Documents.zip!`);
    } catch (err) {
      console.error('Error generating ZIP:', err);
      showToast('⚠️ ZIP creation error, downloading separately...');
      await downloadAllFilesSeparately();
    }
  }

  async function downloadAllFilesSeparately() {
    if (!state.files || state.files.length === 0) {
      showToast('No files available to download');
      return;
    }

    const total = state.files.length;
    if (total === 1) {
      triggerDownload();
      return;
    }

    showToast(`⚡ Starting separate download for ${total} files...`);
    const usedNames = new Set();

    for (let i = 0; i < total; i++) {
      const file = state.files[i];
      if (!file || !file.workingCanvas) continue;

      let rawName = (file.name || `document_${i + 1}`).trim().replace(/\.[^/.]+$/, '').replace(/[\\/:*?"<>|]/g, '_');
      if (!rawName) rawName = `document_${i + 1}`;
      const format = file.currentFormat || 'JPG';
      let ext = format.toLowerCase();
      let finalName = `${rawName}.${ext}`;
      let count = 1;
      while (usedNames.has(finalName.toLowerCase())) {
        finalName = `${rawName}_${count}.${ext}`;
        count++;
      }
      usedNames.add(finalName.toLowerCase());

      showToast(`⚡ Downloading ${i + 1} of ${total}: "${finalName}"...`);

      const isCompressed = Boolean(file.appliedTools && file.appliedTools.has('compress') && file.compressedQuality != null);
      const quality = isCompressed ? file.compressedQuality : 0.92;

      if (format === 'PDF' && window.jspdf && window.jspdf.jsPDF) {
        const { jsPDF } = window.jspdf;
        const w = file.workingCanvas.width;
        const h = file.workingCanvas.height;
        const orientation = w >= h ? 'l' : 'p';
        const doc = new jsPDF({ orientation, unit: 'px', format: [w, h] });
        const pdfQuality = isCompressed ? file.compressedQuality : 0.95;
        const imgData = file.workingCanvas.toDataURL('image/jpeg', pdfQuality);
        doc.addImage(imgData, 'JPEG', 0, 0, w, h);
        doc.save(finalName);
      } else {
        let mime = 'image/jpeg';
        if (format === 'PNG') mime = 'image/png';
        else if (format === 'WEBP') mime = 'image/webp';
        const dUrl = file.workingCanvas.toDataURL(mime, (format === 'PNG' ? undefined : quality));
        const link = document.createElement('a');
        link.href = dUrl;
        link.download = finalName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      if (i < total - 1) {
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }

    showToast(`✓ All ${total} files downloaded separately!`);
  }

  function bindGlobalButtons() {
    document.querySelectorAll('.global-download-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        triggerDownload();
      };
    });

    if (mainDownloadAllBtn) {
      mainDownloadAllBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleDownloadAllPopover();
      };
    }

    document.querySelectorAll('.dl-choice-btn').forEach(btn => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const mode = btn.getAttribute('data-dl-mode');
        toggleDownloadAllPopover(false);
        if (mode === 'separate') {
          downloadAllFilesSeparately();
        } else {
          downloadAllFilesZip();
        }
      };
    });
  }
  bindGlobalButtons();
  bindCanvasInteractiveControls();

  // Close Download All popover on outside click
  window.addEventListener('click', (e) => {
    if (downloadAllPopover && downloadAllPopover.style.display !== 'none') {
      if (!downloadAllPopover.contains(e.target) && e.target !== mainDownloadAllBtn && !mainDownloadAllBtn?.contains(e.target)) {
        toggleDownloadAllPopover(false);
      }
    }
  });

  // =========================================================================
  // CUSTOM SELF-CONTAINED TOAST NOTIFICATION ENGINE (100% Client-Safe & Bulletproof)
  // =========================================================================
  let toastTimer = null;

  function showToast(message, duration = 2500) {
    if (!message) return;

    let toastEl = document.getElementById('toast-notification');
    let toastMsgEl = document.getElementById('toast-message');

    // Auto-create toast container in DOM if missing
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.id = 'toast-notification';
      toastEl.className = 'toast-notification';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');

      const iconSpan = document.createElement('span');
      iconSpan.className = 'toast-icon';
      iconSpan.id = 'toast-icon';
      iconSpan.textContent = '✓';

      toastMsgEl = document.createElement('span');
      toastMsgEl.className = 'toast-message';
      toastMsgEl.id = 'toast-message';

      toastEl.appendChild(iconSpan);
      toastEl.appendChild(toastMsgEl);
      document.body.appendChild(toastEl);
    }

    // Determine icon based on message content
    const iconEl = toastEl.querySelector('.toast-icon') || document.getElementById('toast-icon');
    if (iconEl) {
      if (message.includes('⚠️') || message.toLowerCase().includes('error') || message.toLowerCase().includes('fail') || message.toLowerCase().includes('skip')) {
        iconEl.textContent = '⚠️';
      } else if (message.includes('⚡') || message.toLowerCase().includes('loading') || message.toLowerCase().includes('packaging') || message.toLowerCase().includes('compressing')) {
        iconEl.textContent = '⚡';
      } else if (message.includes('↩') || message.includes('⟲')) {
        iconEl.textContent = '↩';
      } else if (message.includes('✓')) {
        iconEl.textContent = '✓';
      } else {
        iconEl.textContent = 'ℹ';
      }
    }

    // Clean up icon characters from message if already shown in icon badge
    let cleanMessage = String(message);
    if (cleanMessage.startsWith('✓ ') || cleanMessage.startsWith('⚠️ ') || cleanMessage.startsWith('⚡ ') || cleanMessage.startsWith('⟲ ') || cleanMessage.startsWith('↩ ') || cleanMessage.startsWith('🖨️ ')) {
      cleanMessage = cleanMessage.replace(/^[✓⚠️⚡⟲↩🖨️]+\s*/, '');
    }

    if (toastMsgEl) {
      toastMsgEl.textContent = cleanMessage;
    } else {
      toastEl.textContent = cleanMessage;
    }

    toastEl.classList.remove('show');
    void toastEl.offsetWidth; // Trigger DOM reflow for smooth animation
    toastEl.classList.add('show');

    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }

    toastTimer = setTimeout(() => {
      if (toastEl) {
        toastEl.classList.remove('show');
      }
      toastTimer = null;
    }, duration);
  }

  // Dedicated hoisted function and global aliases for toast notifications
  function toast(message, duration) {
    return showToast(message, duration);
  }
  window.showToast = showToast;
  window.toast = showToast;

  // =========================================================================
  // PAGE NAVIGATION (Home, How It Works, About Us, FAQ)
  // =========================================================================
  // Check if current page is a programmatic landing page or sub-tool page
  const isLandingPresetPage = document.body.hasAttribute('data-preset');

  function navigateToView(viewName) {
    const validViews = ['home', 'how', 'about', 'faq'];
    if (!validViews.includes(viewName)) viewName = 'home';

    // If on a programmatic landing page, route cleanly to index.html or index.html#viewName
    if (isLandingPresetPage) {
      if (viewName === 'home') {
        window.location.href = 'index.html';
      } else {
        window.location.href = `index.html#${viewName}`;
      }
      return;
    }

    // On index.html: switch views dynamically in-place
    switchPageView(viewName);
    try {
      if (viewName === 'home') {
        if (window.location.hash) {
          history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      } else {
        window.location.hash = viewName;
      }
    } catch (e) {}
  }

  function switchPageView(viewName) {
    const validViews = ['home', 'how', 'about', 'faq'];
    if (!validViews.includes(viewName)) viewName = 'home';

    // Dismiss sidebar when switching pages
    closeToolsSidebar();

    // Toggle active classes on header nav links
    document.querySelectorAll('.nav-link-btn').forEach(btn => {
      if (btn.getAttribute('data-nav') === viewName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Toggle active classes on footer nav links
    document.querySelectorAll('.footer-nav-btn').forEach(btn => {
      if (btn.getAttribute('data-nav') === viewName) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Hide all views and show target view
    validViews.forEach(v => {
      const el = document.getElementById(`view-${v}`);
      if (el) {
        if (v === viewName) {
          el.style.display = (v === 'home' ? 'flex' : 'block');
        } else {
          el.style.display = 'none';
        }
      }
    });

    // If switching back to home, re-render display canvas if a file is loaded
    if (viewName === 'home') {
      const file = getActiveFile();
      if (file && file.workingCanvas) {
        renderDisplayCanvas();
      }
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Bind all nav links (Header, Footer, and CTA jump buttons)
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.onclick = (e) => {
      e.preventDefault();
      const targetView = btn.getAttribute('data-nav');
      navigateToView(targetView);
    };
  });

  // Bind Header Logo & Footer Brand click to return home
  const logoGroup = document.querySelector('.header-logo-group');
  if (logoGroup) {
    logoGroup.setAttribute('role', 'link');
    logoGroup.setAttribute('tabindex', '0');
    logoGroup.setAttribute('aria-label', 'Ready To Upload Homepage');
    logoGroup.addEventListener('click', (e) => {
      e.preventDefault();
      navigateToView('home');
    });
    logoGroup.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateToView('home');
      }
    });
  }

  const footerBrand = document.querySelector('.footer-brand');
  if (footerBrand) {
    footerBrand.setAttribute('role', 'link');
    footerBrand.setAttribute('tabindex', '0');
    footerBrand.setAttribute('aria-label', 'Ready To Upload Homepage');
    footerBrand.addEventListener('click', (e) => {
      e.preventDefault();
      navigateToView('home');
    });
    footerBrand.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        navigateToView('home');
      }
    });
  }

  // Hash-based routing on load and hash change for index.html
  function handleHashRoute() {
    if (isLandingPresetPage) return;
    const rawHash = (window.location.hash || '').replace('#', '').trim().toLowerCase();
    if (['how', 'about', 'faq'].includes(rawHash)) {
      switchPageView(rawHash);
    } else if (rawHash === 'home') {
      switchPageView('home');
    }
  }

  window.addEventListener('hashchange', handleHashRoute);
  // Check hash on initial load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', handleHashRoute);
  } else {
    handleHashRoute();
  }

  document.querySelectorAll('.nav-jump-home').forEach(btn => {
    btn.onclick = (e) => {
      e.preventDefault();
      navigateToView('home');
      if (state.files.length === 0 && !isLandingPresetPage) {
        triggerUploadDialog();
      }
    };
  });

  // Interactive How-It-Works Pipeline Stepper & Card Action Buttons
  const pipelineTabs = document.querySelectorAll('.pipeline-step-tab');
  const howStepCards = document.querySelectorAll('#view-how .step-card');

  function setActiveStep(index) {
    pipelineTabs.forEach((tab, i) => {
      tab.classList.toggle('active', i === index);
    });
    howStepCards.forEach((card, i) => {
      card.classList.toggle('active-step', i === index);
    });
  }

  pipelineTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      setActiveStep(index);
    });
  });

  howStepCards.forEach((card, index) => {
    card.addEventListener('mouseenter', () => {
      setActiveStep(index);
    });
    card.addEventListener('click', () => {
      setActiveStep(index);
    });
  });

  document.querySelectorAll('[data-step-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.getAttribute('data-step-action');
      if (isLandingPresetPage) {
        navigateToView('home');
        return;
      }
      switchPageView('home');
      if (action === 'upload') {
        if (state.files.length === 0) triggerUploadDialog();
      } else {
        openTool(action);
        if (state.files.length === 0) {
          showToast(`Opened ${action} tool. Upload a file to start!`);
        }
      }
    });
  });

  // Interactive About Us Category Stepper & Action Buttons
  const aboutTabs = document.querySelectorAll('.about-tab-btn');
  const aboutCards = document.querySelectorAll('#view-about .about-card');

  function setActiveAbout(index) {
    aboutTabs.forEach((tab, i) => {
      tab.classList.toggle('active', i === index);
    });
    aboutCards.forEach((card, i) => {
      card.classList.toggle('active-about', i === index);
    });
  }

  aboutTabs.forEach((tab, index) => {
    tab.addEventListener('click', () => {
      setActiveAbout(index);
    });
  });

  aboutCards.forEach((card, index) => {
    card.addEventListener('mouseenter', () => {
      setActiveAbout(index);
    });
    card.addEventListener('click', () => {
      setActiveAbout(index);
    });
  });

  document.querySelectorAll('[data-about-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.getAttribute('data-about-action');
      if (action === 'home') {
        navigateToView('home');
        if (state.files.length === 0 && !isLandingPresetPage) triggerUploadDialog();
      } else if (action === 'how') {
        navigateToView('how');
      }
    });
  });

  // Interactive FAQ Category Filtering & Accordion
  const faqFilterBtns = document.querySelectorAll('.faq-filter-btn');
  const faqItems = document.querySelectorAll('.faq-item-acc');

  faqFilterBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      faqFilterBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      const filter = btn.getAttribute('data-faq-filter');
      faqItems.forEach(item => {
        if (filter === 'all' || item.getAttribute('data-faq-cat') === filter) {
          item.style.display = 'block';
        } else {
          item.style.display = 'none';
        }
      });
    });
  });

  faqItems.forEach(item => {
    const header = item.querySelector('.faq-acc-header');
    if (header) {
      header.addEventListener('click', () => {
        const isOpen = item.classList.contains('open');
        item.classList.toggle('open', !isOpen);
      });
    }
  });

  document.querySelectorAll('[data-faq-action]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.getAttribute('data-faq-action');
      if (action === 'how') {
        navigateToView('how');
      } else if (action === 'home') {
        navigateToView('home');
        if (state.files.length === 0 && !isLandingPresetPage) triggerUploadDialog();
      } else {
        if (isLandingPresetPage) {
          navigateToView('home');
          return;
        }
        switchPageView('home');
        openTool(action);
        if (state.files.length === 0) {
          showToast(`Opened ${action} tool. Upload a file to start!`);
        }
      }
    });
  });

  // =========================================================================
  // RESPONSIVE FOOTER TOPIC ACCORDIONS (Mobile Compact View)
  // =========================================================================
  function bindFooterAccordionEvents() {
    document.querySelectorAll('.seo-cat-col').forEach(col => {
      const btn = col.querySelector('.seo-cat-header-btn');
      if (!btn) return;

      btn.addEventListener('click', (e) => {
        if (window.innerWidth <= 768) {
          e.preventDefault();
          const isOpen = col.classList.contains('open');

          // Close other columns for a clean single-open accordion UX on mobile
          document.querySelectorAll('.seo-cat-col').forEach(other => {
            if (other !== col) {
              other.classList.remove('open');
              const otherBtn = other.querySelector('.seo-cat-header-btn');
              if (otherBtn) otherBtn.setAttribute('aria-expanded', 'false');
            }
          });

          col.classList.toggle('open', !isOpen);
          btn.setAttribute('aria-expanded', String(!isOpen));
        }
      });
    });
  }
  bindFooterAccordionEvents();

  // =========================================================================
  // 3-LINE TOOLS SIDEBAR (Drawer & Collapse Handlers)
  // =========================================================================
  function toggleToolsSidebar() {
    document.body.classList.toggle('sidebar-open');
  }

  function closeToolsSidebar() {
    document.body.classList.remove('sidebar-open');
  }

  const hamburgerHeaderBtn = document.getElementById('btn-sidebar-hamburger');
  const toggleDrawerBtn = document.getElementById('btn-toggle-tools-drawer');
  const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');

  if (hamburgerHeaderBtn) hamburgerHeaderBtn.addEventListener('click', toggleToolsSidebar);
  if (toggleDrawerBtn) toggleDrawerBtn.addEventListener('click', toggleToolsSidebar);
  if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeToolsSidebar);
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', closeToolsSidebar);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.body.classList.contains('sidebar-open')) {
        document.body.classList.remove('sidebar-open');
      }
    }
  });

  // Quick Tool Selector Chips inside Sidebar (Toggle open/close)
  document.querySelectorAll('.sidebar-quick-chip').forEach(chip => {
    chip.addEventListener('click', (e) => {
      e.stopPropagation();
      const tool = chip.getAttribute('data-quick-tool');
      if (state.activeTool === tool) {
        closeTool();
      } else {
        openTool(tool);
      }
    });
  });

  // Manual Orientation Controls (Rotate 90° & Name and Date on Photo)
  const rotateBtn = document.getElementById('btn-orient-rotate');
  const nameDateBtn = document.getElementById('btn-name-date');
  if (rotateBtn) rotateBtn.addEventListener('click', rotateActiveImage);
  if (nameDateBtn) nameDateBtn.addEventListener('click', openNameDateModal);

  // =========================================================================
  // BEFORE / AFTER QUALITY INSPECTOR TOGGLE (PREVIEW MODAL)
  // =========================================================================
  const btnCompareOriginal = document.getElementById('btn-compare-original');
  let isComparingOriginal = false;

  function toggleComparingOriginal() {
    setComparingOriginal(!isComparingOriginal);
  }

  function setComparingOriginal(comparing) {
    const file = getActiveFile();
    if (!file || !modalFinalCanvas || !previewModalBackdrop || previewModalBackdrop.style.display === 'none') return;
    isComparingOriginal = Boolean(comparing);

    if (btnCompareOriginal) {
      btnCompareOriginal.classList.toggle('comparing', isComparingOriginal);
      const label = document.getElementById('compare-btn-label');
      if (label) label.textContent = isComparingOriginal ? 'Original Image' : 'Compare Original';
    }

    const canvasToRender = isComparingOriginal ? (file.masterSourceCanvas || file.workingCanvas) : file.workingCanvas;
    modalFinalCanvas.width = canvasToRender.width;
    modalFinalCanvas.height = canvasToRender.height;
    const ctx = modalFinalCanvas.getContext('2d');
    ctx.clearRect(0, 0, modalFinalCanvas.width, modalFinalCanvas.height);
    ctx.drawImage(canvasToRender, 0, 0);

    const specStatus = document.getElementById('modal-spec-status');
    if (specStatus) {
      if (isComparingOriginal) {
        specStatus.textContent = '🔍 Original Uncompressed';
        specStatus.style.background = 'rgba(99, 102, 241, 0.2)';
        specStatus.style.color = '#A5B4FC';
      } else {
        specStatus.textContent = '✓ Ready To Upload';
        specStatus.style.background = '';
        specStatus.style.color = '';
      }
    }
  }

  if (btnCompareOriginal) {
    btnCompareOriginal.addEventListener('mousedown', () => setComparingOriginal(true));
    btnCompareOriginal.addEventListener('mouseup', () => setComparingOriginal(false));
    btnCompareOriginal.addEventListener('mouseleave', () => setComparingOriginal(false));
    btnCompareOriginal.addEventListener('touchstart', (e) => { e.preventDefault(); setComparingOriginal(true); }, { passive: false });
    btnCompareOriginal.addEventListener('touchend', (e) => { e.preventDefault(); setComparingOriginal(false); });
    btnCompareOriginal.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleComparingOriginal();
    });
  }

  // =========================================================================
  // COMMAND PALETTE / SPOTLIGHT SEARCH CONTROLLER (0ms Instant Filter)
  // =========================================================================
  const PALETTE_CATALOG = [
    // Govt & KYC Exams
    { id: 'ssc-photo', title: 'SSC Photo Resizer', meta: '3.5 × 4.5 cm · 20–50 KB · JPG', category: 'exams', badge: '50 KB', tags: 'ssc cgl chsl mts gd exam photo 3.5 4.5' },
    { id: 'ssc-signature', title: 'SSC Signature Tool', meta: '7.0 × 2.0 cm · 10–20 KB · JPG', category: 'exams', badge: '20 KB', tags: 'ssc signature sign cropper 7 2' },
    { id: 'upsc-photo', title: 'UPSC Civil Services Photo', meta: '3.5 × 4.5 cm · 20–100 KB · JPG', category: 'exams', badge: '100 KB', tags: 'upsc cse nda cds photo' },
    { id: 'upsc-signature', title: 'UPSC Signature Tool', meta: '7.0 × 2.0 cm · 20 KB · JPG', category: 'exams', badge: '20 KB', tags: 'upsc sign signature' },
    { id: 'ibps-signature', title: 'IBPS Bank Signature', meta: '7.0 × 2.0 cm · 10–20 KB · JPG', category: 'exams', badge: '20 KB', tags: 'ibps po clerk sbi rbi bank sign' },
    { id: 'ibps-thumb', title: 'IBPS Left Thumb Impression', meta: '1:1 Square · 20–50 KB · JPG', category: 'exams', badge: '50 KB', tags: 'ibps lti thumb impression finger' },
    { id: 'ibps-declaration', title: 'IBPS Handwritten Declaration', meta: '2:1 Banner · 50–100 KB · JPG', category: 'exams', badge: '100 KB', tags: 'ibps declaration written hand' },
    { id: 'neet-photo', title: 'NEET UG Exam Photo Resizer', meta: '3.5 × 4.5 cm · 10–200 KB · JPG', category: 'exams', badge: '200 KB', tags: 'neet nta medical photo postcard' },
    { id: 'neet-signature', title: 'NEET Signature Tool', meta: '7.0 × 2.0 cm · 10–30 KB · JPG', category: 'exams', badge: '30 KB', tags: 'neet sign signature nta' },
    { id: 'jee-photo', title: 'JEE Main Exam Photo Tool', meta: '3.5 × 4.5 cm · 10–200 KB · JPG', category: 'exams', badge: '200 KB', tags: 'jee main advanced engineering photo nta' },
    { id: 'gate-photo', title: 'GATE Photo & Signature Maker', meta: '3.5 × 4.5 cm · 5–200 KB · JPG', category: 'exams', badge: '200 KB', tags: 'gate iit photo sign' },
    { id: 'rrb-photo', title: 'RRB Railway Exam Photo', meta: '3.5 × 4.5 cm · 20–50 KB · JPG', category: 'exams', badge: '50 KB', tags: 'rrb ntpc alp group d railway' },
    { id: 'pan-photo', title: 'PAN Card Photo Resizer', meta: '213 × 213 px · 30 KB · JPG', category: 'exams', badge: '30 KB', tags: 'pan nsdl uti card 213x213' },
    { id: 'pan-signature', title: 'PAN Card Signature Resizer', meta: '400 × 200 px · 30 KB · JPG', category: 'exams', badge: '30 KB', tags: 'pan card sign signature 400x200' },
    { id: 'dl-photo', title: 'Driving License Photo & Sign', meta: '3.5 × 4.5 cm · 10–20 KB · JPG', category: 'exams', badge: '20 KB', tags: 'sarathi parivahan dl rto license' },
    { id: 'bpsc-photo', title: 'BPSC Bihar Exam Photo Maker', meta: '3.5 × 4.5 cm · 50 KB · JPG', category: 'exams', badge: '50 KB', tags: 'bpsc bihar public service commission' },
    { id: 'uppsc-photo', title: 'UPPSC & UP Police Photo Resizer', meta: '3.5 × 4.5 cm · 50 KB · JPG', category: 'exams', badge: '50 KB', tags: 'uppsc up police constable sub inspector' },
    { id: 'ctet-photo', title: 'CTET Teacher Exam Photo Resizer', meta: '3.5 × 4.5 cm · 100 KB · JPG', category: 'exams', badge: '100 KB', tags: 'ctet cbse teacher eligibility' },
    { id: 'name-date', title: 'Name & Date on Photo (DOP Stamp)', meta: 'Candidate Name & Date of Photo Stamp · Govt Exams', category: 'exams', badge: 'DOP Stamp', tags: 'name date dop dob stamp photo ssc upsc state psc police text on photo date maker add name and date' },

    // Passport & Visa
    { id: 'passport-photo', title: 'Passport Size Photo Maker', meta: '3.5 × 4.5 cm · 50 KB · White BG', category: 'passport', badge: '3.5×4.5 cm', tags: 'indian passport photo maker 35x45' },
    { id: 'us-visa-photo', title: 'US Visa Photo Resizer', meta: '2 × 2 inch · 600 × 600 px · 200 KB', category: 'passport', badge: '2×2 inch', tags: 'us visa america ds160 photo 600x600' },
    { id: 'signature-crop', title: 'Signature Cropper Tool', meta: '7.0 × 2.0 cm · 20 KB · Clean White', category: 'passport', badge: '7×2 cm', tags: 'crop signature online transparent white' },

    // Target Size Compression
    { id: 'compress-10kb', title: 'Compress Image to 10 KB', meta: 'Target 10 KB file size', category: 'compress', badge: '10 KB', tags: 'compress reduce image 10kb' },
    { id: 'compress-15kb', title: 'Compress Image to 15 KB', meta: 'Target 15 KB file size', category: 'compress', badge: '15 KB', tags: 'compress reduce image 15kb' },
    { id: 'compress-20kb', title: 'Compress Image to 20 KB', meta: 'Target 20 KB file size', category: 'compress', badge: '20 KB', tags: 'compress reduce image 20kb' },
    { id: 'compress-25kb', title: 'Compress Image to 25 KB', meta: 'Target 25 KB file size', category: 'compress', badge: '25 KB', tags: 'compress reduce image 25kb' },
    { id: 'compress-30kb', title: 'Compress Image to 30 KB', meta: 'Target 30 KB file size', category: 'compress', badge: '30 KB', tags: 'compress reduce image 30kb' },
    { id: 'compress-40kb', title: 'Compress Image to 40 KB', meta: 'Target 40 KB file size', category: 'compress', badge: '40 KB', tags: 'compress reduce image 40kb' },
    { id: 'compress-50kb', title: 'Compress Image to 50 KB', meta: 'Target 50 KB file size', category: 'compress', badge: '50 KB', tags: 'compress reduce image 50kb' },
    { id: 'compress-75kb', title: 'Compress Image to 75 KB', meta: 'Target 75 KB file size', category: 'compress', badge: '75 KB', tags: 'compress reduce image 75kb' },
    { id: 'compress-100kb', title: 'Compress Image to 100 KB', meta: 'Target 100 KB file size', category: 'compress', badge: '100 KB', tags: 'compress reduce image 100kb' },
    { id: 'compress-150kb', title: 'Compress Image to 150 KB', meta: 'Target 150 KB file size', category: 'compress', badge: '150 KB', tags: 'compress reduce image 150kb' },
    { id: 'compress-200kb', title: 'Compress Image to 200 KB', meta: 'Target 200 KB file size', category: 'compress', badge: '200 KB', tags: 'compress reduce image 200kb' },
    { id: 'compress-250kb', title: 'Compress Image to 250 KB', meta: 'Target 250 KB file size', category: 'compress', badge: '250 KB', tags: 'compress reduce image 250kb' },
    { id: 'compress-300kb', title: 'Compress Image to 300 KB', meta: 'Target 300 KB file size', category: 'compress', badge: '300 KB', tags: 'compress reduce image 300kb' },
    { id: 'compress-500kb', title: 'Compress Image to 500 KB', meta: 'Target 500 KB file size', category: 'compress', badge: '500 KB', tags: 'compress reduce image 500kb' },
    { id: 'compress-1mb', title: 'Compress Image to 1 MB', meta: 'Target 1024 KB file size', category: 'compress', badge: '1 MB', tags: 'compress reduce image 1mb' },
    { id: 'compress-2mb', title: 'Compress Image to 2 MB', meta: 'Target 2048 KB file size', category: 'compress', badge: '2 MB', tags: 'compress reduce image 2mb' },
    { id: 'compress-pdf-100kb', title: 'Compress PDF to 100 KB', meta: 'High-clarity PDF compression', category: 'compress', badge: '100 KB PDF', tags: 'compress pdf 100kb document' },
    { id: 'compress-pdf-200kb', title: 'Compress PDF to 200 KB', meta: 'High-clarity PDF compression', category: 'compress', badge: '200 KB PDF', tags: 'compress pdf 200kb document' },
    { id: 'compress-pdf-300kb', title: 'Compress PDF to 300 KB', meta: 'High-clarity PDF compression', category: 'compress', badge: '300 KB PDF', tags: 'compress pdf 300kb document' },
    { id: 'compress-pdf-500kb', title: 'Compress PDF to 500 KB', meta: 'High-clarity PDF compression', category: 'compress', badge: '500 KB PDF', tags: 'compress pdf 500kb document' },
    { id: 'compress-pdf-1mb', title: 'Compress PDF to 1 MB', meta: 'High-clarity PDF compression', category: 'compress', badge: '1 MB PDF', tags: 'compress pdf 1mb document' },
    { id: 'compress-pdf-2mb', title: 'Compress PDF to 2 MB', meta: 'High-clarity PDF compression', category: 'compress', badge: '2 MB PDF', tags: 'compress pdf 2mb document' },

    // Format Converters
    { id: 'jpg-to-pdf', title: 'Convert JPG to PDF', meta: 'Clean single / multi-page PDF output', category: 'convert', badge: 'JPG → PDF', tags: 'convert format jpg to pdf document image' },
    { id: 'pdf-to-jpg', title: 'Convert PDF to JPG', meta: 'Crisp 300 DPI image rendering', category: 'convert', badge: 'PDF → JPG', tags: 'convert format pdf to jpg image document' },
    { id: 'png-to-jpg', title: 'Convert PNG to JPG', meta: 'Remove alpha transparency / crisp JPG', category: 'convert', badge: 'PNG → JPG', tags: 'convert format png to jpg' },
    { id: 'webp-to-jpg', title: 'Convert WebP to JPG', meta: 'Universal photo compatibility', category: 'convert', badge: 'WebP → JPG', tags: 'convert format webp to jpg' }
  ];

  const commandPaletteBackdrop = document.getElementById('command-palette-backdrop');
  const paletteSearchInput = document.getElementById('palette-search-input');
  const btnPaletteClear = document.getElementById('btn-palette-clear');
  const paletteResultsList = document.getElementById('palette-results-list');
  const btnOpenCommandPalette = document.getElementById('btn-open-command-palette');
  const btnPaletteCloseBadge = document.getElementById('btn-palette-close-badge');
  const paletteCategoriesTabs = document.getElementById('palette-categories-tabs');

  let activePaletteCategory = 'all';
  let activePaletteIndex = 0;
  let currentFilteredItems = [];
  let currentSearchTokens = [];

  function escapePaletteHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function highlightQueryMatches(text, tokens) {
    if (!text) return '';
    let safeText = escapePaletteHtml(text);
    if (!tokens || tokens.length === 0) return safeText;

    tokens.forEach(tok => {
      if (!tok || tok.length === 0) return;
      const escapedTok = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`(${escapedTok})`, 'gi');
      safeText = safeText.replace(regex, '<mark class="palette-highlight">$1</mark>');
    });
    return safeText;
  }

  function updatePaletteTabCounts(matchingItems, hasQuery) {
    const counts = { all: 0, exams: 0, compress: 0, convert: 0, passport: 0 };
    const listToCount = hasQuery ? matchingItems : PALETTE_CATALOG;

    listToCount.forEach(item => {
      if (counts[item.category] !== undefined) {
        counts[item.category]++;
      }
      counts.all++;
    });

    ['all', 'exams', 'compress', 'convert', 'passport'].forEach(cat => {
      const el = document.getElementById(`tab-count-${cat}`);
      if (el) el.textContent = String(counts[cat] || 0);
    });
  }

  function openCommandPalette() {
    if (!commandPaletteBackdrop) return;
    commandPaletteBackdrop.style.display = 'flex';
    requestAnimationFrame(() => {
      commandPaletteBackdrop.classList.add('active');
    });
    commandPaletteBackdrop.setAttribute('aria-hidden', 'false');
    activePaletteCategory = 'all';
    if (paletteCategoriesTabs) {
      paletteCategoriesTabs.querySelectorAll('.palette-tab').forEach(t => {
        t.classList.toggle('active', t.getAttribute('data-category') === 'all');
      });
    }
    if (paletteSearchInput) {
      paletteSearchInput.value = '';
      if (btnPaletteClear) btnPaletteClear.style.display = 'none';
      paletteSearchInput.focus();
      setTimeout(() => {
        if (paletteSearchInput) paletteSearchInput.focus();
      }, 20);
    }
    filterPaletteResults('');
  }

  function closeCommandPalette() {
    if (!commandPaletteBackdrop) return;
    commandPaletteBackdrop.classList.remove('active');
    commandPaletteBackdrop.setAttribute('aria-hidden', 'true');
    setTimeout(() => {
      commandPaletteBackdrop.style.display = 'none';
    }, 200);
  }

  function toggleCommandPalette() {
    if (commandPaletteBackdrop && commandPaletteBackdrop.style.display !== 'none') {
      closeCommandPalette();
    } else {
      openCommandPalette();
    }
  }

  function filterPaletteResults(query) {
    const rawQ = (query || '').trim();
    const q = rawQ.toLowerCase();
    const tokens = q.split(/\s+/).filter(Boolean);
    currentSearchTokens = tokens;

    if (btnPaletteClear) {
      btnPaletteClear.style.display = rawQ ? 'inline-flex' : 'none';
    }

    // Filter across all catalog items matching category + all tokens
    let allMatches = PALETTE_CATALOG.filter(item => {
      if (tokens.length === 0) return true;
      const fullSearchSpace = [
        item.title,
        item.meta,
        item.tags,
        item.id,
        item.badge || '',
        item.category
      ].join(' ').toLowerCase();

      return tokens.every(token => fullSearchSpace.includes(token));
    });

    // Dynamic on-the-fly KB/MB compression query match
    const matchKb = q.match(/^(\d+(?:\.\d+)?)\s*(kb|mb)?$/i);
    if (matchKb && allMatches.length === 0) {
      const numVal = parseFloat(matchKb[1]);
      const unit = (matchKb[2] && matchKb[2].toUpperCase() === 'MB') ? 'MB' : 'KB';
      const targetKb = unit === 'MB' ? Math.round(numVal * 1024) : Math.round(numVal);

      allMatches = [{
        id: `custom-compress-${numVal}${unit.toLowerCase()}`,
        title: `Compress Image to Custom ${numVal} ${unit}`,
        meta: `Dynamic on-the-fly target compression to ${numVal} ${unit}`,
        category: 'compress',
        badge: `${numVal} ${unit}`,
        customConfig: {
          targetKb: targetKb,
          isCustom: true,
          displayVal: numVal,
          displayUnit: unit,
          tool: 'compress',
          title: `Compress to ${numVal} ${unit}`
        }
      }];
    }

    updatePaletteTabCounts(allMatches, Boolean(rawQ));

    // Filter by active category
    let filtered = allMatches.filter(item => {
      return (activePaletteCategory === 'all' || item.category === activePaletteCategory);
    });

    currentFilteredItems = filtered;
    activePaletteIndex = 0;
    renderPaletteList(rawQ);
  }

  function renderPaletteList(rawQuery = '') {
    if (!paletteResultsList) return;
    paletteResultsList.innerHTML = '';

    if (currentFilteredItems.length === 0) {
      const emptyDiv = document.createElement('div');
      emptyDiv.className = 'palette-no-results';
      const queryHtml = rawQuery ? ` for "<strong>${escapePaletteHtml(rawQuery)}</strong>"` : '';
      emptyDiv.innerHTML = `
        <div style="font-weight: 600; color: #CBD5E1; margin-bottom: 4px;">No matching presets found${queryHtml}</div>
        <div style="font-size: 11.5px; color: #94A3B8;">Try quick suggestions below or search target numbers like "120kb":</div>
        <div class="palette-suggestions-wrap">
          <button type="button" class="palette-suggestion-chip" data-search="SSC">🏛️ SSC 50KB</button>
          <button type="button" class="palette-suggestion-chip" data-search="NEET">🏛️ NEET Photo</button>
          <button type="button" class="palette-suggestion-chip" data-search="50 KB">⚡ 50 KB Compress</button>
          <button type="button" class="palette-suggestion-chip" data-search="100 KB">⚡ 100 KB Compress</button>
          <button type="button" class="palette-suggestion-chip" data-search="PDF">🔄 JPG to PDF</button>
          <button type="button" class="palette-suggestion-chip" data-search="Passport">🛂 Passport Photo</button>
        </div>
      `;

      emptyDiv.querySelectorAll('.palette-suggestion-chip').forEach(btn => {
        btn.addEventListener('click', () => {
          const s = btn.getAttribute('data-search');
          if (paletteSearchInput) {
            paletteSearchInput.value = s;
            paletteSearchInput.focus();
            filterPaletteResults(s);
          }
        });
      });

      paletteResultsList.appendChild(emptyDiv);
      return;
    }

    currentFilteredItems.forEach((item, idx) => {
      const el = document.createElement('div');
      el.className = `palette-item ${idx === activePaletteIndex ? 'active' : ''}`;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', idx === activePaletteIndex ? 'true' : 'false');

      const iconEmoji = item.category === 'exams' ? '🏛️' :
                        item.category === 'passport' ? '🛂' :
                        item.category === 'convert' ? '🔄' : '⚡';

      const badgeClass = `palette-badge-${item.category || 'compress'}`;
      const iconClass = `palette-icon-${item.category || 'compress'}`;

      const titleHtml = highlightQueryMatches(item.title, currentSearchTokens);
      const metaHtml = highlightQueryMatches(item.meta, currentSearchTokens);

      el.innerHTML = `
        <div class="palette-item-left">
          <span class="palette-item-icon ${iconClass}">${iconEmoji}</span>
          <div class="palette-item-text">
            <span class="palette-item-title">${titleHtml}</span>
            <span class="palette-item-subtitle">${metaHtml}</span>
          </div>
        </div>
        <div class="palette-item-right">
          <span class="palette-item-badge ${badgeClass}">${item.badge}</span>
          <span class="palette-enter-hint">↵</span>
        </div>
      `;

      el.addEventListener('mouseenter', () => {
        activePaletteIndex = idx;
        updatePaletteSelectionUI();
      });

      el.addEventListener('click', () => {
        selectPaletteItem(item);
      });

      paletteResultsList.appendChild(el);
    });

    scrollActivePaletteItemIntoView();
  }

  function updatePaletteSelectionUI() {
    if (!paletteResultsList) return;
    const items = paletteResultsList.querySelectorAll('.palette-item');
    items.forEach((item, idx) => {
      item.classList.toggle('active', idx === activePaletteIndex);
      item.setAttribute('aria-selected', idx === activePaletteIndex ? 'true' : 'false');
    });
  }

  function scrollActivePaletteItemIntoView() {
    if (!paletteResultsList) return;
    const activeEl = paletteResultsList.querySelector('.palette-item.active');
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function selectPaletteItem(item) {
    closeCommandPalette();
    const config = item.customConfig || PRESET_CONFIGS[item.id];
    if (config) {
      applyPresetDirectly(config);
    }
  }

  function applyPresetDirectly(config) {
    if (!config) return;
    const file = getActiveFile();

    if (config.ratio && ratioValues[config.ratio] !== undefined) {
      if (file) {
        file.activeRatio = config.ratio;
        file.appliedTools.add('crop');
        updateRatioChipsActiveState(config.ratio);
        if (cropOverlay) cropOverlay.style.display = 'block';
        const targetAspectRatio = getNormalizedRatioValue(config.ratio);

        // Reset the cropper instance on preset change: clear current instance
        if (cropper && typeof cropper.destroy === 'function') {
          cropper.destroy();
        }
        cropper = null;

        // Instantiate with the new aspect ratio and bind the ready event to calculate centered bounds preventing minimum size collapse
        cropper = new Cropper(displayCanvas, {
          aspectRatio: targetAspectRatio,
          ratio: config.ratio,
          ready() {
            const containerData = this.getContainerData();
            let cropBoxWidth = containerData.width * 0.8;
            let cropBoxHeight;
            if (targetAspectRatio && targetAspectRatio > 0) {
              cropBoxHeight = cropBoxWidth / targetAspectRatio;
              if (cropBoxHeight > containerData.height * 0.85) {
                cropBoxHeight = containerData.height * 0.85;
                cropBoxWidth = cropBoxHeight * targetAspectRatio;
              }
            } else {
              cropBoxHeight = containerData.height * 0.8;
            }

            const MIN_SIZE = 30;
            cropBoxWidth = Math.max(MIN_SIZE, Math.min(containerData.width, Math.round(cropBoxWidth)));
            cropBoxHeight = Math.max(MIN_SIZE, Math.min(containerData.height, Math.round(cropBoxHeight)));

            const left = Math.max(0, Math.round((containerData.width - cropBoxWidth) / 2));
            const top = Math.max(0, Math.round((containerData.height - cropBoxHeight) / 2));

            this.setCropBoxData({
              left: left,
              top: top,
              width: cropBoxWidth,
              height: cropBoxHeight
            });
          }
        });
      }
    }

    if (config.targetKb) {
      if (file) {
        const isStandard = [20, 50, 100, 200, 500].includes(config.targetKb);
        compressSingleFileToTarget(file, config.targetKb, config.isCustom || !isStandard, config.displayVal || config.targetKb, config.displayUnit || 'KB');
      }
    }

    if (config.format) {
      if (file) {
        file.userSelectedFormat = config.format;
        file.currentFormat = config.format;
        file.appliedTools.add('converter');
      }
    }

    if (config.tool) {
      openTool(config.tool);
    }

    if (file) {
      renderMultiFileTabs();
      renderDisplayCanvas(true);
      updateMetadataDisplay();
      showToast(`⚡ Activated: ${config.title || 'Preset'}`);
      if (config.action === 'name-date' || (config.title && config.title.includes('Name & Date'))) {
        setTimeout(openNameDateModal, 50);
      }
    } else {
      showToast(`⚡ Preset selected: ${config.title || 'Preset'}. Upload your file to start!`);
      triggerUploadDialog();
    }
  }

  if (btnOpenCommandPalette) {
    btnOpenCommandPalette.addEventListener('click', openCommandPalette);
  }

  if (btnPaletteCloseBadge) {
    btnPaletteCloseBadge.addEventListener('click', closeCommandPalette);
  }

  if (btnPaletteClear) {
    btnPaletteClear.addEventListener('click', (e) => {
      e.stopPropagation();
      if (paletteSearchInput) {
        paletteSearchInput.value = '';
        paletteSearchInput.focus();
      }
      filterPaletteResults('');
    });
  }

  if (commandPaletteBackdrop) {
    commandPaletteBackdrop.addEventListener('click', (e) => {
      if (e.target === commandPaletteBackdrop) {
        closeCommandPalette();
      }
    });
  }

  if (paletteSearchInput) {
    paletteSearchInput.addEventListener('input', (e) => {
      filterPaletteResults(e.target.value);
    });

    paletteSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentFilteredItems.length > 0) {
          activePaletteIndex = (activePaletteIndex + 1) % currentFilteredItems.length;
          updatePaletteSelectionUI();
          scrollActivePaletteItemIntoView();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentFilteredItems.length > 0) {
          activePaletteIndex = (activePaletteIndex - 1 + currentFilteredItems.length) % currentFilteredItems.length;
          updatePaletteSelectionUI();
          scrollActivePaletteItemIntoView();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (currentFilteredItems[activePaletteIndex]) {
          selectPaletteItem(currentFilteredItems[activePaletteIndex]);
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeCommandPalette();
      }
    });
  }

  if (paletteCategoriesTabs) {
    paletteCategoriesTabs.querySelectorAll('.palette-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        paletteCategoriesTabs.querySelectorAll('.palette-tab').forEach(t => t.classList.remove('active'));
        tab.classList.add('active');
        activePaletteCategory = tab.getAttribute('data-category') || 'all';
        filterPaletteResults(paletteSearchInput ? paletteSearchInput.value : '');
      });
    });
  }

  // =========================================================================
  // PWA SERVICE WORKER REGISTRATION (100% Client-Side Offline Caching)
  // =========================================================================
  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  // Apply All listeners
  initApplyAllListeners();
  updateApplyAllUI();

  // Initial Entry State: NO tool is pre-selected! (Clean neutral state)
  closeTool();
});


