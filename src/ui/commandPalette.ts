import { escapeAttr, escapeHtml } from './escapeHtml';

export interface SearchItem {
  id: string;
  kind: 'flight' | 'hsr' | 'metro' | 'bus' | 'metro_station' | 'bus_station' | 'egg' | 'preset';
  badge: string;
  badgeColor: string;
  title: string;
  subtitle: string;
  keywords: string;
  onSelect: () => void;
}

const KIND_LABELS: Record<SearchItem['kind'], string> = {
  flight: '航班',
  hsr: '高铁',
  metro: '地铁',
  bus: '公交',
  metro_station: '地铁站',
  bus_station: '公交枢纽',
  egg: '彩蛋',
  preset: '视角',
};

const MAX_RENDERED_ITEMS = 60;
const SAFE_COLOR_RE = /^[#a-zA-Z0-9(),.%\s-]+$/;

function sanitizeColor(color: string): string {
  const trimmed = color.trim();
  return SAFE_COLOR_RE.test(trimmed) ? trimmed : '#38bdf8';
}

function scoreItem(item: SearchItem, tokens: string[]): number {
  if (tokens.length === 0) return 1;

  const title = item.title.toLowerCase();
  const subtitle = item.subtitle.toLowerCase();
  const badge = item.badge.toLowerCase();
  const keywords = item.keywords.toLowerCase();
  const kindLabel = KIND_LABELS[item.kind].toLowerCase();
  const haystack = `${badge} ${title} ${subtitle} ${keywords} ${kindLabel} ${item.id.toLowerCase()}`;

  let score = 0;
  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return -1;
    }
    if (title === token || badge === token) {
      score += 120;
    } else if (title.startsWith(token) || badge.startsWith(token)) {
      score += 70;
    } else if (title.includes(token)) {
      score += 40;
    } else if (badge.includes(token) || keywords.includes(token)) {
      score += 25;
    } else {
      score += 10;
    }
  }
  return score;
}

/**
 * Lightweight global command & entity search palette (`Ctrl+K` / `Cmd+K`).
 */
export class CommandPalette {
  private readonly root: HTMLElement;
  private readonly getItems: () => SearchItem[];
  private readonly backdropEl: HTMLElement;
  private readonly inputEl: HTMLInputElement;
  private readonly listEl: HTMLElement;
  private readonly countEl: HTMLElement;

  private opened = false;
  private allItems: SearchItem[] = [];
  private filteredItems: SearchItem[] = [];
  private activeIndex = 0;

  private readonly onWindowKeyDown: (e: KeyboardEvent) => void;

  constructor(root: HTMLElement, getItems: () => SearchItem[]) {
    this.root = root;
    this.getItems = getItems;

    this.backdropEl = document.createElement('div');
    this.backdropEl.className = 'cmd-backdrop hidden';
    this.backdropEl.innerHTML = `
      <div class="cmd-modal" role="dialog" aria-modal="true" aria-label="虹桥枢纽快捷命令搜索">
        <div class="cmd-header">
          <span class="cmd-search-icon" aria-hidden="true">⌕</span>
          <input
            class="cmd-input"
            type="text"
            placeholder="搜索航班号、高铁车次、地铁/公交、机位、彩蛋或视角..."
            autocomplete="off"
            spellcheck="false"
          />
          <kbd class="cmd-kbd">ESC</kbd>
        </div>
        <div class="cmd-list" role="listbox"></div>
        <div class="cmd-footer">
          <span class="cmd-hints">↑↓ 切换 · Enter 跳转 · Esc 关闭</span>
          <span class="cmd-count mono"></span>
        </div>
      </div>
    `;

    this.root.appendChild(this.backdropEl);
    this.inputEl = this.backdropEl.querySelector<HTMLInputElement>('.cmd-input')!;
    this.listEl = this.backdropEl.querySelector<HTMLElement>('.cmd-list')!;
    this.countEl = this.backdropEl.querySelector<HTMLElement>('.cmd-count')!;

    this.backdropEl.addEventListener('mousedown', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    this.inputEl.addEventListener('input', () => {
      this.activeIndex = 0;
      this.applyFilter();
    });

    this.listEl.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd-idx]');
      if (!el?.dataset.cmdIdx) return;
      const idx = Number(el.dataset.cmdIdx);
      this.selectByIndex(idx);
    });

    this.listEl.addEventListener('mousemove', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cmd-idx]');
      if (!el?.dataset.cmdIdx) return;
      const idx = Number(el.dataset.cmdIdx);
      if (Number.isInteger(idx) && idx >= 0 && idx < this.filteredItems.length && idx !== this.activeIndex) {
        this.activeIndex = idx;
        this.syncActiveClass();
      }
    });

    this.onWindowKeyDown = (e: KeyboardEvent) => {
      if (!this.opened) return;
      if (e.isComposing) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        this.close();
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        if (this.filteredItems.length > 0) {
          this.activeIndex = (this.activeIndex + 1) % this.filteredItems.length;
          this.syncActiveClass(true);
        }
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        if (this.filteredItems.length > 0) {
          this.activeIndex = (this.activeIndex - 1 + this.filteredItems.length) % this.filteredItems.length;
          this.syncActiveClass(true);
        }
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        this.selectByIndex(this.activeIndex);
      }
    };

    window.addEventListener('keydown', this.onWindowKeyDown, true);
  }

  public open(): void {
    this.allItems = this.getItems();
    this.opened = true;
    this.activeIndex = 0;
    this.inputEl.value = '';
    this.backdropEl.classList.remove('hidden');
    this.applyFilter();
    this.inputEl.focus();
  }

  public close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.backdropEl.classList.add('hidden');
    this.inputEl.blur();
  }

  public toggle(): void {
    if (this.opened) {
      this.close();
    } else {
      this.open();
    }
  }

  public isOpen(): boolean {
    return this.opened;
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.onWindowKeyDown, true);
    this.backdropEl.remove();
  }

  private applyFilter(): void {
    const rawQuery = this.inputEl.value.trim().toLowerCase();
    const tokens = rawQuery ? rawQuery.split(/\s+/).filter(Boolean) : [];

    if (tokens.length === 0) {
      this.filteredItems = this.allItems.slice(0, MAX_RENDERED_ITEMS);
    } else {
      const scored: { item: SearchItem; score: number; order: number }[] = [];
      for (let i = 0; i < this.allItems.length; i++) {
        const item = this.allItems[i];
        const s = scoreItem(item, tokens);
        if (s >= 0) {
          scored.push({ item, score: s, order: i });
        }
      }
      scored.sort((a, b) => b.score - a.score || a.order - b.order);
      this.filteredItems = scored.slice(0, MAX_RENDERED_ITEMS).map((entry) => entry.item);
    }

    if (this.activeIndex >= this.filteredItems.length) {
      this.activeIndex = 0;
    }

    this.renderList();
  }

  private renderList(): void {
    const total = this.allItems.length;
    const matched = this.filteredItems.length;
    this.countEl.textContent = `${matched} / ${total}`;

    if (matched === 0) {
      this.listEl.innerHTML = `<div class="cmd-empty">未找到匹配的航班、车次、站点或指令</div>`;
      return;
    }

    this.listEl.innerHTML = this.filteredItems
      .map((item, idx) => {
        const isActive = idx === this.activeIndex;
        const safeColor = escapeAttr(sanitizeColor(item.badgeColor));
        const kindLabel = KIND_LABELS[item.kind] ?? item.kind;
        return `
          <div
            class="cmd-item${isActive ? ' active' : ''}"
            role="option"
            aria-selected="${isActive ? 'true' : 'false'}"
            data-cmd-idx="${idx}"
            data-cmd-id="${escapeAttr(item.id)}"
          >
            <span class="cmd-badge" style="background:${safeColor};">${escapeHtml(item.badge)}</span>
            <div class="cmd-item-main">
              <div class="cmd-item-title">${escapeHtml(item.title)}</div>
              <div class="cmd-item-sub">${escapeHtml(item.subtitle)}</div>
            </div>
            <span class="cmd-item-kind">${escapeHtml(kindLabel)}</span>
          </div>
        `;
      })
      .join('');
  }

  private syncActiveClass(scrollIntoView = false): void {
    const nodes = this.listEl.querySelectorAll<HTMLElement>('.cmd-item');
    nodes.forEach((node, idx) => {
      const isAct = idx === this.activeIndex;
      node.classList.toggle('active', isAct);
      node.setAttribute('aria-selected', isAct ? 'true' : 'false');
      if (isAct && scrollIntoView) {
        node.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  private selectByIndex(idx: number): void {
    const item = this.filteredItems[idx];
    if (!item) return;
    this.close();
    item.onSelect();
  }
}
