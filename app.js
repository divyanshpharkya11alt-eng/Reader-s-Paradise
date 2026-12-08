// Reader's Paradise — Main Vanilla JS Application Controller
// Pure HTML, CSS & Vanilla JS (zero framework runtime)

import { BOOKS_CATALOG, SHELF_DIRECTORY } from './books-data.js';
import {
  RECOMMENDATION_MOODS,
  buildStoreChecklist,
  formatINR,
  getAvailableGenres,
  getBooksellerNote,
  getBookWithNeighbors,
  getTalkNowBooks,
  groupBooksByShelf,
  pickSurpriseBook,
  recommendBooks,
} from './book-finder.js';
import { BoyLoaderController } from './loader.js';
import { ShelfCatchGame } from './book-game.js';

const SAVED_STORAGE_KEY = 'rp_saved_shelf_list_v1';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function loadSavedIds() {
  try {
    const raw = window.localStorage.getItem(SAVED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function persistSavedIds(ids) {
  try {
    window.localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage failures in restricted contexts
  }
}

const state = {
  query: '',
  mood: 'all',
  genre: 'All Books',
  shelfGroup: 'ALL',
  maxPrice: null,
  sortBy: 'shelf',
  viewMode: 'shelves', // 'shelves' | 'grid' | 'map'
  surpriseBookId: '',
  savedIds: loadSavedIds(),
};

let loader = null;
let heroGame = null;
let lastFocusedEl = null;

function isSaved(bookId) {
  return state.savedIds.includes(bookId);
}

function toggleSaved(bookId) {
  if (isSaved(bookId)) {
    state.savedIds = state.savedIds.filter((id) => id !== bookId);
  } else {
    state.savedIds = [...state.savedIds, bookId];
  }
  persistSavedIds(state.savedIds);
  syncSavedUI();
}

function buildBookCardHTML(book) {
  const saved = isSaved(book.id);
  const mrpHtml = book.mrp
    ? `<span class="book-card__mrp tabular-nums">${formatINR(book.mrp)}</span>`
    : '';

  return `
    <article class="book-card ${escapeHtml(book.cardTheme)}" data-book-id="${escapeHtml(book.id)}">
      <div class="book-card__cover-wrap">
        <img
          class="book-card__cover"
          src="${escapeHtml(book.cover)}"
          alt="Cover of ${escapeHtml(book.title)}"
          loading="lazy"
          referrerpolicy="no-referrer"
        />
        <div class="book-card__cover-fallback" hidden>
          <span>Shelf ${escapeHtml(book.shelfCode)}</span>
          <strong>${escapeHtml(book.title)}</strong>
          <span>${escapeHtml(book.genre)}</span>
        </div>
      </div>

      <div class="book-card__meta">
        <span>${escapeHtml(book.genre)}</span>
        <span aria-hidden="true">·</span>
        <span class="book-card__shelf-code tabular-nums">Shelf ${escapeHtml(book.shelfCode)}</span>
      </div>

      <h3 class="book-card__title">${escapeHtml(book.title)}</h3>
      <p class="book-card__logline">${escapeHtml(book.logline)}</p>

      <div class="book-card__footer">
        <div class="book-card__price-group">
          <span class="book-card__price tabular-nums">${formatINR(book.price)}</span>
          ${mrpHtml}
        </div>
        <div class="book-card__actions">
          <button
            type="button"
            class="book-card__save ${saved ? 'is-saved' : ''}"
            data-toggle-save="${escapeHtml(book.id)}"
            aria-pressed="${saved ? 'true' : 'false'}"
            aria-label="${saved ? 'Remove' : 'Save'} ${escapeHtml(book.title)} ${saved ? 'from' : 'to'} shelf list"
          >
            ${saved ? 'Saved ✓' : '+ Save'}
          </button>
          <button
            type="button"
            class="book-card__action"
            data-open-book="${escapeHtml(book.id)}"
            aria-label="View details for ${escapeHtml(book.title)}"
          >
            Details <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </article>
  `;
}

function wireCarouselNavigation(trackEl, prevBtn, nextBtn) {
  if (!trackEl || !prevBtn || !nextBtn) return;

  const updateButtons = () => {
    const maxScroll = Math.max(0, trackEl.scrollWidth - trackEl.clientWidth - 4);
    prevBtn.disabled = trackEl.scrollLeft <= 4;
    nextBtn.disabled = trackEl.scrollLeft >= maxScroll;
  };

  prevBtn.addEventListener('click', () => {
    const step = Math.max(310, Math.floor(trackEl.clientWidth * 0.72));
    trackEl.scrollBy({ left: -step, behavior: 'smooth' });
  });

  nextBtn.addEventListener('click', () => {
    const step = Math.max(310, Math.floor(trackEl.clientWidth * 0.72));
    trackEl.scrollBy({ left: step, behavior: 'smooth' });
  });

  trackEl.addEventListener('scroll', updateButtons, { passive: true });
  window.addEventListener('resize', updateButtons);
  requestAnimationFrame(updateButtons);
}

function renderGenreDock() {
  const track = document.getElementById('genre-dock-track');
  if (!track) return;
  const genres = getAvailableGenres(BOOKS_CATALOG);

  track.innerHTML = genres
    .map(
      (g) => `
      <button
        type="button"
        class="genre-tab ${state.genre === g.name ? 'is-active' : ''}"
        data-genre="${escapeHtml(g.name)}"
        aria-pressed="${state.genre === g.name ? 'true' : 'false'}"
      >
        <span>${escapeHtml(g.name)}</span>
        <span class="genre-tab__count tabular-nums">${g.count}</span>
      </button>
    `
    )
    .join('');

  track.querySelectorAll('[data-genre]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.genre = btn.dataset.genre || 'All Books';
      state.mood = 'all';
      state.shelfGroup = 'ALL';
      renderGenreDock();
      renderMoodBar();
      renderRecommendations();
      const recSection = document.getElementById('book-recommendations');
      if (recSection) {
        recSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

function renderMoodBar() {
  const tabsEl = document.getElementById('mood-tabs');
  const noteEl = document.getElementById('mood-note');
  if (!tabsEl) return;

  tabsEl.innerHTML = RECOMMENDATION_MOODS.map(
    (m) => `
      <button
        type="button"
        class="mood-tab ${state.mood === m.id ? 'is-active' : ''}"
        data-mood="${escapeHtml(m.id)}"
        aria-pressed="${state.mood === m.id ? 'true' : 'false'}"
      >
        ${escapeHtml(m.label)}
      </button>
    `
  ).join('');

  const activeMood =
    RECOMMENDATION_MOODS.find((m) => m.id === state.mood) || RECOMMENDATION_MOODS[0];
  if (noteEl) {
    noteEl.textContent = activeMood.note;
  }

  tabsEl.querySelectorAll('[data-mood]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.mood = btn.dataset.mood || 'all';
      state.shelfGroup = 'ALL';
      if (state.mood !== 'all') {
        state.genre = 'All Books';
      }
      renderGenreDock();
      renderMoodBar();
      renderRecommendations();
    });
  });
}

function renderSurpriseSpotlight(book) {
  const el = document.getElementById('surprise-spotlight');
  if (!el) return;
  if (!book) {
    el.hidden = true;
    return;
  }
  state.surpriseBookId = book.id;
  const saved = isSaved(book.id);

  el.hidden = false;
  el.innerHTML = `
    <img
      class="surprise-spotlight__cover"
      src="${escapeHtml(book.cover)}"
      alt="Cover of ${escapeHtml(book.title)}"
      referrerpolicy="no-referrer"
    />
    <div>
      <p class="surprise-spotlight__kicker">BOOKSELLER'S PICK FOR YOU · SHELF ${escapeHtml(book.shelfCode)} · ${formatINR(book.price)}</p>
      <h3 class="surprise-spotlight__title">${escapeHtml(book.title)}</h3>
      <p class="surprise-spotlight__note">${escapeHtml(getBooksellerNote(book))} ${escapeHtml(book.logline)}</p>
      <div class="surprise-spotlight__actions">
        <button type="button" class="btn-white-solid" data-open-book="${escapeHtml(book.id)}">
          Read Full Details →
        </button>
        <button
          type="button"
          class="btn-white-ghost"
          data-toggle-save="${escapeHtml(book.id)}"
          aria-pressed="${saved ? 'true' : 'false'}"
        >
          ${saved ? 'Saved to Shelf List ✓' : '+ Save to Shelf List'}
        </button>
        <button type="button" class="btn-white-ghost" id="surprise-pick-another">
          Pick Another
        </button>
      </div>
    </div>
  `;

  const anotherBtn = document.getElementById('surprise-pick-another');
  if (anotherBtn) {
    anotherBtn.addEventListener('click', triggerSurprisePick);
  }
}

function triggerSurprisePick() {
  const pool = recommendBooks(BOOKS_CATALOG, state);
  const pick = pickSurpriseBook(pool.length > 0 ? pool : BOOKS_CATALOG, state.surpriseBookId);
  renderSurpriseSpotlight(pick);

  // Playfully flip the Recommendations boy companion to the hanging-upside-down pose on Surprise Me
  const recStage = document.getElementById('rec-boy-stage');
  const recImg = document.getElementById('rec-boy-img');
  const recKicker = document.getElementById('rec-boy-kicker');
  const recText = document.getElementById('rec-boy-text');
  if (pick && recStage && recImg) {
    recStage.className = 'boy-vignette__stage boy-pose--hanging boy-stage-enter';
    recImg.src = './assets/images/boy-hanging.jpg';
    recImg.alt = 'Small boy hanging upside down while picking a surprise book';
    if (recKicker) recKicker.textContent = `SURPRISE · SHELF ${pick.shelfCode}`;
    if (recText) recText.textContent = `Turned the shelves upside down and pulled “${pick.title}”!`;
  }
}

function initHeroBookGame() {
  const frameEl = document.getElementById('hero-boy-frame');
  if (!frameEl) return;

  heroGame = new ShelfCatchGame(frameEl, {
    catalog: BOOKS_CATALOG,
    assetPrefix: './assets/images/',
    onInspectBook: (bookId) => openBookModal(bookId),
  });

  const quickPlayBtn = document.getElementById('hero-game-quick-play');
  if (quickPlayBtn) {
    quickPlayBtn.addEventListener('click', (e) => {
      e.currentTarget.blur();
      if (heroGame) heroGame.start();
    });
  }
}

function renderTalkNowCarousel() {
  const track = document.getElementById('talk-now-track');
  if (!track) return;
  const featured = getTalkNowBooks(BOOKS_CATALOG);
  track.innerHTML = featured.map(buildBookCardHTML).join('');

  wireCarouselNavigation(
    track,
    document.getElementById('talk-now-prev'),
    document.getElementById('talk-now-next')
  );
}

function renderShelfCarouselsView(container, books) {
  const groups = groupBooksByShelf(books, SHELF_DIRECTORY);
  container.innerHTML = groups
    .map(
      (group) => `
      <section class="shelf-group" aria-label="${escapeHtml(group.title)}">
        <div class="shelf-group__header">
          <div>
            <p class="shelf-group__meta">${escapeHtml(group.aisle)} · ${group.books.length} ${group.books.length === 1 ? 'title' : 'titles'}</p>
            <h3 class="shelf-group__title">${escapeHtml(group.title)}</h3>
          </div>
          <div class="carousel-controls">
            <button
              type="button"
              class="carousel-btn"
              data-shelf-prev="${escapeHtml(group.code)}"
              aria-label="Scroll ${escapeHtml(group.title)} left"
            >←</button>
            <button
              type="button"
              class="carousel-btn"
              data-shelf-next="${escapeHtml(group.code)}"
              aria-label="Scroll ${escapeHtml(group.title)} right"
            >→</button>
          </div>
        </div>
        <div class="carousel-track carousel-track--contained" data-shelf-track="${escapeHtml(group.code)}">
          ${group.books.map(buildBookCardHTML).join('')}
        </div>
      </section>
    `
    )
    .join('');

  groups.forEach((group) => {
    wireCarouselNavigation(
      container.querySelector(`[data-shelf-track="${group.code}"]`),
      container.querySelector(`[data-shelf-prev="${group.code}"]`),
      container.querySelector(`[data-shelf-next="${group.code}"]`)
    );
  });
}

function renderOrderedGridView(container, books) {
  container.innerHTML = `
    <div class="books-grid" data-testid="ordered-books-grid">
      ${books.map(buildBookCardHTML).join('')}
    </div>
  `;
}

function renderBookshelfMapView(container) {
  const counts = new Map();
  for (const b of BOOKS_CATALOG) {
    counts.set(b.shelfGroup, (counts.get(b.shelfGroup) || 0) + 1);
  }

  container.innerHTML = `
    <div class="shelf-map-grid" data-testid="bookshelf-map">
      ${SHELF_DIRECTORY.map((shelf) => {
        const count = counts.get(shelf.code) || 0;
        const spineVariants = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'h7'];
        return `
          <article class="shelf-bay">
            <div>
              <div class="shelf-bay__top">
                <span class="shelf-bay__code">Shelf ${escapeHtml(shelf.code)}</span>
                <span class="shelf-bay__count tabular-nums">${count} books</span>
              </div>
              <h3 class="shelf-bay__title">${escapeHtml(shelf.title.replace(/^Shelf [A-Z]\s*·\s*|^Front Table\s*·\s*/, ''))}</h3>
              <p class="shelf-bay__aisle">${escapeHtml(shelf.aisle)} · Codes ${escapeHtml(shelf.code)}-01 to ${escapeHtml(shelf.code)}-${String(count).padStart(2, '0')}</p>
              <div class="shelf-bay__spines" aria-hidden="true">
                ${spineVariants.map((variant) => `<span class="shelf-bay__spine shelf-bay__spine--${variant}"></span>`).join('')}
              </div>
            </div>
            <button
              type="button"
              class="shelf-bay__btn"
              data-select-shelf="${escapeHtml(shelf.code)}"
            >
              Browse Shelf ${escapeHtml(shelf.code)} →
            </button>
          </article>
        `;
      }).join('')}
    </div>
  `;

  container.querySelectorAll('[data-select-shelf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.shelfGroup = btn.dataset.selectShelf || 'ALL';
      state.genre = 'All Books';
      state.mood = 'all';
      state.viewMode = 'grid';
      syncToolbarUI();
      renderGenreDock();
      renderMoodBar();
      renderRecommendations();
    });
  });
}

function syncToolbarUI() {
  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    const active = btn.dataset.viewMode === state.viewMode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const sortSelect = document.getElementById('finder-sort');
  if (sortSelect) sortSelect.value = state.sortBy;

  const priceSelect = document.getElementById('finder-price');
  if (priceSelect) priceSelect.value = state.maxPrice ? String(state.maxPrice) : '';

  const clearHeroBtn = document.getElementById('hero-search-clear');
  if (clearHeroBtn) clearHeroBtn.hidden = !state.query;
}

function renderRecommendations() {
  const container = document.getElementById('finder-results');
  const statusEl = document.getElementById('finder-status');
  const resetBtn = document.getElementById('finder-reset-btn');
  if (!container) return;

  const results = recommendBooks(BOOKS_CATALOG, state);
  const hasFilters =
    Boolean(state.query) ||
    state.mood !== 'all' ||
    state.genre !== 'All Books' ||
    state.shelfGroup !== 'ALL' ||
    Boolean(state.maxPrice);

  if (resetBtn) {
    resetBtn.hidden = !hasFilters;
  }

  if (statusEl) {
    const moodObj = RECOMMENDATION_MOODS.find((m) => m.id === state.mood);
    const parts = [
      `Showing <span class="tabular-nums">${results.length}</span> of <span class="tabular-nums">${BOOKS_CATALOG.length}</span> recommendations`,
    ];
    if (state.mood !== 'all' && moodObj) parts.push(`· ${escapeHtml(moodObj.label)}`);
    if (state.genre !== 'All Books') parts.push(`in ${escapeHtml(state.genre)}`);
    if (state.shelfGroup !== 'ALL') parts.push(`on Shelf ${escapeHtml(state.shelfGroup)}`);
    if (state.query) parts.push(`matching “${escapeHtml(state.query)}”`);
    statusEl.innerHTML = parts.join(' ');
  }

  if (state.viewMode === 'map') {
    renderBookshelfMapView(container);
    return;
  }

  if (results.length === 0) {
    container.innerHTML = `
      <div class="empty-state" role="status">
        <div class="empty-state__mascot boy-pose--hanging">
          <img
            class="boy-anim-img"
            src="./assets/images/boy-hanging.jpg"
            alt="Small boy hanging upside down from a rope searching for books"
            width="138"
            height="138"
          />
          <div class="flip-book-badge flip-book-badge--sm" aria-hidden="true">
            <div class="flip-book-badge__spread">
              <span class="flip-book-badge__half flip-book-badge__half--left"></span>
              <span class="flip-book-badge__half flip-book-badge__half--right"></span>
              <span class="flip-book-badge__leaf"></span>
            </div>
          </div>
        </div>
        <h3>Turned the shelves upside down — no exact matches</h3>
        <p>Try another mood, genre, author, or bookshelf code like <strong>A-01</strong> or <strong>B-03</strong>.</p>
        <button type="button" class="btn-crimson" id="empty-reset-btn">Show all ${BOOKS_CATALOG.length} books</button>
      </div>
    `;
    const emptyReset = document.getElementById('empty-reset-btn');
    if (emptyReset) emptyReset.addEventListener('click', resetAllFilters);
    return;
  }

  if (
    state.viewMode === 'grid' ||
    state.sortBy !== 'shelf' ||
    Boolean(state.query) ||
    state.mood !== 'all'
  ) {
    renderOrderedGridView(container, results);
  } else {
    renderShelfCarouselsView(container, results);
  }
}

function resetAllFilters() {
  state.query = '';
  state.mood = 'all';
  state.genre = 'All Books';
  state.shelfGroup = 'ALL';
  state.maxPrice = null;
  state.sortBy = 'shelf';
  state.viewMode = 'shelves';

  const heroInput = document.getElementById('hero-search-input');
  if (heroInput) heroInput.value = '';

  syncToolbarUI();
  renderGenreDock();
  renderMoodBar();
  renderRecommendations();
}

function renderShelfDrawer() {
  const listEl = document.getElementById('shelf-drawer-list');
  const totalEl = document.getElementById('shelf-drawer-total');
  const whatsappBtn = document.getElementById('shelf-whatsapp-btn');
  const feedbackEl = document.getElementById('shelf-drawer-feedback');
  if (!listEl) return;

  const { items, total, text } = buildStoreChecklist(BOOKS_CATALOG, state.savedIds);

  if (totalEl) totalEl.textContent = formatINR(total);
  if (feedbackEl) feedbackEl.textContent = '';

  if (whatsappBtn) {
    const waMsg =
      items.length > 0
        ? `Hello Reader's Paradise! Could you please check/hold these books from my Shelf List?\n\n${text}`
        : `Hello Reader's Paradise! I'd love a book recommendation from Shop No. 45, Apollo Square.`;
    whatsappBtn.href = `https://wa.me/917400907447?text=${encodeURIComponent(waMsg)}`;
  }

  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state empty-state--compact">
        <div class="empty-state__mascot empty-state__mascot--compact boy-pose--sitting">
          <img
            class="boy-anim-img"
            src="./assets/images/boy-sitting.jpg"
            alt="Small boy sitting and reading while waiting for your saved books"
            width="112"
            height="112"
          />
        </div>
        <h3>Your shelf list is empty</h3>
        <p>Tap <strong>+ Save</strong> on any book to build an aisle-ordered shopping list for your next visit to Shop No. 45, Apollo Square.</p>
      </div>
    `;
    return;
  }

  listEl.innerHTML = items
    .map(
      (book) => `
      <div class="shelf-drawer__row">
        <img src="${escapeHtml(book.cover)}" alt="Cover of ${escapeHtml(book.title)}" referrerpolicy="no-referrer" />
        <div>
          <h3 class="shelf-drawer__row-title">${escapeHtml(book.title)}</h3>
          <p class="shelf-drawer__row-meta tabular-nums">Shelf ${escapeHtml(book.shelfCode)} · ${escapeHtml(book.aisle)} · ${formatINR(book.price)}</p>
        </div>
        <button
          type="button"
          class="shelf-drawer__remove"
          data-toggle-save="${escapeHtml(book.id)}"
          aria-label="Remove ${escapeHtml(book.title)} from shelf list"
        >
          ×
        </button>
      </div>
    `
    )
    .join('');
}

function syncSavedUI() {
  const count = state.savedIds.length;
  const toolbarCount = document.getElementById('toolbar-saved-count');
  const fabCount = document.getElementById('fab-saved-count');
  const fab = document.getElementById('shelf-list-fab');

  if (toolbarCount) toolbarCount.textContent = String(count);
  if (fabCount) fabCount.textContent = String(count);
  if (fab) fab.hidden = count === 0;

  document.querySelectorAll('[data-toggle-save]').forEach((btn) => {
    const id = btn.dataset.toggleSave;
    if (!id) return;
    const saved = isSaved(id);
    if (btn.classList.contains('book-card__save')) {
      btn.classList.toggle('is-saved', saved);
      btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
      btn.textContent = saved ? 'Saved ✓' : '+ Save';
    } else if (btn.classList.contains('btn-white-ghost') || btn.id === 'modal-save-btn') {
      btn.setAttribute('aria-pressed', saved ? 'true' : 'false');
      btn.textContent = saved ? 'Saved to Shelf List ✓' : '+ Save to Shelf List';
    }
  });

  renderShelfDrawer();
}

function openShelfDrawer() {
  const drawer = document.getElementById('shelf-drawer');
  if (!drawer) return;
  renderShelfDrawer();
  drawer.classList.add('is-open');
  drawer.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');
  const closeBtn = document.getElementById('shelf-drawer-close');
  if (closeBtn) closeBtn.focus();
}

function closeShelfDrawer() {
  const drawer = document.getElementById('shelf-drawer');
  if (!drawer) return;
  drawer.classList.remove('is-open');
  drawer.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('modal-open');
}

function openBookModal(bookId) {
  const modal = document.getElementById('book-modal');
  const body = document.getElementById('book-modal-body');
  if (!modal || !body) return;

  const { book, related } = getBookWithNeighbors(BOOKS_CATALOG, bookId, 3);
  if (!book) return;

  lastFocusedEl = document.activeElement;
  const saved = isSaved(book.id);
  const mrpText = book.mrp ? ` (MRP ${formatINR(book.mrp)})` : '';
  const detailPageHref = `./pages/book.html?id=${encodeURIComponent(book.id)}`;

  const relatedHtml = related.length
    ? `
      <div class="modal-related">
        <h3 class="modal-related__heading">Readers who picked this also loved</h3>
        <div class="modal-related__list">
          ${related
            .map(
              (r) => `
            <button type="button" class="modal-related__item" data-open-book="${escapeHtml(r.id)}">
              <img src="${escapeHtml(r.cover)}" alt="" referrerpolicy="no-referrer" />
              <span>
                <span class="modal-related__title">${escapeHtml(r.title)}</span>
                <span class="modal-related__meta tabular-nums">Shelf ${escapeHtml(r.shelfCode)} · ${formatINR(r.price)}</span>
              </span>
            </button>
          `
            )
            .join('')}
        </div>
      </div>
    `
    : '';

  body.innerHTML = `
    <div class="book-detail-layout">
      <div class="book-detail__cover-box">
        <img
          src="${escapeHtml(book.cover)}"
          alt="Cover of ${escapeHtml(book.title)}"
          referrerpolicy="no-referrer"
        />
      </div>
      <div>
        <p class="book-detail__kicker">${escapeHtml(book.genre)} · Bookshelf ${escapeHtml(book.shelfCode)}</p>
        <h2 class="book-detail__title" id="book-modal-title">${escapeHtml(book.title)}</h2>
        <p class="book-detail__author">By ${escapeHtml(book.author)} · ${escapeHtml(book.publisher)}</p>

        <div class="book-detail__specs">
          <div>
            <span class="book-spec__label">Bookshelf Number</span>
            <span class="book-spec__value book-spec__value--crimson tabular-nums">Shelf ${escapeHtml(book.shelfCode)} (${escapeHtml(book.row)})</span>
          </div>
          <div>
            <span class="book-spec__label">Store Price</span>
            <span class="book-spec__value tabular-nums">${formatINR(book.price)}${escapeHtml(mrpText)}</span>
          </div>
          <div>
            <span class="book-spec__label">Aisle Location</span>
            <span class="book-spec__value">${escapeHtml(book.aisle)}</span>
          </div>
          <div>
            <span class="book-spec__label">Edition &amp; ISBN</span>
            <span class="book-spec__value tabular-nums">${escapeHtml(book.format)}${book.isbn ? ' · ' + escapeHtml(book.isbn) : ''}</span>
          </div>
        </div>

        <p class="book-detail__logline">${escapeHtml(book.fullDescription)}</p>

        <div class="book-detail__actions">
          <button
            type="button"
            class="btn-crimson"
            id="modal-save-btn"
            data-toggle-save="${escapeHtml(book.id)}"
            aria-pressed="${saved ? 'true' : 'false'}"
          >
            ${saved ? 'Saved to Shelf List ✓' : '+ Save to Shelf List'}
          </button>
          <a class="btn-outline" href="${detailPageHref}">Open Full Book Page →</a>
          <button type="button" class="btn-outline" id="copy-shelf-btn" data-shelf-note="Reader's Paradise Indore — ${escapeHtml(book.title)} | Shelf ${escapeHtml(book.shelfCode)} (${escapeHtml(book.aisle)}) | ${formatINR(book.price)}">
            Copy Shelf Code
          </button>
        </div>
        <p class="copy-feedback" id="copy-feedback" aria-live="polite"></p>
      </div>
    </div>
    ${relatedHtml}
  `;

  const copyBtn = document.getElementById('copy-shelf-btn');
  const feedback = document.getElementById('copy-feedback');
  if (copyBtn && feedback) {
    copyBtn.addEventListener('click', async () => {
      const note = copyBtn.dataset.shelfNote || '';
      try {
        await navigator.clipboard.writeText(note);
        feedback.textContent = `Copied: Shelf ${book.shelfCode} (${book.aisle})`;
      } catch {
        feedback.textContent = `Ask for Shelf ${book.shelfCode} in ${book.aisle} at Shop No. 45!`;
      }
    });
  }

  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.classList.add('modal-open');

  const closeBtn = document.getElementById('book-modal-close');
  if (closeBtn) closeBtn.focus();
}

function closeBookModal() {
  const modal = document.getElementById('book-modal');
  if (!modal) return;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('modal-open');
  if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
    lastFocusedEl.focus();
  }
}

function initHeaderAndScroll() {
  const header = document.getElementById('site-header');
  const onScroll = () => {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 36);
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const openBtn = document.getElementById('mobile-menu-open');
  const closeBtn = document.getElementById('mobile-menu-close');
  const drawer = document.getElementById('mobile-drawer');
  if (openBtn && closeBtn && drawer) {
    const setOpen = (open) => {
      drawer.classList.toggle('is-open', open);
      drawer.setAttribute('aria-hidden', open ? 'false' : 'true');
      openBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    openBtn.addEventListener('click', () => setOpen(true));
    closeBtn.addEventListener('click', () => setOpen(false));
    drawer.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => setOpen(false)));
  }

  const reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0, rootMargin: '0px 0px -32px 0px' }
    );
    reveals.forEach((el) => observer.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }
}

function initFAQAndNewsletter() {
  document.querySelectorAll('.faq-trigger').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = btn.closest('.faq-item');
      if (!item) return;
      const isOpen = item.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });
  });

  const form = document.getElementById('newsletter-form');
  const emailInput = document.getElementById('newsletter-email');
  const msgEl = document.getElementById('newsletter-msg');
  if (form && emailInput && msgEl) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = emailInput.value.trim();
      if (!val || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
        msgEl.textContent = 'Please enter a valid email address.';
        emailInput.focus();
        return;
      }
      msgEl.textContent = `You're on the shelf list! We'll share new store arrivals with ${val}.`;
      emailInput.value = '';
    });
  }
}

async function handleBookSearch(queryText) {
  const cleaned = queryText.trim();
  state.query = cleaned;
  state.shelfGroup = 'ALL';
  if (cleaned) {
    state.viewMode = 'grid';
  }
  syncToolbarUI();

  if (loader) {
    await loader.show({
      reason: 'search',
      query: cleaned || 'all shelves',
      durationMs: 2500,
    });
  }

  renderRecommendations();
  const recSection = document.getElementById('book-recommendations');
  if (recSection) {
    recSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function initInteractions() {
  const searchForm = document.getElementById('hero-search-form');
  const searchInput = document.getElementById('hero-search-input');
  const clearBtn = document.getElementById('hero-search-clear');

  if (searchForm && searchInput) {
    searchForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleBookSearch(searchInput.value);
    });
    searchInput.addEventListener('input', () => {
      if (clearBtn) clearBtn.hidden = !searchInput.value.trim();
    });
  }

  if (clearBtn && searchInput) {
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      clearBtn.hidden = true;
      state.query = '';
      renderRecommendations();
      searchInput.focus();
    });
  }

  const dockTrack = document.getElementById('genre-dock-track');
  const dockNext = document.getElementById('genre-dock-next');
  const dockPrev = document.getElementById('genre-dock-prev');
  if (dockTrack && dockNext && dockPrev) {
    dockNext.addEventListener('click', () => dockTrack.scrollBy({ left: 260, behavior: 'smooth' }));
    dockPrev.addEventListener('click', () => dockTrack.scrollBy({ left: -260, behavior: 'smooth' }));
  }

  // Surprise Me button
  const surpriseBtn = document.getElementById('surprise-me-btn');
  if (surpriseBtn) {
    surpriseBtn.addEventListener('click', triggerSurprisePick);
  }

  // Shelf List drawer triggers & actions
  const toolbarListBtn = document.getElementById('toolbar-shelf-list-btn');
  const fabListBtn = document.getElementById('shelf-list-fab');
  const drawerCloseBtn = document.getElementById('shelf-drawer-close');
  const shelfDrawer = document.getElementById('shelf-drawer');
  const copyListBtn = document.getElementById('shelf-copy-list-btn');
  const clearListBtn = document.getElementById('shelf-clear-list-btn');

  if (toolbarListBtn) toolbarListBtn.addEventListener('click', openShelfDrawer);
  if (fabListBtn) fabListBtn.addEventListener('click', openShelfDrawer);
  if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeShelfDrawer);
  if (shelfDrawer) {
    shelfDrawer.addEventListener('click', (e) => {
      if (e.target === shelfDrawer) closeShelfDrawer();
    });
  }
  if (copyListBtn) {
    copyListBtn.addEventListener('click', async () => {
      const { items, text } = buildStoreChecklist(BOOKS_CATALOG, state.savedIds);
      const fb = document.getElementById('shelf-drawer-feedback');
      if (items.length === 0) {
        if (fb) fb.textContent = 'Save at least one book first.';
        return;
      }
      try {
        await navigator.clipboard.writeText(text);
        if (fb) fb.textContent = `Copied ${items.length} books in store shelf order!`;
      } catch {
        if (fb) fb.textContent = 'Checklist ready — use Hold at Store on WhatsApp.';
      }
    });
  }
  if (clearListBtn) {
    clearListBtn.addEventListener('click', () => {
      state.savedIds = [];
      persistSavedIds([]);
      syncSavedUI();
    });
  }

  // Sort, price, view mode, reset
  const sortSelect = document.getElementById('finder-sort');
  if (sortSelect) {
    sortSelect.addEventListener('change', () => {
      state.sortBy = sortSelect.value;
      renderRecommendations();
    });
  }

  const priceSelect = document.getElementById('finder-price');
  if (priceSelect) {
    priceSelect.addEventListener('change', () => {
      state.maxPrice = priceSelect.value ? parseInt(priceSelect.value, 10) : null;
      renderRecommendations();
    });
  }

  document.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.viewMode = btn.dataset.viewMode || 'shelves';
      syncToolbarUI();
      renderRecommendations();
    });
  });

  const resetBtn = document.getElementById('finder-reset-btn');
  if (resetBtn) {
    resetBtn.addEventListener('click', resetAllFilters);
  }

  const navFindBtn = document.getElementById('nav-find-book');
  if (navFindBtn && searchInput) {
    navFindBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setTimeout(() => searchInput.focus(), 300);
    });
  }

  // Delegated click handlers for Save toggle and Book Details modal
  document.addEventListener('click', (e) => {
    const saveBtn = e.target.closest('[data-toggle-save]');
    if (saveBtn) {
      e.stopPropagation();
      toggleSaved(saveBtn.dataset.toggleSave);
      return;
    }
    const actionBtn = e.target.closest('[data-open-book]');
    if (actionBtn) {
      openBookModal(actionBtn.dataset.openBook);
      return;
    }
    const card = e.target.closest('.book-card[data-book-id]');
    if (card && !e.target.closest('a, button')) {
      openBookModal(card.dataset.bookId);
    }
  });

  document.addEventListener(
    'error',
    (e) => {
      const target = e.target;
      if (target instanceof HTMLImageElement && target.classList.contains('book-card__cover')) {
        target.classList.add('is-broken');
        const fallback = target.nextElementSibling;
        if (fallback && fallback.classList.contains('book-card__cover-fallback')) {
          fallback.hidden = false;
        }
      }
    },
    true
  );

  const modal = document.getElementById('book-modal');
  const modalClose = document.getElementById('book-modal-close');
  if (modalClose) modalClose.addEventListener('click', closeBookModal);
  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeBookModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (modal && modal.classList.contains('is-open')) closeBookModal();
      if (shelfDrawer && shelfDrawer.classList.contains('is-open')) closeShelfDrawer();
    }
  });
}

function init() {
  const loaderEl = document.getElementById('boy-loader');
  loader = new BoyLoaderController(loaderEl, { assetPrefix: './assets/images/' });

  renderGenreDock();
  renderMoodBar();
  renderTalkNowCarousel();
  initHeroBookGame();
  syncToolbarUI();
  renderRecommendations();
  syncSavedUI();
  initHeaderAndScroll();
  initFAQAndNewsletter();
  initInteractions();

  const yearEl = document.getElementById('copyright-year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  if (loader.shouldSkipInitial()) {
    loader.hide();
  } else {
    loader.show({ reason: 'initial', durationMs: 2800 });
  }
}

document.addEventListener('DOMContentLoaded', init);
