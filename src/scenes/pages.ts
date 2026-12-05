import { SceneAppPage, SceneAppPageLike } from '@grafana/scenes';
import { nodeUrl, prefixRoute, ROUTES, VAR_DATASOURCE, VAR_FILTERS, VAR_GROUP_BY, VAR_METRIC } from '../constants';
import { nodeOverviewScene, nodePodsScene } from './node';
import { nodesScene } from './nodes';
import { packingScene } from './packing';

const TIME_KEYS = ['from', 'to', 'timezone', 'refresh'];
const SHARED_KEYS = [...TIME_KEYS, `var-${VAR_DATASOURCE}`, `var-${VAR_GROUP_BY}`, `var-${VAR_FILTERS}`];

function nodePage(nodeLabel: string, node: string, parent: SceneAppPageLike) {
  const keys = [...TIME_KEYS, `var-${VAR_DATASOURCE}`];
  return new SceneAppPage({
    title: node,
    subTitle: 'Node details, resource usage and the pods running on it.',
    titleIcon: 'cube',
    url: nodeUrl(node),
    routePath: 'node/:node/*',
    getParentPage: () => parent,
    preserveUrlKeys: keys,
    getScene: () => nodeOverviewScene(nodeLabel, node),
    tabs: [
      new SceneAppPage({
        title: 'Overview',
        url: nodeUrl(node, 'overview'),
        routePath: 'overview',
        preserveUrlKeys: keys,
        getScene: () => nodeOverviewScene(nodeLabel, node),
      }),
      new SceneAppPage({
        title: 'Pods',
        url: nodeUrl(node, 'pods'),
        routePath: 'pods',
        preserveUrlKeys: keys,
        getScene: () => nodePodsScene(nodeLabel, node),
      }),
    ],
  });
}

function withNodeDrilldown(page: SceneAppPage, nodeLabel: string) {
  page.setState({
    drilldowns: [
      {
        routePath: 'node/:node/*',
        getPage: (match, parent) => nodePage(nodeLabel, decodeURIComponent(match.params.node ?? ''), parent),
      },
    ],
  });
  return page;
}

export function getPages(nodeLabel: string): SceneAppPage[] {
  const nodes = new SceneAppPage({
    title: 'Nodes',
    subTitle: 'Pick a metric, group and filter your nodes. Click a node to see what runs on it.',
    url: prefixRoute(ROUTES.Nodes),
    routePath: `${ROUTES.Nodes}/*`,
    preserveUrlKeys: [...SHARED_KEYS, `var-${VAR_METRIC}`],
    getScene: () => nodesScene(nodeLabel),
  });

  const packing = new SceneAppPage({
    title: 'Packing',
    subTitle:
      'How full each node is, by pod requests. Find nodes that cannot schedule more pods and requests that are never used.',
    url: prefixRoute(ROUTES.Packing),
    routePath: `${ROUTES.Packing}/*`,
    preserveUrlKeys: SHARED_KEYS,
    getScene: () => packingScene(nodeLabel),
  });

  return [withNodeDrilldown(nodes, nodeLabel), packing];
}
