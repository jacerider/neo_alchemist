(function (Drupal, once) {

  /**
   * Repaints that have to survive a partial AJAX rebuild.
   *
   * init() runs behind once(), but adding or removing an array row replaces
   * that whole fieldset — so anything the client had written into it is gone,
   * while the preview, which did not change, has nothing new to report. These
   * run on every attach to put it back.
   */
  const onFormRebuild: Array<() => void> = [];

  /**
   * Wires whichever form each editor holds now (bindForm() in init()).
   *
   * An editor's form is not always there from the start: the layout editor's
   * inspector loads one per selection into its dock. So every attach asks each
   * editor to wire a form it has not seen yet.
   */
  const formBinders: Array<() => void> = [];

  Drupal.behaviors.neoAlchemistComponentParent = {
    scale: 1,

    attach: function () {
      once('neo.alchemist.component.parent', '.neo-alchemist-manage').forEach(container => {
        init(container);
      });
      formBinders.forEach(bind => bind());
      onFormRebuild.forEach(repaint => repaint());
    },

    scrollElementIntoView: function (
      element: HTMLElement|DOMRect,
      container: HTMLElement = document.documentElement,
      offset: number | { top?: number; bottom?: number; left?: number; right?: number } = 0,
      behavior: ScrollBehavior = 'smooth',
      // What to do with an element taller than the container. `top` puts its
      // start at the top inset — right for a long form field, which you read
      // down from its start. `stay` leaves the vertical position alone while
      // any part of it is on screen — right for the layout canvas, where a
      // tall section is selected by clicking something inside it, and
      // scrolling to its top throws away the spot that was just clicked.
      tall: 'top' | 'stay' = 'top'
    ): void {
      // Get positions
      const containerRect = container.getBoundingClientRect();
      const elementRect = element instanceof DOMRect ? element : element.getBoundingClientRect();

      // Normalize offset to object
      const offsets = typeof offset === 'number'
        ? { top: offset, bottom: offset, left: offset, right: offset }
        : { top: 0, bottom: 0, left: 0, right: 0, ...offset };

      // Calculate positions
      const isRoot = container === document.documentElement;

      // Vertical calculations
      const elementTop = elementRect.top - (isRoot ? 0 : containerRect.top);
      const elementBottom = elementRect.bottom - (isRoot ? 0 : containerRect.top);
      const containerVisibleTop = isRoot ? 0 : offsets.top;
      const containerVisibleBottom = (isRoot ? window.innerHeight : containerRect.height) - offsets.bottom;

      // Horizontal calculations
      const elementLeft = elementRect.left - (isRoot ? 0 : containerRect.left);
      const elementRight = elementRect.right - (isRoot ? 0 : containerRect.left);
      const containerVisibleLeft = 0;
      const containerVisibleRight = (isRoot ? window.innerWidth : containerRect.width);

      // Calculate scroll values
      let scrollTop = container.scrollTop;
      let scrollLeft = container.scrollLeft;
      let needsScroll = false;

      // Determine if vertical scrolling is needed.
      //
      // All three cases land on the same answer — put the element's top at the
      // top inset — so they are asked as one question. An element taller than
      // the pane used to be a branch that did nothing, which meant a click on a
      // long field in the preview scrolled the form nowhere at all; there is no
      // position that shows all of such an element, and showing its start is
      // the one that lets you read down it.
      //
      // With `tall: 'stay'` an over-tall element that is already partly on
      // screen keeps its position; once it is entirely off screen it still
      // scrolls to its top like any other.
      const isTall = elementRect.height > containerRect.height;
      const onScreen = elementBottom > 0
        && elementTop < (isRoot ? window.innerHeight : containerRect.height);
      if (isTall && tall === 'stay' && onScreen) {
        // Leave the vertical position where it is.
      }
      else if (isTall
        || elementTop < containerVisibleTop
        || elementBottom > containerVisibleBottom) {
        scrollTop += elementTop - offsets.top;
        needsScroll = true;
      }

      // Determine if horizontal scrolling is needed.
      //
      // Only an element with no part in view is scrolled to, and only as far
      // as it takes to show it: its start at the left inset, or, coming from
      // the right, its end at the right inset when the whole of it fits. An
      // element that is partly on screen is left where it is. Revealing its
      // cut-off edge, or centring one wider than the pane, moved a section
      // selected by clicking it in the canvas sideways, away from the spot
      // that was clicked.
      if (elementRight <= containerVisibleLeft) {
        scrollLeft += elementLeft - offsets.left;
        needsScroll = true;
      }
      else if (elementLeft >= containerVisibleRight) {
        const fits = elementRect.width <= containerVisibleRight - offsets.left - offsets.right;
        scrollLeft += fits
          ? elementRight - containerVisibleRight + offsets.right
          : elementLeft - offsets.left;
        needsScroll = true;
      }

      // Apply scroll if needed
      if (needsScroll) {
        container.scrollTo({
          top: scrollTop,
          left: scrollLeft,
          behavior
        });
      }
    }
  };

  /**
   * How much pinned chrome will be over an element once it is scrolled to.
   *
   * Measured structurally, from the element, rather than by hit-testing what
   * happens to be pinned right now — because those two answers differ at
   * exactly the moment this is asked. An array's legend only sticks once its
   * own rows have scrolled up under it, so before the scroll it is sitting
   * somewhere mid-pane and a probe at the top edge finds nothing; the scroll
   * then lands the field behind it.
   *
   * What will be over it is knowable without moving anything: the sticky
   * legends of the fieldsets the element is inside. A legend that contains the
   * element is skipped — a field cannot be behind its own heading.
   *
   * This used to probe the scroller's edges for whatever was pinned there,
   * which it had to, because the panel's header and footer were `sticky`
   * INSIDE the scrolling pane and so covered its top and bottom. They are
   * bands outside it now, taking their own room in the layout, so nothing
   * covers the scroll box except these legends.
   */
  function pinnedAbove(element: HTMLElement, scroller: HTMLElement): number {
    let total = 0;
    let node: HTMLElement | null = element.parentElement;
    while (node && node !== scroller && scroller.contains(node)) {
      const legend = node.querySelector<HTMLElement>(':scope > legend');
      if (legend && !legend.contains(element) && getComputedStyle(legend).position === 'sticky') {
        total += legend.getBoundingClientRect().height;
      }
      node = node.parentElement;
    }
    return total;
  }

  /**
   * Brings an element into the part of a scroller that is actually visible.
   *
   * The gap over and above the pinned legends, so a field arrives just clear of
   * them rather than flush against them.
   */
  function scrollPropIntoView(element: HTMLElement, scroller: HTMLElement): void {
    Drupal.behaviors.neoAlchemistComponentParent.scrollElementIntoView(element, scroller, {
      top: pinnedAbove(element, scroller) + 16,
      bottom: 16,
    });
  }

  /**
   * Whether a frame has finished loading its own document.
   *
   * readyState alone is a trap: a frame that has not navigated yet — because it
   * still holds data-src, or because the browser has not got to its src — sits
   * on about:blank, which reports 'complete' straight away. Checking the
   * location too distinguishes "done" from "not started".
   */
  function iframeHasLoaded(iframe: HTMLIFrameElement): boolean {
    if (iframe.dataset.src) {
      return false;
    }
    try {
      return iframe.contentDocument?.readyState === 'complete'
        && !!iframe.contentWindow
        && iframe.contentWindow.location.href !== 'about:blank';
    }
    catch (e) {
      return false;
    }
  }

  const frameSizes: NeoAlchemistFrameSize[] = ['desktop', 'tablet', 'mobile'];

  /**
   * The editor canvas an element belongs to, or the page's first one.
   *
   * A page can hold more than one: the component edit form opens in a modal
   * over the layout editor with a canvas of its own, which must neither
   * inherit the layout's view nor answer for its frames.
   */
  function editorOf(element?: Element | null): HTMLElement | null {
    return element
      ? element.closest<HTMLElement>('.neo-alchemist-manage')
      : document.querySelector<HTMLElement>('.neo-alchemist-manage');
  }

  function frameGet(size: NeoAlchemistFrameSize, editor: Element | null = editorOf()): HTMLIFrameElement | null {
    return editor?.querySelector<HTMLIFrameElement>(`iframe[data-size="${size}"]`) ?? null;
  }

  /**
   * Where a preview frame is, read off the frame itself.
   *
   * - unloaded: it still carries data-src — deferred, and not started.
   *   staggerIframeLoads() is what starts it.
   * - loading:  started, and its document has not finished.
   * - ready:    its document has finished (iframeHasLoaded()).
   * - stale:    loaded, but an edit since has not reached it: edits refresh
   *   only the frames the canvas is using, and mark the rest (data-stale, see
   *   refreshFrames() in component-ajax.ts). The frame clears the mark itself
   *   once it shows the current render.
   *
   * Read from the frame rather than kept here, so the layout editor's outline
   * handshake (components-parent.ts), which starts before init() below, gets
   * the same answer the stagger does.
   */
  function frameState(iframe: HTMLIFrameElement | null): NeoAlchemistFrameState {
    if (!iframe || iframe.dataset.src) {
      return 'unloaded';
    }
    if (!iframeHasLoaded(iframe)) {
      // Loading wins over stale: a stale frame being reloaded is a document
      // on its way, which the stagger must wait behind like any other.
      return 'loading';
    }
    return iframe.dataset.stale !== undefined ? 'stale' : 'ready';
  }

  // How a canvas shows the sizes. Single, the default, shows one size at a
  // time and always opens on desktop; Compare shows all of them side by side.
  // Compare is remembered per browser, the size shown is not. Kept per canvas
  // and set by init() below, from the View options panel and the size buttons.
  interface FrameView {
    compare: boolean;
    shown: NeoAlchemistFrameSize;
  }
  const compareStorageKey = 'neo-alchemist-compare';
  const views = new WeakMap<Element, FrameView>();

  function viewOf(editor: Element): FrameView {
    let view = views.get(editor);
    if (!view) {
      view = { compare: compareStored(), shown: 'desktop' };
      views.set(editor, view);
    }
    return view;
  }

  function compareStored(): boolean {
    try {
      return localStorage.getItem(compareStorageKey) === '1';
    }
    catch (e) {
      return false;
    }
  }

  function compareStore(value: boolean): void {
    try {
      if (value) {
        localStorage.setItem(compareStorageKey, '1');
      }
      else {
        localStorage.removeItem(compareStorageKey);
      }
    }
    catch (e) {
      // Not remembered, which is all that is lost.
    }
  }

  /**
   * The sizes on screen: every one in Compare, the shown one in Single.
   */
  function framesVisible(editor: Element | null = editorOf()): NeoAlchemistFrameSize[] {
    if (!editor) {
      return [];
    }
    const view = viewOf(editor);
    return frameSizes.filter(size => !!frameGet(size, editor) && (view.compare || size === view.shown));
  }

  /**
   * The sizes the canvas is using: the frames it loads, waits on and outlines.
   *
   * Decided here and nowhere else, so nothing that loops over the frames has
   * to assume there are three. The visible ones, and desktop always: it feeds
   * the layer tree, the screenshot and the thumbnail, so it stays loaded even
   * while another size is shown.
   */
  function framesActive(editor: Element | null = editorOf()): NeoAlchemistFrameSize[] {
    const visible = framesVisible(editor);
    return frameSizes.filter(size => !!frameGet(size, editor) && (size === 'desktop' || visible.includes(size)));
  }

  function frameIsActive(iframe: HTMLIFrameElement): boolean {
    return framesActive(editorOf(iframe)).includes(iframe.dataset.size as NeoAlchemistFrameSize);
  }

  function frameIsVisible(iframe: HTMLIFrameElement): boolean {
    return framesVisible(editorOf(iframe)).includes(iframe.dataset.size as NeoAlchemistFrameSize);
  }

  Drupal.neoAlchemist = Drupal.neoAlchemist || {};
  Drupal.neoAlchemist.frames = {
    get: frameGet,
    state: (size, editor) => frameState(frameGet(size, editor === undefined ? editorOf() : editor)),
    active: framesActive,
    visible: framesVisible,
  };

  function waitForAllIframesToLoad(iframes: NodeListOf<HTMLIFrameElement>): Promise<void> {
    if (iframes) {
      const promises = Array.from(iframes).filter(frameIsActive).map((iframe) => {
        return new Promise<void>((resolve) => {
          if (iframeHasLoaded(iframe)) {
            resolve();
          } else {
            iframe.addEventListener('load', () => resolve(), { once: true });
          }
        });
      });

      return Promise.all(promises).then(() => {});
    }
    return Promise.resolve();
  }

  // Frames waiting their turn to start, in order.
  const staggerQueue: HTMLIFrameElement[] = [];
  // Frames that were waited on until the deadline and never finished. Waited
  // out once, not before every start after it.
  const staggerStalled = new WeakSet<HTMLIFrameElement>();
  let staggerWaiting = false;

  /**
   * Starts the deferred previews one at a time, once the previous has loaded.
   *
   * The previews are separate documents that each pull the same ~25 core script
   * URLs (jquery, once, drupal.js…). Pointing all three at their src up front
   * means three concurrent requests for every one of those URLs. Firefox
   * services same-URL parallel requests off a cache entry that is still being
   * written, and intermittently hands one of them an empty body — a 200 with no
   * network error, so the script "loads", defines nothing, and every later
   * script dies on `X is not defined`. Chrome does not do this, which is why it
   * only ever reproduced in Firefox.
   *
   * Chaining the loads means a URL is never requested twice at once; the second
   * and third frames then read a warm cache, so this costs little.
   *
   * Frames opt in by carrying data-src instead of src — see
   * neo-alchemist-manage.html.twig. Only frames the canvas is using start, so
   * this runs again whenever that changes; a frame queued then waits behind
   * any other still loading, however it was started.
   */
  function staggerIframeLoads(iframes: NodeListOf<HTMLIFrameElement>): void {
    Array.from(iframes).forEach((iframe) => {
      if (frameState(iframe) === 'unloaded' && frameIsActive(iframe) && !staggerQueue.includes(iframe)) {
        staggerQueue.push(iframe);
      }
    });
    staggerNext();
  }

  function staggerNext(): void {
    if (staggerWaiting) {
      return;
    }
    // Wait for whichever frame is loading first: desktop on open, which is
    // usually still on about:blank here — frameState() reads that as loading
    // rather than done, where readyState alone would not — or one an edit is
    // reloading.
    // Every canvas on the page counts: the edit modal's previews load the same
    // assets as the layout's.
    const busy = Array.from(document.querySelectorAll<HTMLIFrameElement>('.neo-alchemist-manage iframe[data-size]'))
      .find((iframe) => frameState(iframe) === 'loading' && !staggerStalled.has(iframe));
    if (busy) {
      staggerWaiting = true;
      let advanced = false;
      const advance = (stalled: boolean) => {
        if (advanced) {
          return;
        }
        advanced = true;
        if (stalled) {
          // A frame that never fires load must not strand the ones behind it.
          staggerStalled.add(busy);
          busy.addEventListener('load', () => staggerStalled.delete(busy), { once: true });
        }
        staggerWaiting = false;
        staggerNext();
      };
      busy.addEventListener('load', () => advance(false), { once: true });
      setTimeout(() => advance(true), 10000);
      return;
    }
    const next = staggerQueue.shift();
    if (!next) {
      return;
    }
    // Queued, but no longer wanted or already started.
    if (frameState(next) === 'unloaded' && frameIsActive(next)) {
      next.src = next.dataset.src as string;
      delete next.dataset.src;
    }
    staggerNext();
  }

  function init(container:HTMLElement): void {
    const id = container.id;
    const view = viewOf(container);

    window.addEventListener('message', function (e) {
      if (e.origin !== window.location.origin) {
        return;
      }
      const data = e.data;
      if (typeof data.id !== 'string') {
        return;
      }
      if (data.id !== container.id) {
        return;
      }
      if (typeof data.type === 'string') {
        if (typeof operations[data.type] !== 'function') {
          return;
        }
        operations[data.type](data);
      }
    });

    let initialized: boolean = false;
    const iframes = container.querySelectorAll('iframe');
    const wrapper = container.querySelector('.neo-alchemist-manage--wrapper') as HTMLElement;
    const messages = document.querySelector('.alchemist-messages');
    let formWrapper!: HTMLElement;
    // The fields band, which is the only part of the form that scrolls. The
    // pane around it (--form-scroll) sizes the form and clips it; scrolling
    // that would move nothing. Falls back to the pane for any layout that has
    // not been re-themed to the three-band form.
    let scroll!: HTMLElement;
    let form!: HTMLElement;

    /**
     * Finds the form, and the boxes around it, as the editor holds them now.
     *
     * Re-read rather than kept: the inspector replaces its form with each
     * selection.
     */
    function resolveForm(): void {
      formWrapper = container.querySelector('.neo-alchemist-manage--form-wrapper') as HTMLElement;
      scroll = (container.querySelector('.neo-alchemist--form-body')
        || container.querySelector('.neo-alchemist-manage--form-scroll')) as HTMLElement;
      form = container.querySelector('.neo-alchemist-manage--form') as HTMLElement;
    }
    resolveForm();

    /**
     * Records where the canvas sits so a refresh can restore it.
     */
    function savePosition(): void {
      if (!wrapper) {
        return;
      }
      localStorage.setItem(id + '-scroll-l', wrapper.scrollLeft.toString());
      localStorage.setItem(id + '-scroll-t', wrapper.scrollTop.toString());
    }

    /**
     * Puts the canvas back where it was left, if anywhere.
     *
     * Safe to call before the previews have loaded: the canvas gets its width
     * from the inline widths on the frame wrappers, so the horizontal offset —
     * the one that is actually visible — is valid immediately. Vertical can
     * clamp while the frames are still unsized, which is why this runs a second
     * time once they have all reported in.
     *
     * @return TRUE if a stored position was applied.
     */
    function restorePosition(): boolean {
      if (!wrapper) {
        return false;
      }
      const rawLeft = localStorage.getItem(id + '-scroll-l');
      const rawTop = localStorage.getItem(id + '-scroll-t');
      if (rawLeft === null && rawTop === null) {
        return false;
      }
      const left = parseInt(rawLeft || '0', 10);
      const top = parseInt(rawTop || '0', 10);
      if (!view.compare) {
        // One frame on screen, always desktop on open, so a stored horizontal
        // offset would only aim beside it: it was measured on whatever layout
        // was showing when it was saved.
        centerIframe(view.shown, 'auto');
      }
      else {
        wrapper.scrollLeft = Number.isNaN(left) ? 0 : left;
      }
      wrapper.scrollTop = Number.isNaN(top) ? 0 : top;
      return true;
    }

    /**
     * Records the canvas position once a smooth scroll has come to rest.
     *
     * Dragging can save on mouseup because the canvas is already where it ends
     * up. The size and scale buttons scroll with behavior:'smooth', which
     * animates — reading the offsets straight after the call would store where
     * the canvas set off from, which is what made those buttons restore the
     * previous manual position instead of their own.
     */
    let settleTimer: number | undefined;
    let settling = false;
    const onSettleScroll = (): void => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        if (wrapper) {
          wrapper.removeEventListener('scroll', onSettleScroll);
        }
        settling = false;
        savePosition();
      }, 120);
    };
    function savePositionWhenSettled(): void {
      if (!wrapper) {
        return;
      }
      if (!settling) {
        wrapper.addEventListener('scroll', onSettleScroll);
        settling = true;
      }
      // Arm the timer up front: if the target is already in view no scroll
      // event ever fires, and the position still needs recording.
      onSettleScroll();
    }

    /**
     * Whether a canvas position was left behind to go back to.
     */
    function hasStoredPosition(): boolean {
      return localStorage.getItem(id + '-scroll-l') !== null
        || localStorage.getItem(id + '-scroll-t') !== null;
    }

    const drag = container.querySelector('.neo-alchemist-manage--drag') as HTMLElement;
    waitForAllIframesToLoad(iframes).then(() => {
      if (drag) {
        dragInit(drag);
      }
    });

    const captureButton = document.getElementById('neo-alchemist-thumbnail-capture-button');
    let captureRequestId = '';
    let captureToolbar: HTMLElement | null = null;
    let captureButtonLabel = captureButton ? getButtonLabel(captureButton) : '';
    // Where the saved component editor's capture lands: 'component' (its own
    // neo_config_file) or 'folder' (the SDC's thumbnail.png). Only offered
    // when the button carries the folder endpoint, i.e. in local development.
    let captureTarget = 'component';
    if (captureButton) {
      captureButton.addEventListener('click', (e) => {
        e.preventDefault();
        if (captureRequestId) {
          return;
        }
        const iframe = getIframe('desktop');
        if (!iframe || !iframe.contentWindow) {
          return;
        }
        captureRequestId = window.crypto && 'randomUUID' in window.crypto
          ? window.crypto.randomUUID()
          : Date.now() + '-' + Math.random();
        captureTarget = captureButton.dataset.captureTarget || 'component';
        captureButton.setAttribute('disabled', 'disabled');
        setButtonLabel(captureButton, Drupal.t('Composing thumbnail…'));
        // The thumbnail is framed in the desktop preview, so that is the one
        // that has to be on screen.
        if (!view.compare && view.shown !== 'desktop') {
          showSize('desktop');
        }
        enterPreviewView();
        centerIframe('desktop', 'smooth');
        postToDesktop({ type: 'thumbnailCaptureStart' });
      });
    }

    // Maximize the preview while composing a thumbnail so more of the component
    // is visible, remembering the current view to restore afterwards.
    let priorViewButton: HTMLElement | null = null;
    function enterPreviewView(): void {
      const activeView = container.querySelector('.neo-alchemist--sizing.is-active');
      priorViewButton = activeView instanceof HTMLElement ? activeView : null;
      const previewView = container.querySelector('.neo-alchemist-manage--size-contract');
      if (previewView instanceof HTMLElement && previewView !== priorViewButton) {
        previewView.click();
      }
    }

    function restorePriorView(): void {
      if (priorViewButton) {
        priorViewButton.click();
        priorViewButton = null;
      }
    }

    function postToDesktop(message: Record<string, unknown>): void {
      const iframe = getIframe('desktop');
      if (iframe && iframe.contentWindow && captureRequestId) {
        iframe.contentWindow.postMessage(
          Object.assign({ requestId: captureRequestId }, message),
          window.location.origin,
        );
      }
    }

    // The framing toolbar lives in the parent window so it stays fixed in the
    // viewport regardless of how tall the preview iframe grows. It drives the
    // in-iframe crop frame via postMessage.
    function buildCaptureToolbar(cfg: { width: number, minWidth: number, maxWidth: number, valign?: string }): void {
      removeCaptureToolbar();
      const bar = document.createElement('div');
      bar.className = 'neo-alchemist-capture-toolbar';

      const hint = document.createElement('span');
      hint.className = 'neo-alchemist-capture-toolbar__hint';
      hint.textContent = Drupal.t('Sized to fit');
      bar.appendChild(hint);

      // Vertical alignment of the content when a short component is stretched.
      const activeValign = cfg.valign || 'center';
      const alignGroup = document.createElement('div');
      alignGroup.className = 'neo-alchemist-capture-toolbar__group';
      const alignLabel = document.createElement('span');
      alignLabel.className = 'neo-alchemist-capture-toolbar__label';
      alignLabel.textContent = Drupal.t('Align');
      alignGroup.appendChild(alignLabel);
      const alignButtons = document.createElement('div');
      alignButtons.className = 'btn-group';
      ([['Top', 'top'], ['Center', 'center'], ['Bottom', 'bottom']] as [string, string][]).forEach(([label, value]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn btn-xs' + (value === activeValign ? ' is-active' : '');
        b.textContent = label;
        b.addEventListener('click', () => {
          alignButtons.querySelectorAll('button').forEach(el => el.classList.remove('is-active'));
          b.classList.add('is-active');
          postToDesktop({ type: 'thumbnailCaptureValign', value });
        });
        alignButtons.appendChild(b);
      });
      alignGroup.appendChild(alignButtons);
      bar.appendChild(alignGroup);

      const widthGroup = document.createElement('div');
      widthGroup.className = 'neo-alchemist-capture-toolbar__group';
      const widthLabel = document.createElement('span');
      widthLabel.className = 'neo-alchemist-capture-toolbar__label';
      widthLabel.textContent = Drupal.t('Width');
      const slider = document.createElement('input');
      slider.type = 'range';
      slider.min = String(cfg.minWidth);
      slider.max = String(cfg.maxWidth);
      slider.step = '10';
      slider.value = String(cfg.width);
      const readout = document.createElement('span');
      readout.className = 'neo-alchemist-capture-toolbar__readout';
      readout.textContent = cfg.width + 'px';
      slider.addEventListener('input', () => {
        readout.textContent = slider.value + 'px';
        postToDesktop({ type: 'thumbnailCaptureWidth', width: parseInt(slider.value, 10) });
      });
      widthGroup.appendChild(widthLabel);
      widthGroup.appendChild(slider);
      widthGroup.appendChild(readout);
      bar.appendChild(widthGroup);

      const shared = captureButton ? captureButton.dataset.captureShared : undefined;
      if (shared) {
        const targetGroup = document.createElement('div');
        targetGroup.className = 'neo-alchemist-capture-toolbar__group';
        const targetLabel = document.createElement('span');
        targetLabel.className = 'neo-alchemist-capture-toolbar__label';
        targetLabel.textContent = Drupal.t('Save to');
        targetGroup.appendChild(targetLabel);
        const targetButtons = document.createElement('div');
        targetButtons.className = 'btn-group';
        ([
          [Drupal.t('This component'), 'component'],
          [Drupal.formatPlural(parseInt(shared, 10), 'Component folder (1 component)', 'Component folder (@count components)'), 'folder'],
        ] as [string, string][]).forEach(([label, value]) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'btn btn-xs' + (value === captureTarget ? ' is-active' : '');
          b.textContent = label;
          b.addEventListener('click', () => {
            targetButtons.querySelectorAll('button').forEach(el => el.classList.remove('is-active'));
            b.classList.add('is-active');
            captureTarget = value;
          });
          targetButtons.appendChild(b);
        });
        targetGroup.appendChild(targetButtons);
        bar.appendChild(targetGroup);
      }

      const actions = document.createElement('div');
      actions.className = 'neo-alchemist-capture-toolbar__group neo-alchemist-capture-toolbar__actions';
      const capture = document.createElement('button');
      capture.type = 'button';
      capture.className = 'btn btn-xs btn-alert';
      capture.textContent = Drupal.t('Capture');
      capture.addEventListener('click', () => postToDesktop({ type: 'thumbnailCaptureCommit' }));
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'btn btn-xs';
      cancel.textContent = Drupal.t('Cancel');
      cancel.addEventListener('click', () => postToDesktop({ type: 'thumbnailCaptureAbort' }));
      actions.appendChild(capture);
      actions.appendChild(cancel);
      bar.appendChild(actions);

      document.body.appendChild(bar);
      captureToolbar = bar;
    }

    function removeCaptureToolbar(): void {
      if (captureToolbar) {
        captureToolbar.remove();
        captureToolbar = null;
      }
    }

    function getButtonLabel(button: HTMLElement): string {
      return button instanceof HTMLInputElement ? button.value : (button.textContent || '');
    }

    function setButtonLabel(button: HTMLElement, label: string): void {
      if (button instanceof HTMLInputElement) {
        button.value = label;
      }
      else {
        button.textContent = label;
      }
    }

    function resetCaptureButton(): void {
      captureRequestId = '';
      removeCaptureToolbar();
      restorePriorView();
      if (captureButton) {
        captureButton.removeAttribute('disabled');
        setButtonLabel(captureButton, captureButtonLabel);
      }
    }

    function showCaptureMessage(text: string, type: 'status' | 'error'): void {
      toast(text, type);
    }

    /**
     * Wait for a selector to appear under root, surviving AJAX DOM swaps.
     *
     * Keys on stable name attributes rather than Drupal's ajax-wrapper ids,
     * which get an incremented suffix on every rebuild.
     */
    function waitForElement(root: HTMLElement, selector: string, timeout: number): Promise<HTMLElement> {
      return new Promise((resolve, reject) => {
        const existing = root.querySelector(selector) as HTMLElement | null;
        if (existing) {
          resolve(existing);
          return;
        }
        const timer = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error('Timed out waiting for ' + selector));
        }, timeout);
        const observer = new MutationObserver(() => {
          const el = root.querySelector(selector) as HTMLElement | null;
          if (el) {
            window.clearTimeout(timer);
            observer.disconnect();
            resolve(el);
          }
        });
        observer.observe(root, { childList: true, subtree: true });
      });
    }

    /**
     * Feed a captured image into the thumbnail managed-file element.
     *
     * Behaves exactly as if the user picked the file by hand: core's
     * fileAutoUpload behavior reacts to the change event and runs the
     * element's upload AJAX, so all neo_config_file machinery (rename,
     * dependencies, permanent-on-save) applies unchanged.
     */
    async function attachThumbnail(file: File): Promise<void> {
      const formElement = captureButton ? captureButton.closest('form') as HTMLElement | null : null;
      if (!formElement) {
        resetCaptureButton();
        return;
      }
      try {
        let input = formElement.querySelector('input[type="file"][name="files[thumbnail]"]') as HTMLInputElement | null;
        if (!input) {
          // A thumbnail already exists: trigger the element's Remove so the
          // upload input comes back. Drupal AJAX buttons act on mousedown.
          const removeButton = formElement.querySelector('[name="thumbnail_remove_button"]');
          if (!removeButton) {
            throw new Error('Thumbnail field not found.');
          }
          removeButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          input = await waitForElement(formElement, 'input[type="file"][name="files[thumbnail]"]', 15000) as HTMLInputElement;
        }
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        // The remove button only renders once the element holds a file, so its
        // appearance confirms the upload completed.
        await waitForElement(formElement, '[name="thumbnail_remove_button"]', 30000);
        captureButtonLabel = Drupal.t('Re-capture thumbnail');
        resetCaptureButton();
        showCaptureMessage(Drupal.t('Thumbnail captured — save the component to keep it.'), 'status');
      }
      catch (_error) {
        resetCaptureButton();
        showCaptureMessage(Drupal.t('The captured thumbnail could not be attached — check the form for details.'), 'error');
      }
    }

    /**
     * POST a captured PNG into the component's own directory.
     *
     * Used by the raw-SDC preview workspace, where the image belongs beside
     * the .component.yml — so it travels with the component in git — rather
     * than in a config file, and by the saved component editor when the
     * folder is picked as the target. Unlike attachThumbnail() this needs no
     * save step: the server writes the file and core picks it up on the next
     * request.
     *
     * The button only carries a URL when the server has already decided the
     * write is possible, so an error here is genuinely exceptional.
     */
    async function uploadThumbnail(url: string, blob: Blob): Promise<void> {
      if (captureButton) {
        setButtonLabel(captureButton, Drupal.t('Saving thumbnail…'));
      }
      try {
        const response = await fetch(url, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'image/png' },
          body: blob,
        });
        const result = await response.json().catch(() => ({} as any));
        if (!response.ok) {
          throw new Error(result.message || response.statusText);
        }
        captureButtonLabel = Drupal.t('Re-capture thumbnail');
        resetCaptureButton();
        // On the saved component editor, a thumbnail of its own would keep
        // overriding the folder one, so it is removed (kept off on save).
        const formElement = captureButton ? captureButton.closest('form') as HTMLElement | null : null;
        const removeButton = formElement ? formElement.querySelector('[name="thumbnail_remove_button"]') : null;
        const markFolderSource = () => {
          const source = document.querySelector('.neo-alchemist--thumbnail-source');
          if (source) {
            source.textContent = Drupal.t('From the component folder (shared).');
          }
        };
        if (formElement && removeButton) {
          removeButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
          // The removal rebuilds the field, description included, so the
          // source is only marked once the upload input is back.
          waitForElement(formElement, 'input[type="file"][name="files[thumbnail]"]', 15000)
            .then(markFolderSource, () => {});
        }
        else {
          markFolderSource();
        }
        showCaptureMessage(removeButton
          ? Drupal.t('Thumbnail written to @path. Save the component so it uses it instead of its own.', {
            '@path': result.path || 'thumbnail.png',
          })
          : Drupal.t('Thumbnail written to @path', {
            '@path': result.path || 'thumbnail.png',
          }), 'status');
        // Every capture writes the same filename, so the preview only updates
        // if it takes the cache-busted URL the server just handed back.
        const preview = document.querySelector('.neo-alchemist--thumbnail-preview') as HTMLImageElement | null;
        if (preview && result.url) {
          preview.src = result.url;
        }
      }
      catch (error) {
        resetCaptureButton();
        showCaptureMessage(Drupal.t('The thumbnail could not be saved: @message', {
          '@message': (error as Error).message || Drupal.t('unknown error'),
        }), 'error');
      }
    }

    if (messages) {
      setTimeout(() => {
        messages.classList.add('opacity-100');
        messages.classList.remove('invisible', 'opacity-0');
        setTimeout(() => {
          const debug = messages.querySelector('.sf-dump') || messages.querySelector('.kint-rich');
          if (!debug) {
            const children = messages.querySelector('.messages--wrapper') as HTMLElement;
            if (children) {
              fadeOutAndRemove(children);
            }
          }
        }, 3000);
      }, 100);
    }

    function frameWrap(size: string): HTMLElement | null {
      return getIframe(size)?.closest<HTMLElement>('.neo-alchemist--iframe-wrapper') ?? null;
    }

    /**
     * Lays the canvas out for the mode: in Single only the shown size's frame
     * takes room, in Compare every frame does.
     *
     * The others are hidden in place rather than removed or given
     * display:none — see .is-hidden in component-parent.css — so they keep
     * their documents and their viewport width. data-alchemist-single tells
     * the layout editor's CSS which size's outlines may show.
     */
    function viewLayout(): void {
      const visible = framesVisible(container);
      frameSizes.forEach(size => {
        frameWrap(size)?.classList.toggle('is-hidden', !visible.includes(size));
      });
      if (view.compare) {
        delete container.dataset.alchemistSingle;
      }
      else {
        container.dataset.alchemistSingle = view.shown;
      }
      if (compareToggle) {
        togglePressed(compareToggle, view.compare);
      }
      focusButtonsSync();
    }

    /**
     * Applies a change of mode or size: lays the canvas out, starts the frames
     * it now uses that have not loaded — each in its slot with a loading
     * indicator until it has — and tells the layout editor the frames moved.
     */
    function viewApply(): void {
      viewLayout();
      framesVisible(container).forEach(size => {
        const iframe = getIframe(size);
        const wrap = frameWrap(size);
        if (iframe && wrap?.querySelector('.neo-alchemist--iframe-loading')) {
          wrap.classList.toggle('is-loading', frameState(iframe) !== 'ready');
        }
      });
      staggerIframeLoads(iframes);
      container.dispatchEvent(new CustomEvent('alchemistManageView', {
        detail: { compare: view.compare, visible: framesVisible(container) },
      }));
      // After the event, which the layout editor answers by drawing any frame
      // ready to be drawn: a stale one is not, and stays stale until its own
      // document says otherwise. One render for every frame shown stale.
      const stale = framesVisible(container)
        .map(size => getIframe(size))
        .filter((iframe): iframe is HTMLIFrameElement => !!iframe && frameState(iframe) === 'stale');
      if (stale.length) {
        if (Drupal.neoAlchemist?.refreshStale) {
          Drupal.neoAlchemist.refreshStale(stale);
        }
        else {
          stale.forEach(iframe => iframe.contentWindow?.location.reload());
        }
      }
    }

    /**
     * Puts a size on screen. In Single it becomes the one frame shown,
     * centred; in Compare the canvas scrolls to it.
     */
    function showSize(size: NeoAlchemistFrameSize): void {
      const iframe = getIframe(size);
      if (!iframe) {
        return;
      }
      if (view.compare) {
        focusButtonsSync(size);
        iframe.closest('.neo-alchemist--iframe-wrapper')?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
          inline: 'center',
        });
      }
      else {
        view.shown = size;
        viewApply();
        centerIframe(size, 'auto');
      }
      savePositionWhenSettled();
    }

    /**
     * Turns Compare on or off.
     *
     * On: every frame comes back, missing ones loading one at a time, and the
     * frame that was on screen stays where it was. Off: back to Single on
     * whichever size was most in view.
     */
    function compareSet(on: boolean): void {
      if (on === view.compare) {
        return;
      }
      if (on) {
        const wrap = frameWrap(view.shown);
        const before = wrap?.getBoundingClientRect().left ?? 0;
        view.compare = true;
        compareStore(true);
        viewApply();
        if (wrap && wrapper) {
          wrapper.scrollLeft += wrap.getBoundingClientRect().left - before;
        }
        // Measured where the canvas has just been put back to.
        focusButtonsSync();
      }
      else {
        const size = (getMostVisibleIframe()?.dataset.size || view.shown) as NeoAlchemistFrameSize;
        view.compare = false;
        compareStore(false);
        view.shown = size;
        viewApply();
        centerIframe(size, 'auto');
      }
      savePositionWhenSettled();
    }

    /**
     * Marks a zoom or size toggle on or off.
     *
     * The class is what the button looks like; aria-pressed is what it says,
     * and the two must never disagree.
     */
    function togglePressed(button: Element, on: boolean): void {
      button.classList.toggle('is-active', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    /**
     * Fills a band or dock button's tooltip as it opens.
     *
     * The tooltip says what the button does, never its label, from
     * data-alchemist-tip (ComponentManageHelper::applyBandTip()). Two things
     * only the moment of opening knows: whether the label is on screen —
     * headerFit() hides it as the band narrows, and then the name leads the
     * tooltip in bold — and whether a device button is the one shown, which
     * says so instead (data-alchemist-tip-active). Read then rather than kept
     * in step, so neither headerFit() nor the size toggles need to know.
     * Capture, so it runs before the tooltip's own mouseenter and focus.
     */
    function tipFill(event: Event): void {
      const button = (event.target as Element | null)?.closest<HTMLElement>('[data-alchemist-tip]');
      const tip = (button as any)?._tippy;
      if (!button || !tip || !container.contains(button)) {
        return;
      }
      const text = (button.classList.contains('is-active') && button.dataset.alchemistTipActive) || button.dataset.alchemistTip || '';
      const name = button.dataset.alchemistTipName;
      // A label is hidden either clipped to 1px (the narrow band's panel and
      // Layers labels) or not displayed (Add's full name, for "Add").
      const named = [...button.querySelectorAll<HTMLElement>('.neo-icon-label')].some(label => label.offsetWidth > 1);
      if (!name || named) {
        tip.setContent(text);
        return;
      }
      const content = document.createElement('span');
      const strong = document.createElement('strong');
      strong.className = 'block';
      strong.textContent = name;
      content.append(strong, text);
      tip.setContent(content);
    }
    container.addEventListener('mouseover', tipFill, true);
    container.addEventListener('focusin', tipFill, true);

    /**
     * Marks the size button for what is on screen: the shown size in Single,
     * else the given size, else the frame most in view.
     */
    function focusButtonsSync(size?: string | null): void {
      const active = !view.compare ? view.shown : (size ?? getMostVisibleIframe()?.dataset.size ?? null);
      container.querySelectorAll<HTMLElement>('.neo-alchemist--focus').forEach(button => {
        togglePressed(button, button.dataset.size === active);
      });
    }

    // The dock's zoom presets: a menu off the zoom value. Opens closed every
    // time; only the zoom it sets is remembered.
    const zoomValue = container.querySelector<HTMLElement>('.neo-alchemist--zoom-value');
    const zoomMenu = container.querySelector<HTMLElement>('.neo-alchemist--zoom-menu');
    const compareToggle = container.querySelector<HTMLElement>('.neo-alchemist--compare');
    const zoomMenuToggle = (open: boolean) => {
      if (!zoomValue || !zoomMenu) {
        return;
      }
      zoomMenu.hidden = !open;
      zoomValue.classList.toggle('is-active', open);
      zoomValue.setAttribute('aria-expanded', open ? 'true' : 'false');
      const method = open ? 'addEventListener' : 'removeEventListener';
      document[method]('keydown', zoomMenuKey as EventListener, true);
      document[method]('pointerdown', zoomMenuPointer as EventListener, true);
      window[method]('blur', zoomMenuBlur);
      if (open) {
        zoomMenu.querySelector<HTMLElement>('.is-active, button')?.focus();
      }
    };
    const zoomMenuKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        zoomMenuToggle(false);
        zoomValue?.focus();
      }
    };
    const zoomMenuPointer = (e: PointerEvent) => {
      if (!zoomValue?.parentElement?.contains(e.target as Node)) {
        zoomMenuToggle(false);
      }
    };
    // A click into a preview frame never reaches this document; it blurs it.
    const zoomMenuBlur = () => {
      window.setTimeout(() => {
        if (document.activeElement instanceof HTMLIFrameElement) {
          zoomMenuToggle(false);
        }
      });
    };
    zoomValue?.addEventListener('click', (e) => {
      e.preventDefault();
      zoomMenuToggle(!!zoomMenu?.hidden);
    });
    compareToggle?.addEventListener('click', (e) => {
      e.preventDefault();
      compareSet(!view.compare);
    });

    // Before anything measures the canvas: setScale() and restorePosition()
    // below centre on a frame that has to be in its place already.
    viewLayout();

    // Watch for errors.
    iframes.forEach(iframe => {
      if (iframe.dataset.size === 'desktop') {
        const wrap = iframe.closest('.neo-alchemist--iframe-wrapper') as HTMLElement;
        if (wrap && wrap.clientWidth > window.innerWidth && window.innerWidth > 920) {
          wrap.style.width = (window.innerWidth - 20 ) + 'px';
        }
      }
      iframe.onload = () => {
        // Reported in, so the slot can stop saying it is coming.
        if (iframeHasLoaded(iframe)) {
          iframe.closest('.neo-alchemist--iframe-wrapper')?.classList.remove('is-loading');
        }
        if (iframe.contentWindow) {
          const html = iframe.contentWindow.document.querySelector('html');
          if (html && !html.classList.contains('js') && wrapper) {
            wrapper.style.visibility = '';
            iframe.style.height = html.offsetHeight + 'px';
          }
        }
      };
    });

    // Only after every onload above is registered, so no deferred frame can
    // load before its handler exists.
    staggerIframeLoads(iframes);

    // Expand widens the pane, not the fields band `scroll` may now point at:
    // the pane is what holds the side panel's width (see --form-scroll in
    // component-parent.css). The panel never widens itself to fit a field —
    // fields shrink to the pane, and Expand is the way to see one whole.
    const pane = container.querySelector('.neo-alchemist-manage--form-scroll') as HTMLElement;
    if (pane && formWrapper) {
      const expand = formWrapper.querySelector('.neo-alchemist-manage--expand') as HTMLElement;
      const collapse = formWrapper.querySelector('.neo-alchemist-manage--collapse') as HTMLElement;
      if (drag && expand && collapse) {
        expand.addEventListener('click', function (e) {
          e.preventDefault();
          drag.style.opacity = '0';
          expand.classList.toggle('hidden');
          collapse.classList.toggle('hidden');
          pane.classList.toggle('expanded');
        });
        collapse.addEventListener('click', function (e) {
          e.preventDefault();
          drag.style.opacity = '';
          expand.classList.toggle('hidden');
          collapse.classList.toggle('hidden');
          pane.classList.toggle('expanded');
        });
      }
    }

    // The preview area — the canvas and the dock floating over it — is what
    // Form / Split / Preview View size, so the dock goes with the canvas.
    const preview = wrapper.closest<HTMLElement>('.neo-alchemist-manage--preview') ?? wrapper;
    const active: string = localStorage.getItem('neo-alchemist-size') || 'split';
    [
      {id: 'expand', contentHeight: '0%', formHeight: '100%', hideIframe: true, hideForm: false, active: active === 'expand'},
      {id: 'split', contentHeight: '50%', formHeight: '50%', hideIframe: false, hideForm: false, active: active === 'split'},
      {id: 'contract', contentHeight: '100%', formHeight: '0%', hideIframe: false, hideForm: true, active: active === 'contract'}
    ].forEach(data => {
      once('neo.alchemist', '.neo-alchemist-manage--size-' + data.id, container).forEach(el => {
        if (data.active) {
          el.classList.add('is-active');
          preview.style.height = data.contentHeight;
          formWrapper.style.height = data.formHeight;
        }
        preview.style.transition = 'all 500ms';
        formWrapper.style.transition = 'all 500ms';
        el.addEventListener('click', (e) => {
          e.preventDefault();
          const sizes = container.querySelectorAll('.neo-alchemist--sizing');
          sizes.forEach((el) => {
            el.classList.remove('is-active');
          });
          localStorage.setItem('neo-alchemist-size', data.id);
          el.classList.add('is-active');
          preview.style.height = data.contentHeight;
          preview.style.transform = data.hideIframe ? 'scale(0.5)' : '';
          preview.style.opacity = data.hideIframe ? '0' : '';
          formWrapper.style.height = data.formHeight;
          formWrapper.style.transform = data.hideForm ? 'scale(0.5)' : '';
          formWrapper.style.opacity = data.hideForm ? '0' : '';
        });
      });
    });

    let sizeCount = 0;
    let activePropId: string | null = null;
    // Set when the highlight is a row rather than a single prop: the row's
    // fields, outlined together as the one card they are.
    let activePropIds: string[] | null = null;
    let activePropLabel = '';
    let propExpiryTimer = 0;
    let hintedWrapper: HTMLElement | null = null;
    let suppressFocusin = false;

    /**
     * How long an untouched highlight survives.
     *
     * A backstop, not a behaviour: the outline should normally go when focus
     * leaves the form or Escape is pressed, and this only catches the cases
     * neither reaches — focus lost to browser chrome, a preview reloaded out
     * from under it. Long enough that it never fires on someone who is simply
     * reading the preview they just lit up.
     */
    const PROP_EXPIRY_MS = 10000;

    /**
     * Restarts the expiry countdown.
     *
     * The timer lives here rather than in the preview because the preview is
     * not the owner: `operations.size` re-posts `activePropId` to any frame
     * that reports a resize, so an outline the preview had expired locally
     * would be resurrected by the next reflow. Clearing the id at the source is
     * what makes the expiry stick.
     */
    function restartPropExpiry(): void {
      window.clearTimeout(propExpiryTimer);
      if (!activePropId && !activePropIds) {
        return;
      }
      propExpiryTimer = window.setTimeout(() => {
        // A cursor sitting in the form is not an abandoned highlight — it is
        // the one thing that explains the outline. Expiring it there would
        // take the box away from someone still working in the field it
        // describes, which is the confusion this whole change is undoing. The
        // guarantee the backstop exists for is unaffected: every way of
        // leaving the field also leaves the form, and that clears outright.
        if (form && form.contains(document.activeElement)) {
          restartPropExpiry();
          return;
        }
        clearPropFocus();
      }, PROP_EXPIRY_MS);
    }
    const operations:any = {
      size: function (data:any) {
        const size = data.size;
        const height = Math.max(data.height, 0);
        const iframe = Array.from(iframes).find(el =>
          el.getAttribute('data-size') === size
        );
        if (iframe instanceof HTMLIFrameElement) {
          sizeCount++;
          if (pendingLocate) {
            iframe.contentWindow?.postMessage({ type: 'propLocate', locate: pendingLocate }, window.location.origin);
          }
          iframe.style.height = height + 'px';
          const iframeWrapper = iframe.closest('.neo-alchemist--iframe-wrapper') as HTMLIFrameElement;
          const iframeSize = iframeWrapper?.querySelector('.neo-alchemist--iframe-size') as HTMLIFrameElement;
          if (iframeSize) {
            iframeSize.innerHTML = iframe.clientWidth + '×' + height;
          }
          // Reveal as soon as the first preview has sized itself, not once all
          // of them have. The frames load in sequence now, so waiting for the
          // last would hold the page blank behind two loads the user is not
          // even looking at yet.
          if (wrapper && sizeCount >= 1) {
            wrapper.style.visibility = '';
          }
          // The frame reloads after every debounced form refresh and loses its
          // highlight state; size is the first message a fresh document sends.
          // Deliberately does not restart the expiry: a preview that reflows on
          // its own is not the editor still working, and letting it feed the
          // timer would keep a forgotten outline alive indefinitely.
          if (activePropId || activePropIds) {
            iframe.contentWindow?.postMessage({
              type: 'propFocus',
              propId: activePropId,
              propIds: activePropIds,
              label: activePropLabel,
            }, window.location.origin);
          }
        }
      },

      // A frame took a refresh in place (refreshPreview() in
      // component-child.ts), which fires no load event to clear its slot by.
      previewRefreshed: function (data:any) {
        getIframe(data.size)?.closest('.neo-alchemist--iframe-wrapper')?.classList.remove('is-loading');
        // A render in place sends no `size`, and the one the inspector asks for
        // on opening is what carries the component's prop map: a locate the
        // frame could not answer before can be answered now.
        if (pendingLocate) {
          getIframe(data.size)?.contentWindow?.postMessage({ type: 'propLocate', locate: pendingLocate }, window.location.origin);
        }
      },

      prop: function (data:any) {
        if (typeof data.propId === 'string' && data.propId) {
          const title = typeof data.title === 'string' ? data.title : '';
          // The inspector is still loading this component's form: outline the
          // prop now and let the form focus its field when it binds.
          if (!resolvePropWrapper(data.propId)
            && Drupal.neoAlchemist?.editor?.queueFieldFocus?.(data.propId, title)) {
            hintProp(null);
            setActiveProp(data.propId, null, title);
            postPropFocus();
            return;
          }
          focusProp(data.propId);
          return;
        }
        // Deselected in the preview — a click on empty space, or Escape in
        // there. Drop the highlight in every frame rather than leaving it on
        // the prop that was being edited a moment ago.
        hintProp(null);
        clearPropFocus();
      },

      // Which of the component's props that frame can currently see. Stored
      // against the frame that measured it, never merged: the frames are three
      // different renderings and a slider sits wherever each one left it.
      propItems: function (data:any) {
        if (!Array.isArray(data.items) || typeof data.size !== 'string') {
          return;
        }
        const report: Record<string, { visible: boolean; steerable: boolean }> = {};
        data.items.forEach((item:any) => {
          if (item && typeof item.propId === 'string' && item.propId) {
            report[item.propId] = { visible: !!item.visible, steerable: !!item.steerable };
          }
        });
        propItemsBySize[data.size] = report;
        renderArrayNav();
      },

      // How the preview matched each prop to an element. Developer-facing
      // only, so it stops here on a deployed site — the preview reports
      // regardless, because it has no way of knowing and no need to.
      propMatch: function (data:any) {
        if (!devMode || !Array.isArray(data.matches) || typeof data.size !== 'string') {
          return;
        }
        propMatchBySize[data.size] = data.matches.filter((match:any) =>
          match && typeof match.propId === 'string' && typeof match.outcome === 'string');
        renderWeakProps();
      },

      propHover: function (data:any) {
        // Hovering the preview is the editor at work, so it keeps the highlight
        // alive; the expiry is only meant to catch an abandoned one.
        restartPropExpiry();
        hintProp(typeof data.propId === 'string' ? data.propId : null);
      },

      messages: function (data:any) {
        const messages = document.querySelector('.alchemist-messages');
        if (messages) {
          const messagesContent = document.createElement('div');
          messagesContent.classList.add('neo-alchemist--messages-content');
          messagesContent.innerHTML = data.messages;
          messages.appendChild(messagesContent);
          setTimeout(() => {
            fadeOutAndRemove(messagesContent);
          }, 3000);
        }
      },

      thumbnailCaptureReady: function (data:any) {
        if (data.requestId !== captureRequestId) {
          return;
        }
        buildCaptureToolbar({
          width: data.width,
          minWidth: data.minWidth,
          maxWidth: data.maxWidth,
          valign: data.valign,
        });
      },

      thumbnailCaptureResult: function (data:any) {
        if (!captureButton || !captureRequestId || data.requestId !== captureRequestId) {
          return;
        }
        removeCaptureToolbar();
        restorePriorView();
        // The raw-SDC preview workspace has no managed-file element and no
        // config entity to hang the image on — it posts the PNG straight into
        // the component's own directory instead.
        // The saved component editor offers the folder too, when picked.
        const captureUrl = captureButton.dataset.captureUrl;
        if (captureUrl && (!captureButton.dataset.filename || captureTarget === 'folder')) {
          uploadThumbnail(captureUrl, data.blob);
          return;
        }
        const filename = (captureButton.dataset.filename || 'thumbnail') + '.png';
        attachThumbnail(new File([data.blob], filename, { type: 'image/png' }));
      },

      thumbnailCaptureCancel: function (data:any) {
        if (data.requestId !== captureRequestId) {
          return;
        }
        resetCaptureButton();
      },

      thumbnailCaptureError: function (data:any) {
        if (data.requestId !== captureRequestId) {
          return;
        }
        resetCaptureButton();
        showCaptureMessage(Drupal.t('Thumbnail capture failed: @message', {
          '@message': data.message || Drupal.t('unknown error'),
        }), 'error');
      },

      // A preview found the field a requested locate points at.
      propLocated: function (data:any) {
        if (!pendingLocate || typeof data.propId !== 'string' || !data.propId) {
          return;
        }
        pendingLocate = null;
        focusProp(data.propId);
      },
    };

    // A field focus asked for with this edit (Drupal.neoAlchemist.editor.focus()
    // in the layout editor). A shape id is focused as soon as the form is up;
    // a locate goes to the previews, which resolve it through the same prop
    // map their click-to-field uses and answer with `propLocated`. Each frame
    // is asked on its first `size` message — the first a fresh document sends,
    // by which point it has indexed its targets.
    let pendingLocate: NeoAlchemistLocate | null = null;

    /**
     * Takes up a field focus asked for along with the form now open.
     *
     * Asked for once per form: the inspector opens one per selection.
     */
    function claimRequestedFocus(): void {
      const requestedFocus = Drupal.neoAlchemist?.editor?.takeFieldFocus?.() ?? null;
      pendingLocate = requestedFocus?.locate ?? null;
      if (requestedFocus?.prop) {
        const prop = requestedFocus.prop;
        setTimeout(() => focusProp(prop));
      }
      if (pendingLocate) {
        const locate = pendingLocate;
        // Frames that are already up have sent their first `size` message,
        // which is where a fresh document is asked; ask them now.
        iframes.forEach(iframe => iframe.contentWindow?.postMessage({ type: 'propLocate', locate: locate }, window.location.origin));
        // Nothing found: the form stays open on the component, unfocused.
        setTimeout(() => {
          if (pendingLocate === locate) {
            pendingLocate = null;
          }
        }, 10000);
      }
    }

    /**
     * The form wrapper for a prop id, one trailing ~segment coarser on miss.
     *
     * Preview and form both carry the shape id verbatim in data-neo-prop, so
     * an exact hit covers rows, whose delta sits at its own depth in the id
     * (items~heading~1~title reaches that row's field and no other);
     * stripping handles hint-only ids whose child has no wrapper of its own
     * (heading~title → heading).
     */
    function resolvePropWrapper(propId: string): HTMLElement | null {
      // The inspector empties the dock on each selection, which leaves the
      // last form detached until the next one binds.
      if (!form?.isConnected) {
        resolveForm();
      }
      if (!form) {
        return null;
      }
      let candidate = propId;
      while (candidate) {
        const wrapper = form.querySelector<HTMLElement>('[data-neo-prop="' + CSS.escape(candidate) + '"]');
        if (wrapper) {
          return wrapper;
        }
        const idx = candidate.lastIndexOf('~');
        candidate = idx === -1 ? '' : candidate.substring(0, idx);
      }
      return null;
    }

    /**
     * Plays the attention flash on an element.
     */
    function flashElement(el: HTMLElement): void {
      el.classList.remove('neo-alchemist--prop-flash');
      // Force a restyle so a repeated click replays the animation.
      void el.offsetWidth;
      el.classList.add('neo-alchemist--prop-flash');
      el.addEventListener('animationend', () => {
        el.classList.remove('neo-alchemist--prop-flash');
      }, { once: true });
    }

    /**
     * Shows one tab pane and marks its tab selected.
     *
     * The panes are server-rendered visible so the form still works without
     * JS; the first call here is what hides the inactive ones.
     */
    function setTab(key: string): void {
      if (!form) {
        return;
      }
      form.querySelectorAll<HTMLElement>('.neo-alchemist--form-pane').forEach(pane => {
        pane.hidden = pane.dataset.neoAlchemistPane !== key;
      });
      form.querySelectorAll<HTMLElement>('[data-neo-alchemist-tab]').forEach(tab => {
        // aria-selected is the whole state: component-form.css draws the active
        // underline off it, so there are no classes to keep in step here.
        tab.setAttribute('aria-selected', tab.dataset.neoAlchemistTab === key ? 'true' : 'false');
      });
      // Report the open tab to the server. The debounced refresh replaces the
      // whole header, so the strip it sends back has to know which tab to mark
      // — otherwise every keystroke would snap the underline back to Content
      // while the pane on screen stayed where it was.
      const field = form.querySelector<HTMLInputElement>('[data-neo-alchemist-active-tab]');
      if (field) {
        field.value = key;
      }
    }

    /**
     * Reveals the tab pane holding an element, if it is in a hidden one.
     *
     * Tab state is plain DOM owned by this file, so unlike the Alpine-bound
     * accordion below this is a direct call rather than a synthetic click.
     */
    function revealTabFor(element: HTMLElement): boolean {
      const pane = element.closest<HTMLElement>('.neo-alchemist--form-pane');
      if (!pane || !pane.hidden) {
        return false;
      }
      setTab(pane.dataset.neoAlchemistPane || 'content');
      return true;
    }

    /**
     * Wires the tab strip and the state chips.
     *
     * Bound once against the container. The debounced refresh replaces the
     * whole header — the chips are a readout of the values being edited, so
     * they have to be rebuilt server-side — while the per-field and per-filter
     * ajax callbacks replace subtrees *inside* a pane. Every listener here is
     * therefore delegated on the form, which survives both.
     */
    function initTabs(): void {
      if (!form) {
        return;
      }
      const strip = form.querySelector<HTMLElement>('.neo-alchemist--form-tabs');
      if (!strip) {
        return;
      }

      // Delegated rather than bound to the strip and the chips themselves:
      // the refresh replaces the whole header, and a listener on an element
      // that gets swapped out goes with it. On the dock when there is one,
      // since the chips are moved up into its band (dockBandFill()); the last
      // form's listener goes with the last form.
      tabsListener?.abort();
      tabsListener = new AbortController();
      (form.closest<HTMLElement>('.neo-alchemist--dock') ?? form).addEventListener('click', event => {
        const tab = (event.target as HTMLElement).closest<HTMLElement>('[data-neo-alchemist-tab]');
        if (tab && tab.dataset.neoAlchemistTab) {
          setTab(tab.dataset.neoAlchemistTab);
          return;
        }

        const chip = (event.target as HTMLElement).closest<HTMLElement>('[data-neo-alchemist-chip]');
        if (!chip) {
          return;
        }
        setTab(chip.dataset.neoAlchemistChip || 'content');

        // A chip naming a prop goes through focusProp, which already reveals
        // the pane, opens any enclosing groups, scrolls, focuses the control
        // and flashes it. Only filters need the id path below — they are not
        // prop shapes and so carry no data-neo-prop.
        const prop = chip.dataset.neoAlchemistChipProp;
        if (prop) {
          focusProp(prop);
          return;
        }

        const targetId = chip.dataset.neoAlchemistChipTarget;
        if (!targetId) {
          return;
        }
        const target = form.querySelector<HTMLElement>('#' + CSS.escape(targetId));
        if (!target) {
          return;
        }
        openPropGroups(target);
        const scroller = scroll || formWrapper;
        if (scroller) {
          scrollPropIntoView(target, scroller);
        }
        flashElement(target);
      }, { signal: tabsListener.signal });

      const selected = strip.querySelector<HTMLElement>('[aria-selected="true"][data-neo-alchemist-tab]');
      setTab(selected?.dataset.neoAlchemistTab || 'content');
    }

    /**
     * Opens every collapsed group enclosing the wrapper, outermost first.
     *
     * @return TRUE if anything had to open (the caller then waits for the
     *   Alpine collapse transition before measuring).
     */
    function openPropGroups(wrapper: HTMLElement): boolean {
      const groups: HTMLElement[] = [];
      let node = wrapper.closest<HTMLElement>('details, .accordion-item');
      while (node) {
        groups.unshift(node);
        node = node.parentElement?.closest<HTMLElement>('details, .accordion-item') || null;
      }
      let opened = false;
      groups.forEach(group => {
        if (group instanceof HTMLDetailsElement) {
          if (!group.open) {
            group.open = true;
            opened = true;
          }
          return;
        }
        // Accordion items toggle through their Alpine-bound summary button.
        // The template writes `:aria-expanded` — an Alpine bind — so the plain
        // attribute this matches on only exists once Alpine has initialised.
        // Before that the group is left alone rather than opened blindly.
        const summary = group.querySelector<HTMLElement>(':scope > button[aria-expanded]');
        if (summary && summary.getAttribute('aria-expanded') !== 'true') {
          summary.click();
          opened = true;
        }
      });
      return opened;
    }

    /**
     * Restores a contracted form pane so a focused field is actually visible.
     *
     * Contract mode sets the form wrapper to `height: 0%` and fades it out, so
     * scrolling and focusing inside it would land somewhere the editor cannot
     * see. Clicking the split button rather than setting the styles directly
     * keeps the active-state classes and the remembered size in step with a
     * manual click.
     *
     * @return TRUE if the pane had to reopen (the caller then waits for the
     *   500ms height transition before measuring).
     */
    function reopenFormPane(): boolean {
      const contracted = container.querySelector<HTMLElement>('.neo-alchemist-manage--size-contract.is-active');
      if (!contracted) {
        return false;
      }
      const split = container.querySelector<HTMLElement>('.neo-alchemist-manage--size-split');
      if (!split) {
        return false;
      }
      split.click();
      return true;
    }

    /**
     * Brings the form field controlling a preview element into focus.
     */
    /**
     * Brings a prop's field forward in the form and highlights it.
     *
     * `propIds` and `label` are the row form: an array row carries no
     * data-neo-prop of its own, so it is named by the set of fields inside it
     * and outlined as the one card it is. `override` is that row's <details>,
     * which is what the arrival sequence below should open, scroll to and
     * flash — its first field is still what ends up focused, but scrolling to
     * the field alone would leave the row's own header above the fold.
     */
    function focusProp(propId: string, propIds: string[] | null = null, label = '', override: HTMLElement | null = null): void {
      const wrapper = override || resolvePropWrapper(propId);
      if (!wrapper) {
        return;
      }
      setActiveProp(propId, propIds, label);
      postPropFocus();
      // The hover hint has done its job the moment the click it was inviting
      // lands. Left up, it outlines the same wrapper the flash is about to
      // cross and the focus ring is about to settle on — three marks on one
      // field in under a second, which is what made the highlight look like it
      // was changing its mind rather than following you.
      hintProp(null);
      // The pane has to be visible before anything measures or scrolls inside
      // it, so this runs ahead of the group opening.
      revealTabFor(wrapper);
      const opened = openPropGroups(wrapper);
      const reopened = reopenFormPane();
      // A freshly opened accordion item is still mid x-collapse transition,
      // and a reopened form pane is mid height transition; measure once
      // whichever ran has settled.
      setTimeout(() => {
        // The side layout scrolls an inner pane, the footer layout scrolls the
        // form wrapper itself. Falling back keeps this working on the SDC
        // preview and component manage pages, which render the footer layout
        // and so have no --form-scroll element at all.
        const scroller = scroll || formWrapper;
        if (scroller) {
          scrollPropIntoView(wrapper, scroller);
        }
        // The per-field state controls (Default / Hide) now render in the
        // legend, which precedes the body — so a plain "first control" query
        // lands on the Default toggle rather than the field the user asked
        // for. Skip anything inside that options group, and anything not
        // rendered: a rich text field keeps its own textarea, hidden behind
        // the editor, ahead of the editor's editable, and focusing a hidden
        // control does nothing.
        const candidates = wrapper.querySelectorAll<HTMLElement>('input:not([type="hidden"]):not([disabled]), select, textarea, [contenteditable="true"], .ck-editor__editable');
        const input = [...candidates].find(el => !el.closest('.form--inline-min') && el.getClientRects().length > 0) || candidates[0];
        if (input) {
          suppressFocusin = true;
          input.focus({ preventScroll: true });
          setTimeout(() => {
            suppressFocusin = false;
          }, 0);
        }
        flashElement(wrapper);
      }, Math.max(opened ? 350 : 0, reopened ? 550 : 0));
    }

    /**
     * Soft pre-highlight while hovering a preview element.
     */
    function hintProp(propId: string | null): void {
      const wrapper = propId ? resolvePropWrapper(propId) : null;
      if (wrapper === hintedWrapper) {
        return;
      }
      if (hintedWrapper) {
        hintedWrapper.classList.remove('neo-alchemist--prop-hint');
      }
      hintedWrapper = wrapper;
      if (hintedWrapper) {
        hintedWrapper.classList.add('neo-alchemist--prop-hint');
      }
    }

    /**
     * Sends the active prop highlight to the previews.
     */
    function postPropFocus(frame?: HTMLIFrameElement): void {
      const targets = frame ? [frame] : Array.from(iframes);
      targets.forEach(target => {
        target.contentWindow?.postMessage({
          type: 'propFocus',
          propId: activePropId,
          propIds: activePropIds,
          label: activePropLabel,
        }, window.location.origin);
      });
    }

    /**
     * Drops the highlight everywhere.
     */
    function clearPropFocus(): void {
      if (!activePropId && !activePropIds) {
        return;
      }
      setActiveProp(null, null, '');
      postPropFocus();
    }

    function setActiveProp(propId: string | null, propIds: string[] | null, label: string): void {
      activePropId = propId;
      activePropIds = propIds;
      activePropLabel = label;
      restartPropExpiry();
    }

    /**
     * The row a focus event landed in, when it landed on the row's own chrome.
     *
     * An array row carries no `data-neo-prop` of its own, so focusing its
     * summary, drag handle or Remove button resolves up to the bare container
     * — and the preview then outlines every row at once. The tell is which way
     * round the two elements nest: `closest()` returns the innermost match, so
     * focus inside a real field resolves to that field's wrapper, which sits
     * *inside* the row. A wrapper that instead *contains* the row is the
     * container, which means the focus never reached a field.
     */
    function rowChromeFor(target: HTMLElement, wrapper: HTMLElement | null): HTMLElement | null {
      const row = target.closest<HTMLElement>('.neo-alchemist-draggable-item');
      return row && wrapper && wrapper.contains(row) ? row : null;
    }

    // Reverse direction: focusing a form field highlights the preview
    // element(s) it controls.
    function bindFocusTracking(): void {
      form.addEventListener('focusin', (e) => {
        if (suppressFocusin) {
          return;
        }
        const target = e.target as HTMLElement;
        // The stepper sits in the array's own legend, so focusing it resolves
        // to the array itself and would outline every row at once for the
        // moment before the step lands on one of them.
        if (target.closest('.neo-alchemist-array-nav')) {
          return;
        }
        const wrapper = target.closest<HTMLElement>('[data-neo-prop]');
        const propId = wrapper?.dataset.neoProp || null;
        const row = rowChromeFor(target, wrapper);
        // The row's own fields, named so the preview outlines that one card
        // rather than the whole list. Read straight from the DOM because
        // renumberDraggableList() keeps these deltas in visual order, which is
        // the order the preview renumbers to.
        const propIds = row
          ? [...row.querySelectorAll<HTMLElement>('[data-neo-prop]')]
            .map(el => el.dataset.neoProp || '')
            .filter(Boolean)
          : null;
        const label = row
          ? (row.querySelector<HTMLElement>('.details--title')?.textContent || '').trim()
          : '';
        if (propId === activePropId && sameIds(propIds, activePropIds)) {
          restartPropExpiry();
          return;
        }
        setActiveProp(propId, propIds, label);
        postPropFocus();
      });

      // Leaving the editor drops the highlight — it describes where the cursor
      // is, and once the cursor is gone it is describing nothing. Deferred and
      // re-checked against activeElement so a move between two fields, which
      // fires focusout before the next focusin, never blinks it; and so the
      // focus churn of an AJAX subtree swap settles first.
      //
      // The boundary is the editor, not the form, because the preview is the
      // other half of the same tool. Clicking an element in it moves focus onto
      // the <iframe>, which sits outside the form — so a form-shaped boundary
      // read the most ordinary gesture in the editor as leaving it, and cleared
      // the very outline that click had just asked for. Worse, invisibly: the
      // field this path focuses a moment later is focused programmatically,
      // under `suppressFocusin`, so nothing re-asserted the highlight and it
      // stayed gone.
      form.addEventListener('focusout', () => {
        window.setTimeout(() => {
          if (suppressFocusin) {
            return;
          }
          if (!container.contains(document.activeElement)) {
            clearPropFocus();
          }
        }, 150);
      });
    }

    function sameIds(a: string[] | null, b: string[] | null): boolean {
      if (!a || !b) {
        return a === b;
      }
      return a.length === b.length && a.every((id, i) => id === b[i]);
    }

    /**
     * What each preview last reported about which of its props are on screen.
     *
     * Kept per frame because the three previews disagree by design — a slider
     * sits on a different slide at each width, and the two lazy frames are not
     * even painting until they are scrolled to. Storing one report per size and
     * reading the one the editor is looking at is what stops the last frame to
     * speak from deciding what the form says.
     */
    const propItemsBySize: Record<string, Record<string, { visible: boolean; steerable: boolean }>> = {};

    /**
     * How the preview matched each prop, per frame.
     *
     * The preview reports every outcome; which of them is worth saying out
     * loud is decided here. Only `ambiguous` is — measured across four shipped
     * components, it never fires, and injecting the one surplus element that
     * caused the hero_s3 bug made it fire on exactly the three props that
     * element confused. The louder-looking outcomes were retired by the same
     * measurement: `positional` is how any repeating content matches (23 of
     * them across three components that are all correct), and `contested`
     * turned out to be driven by example content that reuses one href
     * everywhere rather than by anything a developer could fix.
     */
    const propMatchBySize: Record<string, Array<{ propId: string; title: string; outcome: string }>> = {};
    const WEAK_OUTCOMES = ['ambiguous'];
    // Set by the editor template when the site is somebody's working checkout.
    // Nothing below this point runs without it.
    const devMode = container.hasAttribute('data-alchemist-dev');
    let weakBadge: HTMLButtonElement | null = null;

    /**
     * Per array, the row its stepper last asked for while that ask is still in
     * flight — cleared by the report that confirms it.
     *
     * This is the one thing the form remembers, and it is intent rather than
     * state: what was asked for, never what is showing. The readout is still
     * derived from the preview every time, so it cannot drift.
     */
    const stepIntent = new WeakMap<HTMLElement, { index: number; at: number }>();
    // Covers the preview's whole reveal-retry budget (three asks, 1200ms
    // apart). Past that the component is not going to answer, and the row the
    // preview can actually see is the better place to count from.
    const STEP_INTENT_TTL = 4500;

    /**
     * The rows belonging to this array and not to an array nested inside it.
     *
     * A row carries no data-neo-prop, so the nearest one above it is its own
     * array's fieldset — and a nested array's rows answer with that array
     * instead. Same rule as draggableRows() in component-ajax-form.ts, reached
     * from the other end.
     */
    function arrayRows(fieldset: HTMLElement): HTMLElement[] {
      return Array.from(fieldset.querySelectorAll<HTMLElement>('.neo-alchemist-draggable-item'))
        .filter(row => row.closest<HTMLElement>('[data-neo-prop]') === fieldset);
    }

    /**
     * Reads the preview's report onto one array: which row is on screen, and
     * whether stepping through them is offered at all.
     *
     * Three row states, and the third is load-bearing. A row whose fields are
     * all empty renders nothing at all, so none of its ids come back — that is
     * `unknown`, not `hidden`, and reading it as hidden would make an array of
     * empty rows look like a fully collapsed slider.
     */
    function readArray(fieldset: HTMLElement, report: Record<string, { visible: boolean; steerable: boolean }> | null): {
      rows: HTMLElement[];
      onScreen: number;
      steerable: boolean;
    } {
      const rows = arrayRows(fieldset);
      let onScreen = -1;
      let anyHidden = false;
      let steerable = false;
      rows.forEach((row, idx) => {
        let reported = false;
        let visible = false;
        row.querySelectorAll<HTMLElement>('[data-neo-prop]').forEach(el => {
          const item = report?.[el.dataset.neoProp || ''];
          if (!item) {
            return;
          }
          reported = true;
          visible = visible || item.visible;
          steerable = steerable || item.steerable;
        });
        if (!reported) {
          return;
        }
        if (visible) {
          if (onScreen === -1) {
            onScreen = idx;
          }
          return;
        }
        anyHidden = true;
      });
      // Both halves are required: something must be off screen for stepping to
      // mean anything, and something must be on screen for the readout to name
      // a row. A component that answers no reveal fails the third test whatever
      // its markup does, so a control that nothing would respond to is never
      // drawn.
      return { rows, onScreen, steerable: steerable && anyHidden && onScreen !== -1 };
    }

    /**
     * The row a field's own label occupies, which is where its status belongs.
     *
     * Scoped to direct children throughout, because these wrappers nest — a
     * fieldset's legend is its own, but its descendants' labels are not, and
     * an unscoped lookup would hang a parent's flag on the first child field
     * it found. The order is the shapes a prop wrapper actually takes: a
     * fieldset with a legend, a draggable row with a summary, or a plain form
     * item with a label.
     */
    function weakFlagHost(wrapper: HTMLElement): HTMLElement | null {
      const region = wrapper.querySelector<HTMLElement>(':scope > fieldset > legend')
        || wrapper.querySelector<HTMLElement>(':scope > legend')
        || wrapper.querySelector<HTMLElement>(':scope > summary .details--title')
        || wrapper.querySelector<HTMLElement>(':scope > label')
        || wrapper.querySelector<HTMLElement>(':scope > .form-item--label');
      if (!region) {
        return null;
      }
      // Down to whatever actually holds the label text, which is where the
      // flag reads as qualifying the word rather than sitting near it. Both
      // shallower stopping points are wrong in their own way: a legend lays
      // its regions out as a row and gives the trailing one `ml-auto`, which
      // strands the flag a panel's width to the right, and the label block
      // inside it is a block, which drops the flag onto its own line. Finding
      // the text is what survives both, and any other label markup with them.
      const walker = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        if ((node.textContent || '').trim() && node.parentElement) {
          return node.parentElement;
        }
      }
      return region;
    }

    /**
     * Marks the fields whose preview element the matcher had to guess at, and
     * counts them in the top bar.
     *
     * The mark is a claim about the *editor*, not about the component: it says
     * this field's link to the preview is unreliable, so an outline drawn from
     * it may land on the wrong thing. That is worth a developer's attention
     * precisely because the failure is otherwise invisible — a wrong match
     * looks exactly like a right one.
     */
    function renderWeakProps(): void {
      if (!devMode || !form) {
        return;
      }
      const size = getMostVisibleIframe()?.getAttribute('data-size') || '';
      const report = propMatchBySize[size] || [];
      const weak = report.filter(match => WEAK_OUTCOMES.includes(match.outcome));

      form.querySelectorAll<HTMLElement>('.neo-alchemist--prop-weak-flag').forEach(el => el.remove());
      weak.forEach(match => {
        const wrapper = resolvePropWrapper(match.propId);
        const host = wrapper && weakFlagHost(wrapper);
        if (!host) {
          return;
        }
        const flag = document.createElement('span');
        flag.className = 'neo-alchemist--prop-weak-flag';
        flag.textContent = Drupal.t('unmatched');
        flag.title = Drupal.t(
          "The editor could not tell which element in the preview this field controls, so clicking it may highlight the wrong thing. Usually means something else in the markup carries the same value.",
        );
        host.appendChild(flag);
      });

      if (!weak.length) {
        weakBadge?.remove();
        weakBadge = null;
        return;
      }
      const topEnd = container.querySelector('.neo-alchemist-manage--top-end');
      if (!topEnd) {
        return;
      }
      if (!weakBadge) {
        weakBadge = document.createElement('button');
        weakBadge.type = 'button';
        weakBadge.className = 'neo-alchemist--weak-badge';
        weakBadge.addEventListener('click', () => {
          // The first one that actually has a field. focusProp does nothing at
          // all for a prop with no wrapper, so picking blindly can look like a
          // dead control.
          const match = weak.find(item => resolvePropWrapper(item.propId));
          if (match) {
            focusProp(match.propId);
          }
        });
        // Ahead of the scale and viewport controls, which are the settled
        // furniture of that corner.
        topEnd.insertBefore(weakBadge, topEnd.firstChild);
      }
      weakBadge.textContent = weak.length === 1
        ? Drupal.t('1 prop unmatched in preview')
        : Drupal.t('@count props unmatched in preview', { '@count': String(weak.length) });
      weakBadge.title = Drupal.t(
        'The editor could not tell which element these fields control, so highlighting them may be wrong. Props: @props',
        { '@props': weak.map(match => match.propId).join(', ') },
      );
    }

    /**
     * Repaints every array stepper and row marker from the current report.
     */
    function renderArrayNav(): void {
      if (!form) {
        return;
      }
      const size = getMostVisibleIframe()?.getAttribute('data-size') || '';
      const report = propItemsBySize[size] || null;
      form.querySelectorAll<HTMLElement>('.neo-alchemist-array-nav').forEach(nav => {
        const fieldset = nav.closest<HTMLElement>('[data-neo-prop]');
        if (!fieldset) {
          return;
        }
        const state = readArray(fieldset, report);
        // The preview has caught up with the last click, so stepping can go
        // back to counting from the row it can see.
        const intent = stepIntent.get(fieldset);
        if (intent && (intent.index === state.onScreen || Date.now() - intent.at >= STEP_INTENT_TTL)) {
          stepIntent.delete(fieldset);
        }
        nav.classList.toggle('is-active', state.steerable);
        const count = nav.querySelector<HTMLElement>('.neo-alchemist-array-nav--count');
        if (count) {
          count.textContent = state.steerable
            ? (state.onScreen + 1) + ' / ' + state.rows.length
            : '';
        }
        state.rows.forEach((row, idx) => {
          if (state.steerable && idx === state.onScreen) {
            row.setAttribute('aria-current', 'true');
            return;
          }
          row.removeAttribute('aria-current');
        });
      });
    }

    /**
     * Moves the preview one item along, by moving the form there.
     *
     * Everything past picking the row is the path a click on that row's header
     * already takes: focusProp opens it, scrolls it clear of the sticky
     * headers, focuses its first field and posts the highlight — and the
     * preview answers the highlight by revealing the item, because that is the
     * contract it already implements. So the readout is never set from here;
     * it is repainted by the report the preview sends once it has settled,
     * which is why it cannot end up describing a slide the component did not
     * actually move to.
     */
    function stepArray(button: HTMLElement): void {
      const fieldset = button.closest<HTMLElement>('[data-neo-prop]');
      if (!fieldset) {
        return;
      }
      const rows = arrayRows(fieldset);
      if (!rows.length) {
        return;
      }
      // Where the last click was headed, if the preview has not confirmed it
      // yet. The readout stays the preview's to tell — that is what stops it
      // drifting — but stepping cannot start from it, because confirmation
      // takes a round trip and about a quarter of a second. Counting from the
      // confirmed row meant two quick clicks both read "on row 1" and both
      // asked for row 2, so the second one bought nothing and the pair moved
      // one slide.
      const intent = stepIntent.get(fieldset);
      const from = intent && intent.index < rows.length && Date.now() - intent.at < STEP_INTENT_TTL
        ? intent.index
        : rows.findIndex(row => row.hasAttribute('aria-current'));
      const step = button.dataset.neoAlchemistStep === 'prev' ? -1 : 1;
      // Wraps rather than stopping: both slider engines in this site's theme
      // wrap, and a stepper that dead-ends where the component does not would
      // be describing a limit that is not there.
      const index = (Math.max(from, 0) + step + rows.length) % rows.length;
      const next = rows[index];
      const ids = Array.from(next.querySelectorAll<HTMLElement>('[data-neo-prop]'))
        .map(el => el.dataset.neoProp || '')
        .filter(Boolean);
      if (!ids.length) {
        return;
      }
      const label = (next.querySelector<HTMLElement>('.details--title')?.textContent || '').trim();
      stepIntent.set(fieldset, { index, at: Date.now() });
      focusProp(ids[0], ids, label, next);
    }

    onFormRebuild.push(renderArrayNav);
    // The preview is right not to resend after a form-only rebuild, so the
    // marks have to be put back from the report the parent already holds.
    onFormRebuild.push(renderWeakProps);

    function bindArrayNav(): void {
      form.addEventListener('click', (e: MouseEvent) => {
        const button = (e.target as HTMLElement).closest<HTMLElement>('[data-neo-alchemist-step]');
        if (!button) {
          return;
        }
        e.preventDefault();
        stepArray(button);
      });
    }

    {
      // The canvas scrolls between the three frames, and which one is in view
      // decides whose report the form is showing.
      if (wrapper) {
        let navScrollTimer: number | undefined;
        wrapper.addEventListener('scroll', () => {
          window.clearTimeout(navScrollTimer);
          navScrollTimer = window.setTimeout(() => {
            renderArrayNav();
            renderWeakProps();
          }, 120);
        });
      }
    }

    // Escape clears from the form side, and the preview routes its own Escape
    // up through the `prop` channel to land here too. Skipped while a dialog is
    // open so one press does not both close the dialog and drop the outline.
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open], .ui-dialog')) {
        return;
      }
      clearPropFocus();
    });

    // Pad the edges of the drag area
    const padding = Math.floor(document.body.clientWidth * 0.9);
    drag.style.paddingLeft = padding + 'px';
    drag.style.paddingRight = padding + 'px';

    // The zoom the editor chose: a fixed scale, or `fit` (the default), which
    // scales the frames to the canvas column and follows it as the docks open
    // and close and the window resizes. Only the choice is remembered; Fit's
    // scale is worked out each time.
    const storedScale = localStorage.getItem('neo-alchemist-scale') || 'fit';
    const scale: string = ['fit', '1', '0.75', '0.5'].includes(storedScale) ? storedScale : 'fit';
    const scaleButtons = container.querySelectorAll<HTMLElement>('.neo-alchemist--scale');
    // Smallest to largest: the order the dock's − and + step through.
    const scaleSteps = [
      {size: '50', scale: '0.5'},
      {size: '75', scale: '0.75'},
      {size: 'full', scale: '1'},
      {size: 'fit', scale: 'fit'},
    ];
    /**
     * Says the zoom in force on the dock's value, and stops − and + at the
     * ends of the steps.
     */
    const zoomValueSync = () => {
      const active = [...scaleButtons].find(button => button.classList.contains('is-active'));
      if (zoomValue && active) {
        zoomValue.textContent = active.textContent?.trim() ?? '';
      }
      const index = scaleSteps.findIndex(step => step.size === active?.dataset.size);
      container.querySelectorAll<HTMLElement>('.neo-alchemist--zoom-step').forEach(step => {
        const next = index + Number(step.dataset.step);
        if (next < 0 || next >= scaleSteps.length) {
          step.setAttribute('aria-disabled', 'true');
        }
        else {
          step.removeAttribute('aria-disabled');
        }
      });
    };
    scaleSteps.forEach(data => {
      once('neo.alchemist', '.neo-alchemist--scale[data-size="' + data.size + '"]', container).forEach(el => {
        togglePressed(el, scale === data.scale);
        el.addEventListener('click', (e) => {
          e.preventDefault();
          scaleButtons.forEach((other) => togglePressed(other, other === el));
          zoomValueSync();
          zoomMenuToggle(false);
          setScale(data.scale);
          // Only on click. setScale() also runs during init, where saving would
          // overwrite the stored position with the default one.
          savePositionWhenSettled();
        });
      });
    });
    // − and + press the preset next to the one in force.
    once('neo.alchemist', '.neo-alchemist--zoom-step', container).forEach(step => {
      step.addEventListener('click', (e) => {
        e.preventDefault();
        const active = [...scaleButtons].find(button => button.classList.contains('is-active'));
        const next = scaleSteps[scaleSteps.findIndex(data => data.size === active?.dataset.size) + Number(step.dataset.step)];
        if (next) {
          container.querySelector<HTMLElement>('.neo-alchemist--scale[data-size="' + next.size + '"]')?.click();
        }
      });
    });
    zoomValueSync();

    const scaleWrapper = container.querySelector('.neo-alchemist-manage--scale') as HTMLIFrameElement;
    // Declared ahead of the first setScale(), which reads them.
    let scaleChoice = scale;
    let scaleApplied = '';
    setScale(scale);

    // Restore here, and not a line earlier: setScale() puts a transform on the
    // canvas, which is what gives it its full scrollable width. Before that the
    // canvas is barely wider than the viewport, so a large stored offset clamps
    // to the old maximum and stays there. Restoring now — still ahead of the
    // reveal, which waits on the first preview reporting its size — means the
    // canvas is already in place when it appears, instead of being centred on
    // desktop and then jumping once every preview has loaded.
    restorePosition();

    // The form this editor has wired. A new one (the inspector opening another
    // component) is wired once; a rebuild of the same one is not.
    let boundForm: HTMLElement | null = null;
    // The tabs' and chips' delegated click listener, replaced with each form.
    let tabsListener: AbortController | null = null;
    function bindForm(): void {
      resolveForm();
      // Every attach, not only a new form's: a refresh re-renders the header
      // inside the same form.
      dockBandFill();
      if (!form || form === boundForm) {
        return;
      }
      if (boundForm) {
        // The last form's highlight described fields that are gone.
        hintedWrapper = null;
        clearPropFocus();
      }
      boundForm = form;
      initTabs();
      bindFocusTracking();
      bindArrayNav();
      claimRequestedFocus();
    }
    /**
     * Moves the form's name and summary chips up into the inspector's band.
     *
     * The band (neo-alchemist-manage.html.twig) is the dock's own, and outlives
     * every form loaded into it; the form renders the name and chips in its
     * header, and re-renders them on every refresh. A header that has just
     * been rendered still holds its name, so that is when both move up — a
     * per-field refresh deeper in the form leaves the band alone.
     */
    function dockBandFill(): void {
      const band = form?.closest('.neo-alchemist--dock')?.querySelector<HTMLElement>('.neo-alchemist--dock-band');
      const identity = form?.querySelector<HTMLElement>('.neo-alchemist--form-identity');
      if (!band || !identity) {
        return;
      }
      const chips = form?.querySelector<HTMLElement>('.neo-alchemist--form-chips');
      const identitySlot = band.querySelector<HTMLElement>('.neo-alchemist--dock-identity');
      if (identitySlot) {
        // The outgoing name's help tooltip is discarded with it.
        Drupal.detachBehaviors(identitySlot, drupalSettings, 'unload');
        identitySlot.replaceChildren(identity);
      }
      band.querySelector('.neo-alchemist--dock-chips')?.replaceChildren(...(chips ? [chips] : []));
      // The name's help badge (buildIdentity() in InstanceComponentForm) is a
      // tooltip. The form arrives by AJAX and this behavior can run before
      // neoTooltip's, so by the time that one searches the form for
      // `.use-neo-tooltip` the badge has already left it, and the ? did
      // nothing. Attaching here covers either order: once() skips a badge that
      // was already wired.
      Drupal.behaviors.neoTooltip?.attach(identity, drupalSettings);
    }

    bindForm();
    formBinders.push(bindForm);
    // A field asked for while the form is already open (components-parent.ts).
    container.addEventListener('neoAlchemistFieldFocus', () => claimRequestedFocus());

    // Fit follows the canvas column: a dock opening or closing, the window,
    // and Compare changing what the row holds.
    if (wrapper && typeof ResizeObserver !== 'undefined') {
      let refitTimer: number | undefined;
      new ResizeObserver(() => {
        window.clearTimeout(refitTimer);
        refitTimer = window.setTimeout(refit, 50);
      }).observe(wrapper);
    }
    container.addEventListener('alchemistManageView', () => refit());

    // The inspector's Expand: the dock takes the whole width, and the canvas
    // folds away behind it until Collapse (component-parent.css).
    const dock = container.querySelector<HTMLElement>('.neo-alchemist--dock');
    const dockExpand = container.querySelector<HTMLElement>('.neo-alchemist--dock-expand');
    if (dock && dockExpand) {
      dockExpand.addEventListener('click', (e) => {
        e.preventDefault();
        const on = !dock.classList.contains('is-expanded');
        dock.classList.toggle('is-expanded', on);
        dockExpand.setAttribute('aria-pressed', on ? 'true' : 'false');
        dockExpand.setAttribute('title', on ? Drupal.t('Collapse') : Drupal.t('Expand'));
        const label = dockExpand.querySelector('.sr-only');
        if (label) {
          label.textContent = on ? Drupal.t('Collapse') : Drupal.t('Expand');
        }
      });
    }

    scaleWrapper.addEventListener('transitionend', (event: TransitionEvent) => {
      // The row's own transform, and only that: the editor's canvas chrome
      // lives inside the row, and its transitions bubble here too — a
      // tooltip's entrance among them, which as a "zoom end" re-ran the
      // selection and closed the tooltip it had just opened.
      if (event.target === scaleWrapper && event.propertyName === 'transform') {
        anchorSettle();
        if (!view.compare) {
          // Sideways only: the vertical position is anchorHold()'s.
          centerIframe(view.shown, 'smooth', null);
          savePositionWhenSettled();
        }
        const customEvent = new CustomEvent('alchemistManageScaleEnd');
        container.dispatchEvent(customEvent);
      }
    });
    /**
     * The scale that fits the frames on screen into the canvas column.
     *
     * The frames keep their true widths, so breakpoints stay right; only the
     * view of them shrinks. Never above 1: a frame is not blown up past its
     * real size. Measured off the frame row's layout width, which a transform
     * does not change, and only the frames taking room count (Single hides the
     * others out of the row). Leaves a gutter beside the frames for the rail.
     */
    function fitScale(): string {
      const row = scaleWrapper?.firstElementChild as HTMLElement | null;
      const natural = row?.offsetWidth || 0;
      const available = wrapper?.clientWidth || 0;
      // Folded away (the dock expanded over it): keep what it had.
      if (!natural || available < 160) {
        return scaleApplied || '1';
      }
      // And room beside the frames for a selection's rail: at least `gutter`
      // on each side once scaled, which the row's own padding gives above
      // three-quarter scale and this gives below it.
      const style = window.getComputedStyle(row as HTMLElement);
      const padding = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const gutter = 48;
      const fit = Math.min(available / natural, (available - (gutter * 2)) / Math.max(1, natural - padding));
      return String(Math.max(0.05, Math.min(1, Math.floor(fit * 1000) / 1000)));
    }

    /**
     * Re-fits when the canvas column or the frames it shows change size.
     */
    function refit(): void {
      if (scaleChoice !== 'fit' || !initialized) {
        return;
      }
      if (fitScale() !== scaleApplied) {
        setScale('fit');
      }
    }

    /**
     * Keeps what sits at the middle of the canvas there while the scale changes.
     *
     * The frames scale from their top left, so a page scrolled down slid away
     * under every zoom — and the canvas refits whenever the inspector opens or
     * closes, so deselecting near the bottom of a page dropped the editor back
     * at its top. The middle of the view is remembered in the frames' own
     * pixels before the transform changes, and the scroll follows it every
     * animation frame while the transform eases, then once more when it ends
     * (or 600 ms on: a hidden tab runs no frames, an interrupted transition
     * sends no transitionend).
     */
    let anchorY: number | null = null;
    let anchorFrame: number | null = null;
    let anchorTimer: ReturnType<typeof setTimeout> | undefined;
    function renderedScale(): number {
      const natural = scaleWrapper?.offsetWidth || 0;
      const rendered = scaleWrapper?.getBoundingClientRect().width || 0;
      return natural && rendered ? rendered / natural : 1;
    }
    function scaleTop(): number {
      return scaleWrapper.getBoundingClientRect().top - wrapper.getBoundingClientRect().top + wrapper.scrollTop;
    }
    function anchorApply(): void {
      if (anchorY === null) {
        return;
      }
      wrapper.scrollTop = scaleTop() + (anchorY * renderedScale()) - (wrapper.clientHeight / 2);
    }
    function anchorHold(): void {
      if (!wrapper || !scaleWrapper) {
        return;
      }
      // A zoom that interrupts another keeps the first one's anchor.
      if (anchorY === null) {
        anchorY = (wrapper.scrollTop + (wrapper.clientHeight / 2) - scaleTop()) / renderedScale();
      }
      if (anchorFrame === null) {
        const follow = () => {
          anchorApply();
          anchorFrame = anchorY === null ? null : requestAnimationFrame(follow);
        };
        anchorFrame = requestAnimationFrame(follow);
      }
      clearTimeout(anchorTimer);
      anchorTimer = setTimeout(anchorSettle, 600);
    }
    function anchorSettle(): void {
      anchorApply();
      anchorY = null;
      if (anchorFrame !== null) {
        cancelAnimationFrame(anchorFrame);
        anchorFrame = null;
      }
      clearTimeout(anchorTimer);
    }

    function setScale(choice: string): void {
      scaleChoice = choice;
      const scale = choice === 'fit' ? fitScale() : choice;
      scaleApplied = scale;
      if (scaleWrapper && initialized && scale !== (scaleWrapper.style.transform.match(/scale\(([^)]+)\)/)?.[1] ?? '')) {
        anchorHold();
      }
      if (scaleWrapper) {
        if (!initialized) {
          scaleWrapper.style.transformOrigin = 'top left';
        }
        scaleWrapper.style.transform = `scale(${scale})`;
        if (wrapper) {
          if (!initialized) {
            // On initial load, center the desktop frame in the viewport — but
            // only as a default. A stored position is restored immediately
            // after this and centring would just be undone.
            if (!hasStoredPosition()) {
              centerIframe('desktop', 'auto');
            }
          }
          else if (view.compare) {
            // Back to the row's left edge each time the scale changes; the
            // vertical position is anchorHold()'s. In Single the one frame is
            // centred instead, once the transform has settled (the
            // transitionend listener above).
            const rect = scaleWrapper.getBoundingClientRect();
            wrapper.scrollTo({
              left: rect.left + wrapper.scrollLeft,
              behavior: 'smooth',
            });
          }
        }
        if (!initialized) {
          scaleWrapper.style.transition = 'transform 0.2s ease-in-out';
        }
      }

      localStorage.setItem('neo-alchemist-scale', choice);
      // The scale applied, never the choice: the layout editor positions its
      // outlines with it.
      const customEvent = new CustomEvent('alchemistManageScale', {
        bubbles: true,
        cancelable: true,
        detail: {
          scale: scale,
        }
      });
      container.dispatchEvent(customEvent);
    }

    function dragInit(el:HTMLElement): void {
      let startX:number;
      let startY:number;
      let scrollLeft:number
      let scrollTop:number;

      // Applied once already, before the canvas was on screen. Repeat it now
      // that every preview has reported its height: a stored vertical offset
      // clamps to nothing while the canvas is still empty. The horizontal
      // offset is unchanged by this, so nothing moves on screen.
      restorePosition();

      focusButtonsSync();
      frameSizes.forEach(size => {
        once('neo.alchemist', '.neo-alchemist--focus[data-size="' + size + '"]').forEach(el => {
          el.addEventListener('click', (e) => {
            e.preventDefault();
            showSize(size);
          });
        });
      });

      /**
       * Whether a pan may start here.
       *
       * data-alchemist-nodrag is the only authority. data-alchemist-ignore
       * deliberately is not: it also sits on the transparent hit targets that
       * blanket every component, and treating it as a pan blocker made most of
       * the canvas surface undraggable — the components are the canvas.
       */
      function allowDrag(el: HTMLElement): boolean {
        return !el.closest('[data-alchemist-nodrag]');
      }

      // Bound on the wrapper, not the drag element: the hit targets are
      // siblings of the drag element, so a mousedown over a component never
      // reached a listener bound further in.
      (wrapper || el).addEventListener('mousedown', handleDragStart);

      // Space held, or the middle button, pans from anywhere — the convention
      // in design tools, and unambiguous where a plain drag is not.
      let spacePan = false;
      document.addEventListener('keydown', (e) => {
        // A focused control answers Space itself: a toggle presses, a Layers
        // row selects. Taking it for a pan would leave them keyboard-dead.
        if (e.key !== ' ' || e.repeat || isTyping(e.target) || isControl(e.target)) {
          return;
        }
        spacePan = true;
        el.style.cursor = 'grab';
        // Otherwise space scrolls the page out from under the canvas.
        e.preventDefault();
      });
      document.addEventListener('keyup', (e) => {
        if (e.key === ' ') {
          spacePan = false;
        }
      });

      function isControl(target: EventTarget | null): boolean {
        return target instanceof Element
          && !!target.closest('button, a[href], [role="treeitem"], [role="tab"], summary');
      }

      function isTyping(target: EventTarget | null): boolean {
        if (!(target instanceof HTMLElement)) {
          return false;
        }
        return target.isContentEditable
          || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
      }

      let moved: boolean;
      function handleDragStart(e: MouseEvent): void {
        const forced = e.button === 1 || spacePan;
        if (!forced && e.button !== 0) {
          return;
        }
        // Even a deliberate pan gesture leaves the real UI alone — the panels
        // scroll themselves, and their buttons still need their clicks.
        if (!allowDrag(e.target as HTMLElement)) {
          return;
        }
        if (forced) {
          // Middle-click otherwise starts the browser's autoscroll.
          e.preventDefault();
        }
        if (wrapper) {
          moved = false;
          wrapper.style.userSelect = 'none';
          el.style.cursor = 'grabbing';
          startX = e.clientX;
          startY = e.clientY;
          scrollLeft = wrapper.scrollLeft;
          scrollTop = wrapper.scrollTop;
          document.addEventListener('mouseup', handleDragEnd);
          document.addEventListener('mousemove', handleMouseMove);
          iframes.forEach(iframe => {
            if (iframe instanceof HTMLIFrameElement) {
              iframe.style.pointerEvents = 'none';
            }
          });
        }
      }

      function handleMouseMove(e: MouseEvent): void {
        if (wrapper) {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          moved = true;
          wrapper.style.userSelect = '';
          wrapper.scrollLeft = scrollLeft - dx;
          wrapper.scrollTop = scrollTop - dy;
        }
      }

      function handleDragEnd(): void {
        if (wrapper) {
          savePosition();
          el.style.cursor = 'grab';
          document.removeEventListener('mouseup', handleDragEnd);
          document.removeEventListener('mousemove', handleMouseMove);
          iframes.forEach(iframe => {
            if (iframe instanceof HTMLIFrameElement) {
              iframe.style.pointerEvents = '';
            }
          });
          if (moved) {
            focusButtonsSync();
          }
        }
      }
    }

    /**
     * Get iframe by size
     */
    function getIframe(size: string): HTMLIFrameElement | undefined {
      return Array.from(iframes).find(el => el.getAttribute('data-size') === size) as HTMLIFrameElement | undefined;
    }

    /**
     * Horizontally center a frame within the scrollable wrapper.
     *
     * @param top
     *   Where to scroll vertically: the top by default, or null to stay.
     */
    function centerIframe(size: string, behavior: ScrollBehavior = 'auto', top: number | null = 0): void {
      const iframe = getIframe(size);
      if (!iframe || !wrapper) {
        return;
      }
      const wrap = (iframe.closest('.neo-alchemist--iframe-wrapper') as HTMLElement) || iframe;
      const wrapRect = wrap.getBoundingClientRect();
      const wrapperRect = wrapper.getBoundingClientRect();
      // Content-space left edge of the frame, then offset to center it.
      const contentLeft = wrapRect.left - wrapperRect.left + wrapper.scrollLeft;
      const targetLeft = contentLeft + (wrapRect.width / 2) - (wrapper.clientWidth / 2);
      wrapper.scrollTo({
        ...(top === null ? {} : { top }),
        left: Math.max(0, targetLeft),
        behavior,
      });
    }

    /**
     * Get the most visible iframe within the container
     */
    function getMostVisibleIframe(): HTMLElement | null {
      // A frame hidden in Single mode keeps its width (see .is-hidden in
      // component-parent.css), so only its visibility says nobody is looking.
      const children = Array.from(iframes).filter(frameIsVisible) as HTMLElement[];
      const containerRect = container.getBoundingClientRect();

      let mostVisibleDiv: HTMLElement | null = null;
      let maxVisibleArea = 0;
      let foundFullyVisible = false;

      children.forEach((child) => {
        const childRect = child.getBoundingClientRect();

        // Calculate the visible portion
        const visibleLeft = Math.max(childRect.left, containerRect.left);
        const visibleRight = Math.min(childRect.right, containerRect.right);

        // Calculate visible width (0 if not visible at all)
        const visibleWidth = Math.max(0, visibleRight - visibleLeft);

        // Check if element is fully visible
        const isFullyVisible =
          childRect.left >= containerRect.left &&
          childRect.right <= containerRect.right;

        // If we found a fully visible element and haven't found one before, prioritize it
        if (isFullyVisible && !foundFullyVisible) {
          mostVisibleDiv = child;
          maxVisibleArea = visibleWidth;
          foundFullyVisible = true;
        }
        // If we already found a fully visible element, ignore partially visible ones
        else if (!foundFullyVisible && visibleWidth > maxVisibleArea) {
          maxVisibleArea = visibleWidth;
          mostVisibleDiv = child;
        }
      });

      return mostVisibleDiv;
    }

    initialized = true;
  };

  /**
   * Shows a short message at the top of the editor, then fades it out.
   *
   * The editor's own message area (html--neo-alchemist.html.twig), centred
   * over the canvas rather than across the header, so a toast never hides the
   * bar whose action it is reporting on. Errors stay twice as long.
   *
   * `html` is a message as Drupal.t() makes it and Drupal.Message takes it:
   * HTML, its placeholders escaped. Only its text is shown. Set as text it
   * read "Deleted Image &amp; Text".
   */
  function toast(html: string, type: 'status' | 'error' = 'status', action?: { label: string; run: () => void }): void {
    // An inert document: nothing in the message loads or runs.
    const text = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
    const messagesWrapper = document.querySelector('.alchemist-messages');
    if (!messagesWrapper) {
      return;
    }
    messagesWrapper.classList.add('opacity-100');
    messagesWrapper.classList.remove('invisible', 'opacity-0');
    // Under the band, not over it: the band is where the next action is. The
    // band is the bar plus, in the layout editor, its breadcrumb row.
    const area = messagesWrapper.closest<HTMLElement>('.fixed');
    const bar = document.querySelector<HTMLElement>('.neo-alchemist--crumbs:not([hidden])')
      ?? document.querySelector<HTMLElement>('[data-alchemist-offset-top]');
    if (area && bar) {
      area.style.top = `${bar.getBoundingClientRect().bottom + 8}px`;
    }
    const content = document.createElement('div');
    content.classList.add('neo-alchemist--messages-content');
    const message = document.createElement('div');
    message.classList.add('messages', 'messages--' + type);
    message.setAttribute('role', type === 'error' ? 'alert' : 'status');
    message.textContent = text;
    // One thing to do about it, such as Undo after a delete: it closes the
    // message, and the message waits longer for it.
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'neo-alchemist--toast-action';
      button.textContent = action.label;
      button.addEventListener('click', () => {
        action.run();
        fadeOutAndRemove(content);
      });
      message.appendChild(button);
    }
    content.appendChild(message);
    messagesWrapper.appendChild(content);
    setTimeout(() => {
      fadeOutAndRemove(content);
    }, type === 'error' || action ? 8000 : 4000);
  }

  Drupal.neoAlchemist = Drupal.neoAlchemist || {};
  Drupal.neoAlchemist.toast = toast;

  /**
   * Fades out an element and moves it up 1rem while removing it from the DOM
   * @param element The element to fade out and remove (or its ID as string)
   * @param duration The duration of the fade-out animation in milliseconds
   * @param callback Optional callback function to run after element is removed
   */
  function fadeOutAndRemove(
    element: HTMLElement | string,
    duration: number = 500,
    callback?: () => void
  ): void {
    // Get the element if a string ID was provided
    const targetElement = typeof element === 'string'
      ? document.getElementById(element)
      : element;

    // Return if element doesn't exist
    if (!targetElement) {
      console.error(`Element ${typeof element === 'string' ? element : 'provided'} not found`);
      return;
    }

    // Store the element's original opacity
    const originalOpacity = window.getComputedStyle(targetElement).opacity;

    // Ensure the element is visible
    targetElement.style.opacity = originalOpacity;

    // Store the original position information
    const originalPosition = window.getComputedStyle(targetElement).position;

    // Set relative positioning if the element isn't already positioned
    if (originalPosition === 'static') {
      targetElement.style.position = 'relative';
    }

    // Add CSS transition for both opacity and transform
    targetElement.style.transition = `opacity ${duration}ms ease, transform ${duration}ms ease`;

    // Start the fade out and move up
    targetElement.style.opacity = '0';
    targetElement.style.transform = 'translateY(-1rem)';

    // Remove the element after the transition completes
    setTimeout(() => {
      targetElement.parentNode?.removeChild(targetElement);

      // Call the callback function if provided
      if (callback) {
        callback();
      }
    }, duration);
  }

})(Drupal, once);
