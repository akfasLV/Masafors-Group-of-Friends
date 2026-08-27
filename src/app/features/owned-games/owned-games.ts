import { DecimalPipe } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { siteConfig } from '../../core/site-config';

interface Game {
  appid: number;
  name: string;
  count: number;
}

interface OwnedGamesData {
  users: number;
  total: number;
  list: Game[];
  generatedAt?: string;
}

@Component({
  selector: 'app-owned-games',
  imports: [DecimalPipe, FormsModule],
  template: `
    <section class="mx-auto max-w-6xl px-6 pb-14 pt-10 sm:pb-20">
      <div>
        <p class="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">{{ module.eyebrow }}</p>
        <h1 class="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">{{ module.heading }}</h1>
        <p class="mt-3 max-w-2xl text-slate-400">{{ module.description }}</p>
        <p class="mt-2 text-sm text-slate-500">Showing games owned by at least {{ module.minimumOwners | number }} members.</p>
      </div>

      <div class="mt-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <label class="relative block w-full sm:max-w-xl">
          <span class="sr-only">Search games</span>
          <svg class="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7"></circle><path d="m20 20-4-4"></path>
          </svg>
          <input type="search" [ngModel]="searchTerm()" (ngModelChange)="updateSearch($event)"
            placeholder="Search for a game by name..."
            class="w-full rounded-xl border border-white/10 bg-white/5 py-3 pl-12 pr-4 text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400 focus:ring-2 focus:ring-cyan-400/20">
        </label>
        <p class="shrink-0 text-sm text-slate-300">
          Updated users: <strong class="text-white">{{ users() | number }}</strong>/<strong class="text-white">{{ total() | number }}</strong>
        </p>
      </div>

      @if (isLoading()) {
        <div class="mt-8 rounded-2xl border border-white/10 bg-white/5 p-8 text-center text-slate-400">Loading games…</div>
      } @else if (error()) {
        <div class="mt-8 rounded-2xl border border-red-400/20 bg-red-400/10 p-6 text-red-200" role="alert">{{ error() }}</div>
      } @else {
        <div class="mt-6 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
          <div class="hidden grid-cols-[minmax(0,1fr)_9rem_7rem] gap-4 border-b border-white/10 bg-white/5 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-slate-400 sm:grid">
            <span>Name</span><span>AppID</span><span class="text-right">Owners</span>
          </div>
          <div class="divide-y divide-white/10">
            @for (game of pagedGames(); track game.appid) {
              <article class="grid gap-3 px-5 py-4 transition hover:bg-white/5 sm:grid-cols-[minmax(0,1fr)_9rem_7rem] sm:items-center sm:gap-4 sm:px-6">
                <div class="min-w-0">
                  <span class="text-xs font-semibold uppercase text-slate-500 sm:hidden">Name</span>
                  <p class="truncate font-medium text-white" [title]="game.name">{{ game.name }}</p>
                </div>
                <div>
                  <span class="text-xs font-semibold uppercase text-slate-500 sm:hidden">AppID </span>
                  <a class="text-sm text-cyan-400 hover:underline" [href]="'https://store.steampowered.com/app/' + game.appid" target="_blank" rel="noopener">{{ game.appid }}</a>
                </div>
                <div class="sm:text-right">
                  <span class="text-xs font-semibold uppercase text-slate-500 sm:hidden">Owners </span>
                  <span class="inline-flex min-w-10 justify-center rounded-full bg-cyan-400/10 px-3 py-1 text-sm font-semibold text-cyan-300">{{ game.count }}</span>
                </div>
              </article>
            } @empty {
              <p class="p-10 text-center text-slate-400">No games match “{{ searchTerm() }}”.</p>
            }
          </div>
        </div>

        @if (filteredGames().length > 0) {
          <div class="mt-6 flex flex-col items-center justify-between gap-4 text-sm sm:flex-row">
            <p class="text-slate-400">Showing {{ firstResult() | number }}–{{ lastResult() | number }} of {{ filteredGames().length | number }} games</p>
            <div class="flex items-center gap-2">
              <button type="button" (click)="previousPage()" [disabled]="page() === 1" class="rounded-lg border border-white/10 px-4 py-2 font-medium transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
              <span class="px-2 text-slate-300">Page {{ page() | number }} of {{ pageCount() | number }}</span>
              <button type="button" (click)="nextPage()" [disabled]="page() === pageCount()" class="rounded-lg border border-white/10 px-4 py-2 font-medium transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
            </div>
          </div>
        }
      }
    </section>
  `,
})
export class OwnedGames {
  protected readonly module = siteConfig.modules.ownedGames;
  protected readonly games = signal<Game[]>([]);
  protected readonly users = signal(0);
  protected readonly total = signal(0);
  protected readonly searchTerm = signal('');
  protected readonly page = signal(1);
  protected readonly isLoading = signal(true);
  protected readonly error = signal('');
  protected readonly filteredGames = computed(() => {
    const term = this.searchTerm().trim().toLocaleLowerCase();
    return term ? this.games().filter((game) => game.name.toLocaleLowerCase().includes(term)) : this.games();
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredGames().length / this.module.pageSize)));
  protected readonly pagedGames = computed(() => this.filteredGames().slice((this.page() - 1) * this.module.pageSize, this.page() * this.module.pageSize));
  protected readonly firstResult = computed(() => this.filteredGames().length ? (this.page() - 1) * this.module.pageSize + 1 : 0);
  protected readonly lastResult = computed(() => Math.min(this.page() * this.module.pageSize, this.filteredGames().length));

  constructor() {
    void this.loadGames();
  }

  protected updateSearch(value: string): void {
    this.searchTerm.set(value);
    this.page.set(1);
  }

  protected previousPage(): void {
    this.page.update((page) => Math.max(1, page - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  protected nextPage(): void {
    this.page.update((page) => Math.min(this.pageCount(), page + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private async loadGames(): Promise<void> {
    try {
      const response = await fetch(new URL(this.module.dataFile, document.baseURI));
      if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
      const data = await response.json() as OwnedGamesData;
      if (!Array.isArray(data.list)) throw new Error('The data file does not contain a game list');
      this.games.set(data.list);
      this.users.set(data.users);
      this.total.set(data.total);
    } catch (error: unknown) {
      console.error(error);
      this.error.set('The owned-games data could not be loaded. Generate the data and rebuild the site.');
    } finally {
      this.isLoading.set(false);
    }
  }
}

