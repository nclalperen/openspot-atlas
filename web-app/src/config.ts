import endpoints from '@shared/config/endpoints.json';

export const REGION = 'istanbul';
export const DATA_BASE = endpoints.dataBase;
export const LINKS = endpoints.links;
export const MAP_STYLES = { minimal: endpoints.tileStyleMinimal, detailed: endpoints.tileStyleLight } as const;
export type MapStyle = keyof typeof MAP_STYLES;
