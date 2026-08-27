import { TestBed } from '@angular/core/testing';
import { OwnedGames } from './owned-games';
import { siteConfig } from '../../core/site-config';

describe('OwnedGames', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads and renders the configured data file', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        users: 2,
        total: 3,
        list: [{ appid: 620, name: 'Portal 2', count: 2 }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await TestBed.configureTestingModule({ imports: [OwnedGames] }).compileComponents();
    const fixture = TestBed.createComponent(OwnedGames);
    fixture.detectChanges();

    expect(fetchMock).toHaveBeenCalledWith(new URL(siteConfig.modules.ownedGames.dataFile, document.baseURI));
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('Portal 2');
    });
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Updated users: 2/3');
  });
});
