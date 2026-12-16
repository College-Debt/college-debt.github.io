import { nextTick, onMounted, onUnmounted, reactive, ref, type Ref } from 'vue';

export interface HeaderPopoverOptions {
  modalKey: string;
  triggerSelector: string;
  modalRef: Ref<HTMLElement | null>;
  dialogRef: Ref<HTMLElement | null>;
  getInitialFocusEl?: () => HTMLElement | null;
  onBeforeOpen?: () => void;
}

export function useHeaderPopover(options: HeaderPopoverOptions) {
  const isOpen = ref(false);
  const dialogStyle = reactive<{ top?: string; right?: string; left?: string }>({});

  let triggerButtons: HTMLElement[] = [];
  let activeTrigger: HTMLElement | null = null;
  const triggerCleanups: Array<() => void> = [];

  function syncTriggerExpanded(expanded: boolean): void {
    const val = expanded ? 'true' : 'false';
    for (const btn of triggerButtons) {
      btn.setAttribute('aria-expanded', val);
    }
  }

  function positionDialog(): void {
    if (!isOpen.value) return;
    if (window.innerWidth <= 600) {
      dialogStyle.top = undefined;
      dialogStyle.right = undefined;
      dialogStyle.left = undefined;
      return;
    }

    let anchor = activeTrigger;
    if (!anchor || anchor.offsetParent === null) {
      anchor = triggerButtons.find((b) => b.offsetParent !== null) || null;
    }
    if (!anchor) return;

    const rect = anchor.getBoundingClientRect();
    dialogStyle.top = `${Math.round(rect.bottom + 12)}px`;
    dialogStyle.right = `${Math.max(14, Math.round(window.innerWidth - rect.right))}px`;
    dialogStyle.left = 'auto';
  }

  function close(restoreFocus: boolean, restoreInert = true): void {
    if (!isOpen.value) return;
    isOpen.value = false;
    syncTriggerExpanded(false);
    if (restoreInert) {
      window.__cdA11y?.setBackgroundInert(options.modalRef.value, false);
    }
    if (restoreFocus && activeTrigger && activeTrigger.offsetParent !== null) {
      activeTrigger.focus();
    }
  }

  function open(triggerEl?: HTMLElement | null): void {
    try {
      window.dispatchEvent(
        new CustomEvent('collegedebt:closemodals', { detail: { except: options.modalKey } }),
      );
    } catch {
      // ignore
    }

    document.body.classList.remove('has-wiki-sidebar-open', 'has-wiki-toc-open', 'has-modal-open');
    document.documentElement.classList.remove('has-modal-open');

    activeTrigger = triggerEl || triggerButtons[0] || null;
    options.onBeforeOpen?.();

    isOpen.value = true;
    syncTriggerExpanded(true);

    void nextTick(() => {
      window.__cdA11y?.setBackgroundInert(options.modalRef.value, true);
      positionDialog();
      const target = options.getInitialFocusEl?.();
      if (target && typeof target.focus === 'function') {
        window.setTimeout(() => {
          target.focus({ preventScroll: true });
        }, 15);
      }
    });
  }

  function toggle(triggerEl?: HTMLElement | null): void {
    if (isOpen.value) {
      close(false, true);
    } else {
      open(triggerEl);
    }
  }

  function onKeydown(e: KeyboardEvent): void {
    if (!isOpen.value) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close(true, true);
    } else if (e.key === 'Tab') {
      window.__cdA11y?.trapTab(e, options.dialogRef.value || options.modalRef.value);
    }
  }

  function onCloseModals(e: Event): void {
    const detail = (e as CustomEvent<{ except?: string }>).detail;
    if (!detail || detail.except !== options.modalKey) {
      close(false, false);
    }
  }

  onMounted(() => {
    triggerButtons = Array.from(document.querySelectorAll<HTMLElement>(options.triggerSelector));
    for (const btn of triggerButtons) {
      const handler = (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(btn);
      };
      btn.addEventListener('click', handler);
      triggerCleanups.push(() => btn.removeEventListener('click', handler));
    }

    window.addEventListener('keydown', onKeydown);
    window.addEventListener('resize', positionDialog);
    window.addEventListener('scroll', positionDialog, { passive: true });
    window.addEventListener('collegedebt:closemodals', onCloseModals);
  });

  onUnmounted(() => {
    for (const cleanup of triggerCleanups) cleanup();
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', positionDialog);
    window.removeEventListener('scroll', positionDialog);
    window.removeEventListener('collegedebt:closemodals', onCloseModals);
  });

  return {
    isOpen,
    dialogStyle,
    open,
    close,
    toggle,
    positionDialog,
    getTriggerButtons: () => triggerButtons,
  };
}
