import endpoints from '@shared/config/endpoints.json';

export const REGION = 'istanbul';
export const DATA_BASE = endpoints.dataBase;
export const LINKS = endpoints.links;
export const MAP_STYLES = { minimal: endpoints.tileStyleMinimal, detailed: endpoints.tileStyleLight } as const;
export type MapStyle = keyof typeof MAP_STYLES;

/** Null while the API is not online. Everything that needs it stays hidden then. */
export const API_BASE: string | null = import.meta.env.VITE_API_BASE ?? endpoints.apiBase;
