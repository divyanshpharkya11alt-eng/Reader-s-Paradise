// Store & Shelf Directory Page Controller (/pages/store.html)

import { BOOKS_CATALOG, SHELF_DIRECTORY } from './books-data.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderStoreShelfDirectory() {
  const mount = document.getElementById('store-shelf-directory');
  if (!mount) return;

  const counts = new Map();
  for (const book of BOOKS_CATALOG) {
    counts.set(book.shelfGroup, (counts.get(book.shelfGroup) || 0) + 1);
  }

  mount.innerHTML = SHELF_DIRECTORY.map((shelf) => {
    const count = counts.get(shelf.code) || 0;
    const firstBook = BOOKS_CATALOG.find((book) => book.shelfGroup === shelf.code);
    const href = firstBook
      ? `./book.html?id=${encodeURIComponent(firstBook.id)}`
      : '../index.html#book-recommendations';
    const cleanTitle = shelf.title.replace(/^Shelf [A-Z]\s*·\s*|^Front Table\s*·\s*/, '');
    const codeEnd = String(count).padStart(2, '0');

    return `
      <article class="shelf-bay">
        <div>
          <div class="shelf-bay__top">
            <span class="shelf-bay__code">Shelf ${escapeHtml(shelf.code)}</span>
            <span class="shelf-bay__count tabular-nums">${count} books</span>
          </div>
          <h2 class="shelf-bay__title">${escapeHtml(cleanTitle)}</h2>
          <p class="shelf-bay__aisle">${escapeHtml(shelf.aisle)} · Codes ${escapeHtml(shelf.code)}-01 to ${escapeHtml(shelf.code)}-${codeEnd}</p>
        </div>
        <a class="shelf-bay__btn shelf-bay__btn--centered" href="${href}">Inspect Shelf ${escapeHtml(shelf.code)} →</a>
      </article>
    `;
  }).join('');
}

document.addEventListener('DOMContentLoaded', renderStoreShelfDirectory);
