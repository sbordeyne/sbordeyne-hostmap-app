export type MetricId =
  'cpu' | 'memory' | 'disk_iops' | 'disk_usage' | 'pods' | 'cpu_requests' | 'memory_requests' | 'packing';

export interface QueryContext {
  // Label holding the node name on node-exporter series.
  nodeLabel: string;
  // Regex matching the node name(s) to query.
  node: string;
}

// How hex colours are derived: fixed percent steps, against the default pod capacity, or against the busiest node.
export type Scale = 'percent' | 'capacity' | 'relative';

// Fill ratios where colours change, shared by the hex map and tables.
export const THRESHOLDS = [
  { ratio: 0, color: 'green' },
  { ratio: 0.6, color: 'yellow' },
  { ratio: 0.8, color: 'orange' },
  { ratio: 0.9, color: 'red' },
];

// Kubernetes default max pods per node, used to colour pod counts.
export const DEFAULT_POD_CAPACITY = 110;

export interface MetricDef {
  id: MetricId;
  label: string;
  description: string;
  unit: string;
  scale: Scale;
  // PromQL returning one series per node, carrying a `node` label.
  expr: (ctx: QueryContext) => string;
}

const FS_FILTER =
  'fstype!~"tmpfs|overlay|squashfs|ramfs|nsfs|fuse.*",mountpoint!~"/run.*|/var/lib/(kubelet|docker|containerd).*"';
const ACTIVE_PODS = 'max by (namespace, pod) (kube_pod_status_phase{phase=~"Pending|Running"} == 1)';

export const ANY_NODE: Omit<QueryContext, 'nodeLabel'> = { node: '.+' };

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\\\$&').replace(/"/g, '\\"');
}

export function nodeExporter(ctx: QueryContext, metric: string, matchers = ''): string {
  const nodeMatcher = `${ctx.nodeLabel}=~"${ctx.node}(:[0-9]+)?"`;
  return `${metric}{${[matchers, nodeMatcher].filter(Boolean).join(',')}}`;
}

// node-exporter series are keyed by an instance-like label; copy it to `node` to join with kube-state-metrics.
export function toNode(ctx: QueryContext, expr: string): string {
  return `label_replace(${expr}, "node", "$1", "${ctx.nodeLabel}", "([^:]+)(:[0-9]+)?")`;
}

// Selector for series that carry a `node` label (kube-state-metrics, cAdvisor).
export function ksm(ctx: QueryContext, metric: string, matchers = ''): string {
  return `${metric}{${[matchers, `node=~"${ctx.node}"`].filter(Boolean).join(',')}}`;
}

export function requestsByNode(ctx: QueryContext, resource: 'cpu' | 'memory'): string {
  const requests = ksm(ctx, 'kube_pod_container_resource_requests', `resource="${resource}"`);
  return `sum by (node) (${requests} * on (namespace, pod) group_left () ${ACTIVE_PODS})`;
}

export function allocatableByNode(ctx: QueryContext, resource: 'cpu' | 'memory' | 'pods'): string {
  return `max by (node) (${ksm(ctx, 'kube_node_status_allocatable', `resource="${resource}"`)})`;
}

export function cpuUsageByNode(ctx: QueryContext): string {
  const idle = `rate(${nodeExporter(ctx, 'node_cpu_seconds_total', 'mode="idle"')}[$__rate_interval])`;
  return `100 * (1 - avg by (node) (${toNode(ctx, idle)}))`;
}

export function memoryUsageByNode(ctx: QueryContext): string {
  const avail = toNode(ctx, nodeExporter(ctx, 'node_memory_MemAvailable_bytes'));
  const total = toNode(ctx, nodeExporter(ctx, 'node_memory_MemTotal_bytes'));
  return `100 * (1 - sum by (node) (${avail}) / sum by (node) (${total}))`;
}

// cAdvisor usage, comparable with requests.
export function cpuUsedCoresByNode(ctx: QueryContext): string {
  return `sum by (node) (rate(${ksm(ctx, 'container_cpu_usage_seconds_total', 'container!=""')}[$__rate_interval]))`;
}

export function memoryUsedByNode(ctx: QueryContext): string {
  return `sum by (node) (${ksm(ctx, 'container_memory_working_set_bytes', 'container!=""')})`;
}

export function podsByNode(ctx: QueryContext): string {
  return `count by (node) (${ksm(ctx, 'kube_pod_info')} * on (namespace, pod) group_left () ${ACTIVE_PODS})`;
}

function requestsPercent(ctx: QueryContext, resource: 'cpu' | 'memory'): string {
  return `100 * ${requestsByNode(ctx, resource)} / ${allocatableByNode(ctx, resource)}`;
}

export const METRICS: MetricDef[] = [
  {
    id: 'cpu',
    label: 'CPU usage',
    description: 'Share of CPU time not idle, from node-exporter.',
    unit: 'percent',
    scale: 'percent',
    expr: cpuUsageByNode,
  },
  {
    id: 'memory',
    label: 'Memory usage',
    description: 'Memory in use (total minus available), from node-exporter.',
    unit: 'percent',
    scale: 'percent',
    expr: memoryUsageByNode,
  },
  {
    id: 'disk_iops',
    label: 'Disk IOPS',
    description: 'Reads and writes completed per second, all disks. Coloured relative to the busiest node.',
    unit: 'iops',
    scale: 'relative',
    expr: (ctx) => {
      const reads = `rate(${nodeExporter(ctx, 'node_disk_reads_completed_total')}[$__rate_interval])`;
      const writes = `rate(${nodeExporter(ctx, 'node_disk_writes_completed_total')}[$__rate_interval])`;
      return `sum by (node) (${toNode(ctx, `${reads} + ${writes}`)})`;
    },
  },
  {
    id: 'disk_usage',
    label: 'Disk usage',
    description: 'Fullest local filesystem on the node, from node-exporter.',
    unit: 'percent',
    scale: 'percent',
    expr: (ctx) => {
      const avail = nodeExporter(ctx, 'node_filesystem_avail_bytes', FS_FILTER);
      const size = nodeExporter(ctx, 'node_filesystem_size_bytes', FS_FILTER);
      return `100 * max by (node) (${toNode(ctx, `1 - ${avail} / ${size}`)})`;
    },
  },
  {
    id: 'pods',
    label: 'Pods per node',
    description: 'Pending and running pods. Coloured against the default capacity of 110 pods per node.',
    unit: 'none',
    scale: 'capacity',
    expr: podsByNode,
  },
  {
    id: 'cpu_requests',
    label: 'CPU requests',
    description: 'CPU requested by pods, as a share of the node allocatable CPU.',
    unit: 'percent',
    scale: 'percent',
    expr: (ctx) => requestsPercent(ctx, 'cpu'),
  },
  {
    id: 'memory_requests',
    label: 'Memory requests',
    description: 'Memory requested by pods, as a share of the node allocatable memory.',
    unit: 'percent',
    scale: 'percent',
    expr: (ctx) => requestsPercent(ctx, 'memory'),
  },
  {
    id: 'packing',
    label: 'Node packing',
    description:
      'The higher of CPU and memory requests, as a share of allocatable. A full node cannot schedule more pods.',
    unit: 'percent',
    scale: 'percent',
    expr: (ctx) => {
      // A distinct label per side keeps `or` from dropping the memory series.
      const cpu = `label_replace(${requestsPercent(ctx, 'cpu')}, "resource", "cpu", "", "")`;
      const memory = `label_replace(${requestsPercent(ctx, 'memory')}, "resource", "memory", "", "")`;
      return `max by (node) (${cpu} or ${memory})`;
    },
  },
];

export function getMetric(id: string | undefined): MetricDef {
  return METRICS.find((m) => m.id === id) ?? METRICS[0];
}

// Custom variable query: "label : value" pairs. Labels must not contain commas.
export const METRIC_VARIABLE_QUERY = METRICS.map((m) => `${m.label} : ${m.id}`).join(', ');

// Keeps nodes matching the filters and adds the group-by label to each series.
export function withNodeLabels(expr: string, groupBy: string, filters: string): string {
  const by = ['node', groupBy].filter(Boolean).join(', ');
  return `(${expr}) * on (node) group_left (${groupBy}) max by (${by}) (kube_node_labels{${filters}})`;
}

export function displayLabel(label: string): string {
  return label.replace(/^label_/, '');
}
