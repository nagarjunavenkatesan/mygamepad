'use strict';

/**
 * Custom Layout Editor for MyGamepad:
 * drag to reposition, grid snap, resize, recolor, shape/opacity/label/input editing,
 * add/delete controls, undo/redo, save to server.
 */
window.LayoutEditor = (() => {
  let active = false;
  let selectedId = null;
  let draft = null;
  let undoStack = [];
  let redoStack = [];
  let dragState = null;
  let callbacks = {};

  const $ = (id) => document.getElementById(id);

  function cloneLayout(layout) {
    return JSON.parse(JSON.stringify(layout));
  }

  function pushUndo() {
    if (!draft) return;
    undoStack.push(cloneLayout(draft));
    if (undoStack.length > 30) undoStack.shift();
    redoStack = [];
  }

  function init(cbs) {
    callbacks = cbs || {};

    $('btn-add-ctrl').addEventListener('click', () => {
      if (!active || !draft) return;
      pushUndo();
      const type = $('editor-add-type').value;
      const defaults = {
        button: { w: 9, h: 15, shape: 'circle', input: 'A', label: 'BTN', color: '#38bdf8' },
        trigger: { w: 14, h: 12, shape: 'pill', input: 'RT', label: 'RT', color: '#0ea5e9' },
        stick: { w: 18, h: 32, shape: 'circle', input: 'LSTICK', label: 'LS', color: '#38bdf8' },
        dpad: { w: 16, h: 28, shape: 'rounded', input: 'DPAD', label: 'D-PAD', color: '#64748b' },
        wheel: { w: 24, h: 42, shape: 'circle', input: 'WHEEL', label: 'STEER', color: '#f97316' },
      };
      const cfg = defaults[type] || defaults.button;
      const ctrl = {
        id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        type,
        x: 50,
        y: 50,
        opacity: 0.9,
        ...cfg,
      };
      draft.controls.push(ctrl);
      selectedId = ctrl.id;
      renderAndSync();
    });

    $('btn-undo').addEventListener('click', () => {
      if (!undoStack.length) return;
      redoStack.push(cloneLayout(draft));
      draft = undoStack.pop();
      renderAndSync();
    });

    $('btn-redo').addEventListener('click', () => {
      if (!redoStack.length) return;
      undoStack.push(cloneLayout(draft));
      draft = redoStack.pop();
      renderAndSync();
    });

    $('btn-insp-delete').addEventListener('click', () => {
      if (!selectedId || !draft || draft.controls.length <= 1) return;
      pushUndo();
      draft.controls = draft.controls.filter((c) => c.id !== selectedId);
      selectedId = draft.controls[0]?.id || null;
      renderAndSync();
    });

    const bindField = (id, field, transform = (v) => v) => {
      $(id).addEventListener('input', () => {
        const ctrl = getSelected();
        if (!ctrl) return;
        ctrl[field] = transform($(id).value);
        if (field === 'opacity') $('insp-op-val').textContent = Number(ctrl.opacity).toFixed(2);
        if (callbacks.onRender) callbacks.onRender(draft, selectedId);
      });
    };

    bindField('insp-label', 'label');
    bindField('insp-input', 'input');
    bindField('insp-shape', 'shape');
    bindField('insp-color', 'color');
    bindField('insp-w', 'w', (v) => Math.max(4, Math.min(42, Number(v) || 9)));
    bindField('insp-h', 'h', (v) => Math.max(4, Math.min(65, Number(v) || 14)));
    bindField('insp-opacity', 'opacity', (v) => Math.max(0.25, Math.min(1, Number(v) || 0.9)));

    $('btn-save-layout').addEventListener('click', async () => {
      if (!draft) return;
      draft.name = $('editor-name').value.trim() || 'Custom Layout';
      if (callbacks.onSave) await callbacks.onSave(draft);
    });

    $('btn-exit-edit').addEventListener('click', () => {
      exit();
    });

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  }

  function getSelected() {
    if (!draft || !selectedId) return null;
    return draft.controls.find((c) => c.id === selectedId) || null;
  }

  function updateInspector() {
    const ctrl = getSelected();
    if (!ctrl) {
      $('insp-title').textContent = 'Select a control';
      return;
    }
    $('insp-title').textContent = `${ctrl.type.toUpperCase()}: ${ctrl.label || ctrl.input}`;
    $('insp-label').value = ctrl.label || '';
    $('insp-input').value = ctrl.input || 'A';
    $('insp-shape').value = ctrl.shape || 'circle';
    $('insp-color').value = /^#[0-9a-fA-F]{6}$/.test(ctrl.color) ? ctrl.color : '#38bdf8';
    $('insp-w').value = ctrl.w;
    $('insp-h').value = ctrl.h;
    $('insp-opacity').value = ctrl.opacity;
    $('insp-op-val').textContent = Number(ctrl.opacity).toFixed(2);
  }

  function renderAndSync() {
    updateInspector();
    if (callbacks.onRender) callbacks.onRender(draft, selectedId);
  }

  function enter(currentLayout) {
    active = true;
    draft = cloneLayout(currentLayout);
    if (draft.builtin) {
      draft.id = '';
      draft.builtin = false;
      draft.name = `${draft.name} (Custom)`;
    }
    undoStack = [];
    redoStack = [];
    selectedId = draft.controls[0]?.id || null;

    $('app').classList.add('editing');
    $('editor-bar').classList.remove('hidden');
    $('editor-inspector').classList.remove('hidden');
    $('editor-name').value = draft.name;
    renderAndSync();
  }

  function exit() {
    active = false;
    dragState = null;
    $('app').classList.remove('editing');
    $('editor-bar').classList.add('hidden');
    $('editor-inspector').classList.add('hidden');
    if (callbacks.onExit) callbacks.onExit(draft);
  }

  function handleControlPointerDown(e, ctrlId, canvasEl) {
    if (!active || !draft) return false;
    e.preventDefault();
    e.stopPropagation();
    const ctrl = draft.controls.find((c) => c.id === ctrlId);
    if (!ctrl) return true;
    selectedId = ctrlId;
    pushUndo();
    const rect = canvasEl.getBoundingClientRect();
    dragState = {
      pointerId: e.pointerId,
      ctrl,
      rect,
      startX: e.clientX,
      startY: e.clientY,
      origX: ctrl.x,
      origY: ctrl.y,
    };
    renderAndSync();
    return true;
  }

  function onPointerMove(e) {
    if (!active || !dragState || e.pointerId !== dragState.pointerId) return;
    const dxPct = ((e.clientX - dragState.startX) / dragState.rect.width) * 100;
    const dyPct = ((e.clientY - dragState.startY) / dragState.rect.height) * 100;
    let nx = Math.max(3, Math.min(97, dragState.origX + dxPct));
    let ny = Math.max(4, Math.min(96, dragState.origY + dyPct));
    if ($('insp-snap').checked) {
      nx = Math.round(nx);
      ny = Math.round(ny);
    }
    dragState.ctrl.x = Number(nx.toFixed(2));
    dragState.ctrl.y = Number(ny.toFixed(2));
    const el = document.querySelector(`.ctrl[data-id="${CSS.escape(dragState.ctrl.id)}"]`);
    if (el) {
      el.style.left = `${dragState.ctrl.x}%`;
      el.style.top = `${dragState.ctrl.y}%`;
    }
  }

  function onPointerUp(e) {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    dragState = null;
  }

  function isActive() {
    return active;
  }

  return {
    init,
    enter,
    exit,
    isActive,
    handleControlPointerDown,
  };
})();
