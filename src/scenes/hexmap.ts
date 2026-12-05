import { DataFrame, FieldType, ThresholdsConfig, ThresholdsMode } from '@grafana/data';
import { config } from '@grafana/runtime';
import { sceneGraph, SceneQueryRunner, SceneVariableValueChangedEvent, VizPanel } from '@grafana/scenes';
import { DATASOURCE, VAR_FILTERS, VAR_GROUP_BY, VAR_METRIC } from '../constants';
import { ANY_NODE, DEFAULT_POD_CAPACITY, getMetric, MetricDef, MetricId, THRESHOLDS, withNodeLabels } from '../metrics';

export const HOSTMAP_PANEL_ID = 'sbordeyne-hostmap-panel';

// The panel uses threshold colours as-is, so resolve named colours to the theme palette.
export function thresholdsFor(max: number): ThresholdsConfig {
  return {
    mode: ThresholdsMode.Absolute,
    steps: THRESHOLDS.map((t, i) => ({
      value: i === 0 ? -Infinity : t.ratio * max,
      color: config.theme2.visualization.getColorByName(t.color),
    })),
  };
}

function scaleMax(metric: MetricDef, frames: DataFrame[]): number {
  switch (metric.scale) {
    case 'percent':
      return 100;
    case 'capacity':
      return DEFAULT_POD_CAPACITY;
    case 'relative':
      return Math.max(
        1,
        ...frames
          .flatMap((f) => f.fields.filter((x) => x.type === FieldType.number))
          .map((f) => Number(f.values.at(-1)) || 0)
      );
  }
}

// Hostmap panel showing one hexagon per node, grouped by the group-by variable.
// Follows the metric variable unless `fixedMetric` is set.
export function hexMapPanel(nodeLabel: string, fixedMetric?: MetricId): VizPanel {
  const runner = new SceneQueryRunner({ datasource: DATASOURCE, queries: [] });

  const panel = new VizPanel({
    pluginId: HOSTMAP_PANEL_ID,
    title: '',
    $data: runner,
    options: {
      groupByLabel: `$${VAR_GROUP_BY}`,
      nodeIdLabel: 'node',
      hostsPerRow: 8,
      hexSpacing: 4,
      zoomMode: 'cooperative',
      layoutMode: 'wide',
    },
    fieldConfig: { defaults: {}, overrides: [] },
  });

  const currentMetric = () =>
    getMetric(fixedMetric ?? sceneGraph.lookupVariable(VAR_METRIC, panel)?.getValue()?.toString());

  const applyFieldConfig = (metric: MetricDef, frames: DataFrame[]) => {
    const next = {
      title: `${metric.label} by node`,
      description: `${metric.description} Green under 60%, yellow 60–80%, orange 80–90%, red from 90%.`,
      fieldConfig: {
        defaults: { unit: metric.unit, decimals: 1, thresholds: thresholdsFor(scaleMax(metric, frames)) },
        overrides: [],
      },
    };
    const { title, description, fieldConfig } = panel.state;
    // Data updates fire often; only touch the panel when something changed.
    if (JSON.stringify(next) !== JSON.stringify({ title, description, fieldConfig })) {
      panel.setState(next);
    }
  };

  const runMetric = () => {
    const metric = currentMetric();
    const ctx = { nodeLabel, ...ANY_NODE };
    // One query only: the panel draws every returned series as a hexagon.
    runner.setState({
      queries: [
        {
          refId: 'value',
          expr: withNodeLabels(metric.expr(ctx), `$${VAR_GROUP_BY}`, `\${${VAR_FILTERS}}`),
          legendFormat: '{{node}}',
          instant: true,
          range: false,
        },
      ],
    });
    applyFieldConfig(metric, []);
    runner.runQueries();
  };

  panel.addActivationHandler(() => {
    runMetric();
    const subs = [runner.subscribeToState((state) => applyFieldConfig(currentMetric(), state.data?.series ?? []))];
    const metricVariable = fixedMetric ? undefined : sceneGraph.lookupVariable(VAR_METRIC, panel);
    if (metricVariable) {
      subs.push(metricVariable.subscribeToEvent(SceneVariableValueChangedEvent, runMetric));
    }
    return () => subs.forEach((s) => s.unsubscribe());
  });

  return panel;
}
