// Dedicated Book Detail Page Controller (/pages/book.html)

import { BOOKS_CATALOG, STORE_INFO } from './books-data.js';
import { formatINR, getBookWithNeighbors } from './book-finder.js';
import { BoyLoaderController } from './loader.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderBookPage() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id') || '';
  const { book, related } = getBookWithNeighbors(BOOKS_CATALOG, id, 4);
  const mount = document.getElementById('book-page-content');
  const relatedMount = document.getElementById('related-books-grid');

  if (!book || !mount) return;

  document.title = `${book.title} — Shelf ${book.shelfCode} · Reader's Paradise Indore`;

  const mrpText = book.mrp ? ` (MRP ${formatINR(book.mrp)})` : '';

  mount.innerHTML = `
    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="../index.html">All Books</a>
      <span aria-hidden="true">/</span>
      <span>${escapeHtml(book.genre)}</span>
      <span aria-hidden="true">/</span>
      <span>Shelf ${escapeHtml(book.shelfCode)}</span>
    </nav>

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
        <h1 class="book-detail__title">${escapeHtml(book.title)}</h1>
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
            <span class="book-spec__label">Aisle &amp; Section</span>
            <span class="book-spec__value">${escapeHtml(book.aisle)} · ${escapeHtml(book.shelfSection)}</span>
          </div>
          <div>
            <span class="book-spec__label">Format &amp; ISBN</span>
            <span class="book-spec__value tabular-nums">${escapeHtml(book.format)}${book.isbn ? ' · ' + escapeHtml(book.isbn) : ''}</span>
          </div>
        </div>

        <p class="book-detail__logline">${escapeHtml(book.fullDescription)}</p>

        <div class="book-detail__actions">
          <a class="btn-crimson" href="${escapeHtml(book.storeUrl)}" target="_blank" rel="noopener noreferrer">
            Order on readersparadise.co →
          </a>
          <a class="btn-outline" href="../index.html#book-recommendations">
            ← Back to Recommendations
          </a>
        </div>
      </div>
    </div>
  `;

  if (relatedMount) {
    relatedMount.innerHTML = related
      .map(
        (rel) => `
        <article class="book-card ${escapeHtml(rel.cardTheme)}">
          <div class="book-card__cover-wrap">
            <img
              class="book-card__cover"
              src="${escapeHtml(rel.cover)}"
              alt="Cover of ${escapeHtml(rel.title)}"
              loading="lazy"
              referrerpolicy="no-referrer"
            />
          </div>
          <div class="book-card__meta">
            <span>${escapeHtml(rel.genre)}</span>
            <span aria-hidden="true">·</span>
            <span class="book-card__shelf-code tabular-nums">Shelf ${escapeHtml(rel.shelfCode)}</span>
          </div>
          <h3 class="book-card__title">${escapeHtml(rel.title)}</h3>
          <p class="book-card__logline">${escapeHtml(rel.logline)}</p>
          <div class="book-card__footer">
            <span class="book-card__price tabular-nums">${formatINR(rel.price)}</span>
            <a class="book-card__action" href="./book.html?id=${encodeURIComponent(rel.id)}">Details →</a>
          </div>
        </article>
      `
      )
      .join('');
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const loader = new BoyLoaderController(document.getElementById('boy-loader'), {
    assetPrefix: '../assets/images/',
  });
  renderBookPage();
  if (loader.shouldSkipInitial()) {
    loader.hide();
  } else {
    loader.show({ reason: 'initial', durationMs: 2100 });
  }
});
