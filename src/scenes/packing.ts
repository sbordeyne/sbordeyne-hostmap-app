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
  cpuUsedCoresByNode,
  getMetric,
  memoryUsedByNode,
  podsByNode,
  requestsByNode,
  withNodeLabels,
} from '../metrics';
import { onFilteredNodes } from './nodes';
import { controls, mergedTable, nodeColumns, PERCENT_THRESHOLDS, stat, statRow } from './panels';
import { datasourceVariable, filtersVariable, groupByVariable } from './variables';

const gauge = { type: TableCellDisplayMode.Gauge, mode: 'basic' } as never;

export function packingScene(nodeLabel: string) {
  const ctx = { nodeLabel, ...ANY_NODE };
  const total = (expr: string) => `sum(${onFilteredNodes(expr)})`;
  const percent = (part: string, whole: string) => `100 * ${total(part)} / ${total(whole)}`;
  const perNode = (refId: string, expr: string) => ({
    refId,
    expr: withNodeLabels(expr, `$${VAR_GROUP_BY}`, `\${${VAR_FILTERS}}`),
  });

  const table = PanelBuilders.table()
    .setTitle('Node packing')
    .setDescription('Requests against allocatable resources. Nodes near 100% cannot take more pods of that size.')
    .setData(
      mergedTable(
        [
          perNode('packing', getMetric('packing').expr(ctx)),
          perNode('cpu_alloc', allocatableByNode(ctx, 'cpu')),
          perNode('cpu_req', requestsByNode(ctx, 'cpu')),
          perNode('cpu_used', cpuUsedCoresByNode(ctx)),
          perNode('mem_alloc', allocatableByNode(ctx, 'memory')),
          perNode('mem_req', requestsByNode(ctx, 'memory')),
          perNode('mem_used', memoryUsedByNode(ctx)),
          perNode('pods', podsByNode(ctx)),
          perNode('pods_alloc', allocatableByNode(ctx, 'pods')),
        ],
        {
          packing: 'Packing',
          cpu_alloc: 'CPU allocatable',
          cpu_req: 'CPU requested',
          cpu_used: 'CPU used',
          mem_alloc: 'Memory allocatable',
          mem_req: 'Memory requested',
          mem_used: 'Memory used',
          pods: 'Pods',
          pods_alloc: 'Pod capacity',
        },
        [],
        ['node']
      )
    )
    .setOption('sortBy', [{ displayName: 'Packing', desc: true }])
    .setOverrides((b) => {
      nodeColumns(b);
      b.matchFieldsWithName('Packing')
        .overrideUnit('percent')
        .overrideDecimals(0)
        .overrideMin(0)
        .overrideMax(100)
        .overrideThresholds(PERCENT_THRESHOLDS)
        .overrideCustomFieldConfig('cellOptions', gauge);
      for (const name of ['CPU allocatable', 'CPU requested', 'CPU used']) {
        b.matchFieldsWithName(name).overrideUnit('short').overrideDecimals(2);
      }
      for (const name of ['Memory allocatable', 'Memory requested', 'Memory used']) {
        b.matchFieldsWithName(name).overrideUnit('bytes');
      }
    })
    .build();

  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now' }),
    $variables: new SceneVariableSet({ variables: [datasourceVariable(), groupByVariable(), filtersVariable()] }),
    controls: controls(),
    body: new SceneFlexLayout({
      direction: 'column',
      children: [
        statRow([
          stat(
            'CPU requested',
            'percent',
            percent(requestsByNode(ctx, 'cpu'), allocatableByNode(ctx, 'cpu')),
            'Pod CPU requests over allocatable CPU.',
            true
          ),
          stat(
            'Memory requested',
            'percent',
            percent(requestsByNode(ctx, 'memory'), allocatableByNode(ctx, 'memory')),
            'Pod memory requests over allocatable memory.',
            true
          ),
          stat(
            'Pod slots used',
            'percent',
            percent(podsByNode(ctx), allocatableByNode(ctx, 'pods')),
            'Pods over node pod capacity.',
            true
          ),
          stat(
            'Idle CPU requests',
            'suffix: cores',
            `${total(requestsByNode(ctx, 'cpu'))} - ${total(cpuUsedCoresByNode(ctx))}`,
            'Cores requested by pods but not used. High values mean requests can be lowered to pack nodes tighter.'
          ),
          stat(
            'Idle memory requests',
            'bytes',
            `${total(requestsByNode(ctx, 'memory'))} - ${total(memoryUsedByNode(ctx))}`,
            'Memory requested by pods but not used.'
          ),
        ]),
        new SceneFlexItem({ height: 460, body: hexMapPanel(nodeLabel, 'packing') }),
        new SceneFlexItem({ minHeight: 400, body: table }),
      ],
    }),
  });
}
