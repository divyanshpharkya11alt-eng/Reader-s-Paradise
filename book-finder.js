// Pure, decoupled Book Finder & Bookshelf organization engine (vanilla JS ES module)

/**
 * Normalizes strings for case-insensitive, whitespace-tolerant matching.
 */
export function normalizeText(value) {
  return String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/**
 * Parses a shelf code like "A-04" or "T-12" into a sortable tuple [groupRank, slotNumber].
 */
export function parseShelfCode(code) {
  const match = String(code || '').match(/^([A-Z])-(\d+)$/i);
  if (!match) return { group: 'Z', slot: 999 };
  const letter = match[1].toUpperCase();
  // Put Front Table ("T") first in store walk-through order, then A..K sequentially
  const groupRank = letter === 'T' ? 0 : letter.charCodeAt(0) - 64;
  return { group: letter, groupRank, slot: parseInt(match[2], 10) };
}

/**
 * Compares two books in physical bookstore shelf order (Front Table T-01.. then A-01..K-06).
 */
export function compareShelfOrder(a, b) {
  const pa = parseShelfCode(a.shelfCode);
  const pb = parseShelfCode(b.shelfCode);
  if (pa.groupRank !== pb.groupRank) return pa.groupRank - pb.groupRank;
  return pa.slot - pb.slot;
}

/**
 * Returns unique genres ordered with "All Books" first and curated priority order.
 */
export function getAvailableGenres(books) {
  const counts = new Map();
  for (const book of books) {
    if (!book.genre) continue;
    counts.set(book.genre, (counts.get(book.genre) || 0) + 1);
  }
  const preferredOrder = [
    'Feel-Good Lit',
    'Japanese Fiction',
    'Romance',
    'Mystery & Thriller',
    'Classics',
    'Fantasy & Sci-Fi',
    'Manga & Comics',
    'Self-Help & Growth',
    'Hindi Literature',
    'Poetry',
    'Young Readers',
  ];
  const genres = Array.from(counts.keys()).sort((a, b) => {
    const ia = preferredOrder.indexOf(a);
    const ib = preferredOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
  return [
    { name: 'All Books', count: books.length },
    ...genres.map((name) => ({ name, count: counts.get(name) || 0 })),
  ];
}

/**
 * Filters and sorts books by search query, genre, shelfGroup, price ceiling, and sortMode.
 */
export function findBooks(books, criteria = {}) {
  const {
    query = '',
    genre = 'All Books',
    shelfGroup = 'ALL',
    maxPrice = null,
    sortBy = 'shelf',
  } = criteria;

  const q = normalizeText(query);
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  const filtered = books.filter((book) => {
    if (genre && genre !== 'All Books' && book.genre !== genre) {
      return false;
    }
    if (shelfGroup && shelfGroup !== 'ALL' && book.shelfGroup !== shelfGroup) {
      return false;
    }
    if (typeof maxPrice === 'number' && maxPrice > 0 && book.price > maxPrice) {
      return false;
    }
    if (tokens.length > 0) {
      const haystack = normalizeText(
        [
          book.title,
          book.author,
          book.publisher,
          book.genre,
          book.shelfCode,
          book.shelfSection,
          book.aisle,
          book.logline,
          book.fullDescription,
        ].join(' ')
      );
      return tokens.every((tok) => haystack.includes(tok));
    }
    return true;
  });

  const sorted = [...filtered];
  switch (sortBy) {
    case 'price-asc':
      sorted.sort((a, b) => a.price - b.price || compareShelfOrder(a, b));
      break;
    case 'price-desc':
      sorted.sort((a, b) => b.price - a.price || compareShelfOrder(a, b));
      break;
    case 'title-asc':
      sorted.sort((a, b) => a.title.localeCompare(b.title));
      break;
    case 'talk-now':
      sorted.sort(
        (a, b) =>
          Number(Boolean(b.inTheTalkNow)) - Number(Boolean(a.inTheTalkNow)) ||
          compareShelfOrder(a, b)
      );
      break;
    case 'shelf':
    default:
      sorted.sort(compareShelfOrder);
      break;
  }

  return sorted;
}

/**
 * Groups filtered books into ordered Shelf Carousel sections.
 */
export function groupBooksByShelf(books, shelfDirectory) {
  const map = new Map();
  for (const book of books) {
    if (!map.has(book.shelfGroup)) {
      map.set(book.shelfGroup, []);
    }
    map.get(book.shelfGroup).push(book);
  }

  const ordered = [];
  for (const shelf of shelfDirectory) {
    const items = map.get(shelf.code);
    if (items && items.length > 0) {
      ordered.push({
        ...shelf,
        books: items,
      });
    }
  }
  return ordered;
}

/**
 * Returns the "In the Talk Now" opening carousel titles.
 */
export function getTalkNowBooks(books) {
  return books.filter((book) => Boolean(book.inTheTalkNow)).sort(compareShelfOrder);
}

/**
 * Looks up a single book by ID/handle, plus up to `limit` related books on the same shelf or genre.
 */
export function getBookWithNeighbors(books, id, limit = 6) {
  const book = books.find((b) => b.id === id) || books[0] || null;
  if (!book) return { book: null, related: [] };
  const related = books
    .filter((b) => b.id !== book.id && (b.shelfGroup === book.shelfGroup || b.genre === book.genre))
    .sort((a, b) => {
      const sameShelfA = a.shelfGroup === book.shelfGroup ? 0 : 1;
      const sameShelfB = b.shelfGroup === book.shelfGroup ? 0 : 1;
      return sameShelfA - sameShelfB || compareShelfOrder(a, b);
    })
    .slice(0, limit);
  return { book, related };
}

/**
 * Formats Indian Rupee currency cleanly with tabular precision.
 */
export function formatINR(amount) {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '₹0';
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

/**
 * Pure helper to determine the next loader variation index (0, 1, 2) cyclically.
 */
export function nextLoaderVariationIndex(currentIndex, totalVariations = 3) {
  if (typeof currentIndex !== 'number' || Number.isNaN(currentIndex) || currentIndex < 0) {
    return 0;
  }
  return (Math.floor(currentIndex) + 1) % totalVariations;
}

/**
 * Curated reading moods for the Book Recommendations section.
 */
export const RECOMMENDATION_MOODS = [
  {
    id: 'all',
    label: 'All Recommendations',
    note: 'Every shelf at Reader\u2019s Paradise ordered from Front Table T to Kids Corner K.',
  },
  {
    id: 'cozy',
    label: 'Cozy & Feel-Good',
    note: 'Warm contemporary stories, Japanese healing bookshops, and uplifting reads for slow afternoons.',
  },
  {
    id: 'pageturner',
    label: 'Can\u2019t Put Down',
    note: 'Gripping mysteries, sharp thrillers, and imaginative worlds that keep pages flying past midnight.',
  },
  {
    id: 'bookclub',
    label: 'Book Club Buzz',
    note: 'Award winners, front-table sensations, and signed editions sparking conversation across Indore.',
  },
  {
    id: 'under400',
    label: 'Under ₹400 Gems',
    note: 'Thoughtful pocket-friendly paperbacks and giftable favourites priced at ₹400 or less.',
  },
  {
    id: 'classics-hindi',
    label: 'Classics & Hindi',
    note: 'Timeless literary classics, beloved Hindi novels, and lyrical poetry from our heritage shelves.',
  },
];

/**
 * Checks whether a single book fits a curated recommendation mood.
 */
export function matchesMood(book, moodId) {
  if (!moodId || moodId === 'all') return true;
  switch (moodId) {
    case 'cozy':
      return ['Feel-Good Lit', 'Japanese Fiction', 'Romance', 'Young Readers'].includes(book.genre);
    case 'pageturner':
      return ['Mystery & Thriller', 'Fantasy & Sci-Fi', 'Manga & Comics'].includes(book.genre);
    case 'bookclub':
      return Boolean(book.inTheTalkNow) || book.shelfGroup === 'T';
    case 'under400':
      return typeof book.price === 'number' && book.price <= 400;
    case 'classics-hindi':
      return ['Classics', 'Hindi Literature', 'Poetry'].includes(book.genre);
    default:
      return true;
  }
}

/**
 * Applies mood filter on top of findBooks criteria.
 */
export function recommendBooks(books, criteria = {}) {
  const { mood = 'all', ...rest } = criteria;
  const moodPool = books.filter((b) => matchesMood(b, mood));
  return findBooks(moodPool, rest);
}

/**
 * Deterministically or randomly picks a Surprise Recommendation without repeating `excludeId`.
 */
export function pickSurpriseBook(books, excludeId = '', rng = Math.random) {
  if (!Array.isArray(books) || books.length === 0) return null;
  const pool = books.length > 1 ? books.filter((b) => b.id !== excludeId) : books;
  const idx = Math.floor(rng() * pool.length) % pool.length;
  return pool[idx] || books[0];
}

/**
 * Generates a warm bookseller's one-line recommendation reason for any book.
 */
export function getBooksellerNote(book) {
  if (!book) return '';
  if (book.inTheTalkNow) {
    return `One of the most talked-about titles on our entrance display — readers keep coming back to gift this one.`;
  }
  switch (book.genre) {
    case 'Japanese Fiction':
      return `A gentle, atmospheric Japanese read from ${book.aisle} — ideal with evening tea.`;
    case 'Feel-Good Lit':
      return `Warm, character-rich storytelling from our feel-good fiction shelves (${book.shelfCode}).`;
    case 'Mystery & Thriller':
      return `Sharp twists and addictive pacing — pull ${book.shelfCode} when you want an unputdownable weekend read.`;
    case 'Hindi Literature':
      return `A treasured voice from our Hindi heritage wall (${book.shelfCode}) in ${book.aisle}.`;
    case 'Classics':
      return `An enduring classic edition worth keeping on your personal shelf (${book.shelfCode}).`;
    case 'Manga & Comics':
      return `Crisp art and fast-paced storytelling straight from our sunlit window manga rack (${book.shelfCode}).`;
    default:
      return `Hand-selected for our ${book.genre} section — find it easily at Shelf ${book.shelfCode} (${book.aisle}).`;
  }
}

/**
 * Formats a user's saved Shelf List in physical store walk-through order for copying or WhatsApp hold.
 */
export function buildStoreChecklist(books, savedIds) {
  const idSet = new Set(savedIds || []);
  const items = books.filter((b) => idSet.has(b.id)).sort(compareShelfOrder);
  const total = items.reduce((sum, b) => sum + (b.price || 0), 0);
  const lines = [
    "Reader's Paradise — My Shelf List (Shop No. 45, Apollo Square, Indore)",
    ...items.map((b, i) => `${i + 1}. ${b.title} — Shelf ${b.shelfCode} (${b.aisle}) · ${formatINR(b.price)}`),
    `Total (${items.length} ${items.length === 1 ? 'book' : 'books'}): ${formatINR(total)}`,
  ];
  return { items, total, text: lines.join('\n') };
}

