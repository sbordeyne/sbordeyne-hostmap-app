import {
  EmbeddedScene,
  PanelBuilders,
  SceneFlexItem,
  SceneFlexLayout,
  SceneTimeRange,
  SceneVariableSet,
} from '@grafana/scenes';
import { TableCellDisplayMode } from '@grafana/schema';
import { hexMapPanel } from './hexmap';
import { VAR_FILTERS, VAR_GROUP_BY } from '../constants';
import {
  allocatableByNode,
  ANY_NODE,
  cpuUsageByNode,
  getMetric,
  memoryUsageByNode,
  METRICS,
  podsByNode,
  requestsByNode,
  withNodeLabels,
} from '../metrics';
import { controls, mergedTable, nodeColumns, PERCENT_THRESHOLDS, stat, statRow } from './panels';
import { datasourceVariable, filtersVariable, groupByVariable, metricVariable } from './variables';

const FILTERS = `\${${VAR_FILTERS}}`;
const GROUP_BY = `$${VAR_GROUP_BY}`;

// Packing has its own page.
const TABLE_METRICS = METRICS.filter((m) => m.id !== 'packing');

export function onFilteredNodes(expr: string): string {
  return withNodeLabels(expr, '', FILTERS);
}

export function nodesScene(nodeLabel: string) {
  const ctx = { nodeLabel, ...ANY_NODE };
  const requested = (resource: 'cpu' | 'memory') =>
    `100 * sum(${onFilteredNodes(requestsByNode(ctx, resource))}) / sum(${onFilteredNodes(allocatableByNode(ctx, resource))})`;

  const table = PanelBuilders.table()
    .setTitle('Nodes')
    .setDescription('Every node matching the filters. Click a node name to see what runs on it.')
    .setData(
      mergedTable(
        TABLE_METRICS.map((m) => ({ refId: m.id, expr: withNodeLabels(m.expr(ctx), GROUP_BY, FILTERS) })),
        Object.fromEntries(TABLE_METRICS.map((m) => [m.id, m.label])),
        [],
        ['node']
      )
    )
    .setOption('sortBy', [{ displayName: getMetric('cpu').label, desc: true }])
    .setOverrides((b) => {
      nodeColumns(b);
      for (const m of TABLE_METRICS) {
        const field = b
          .matchFieldsWithName(m.label)
          .overrideUnit(m.unit)
          .overrideDecimals(m.unit === 'none' ? 0 : 1);
        if (m.unit === 'percent') {
          field
            .overrideThresholds(PERCENT_THRESHOLDS)
            .overrideMin(0)
            .overrideMax(100)
            .overrideCustomFieldConfig('cellOptions', { type: TableCellDisplayMode.Gauge, mode: 'basic' } as never);
        }
      }
    })
    .build();

  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now' }),
    $variables: new SceneVariableSet({
      variables: [datasourceVariable(), metricVariable(), groupByVariable(), filtersVariable()],
    }),
    controls: controls(),
    body: new SceneFlexLayout({
      direction: 'column',
      children: [
        statRow([
          stat('Nodes', 'none', `count(${onFilteredNodes(`max by (node) (kube_node_info)`)})`),
          stat('Pods', 'none', `sum(${onFilteredNodes(podsByNode(ctx))})`, 'Pending and running pods.'),
          stat('CPU usage', 'percent', `avg(${onFilteredNodes(cpuUsageByNode(ctx))})`, 'Average over nodes.', true),
          stat(
            'Memory usage',
            'percent',
            `avg(${onFilteredNodes(memoryUsageByNode(ctx))})`,
            'Average over nodes.',
            true
          ),
          stat('CPU requested', 'percent', requested('cpu'), 'Pod CPU requests over allocatable CPU.', true),
          stat(
            'Memory requested',
            'percent',
            requested('memory'),
            'Pod memory requests over allocatable memory.',
            true
          ),
        ]),
        new SceneFlexItem({ height: 460, body: hexMapPanel(nodeLabel) }),
        new SceneFlexItem({ minHeight: 400, body: table }),
      ],
    }),
  });
}
