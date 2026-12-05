import {
  escapeRegex,
  getMetric,
  METRIC_VARIABLE_QUERY,
  METRICS,
  nodeExporter,
  toNode,
  withNodeLabels,
} from './metrics';

const ctx = { nodeLabel: 'instance', node: '.+' };

describe('metrics', () => {
  it('matches the node label with an optional port', () => {
    expect(nodeExporter(ctx, 'node_load1', 'job="node"')).toBe('node_load1{job="node",instance=~".+(:[0-9]+)?"}');
  });

  it('copies the node label to `node` without the port', () => {
    expect(toNode({ ...ctx, nodeLabel: 'nodename' }, 'up')).toBe(
      'label_replace(up, "node", "$1", "nodename", "([^:]+)(:[0-9]+)?")'
    );
  });

  it('escapes node names for a PromQL regex', () => {
    expect(escapeRegex('gke-a.b')).toBe('gke-a\\\\.b');
  });

  it('joins node labels for grouping and filtering', () => {
    expect(withNodeLabels('X', 'label_zone', 'label_pool="a"')).toBe(
      '(X) * on (node) group_left (label_zone) max by (node, label_zone) (kube_node_labels{label_pool="a"})'
    );
    expect(withNodeLabels('X', '', '')).toBe('(X) * on (node) group_left () max by (node) (kube_node_labels{})');
  });

  it('builds a custom variable query with one entry per metric', () => {
    expect(METRIC_VARIABLE_QUERY.split(', ')).toHaveLength(METRICS.length);
    expect(METRICS.every((m) => !m.label.includes(','))).toBe(true);
  });

  it('falls back to CPU for unknown metrics', () => {
    expect(getMetric('nope').id).toBe('cpu');
  });

  it.each(METRICS.map((m) => [m.id, m]))('%s groups by node', (_, metric) => {
    expect(metric.expr(ctx)).toMatch(/by \(node\)/);
  });
});
