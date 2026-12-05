import {
  EmbeddedScene,
  PanelBuilders,
  SceneFlexItem,
  SceneFlexLayout,
  SceneTimeRange,
  SceneVariableSet,
} from '@grafana/scenes';
import { BarGaugeDisplayMode, TableCellDisplayMode, VizOrientation } from '@grafana/schema';
import { NodeInfo } from '../components/NodeInfo/NodeInfo';
import {
  allocatableByNode,
  cpuUsedCoresByNode,
  escapeRegex,
  getMetric,
  ksm,
  memoryUsedByNode,
  QueryContext,
  requestsByNode,
} from '../metrics';
import { controls, mergedTable, rangeQueries, stat, statRow } from './panels';
import { datasourceVariable } from './variables';

function nodeContext(nodeLabel: string, node: string): QueryContext {
  return { nodeLabel, node: escapeRegex(node) };
}

function scene(body: SceneFlexItem[]) {
  return new EmbeddedScene({
    $timeRange: new SceneTimeRange({ from: 'now-1h', to: 'now' }),
    $variables: new SceneVariableSet({ variables: [datasourceVariable()] }),
    controls: controls(),
    body: new SceneFlexLayout({ direction: 'column', children: body }),
  });
}

function resourceTimeseries(title: string, unit: string, ctx: QueryContext, resource: 'cpu' | 'memory') {
  const used = resource === 'cpu' ? cpuUsedCoresByNode(ctx) : memoryUsedByNode(ctx);
  return PanelBuilders.timeseries()
    .setTitle(title)
    .setDescription('Pod usage against pod requests and what the node can allocate.')
    .setUnit(unit)
    .setMin(0)
    .setData(
      rangeQueries([
        { refId: 'used', expr: used, legendFormat: 'Used by pods' },
        { refId: 'requested', expr: requestsByNode(ctx, resource), legendFormat: 'Requested' },
        { refId: 'allocatable', expr: allocatableByNode(ctx, resource), legendFormat: 'Allocatable' },
      ])
    )
    .setOverrides((b) => {
      b.matchFieldsWithName('Allocatable')
        .overrideColor({ mode: 'fixed', fixedColor: 'text' })
        .overrideCustomFieldConfig('lineStyle', { fill: 'dash', dash: [10, 10] })
        .overrideCustomFieldConfig('fillOpacity', 0);
      b.matchFieldsWithName('Requested').overrideColor({ mode: 'fixed', fixedColor: 'blue' });
      b.matchFieldsWithName('Used by pods').overrideColor({ mode: 'fixed', fixedColor: 'green' });
    })
    .setCustomFieldConfig('fillOpacity', 10)
    .build();
}

function metricTimeseries(id: string, ctx: QueryContext) {
  const metric = getMetric(id);
  return PanelBuilders.timeseries()
    .setTitle(metric.label)
    .setDescription(metric.description)
    .setUnit(metric.unit)
    .setMin(0)
    .setData(rangeQueries([{ refId: 'A', expr: metric.expr(ctx), legendFormat: metric.label }]))
    .setCustomFieldConfig('fillOpacity', 10)
    .build();
}

export function nodeOverviewScene(nodeLabel: string, node: string) {
  const ctx = nodeContext(nodeLabel, node);
  const statFor = (id: string) => {
    const m = getMetric(id);
    return stat(m.label, m.unit, m.expr(ctx), m.description, m.unit === 'percent');
  };
  const pods = getMetric('pods');

  return scene([
    new SceneFlexItem({ ySizing: 'content', body: new NodeInfo({ node: ctx.node }) }),
    statRow([
      statFor('cpu'),
      statFor('memory'),
      statFor('disk_usage'),
      stat(pods.label, 'none', pods.expr(ctx), pods.description),
      statFor('cpu_requests'),
      statFor('memory_requests'),
    ]),
    new SceneFlexItem({
      height: 300,
      body: new SceneFlexLayout({
        direction: 'row',
        children: [
          new SceneFlexItem({ body: resourceTimeseries('CPU', 'short', ctx, 'cpu') }),
          new SceneFlexItem({ body: resourceTimeseries('Memory', 'bytes', ctx, 'memory') }),
        ],
      }),
    }),
    new SceneFlexItem({
      height: 260,
      body: new SceneFlexLayout({
        direction: 'row',
        children: ['cpu', 'memory', 'disk_iops'].map((id) => new SceneFlexItem({ body: metricTimeseries(id, ctx) })),
      }),
    }),
  ]);
}

function requestsByNamespace(title: string, unit: string, ctx: QueryContext, resource: 'cpu' | 'memory') {
  const requests = ksm(ctx, 'kube_pod_container_resource_requests', `resource="${resource}"`);
  return PanelBuilders.bargauge()
    .setTitle(title)
    .setUnit(unit)
    .setData(
      rangeQueries([{ refId: 'A', expr: `sort_desc(sum by (namespace) (${requests}))`, legendFormat: '{{namespace}}' }])
    )
    .setOption('displayMode', BarGaugeDisplayMode.Basic)
    .setOption('orientation', VizOrientation.Horizontal)
    .setOption('reduceOptions', { calcs: ['lastNotNull'], values: false, fields: '' })
    .setColor({ mode: 'palette-classic' })
    .build();
}

export function nodePodsScene(nodeLabel: string, node: string) {
  const ctx = nodeContext(nodeLabel, node);
  const on = (metric: string, matchers = '') => ksm(ctx, metric, matchers);

  const table = PanelBuilders.table()
    .setTitle('Pods')
    .setDescription('Pods scheduled on this node, with their requests and current usage.')
    .setData(
      mergedTable(
        [
          { refId: 'info', expr: on('kube_pod_info') },
          {
            refId: 'cpu_req',
            expr: `sum by (namespace, pod) (${on('kube_pod_container_resource_requests', 'resource="cpu"')})`,
          },
          {
            refId: 'cpu_used',
            expr: `sum by (namespace, pod) (rate(${on('container_cpu_usage_seconds_total', 'container!=""')}[5m]))`,
          },
          {
            refId: 'mem_req',
            expr: `sum by (namespace, pod) (${on('kube_pod_container_resource_requests', 'resource="memory"')})`,
          },
          {
            refId: 'mem_used',
            expr: `sum by (namespace, pod) (${on('container_memory_working_set_bytes', 'container!=""')})`,
          },
        ],
        {
          cpu_req: 'CPU requested',
          cpu_used: 'CPU used',
          mem_req: 'Memory requested',
          mem_used: 'Memory used',
        },
        [
          'Value #info',
          '__name__',
          'job',
          'instance',
          'node',
          'host_ip',
          'pod_ip',
          'uid',
          'host_network',
          'priority_class',
        ],
        ['namespace', 'pod', 'created_by_kind', 'created_by_name']
      )
    )
    .setOption('sortBy', [{ displayName: 'CPU used', desc: true }])
    .setOverrides((b) => {
      b.matchFieldsWithName('namespace').overrideDisplayName('Namespace');
      b.matchFieldsWithName('pod').overrideDisplayName('Pod').overrideCustomFieldConfig('width', 320);
      b.matchFieldsWithName('created_by_kind').overrideDisplayName('Owner kind');
      b.matchFieldsWithName('created_by_name').overrideDisplayName('Owner').overrideCustomFieldConfig('width', 260);
      b.matchFieldsWithName('CPU requested').overrideUnit('short').overrideDecimals(2);
      b.matchFieldsWithName('CPU used')
        .overrideUnit('short')
        .overrideDecimals(2)
        .overrideCustomFieldConfig('cellOptions', { type: TableCellDisplayMode.Gauge, mode: 'basic' } as never)
        .overrideColor({ mode: 'continuous-GrYlRd' });
      b.matchFieldsWithName('Memory requested').overrideUnit('bytes');
      b.matchFieldsWithName('Memory used')
        .overrideUnit('bytes')
        .overrideCustomFieldConfig('cellOptions', { type: TableCellDisplayMode.Gauge, mode: 'basic' } as never)
        .overrideColor({ mode: 'continuous-GrYlRd' });
    })
    .build();

  return scene([
    new SceneFlexItem({
      height: 240,
      body: new SceneFlexLayout({
        direction: 'row',
        children: [
          new SceneFlexItem({ body: requestsByNamespace('CPU requests by namespace', 'short', ctx, 'cpu') }),
          new SceneFlexItem({ body: requestsByNamespace('Memory requests by namespace', 'bytes', ctx, 'memory') }),
        ],
      }),
    }),
    new SceneFlexItem({ minHeight: 400, body: table }),
  ]);
}
