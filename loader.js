// Animated Boy Reading Loader Controller
// Cycles through 3 distinct illustrated variations every time the site opens, reloads, or a book search runs.

import { nextLoaderVariationIndex } from './book-finder.js';

const STORAGE_KEY = 'rp_loader_variation_idx';

export function getLoaderVariations(assetPrefix = './assets/images/') {
  return [
    {
      id: 'sitting',
      label: 'Sitting',
      plateCode: 'POSE 01 / 03 · COZY CORNER',
      poseClass: 'boy-pose--sitting',
      image: `${assetPrefix}boy-sitting.jpg`,
      alt: 'Small boy sitting cross-legged reading a book and flipping a page',
      caption: 'Flipping through our shelves…',
      heroTitle: 'Lost in a slow afternoon chapter',
      subcaption: 'Cozy corner · Shop No. 45, Apollo Square',
    },
    {
      id: 'walking',
      label: 'Walking',
      plateCode: 'POSE 02 / 03 · AISLES A TO K',
      poseClass: 'boy-pose--walking',
      image: `${assetPrefix}boy-walking.jpg`,
      alt: 'Small boy walking while reading an open book and flipping a page',
      caption: 'Walking down the aisles for you…',
      heroTitle: 'Strolling shelves T through K',
      subcaption: 'Checking shelves A through K in Indore',
    },
    {
      id: 'hanging',
      label: 'Upside Down',
      plateCode: 'POSE 03 / 03 · WILD IMAGINATION',
      poseClass: 'boy-pose--hanging',
      image: `${assetPrefix}boy-hanging.jpg`,
      alt: 'Small boy hanging upside down from a rope while reading a book',
      caption: 'Turning the library upside down…',
      heroTitle: 'Turning the library upside down',
      subcaption: 'Hunting down your next feel-good read',
    },
  ];
}

function consumeNextVariationIndex(total = 3) {
  let prev = -1;
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      prev = parseInt(stored, 10);
    }
  } catch {
    prev = -1;
  }
  const next = nextLoaderVariationIndex(prev, total);
  try {
    window.sessionStorage.setItem(STORAGE_KEY, String(next));
  } catch {
    // Ignore storage errors in restricted iframes
  }
  return next;
}

export class BoyLoaderController {
  constructor(overlayEl, { assetPrefix = './assets/images/' } = {}) {
    this.overlayEl = overlayEl;
    this.variations = getLoaderVariations(assetPrefix);
    this.timer = null;
    this.activePromise = null;
    this.stageEl = overlayEl ? overlayEl.querySelector('[data-loader-stage]') : null;
    this.imgEl = overlayEl ? overlayEl.querySelector('[data-loader-img]') : null;
    this.captionEl = overlayEl ? overlayEl.querySelector('[data-loader-caption]') : null;
    this.subcaptionEl = overlayEl ? overlayEl.querySelector('[data-loader-subcaption]') : null;
    this.progressEl = overlayEl ? overlayEl.querySelector('[data-loader-progress]') : null;
    this.skipBtn = overlayEl ? overlayEl.querySelector('[data-loader-skip]') : null;

    if (this.skipBtn) {
      this.skipBtn.addEventListener('click', () => this.hideImmediate());
    }
  }

  shouldSkipInitial() {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('autostart') === '1';
    } catch {
      return false;
    }
  }

  /**
   * Shows the animated boy loader for `durationMs` (2000–4000ms range, default 2400ms).
   */
  show({ reason = 'initial', query = '', durationMs = 2400 } = {}) {
    if (!this.overlayEl) return Promise.resolve();

    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }

    const idx = consumeNextVariationIndex(this.variations.length);
    const variant = this.variations[idx];

    this.overlayEl.dataset.variation = variant.id;
    this.overlayEl.dataset.reason = reason;

    if (this.stageEl) {
      this.stageEl.className = `loader-stage ${variant.poseClass}`;
    }
    if (this.imgEl) {
      this.imgEl.src = variant.image;
      this.imgEl.alt = variant.alt;
    }
    if (this.captionEl) {
      this.captionEl.textContent =
        reason === 'search' && query
          ? `Looking up “${query}” across our shelves…`
          : variant.caption;
    }
    if (this.subcaptionEl) {
      this.subcaptionEl.textContent = variant.subcaption;
    }
    if (this.progressEl) {
      this.progressEl.style.animation = 'none';
      // Force reflow so bar restarts smoothly on repeat searches
      void this.progressEl.offsetWidth;
      this.progressEl.style.animation = `loaderProgress ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1) forwards`;
    }

    this.overlayEl.classList.remove('is-hidden');
    this.overlayEl.classList.add('is-active');
    this.overlayEl.setAttribute('aria-hidden', 'false');
    document.body.classList.add('is-loading');

    return new Promise((resolve) => {
      this._resolveCurrent = resolve;
      this.timer = setTimeout(() => {
        this.hide();
        resolve(variant);
      }, durationMs);
    });
  }

  hide() {
    if (!this.overlayEl) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.overlayEl.classList.remove('is-active');
    this.overlayEl.classList.add('is-hidden');
    this.overlayEl.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('is-loading');
  }

  hideImmediate() {
    this.hide();
    if (typeof this._resolveCurrent === 'function') {
      const fn = this._resolveCurrent;
      this._resolveCurrent = null;
      fn();
    }
  }
}
