import rawConfig from '../../../site.config.json';

export interface OwnedGamesConfig {
  enabled: boolean;
  navigationLabel: string;
  eyebrow: string;
  heading: string;
  description: string;
  minimumOwners: number;
  pageSize: number;
  dataFile: string;
}

export interface SiteConfig {
  site: {
    name: string;
    description: string;
    logo: string;
  };
  steamGifts: {
    groupUrl: string;
  };
  modules: {
    ownedGames: OwnedGamesConfig;
  };
}

export const siteConfig: SiteConfig = rawConfig;
