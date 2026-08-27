import { Component } from '@angular/core';
import { siteConfig } from '../../core/site-config';

@Component({
  selector: 'app-module-disabled',
  template: `
    <section class="mx-auto max-w-3xl px-6 py-20 text-center">
      <p class="text-sm font-semibold uppercase tracking-[0.2em] text-cyan-400">Site configured</p>
      <h1 class="mt-3 text-3xl font-bold tracking-tight sm:text-5xl">No modules are enabled</h1>
      <p class="mx-auto mt-4 max-w-xl text-slate-400">
        Enable the owned-games module in <code class="text-slate-200">site.config.json</code>, then rebuild the website.
      </p>
    </section>
  `,
})
export class ModuleDisabled {
  protected readonly config = siteConfig;
}

