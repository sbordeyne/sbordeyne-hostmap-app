import pluginJson from './plugin.json';

export const PLUGIN_ID = pluginJson.id;
export const PLUGIN_BASE_URL = `/a/${pluginJson.id}`;

export enum ROUTES {
  Nodes = 'nodes',
  Packing = 'packing',
}

export function prefixRoute(route: string): string {
  return `${PLUGIN_BASE_URL}/${route}`;
}

export function nodeUrl(node: string, tab = 'overview'): string {
  return `${prefixRoute(ROUTES.Nodes)}/node/${encodeURIComponent(node)}/${tab}`;
}

// Variable names shared by every scene; they are synced to the URL as var-<name>.
export const VAR_DATASOURCE = 'ds';
export const VAR_METRIC = 'metric';
export const VAR_GROUP_BY = 'groupBy';
export const VAR_FILTERS = 'filters';

export const DATASOURCE = { type: 'prometheus', uid: `$${VAR_DATASOURCE}` };

export interface AppSettings {
  // Label holding the node name on node-exporter series. A trailing ":port" is ignored.
  nodeExporterNodeLabel?: string;
}

export const DEFAULT_SETTINGS: Required<AppSettings> = {
  nodeExporterNodeLabel: 'instance',
};
